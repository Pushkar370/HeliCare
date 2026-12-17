import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapInitialAdmin } from '../scripts/bootstrap-admin.js';
import { seedDatabase } from '../seeds/seed.js';
import { createApp } from '../src/app.js';
import { loadEnv, validateProductionEnv } from '../src/config/env.js';
import {
  buildAppointmentReminderEmail,
  buildNewPrescriptionEmail,
  ResendEmailProvider,
} from '../src/lib/email.js';
import {
  buildMalwareScannerFromEnv,
  S3CompatibleStorageProvider,
} from '../src/lib/storage.js';
import { createPublicReadRateLimiter } from '../src/middleware/rateLimit.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 9A: Production Guards, S3/Resend Adapters, Postgres Rate Limit, Health & Bootstrap', () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await startTestDb('helicare_phase9a_test');
    await ctx.runMigrations('up');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('refuses to boot in production with missing/default secrets, DEMO_MODE, or local storage', () => {
    const baseProdEnv = {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@db.example:5432/helicare',
      CORS_ORIGINS: 'https://app.clinic.example',
      JWT_ACCESS_SECRET: 'prod-jwt-secret-that-is-32-chars-minimum-xyz',
      MFA_ENCRYPTION_KEY: 'prod-mfa-encrypt-key-that-is-32-chars-minimum',
      FILE_SIGNING_SECRET: 'prod-file-signing-secret-32-chars-minimum-123',
      COOKIE_SECURE: 'true',
      DEMO_MODE: 'false',
      ALLOW_DEV_INVITE_TOKEN_RESPONSE: 'false',
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'helicare-staging-reports',
      S3_ACCESS_KEY_ID: 'r2-access-key',
      S3_SECRET_ACCESS_KEY: 'r2-secret-key',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_live_example_key_123456',
      EMAIL_FROM: 'Heli Care <noreply@clinic.example>',
      VIDEO_PROVIDER: 'daily',
      DAILY_API_KEY: 'daily-live-api-key-example',
    };

    expect(() => validateProductionEnv(loadEnv(baseProdEnv))).not.toThrow();

    expect(() =>
      validateProductionEnv(loadEnv({ ...baseProdEnv, DEMO_MODE: 'true' })),
    ).toThrow(/DEMO_MODE/);

    expect(() =>
      validateProductionEnv(loadEnv({ ...baseProdEnv, STORAGE_PROVIDER: 'local' })),
    ).toThrow(/STORAGE_PROVIDER/);

    expect(() =>
      validateProductionEnv(
        loadEnv({ ...baseProdEnv, JWT_ACCESS_SECRET: 'replace-with-at-least-32-character-random-dev-secret' }),
      ),
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      validateProductionEnv(loadEnv({ ...baseProdEnv, CORS_ORIGINS: 'http://localhost:5173' })),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('supports S3CompatibleStorageProvider with mocked client and enforces strict report download headers', async () => {
    const bucketObjects = new Map<string, { body: Buffer; contentType?: string }>();
    const sentCommands: unknown[] = [];

    const mockS3Client = {
      async send(command: unknown) {
        sentCommands.push(command);
        if (command instanceof PutObjectCommand) {
          bucketObjects.set(command.input.Key!, {
            body: Buffer.from(command.input.Body as Buffer),
            contentType: command.input.ContentType,
          });
          return { ETag: '"mock-etag"' };
        }
        if (command instanceof GetObjectCommand) {
          const obj = bucketObjects.get(command.input.Key!);
          if (!obj) throw new Error('NoSuchKey');
          return {
            Body: {
              async transformToByteArray() {
                return Uint8Array.from(obj.body);
              },
            },
          };
        }
        if (command instanceof DeleteObjectCommand) {
          bucketObjects.delete(command.input.Key!);
          return {};
        }
        throw new Error('Unexpected command');
      },
    };

    const s3 = new S3CompatibleStorageProvider({
      bucket: 'clinic-reports-bucket',
      region: 'ap-south-1',
      client: mockS3Client,
    });

    const pdfPayload = Buffer.from('%PDF-1.4 mock-report-payload');
    await s3.putObject('reports/mock.pdf', pdfPayload, 'application/pdf');
    expect((await s3.getObject('reports/mock.pdf')).toString('utf8')).toContain('%PDF-1.4');
    expect(sentCommands[0]).toBeInstanceOf(PutObjectCommand);
    expect((sentCommands[0] as PutObjectCommand).input.ServerSideEncryption).toBe('AES256');

    const regRes = await request(createApp(ctx.pool, ctx.env, { storageProvider: s3 }))
      .post('/api/auth/register')
      .send({
        email: 's3.patient@patient.example',
        password: 'StrongPassword!2026',
        fullName: 'S3 Patient',
        dateOfBirth: '1993-02-15',
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
      });
    expect(regRes.status).toBe(201);
    const token = regRes.body.accessToken as string;

    const appWithS3 = createApp(ctx.pool, ctx.env, { storageProvider: s3 });
    const uploadRes = await request(appWithS3)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdfPayload, { filename: 'lab-result.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);
    const reportId = uploadRes.body.report.id as string;

    const signedRes = await request(appWithS3)
      .get(`/api/reports/${reportId}/download-url`)
      .set('Authorization', `Bearer ${token}`);
    expect(signedRes.status).toBe(200);

    const downloadRes = await request(appWithS3).get(signedRes.body.downloadUrl);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadRes.headers['content-disposition']).toMatch(/attachment; filename=/);
    expect(downloadRes.headers['cache-control']).toBe('private, no-store');

    await s3.deleteObject('reports/mock.pdf');
    expect(bucketObjects.has('reports/mock.pdf')).toBe(false);
  });

  it('blocks uploads in production when malware scanner is unconfigured unless explicitly switched', async () => {
    const blockedScanner = buildMalwareScannerFromEnv({
      NODE_ENV: 'production',
      MALWARE_SCANNER: 'noop',
    });
    const allowedScanner = buildMalwareScannerFromEnv({
      NODE_ENV: 'production',
      MALWARE_SCANNER: 'allow_unscanned',
    });

    const appBlocked = createApp(ctx.pool, ctx.env, { malwareScanner: blockedScanner });
    const reg = await request(appBlocked).post('/api/auth/register').send({
      email: 'scan.patient@patient.example',
      password: 'StrongPassword!2026',
      fullName: 'Scanner Guard Patient',
      dateOfBirth: '1992-08-20',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    const token = reg.body.accessToken as string;

    const pdfPayload = Buffer.from('%PDF-1.4 upload-guard');
    const blockedUpload = await request(appBlocked)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdfPayload, { filename: 'scan-test.pdf', contentType: 'application/pdf' });
    expect(blockedUpload.status).toBe(503);
    expect(blockedUpload.body.error.code).toBe('MALWARE_SCANNER_NOT_CONFIGURED');

    const appAllowed = createApp(ctx.pool, ctx.env, { malwareScanner: allowedScanner });
    const allowedUpload = await request(appAllowed)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdfPayload, { filename: 'scan-test.pdf', contentType: 'application/pdf' });
    expect(allowedUpload.status).toBe(201);
  });

  it('dispatches non-clinical emails through ResendEmailProvider with mocked fetch', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: 'email_mock_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const provider = new ResendEmailProvider({
      apiKey: 're_test_mock_key',
      from: 'Heli Care <noreply@clinic.example>',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const rxEmail = buildNewPrescriptionEmail('patient@example.org');
    const remEmail = buildAppointmentReminderEmail('patient@example.org', '24 hours');
    expect(rxEmail.text).not.toMatch(/mg|diagnosis|paracetamol/i);
    expect(remEmail.text).not.toMatch(/diagnosis|medication/i);

    await provider.send(rxEmail);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test_mock_key');
  });

  it('aggregates rate limit counters across separate instances via PostgresRateLimitStore', async () => {
    const makeTestExpress = () => {
      const a = express();
      a.get(
        '/ping',
        createPublicReadRateLimiter(60_000, 2, { pool: ctx.pool, usePostgres: true }),
        (_req, res) => res.json({ ok: true }),
      );
      return a;
    };

    const instanceA = makeTestExpress();
    const instanceB = makeTestExpress();

    expect((await request(instanceA).get('/ping')).status).toBe(200);
    expect((await request(instanceB).get('/ping')).status).toBe(200);
    const blockedOnA = await request(instanceA).get('/ping');
    expect(blockedOnA.status).toBe(429);
    expect(blockedOnA.body.error.code).toBe('RATE_LIMITED');
  });

  it('bootstraps initial admin once, enforces first-login password change, and blocks seeds in production', async () => {
    const created = await bootstrapInitialAdmin(ctx.pool, {
      email: 'root.admin@clinic.example',
      password: 'TempBootstrapPass!2026',
      fullName: 'Root Clinic Admin',
    });
    expect(created.email).toBe('root.admin@clinic.example');

    await expect(
      bootstrapInitialAdmin(ctx.pool, {
        email: 'second.admin@clinic.example',
        password: 'AnotherPass!2026',
        fullName: 'Second Admin',
      }),
    ).rejects.toThrow(/already exists/);

    const app = createApp(ctx.pool, ctx.env);
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'root.admin@clinic.example',
      password: 'TempBootstrapPass!2026',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.mustChangePassword).toBe(true);
    expect(loginRes.body.user.mfaSetupRequired).toBe(true);

    const token = loginRes.body.accessToken as string;
    const blockedAnalytics = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${token}`);
    expect(blockedAnalytics.status).toBe(403);
    expect(blockedAnalytics.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        currentPassword: 'TempBootstrapPass!2026',
        newPassword: 'PermanentAdminPass!2026',
      });
    expect(changeRes.status).toBe(200);

    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfter.status).toBe(200);
    expect(meAfter.body.user.mustChangePassword).toBe(false);

    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(seedDatabase(ctx.pool)).rejects.toThrow(/production/i);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('reports /health liveness and /ready readiness (503 when job worker is not ready)', async () => {
    const appUnready = createApp(ctx.pool, ctx.env, {
      reminderScheduler: {
        start: async () => {},
        stop: async () => {},
        isReady: () => false,
        scheduleAppointmentReminders: async () => {},
        cancelAppointmentReminders: async () => 0,
        processReminder: async () => ({ dispatched: false }),
      },
    });
    expect((await request(appUnready).get('/health')).status).toBe(200);
    const unreadyRes = await request(appUnready).get('/ready');
    expect(unreadyRes.status).toBe(503);
    expect(unreadyRes.body.status).toBe('not_ready');
    expect(unreadyRes.body.jobs).toBe('not_ready');
  });
});
