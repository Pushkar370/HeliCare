import { PassThrough } from 'node:stream';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedDatabase } from '../seeds/seed.js';
import { createApp } from '../src/app.js';
import { loadEnv, validateProductionEnv } from '../src/config/env.js';
import { buildEmailProviderFromEnv, DevEmailProvider, GuardedEmailProvider } from '../src/lib/email.js';
import { createLogger } from '../src/lib/logger.js';
import { createErrorTracker, parseSentryDsn, scrubSentryEvent } from '../src/lib/sentry.js';
import { buildMalwareScannerFromEnv, LocalDiskStorageProvider } from '../src/lib/storage.js';
import { createGlobalActionRateLimiter } from '../src/middleware/rateLimit.js';
import { resetDemoEnvironment } from '../src/services/demo.service.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 9B: Demo Environment, Observability, Sentry Scrubbing, Cost Guards & System Health', () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await startTestDb('helicare_phase9b_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('does not register /api/demo/login or /api/demo/status outside APP_ENV=demo (local, staging, production)', async () => {
    for (const appEnv of ['local', 'staging', 'production'] as const) {
      const app = createApp(ctx.pool, { ...ctx.env, APP_ENV: appEnv });
      const loginRes = await request(app).post('/api/demo/login').send({ role: 'patient' });
      const statusRes = await request(app).get('/api/demo/status');
      expect(loginRes.status).toBe(404);
      expect(statusRes.status).toBe(404);
    }
  });

  it('refuses APP_ENV=production startup with demo flags while permitting locked APP_ENV=demo startup', () => {
    const baseProd = {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@db.example:5432/helicare',
      CORS_ORIGINS: 'https://clinic.example',
      JWT_ACCESS_SECRET: 'prod-jwt-secret-that-is-32-chars-minimum-xyz',
      MFA_ENCRYPTION_KEY: 'prod-mfa-encrypt-key-that-is-32-chars-minimum',
      FILE_SIGNING_SECRET: 'prod-file-signing-secret-32-chars-minimum-123',
      COOKIE_SECURE: 'true',
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'clinic-bucket',
      S3_ACCESS_KEY_ID: 'key-id',
      S3_SECRET_ACCESS_KEY: 'secret-key',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_live_123456',
      EMAIL_FROM: 'Heli Care <noreply@clinic.example>',
      VIDEO_PROVIDER: 'daily',
      DAILY_API_KEY: 'daily-live-key',
    };

    expect(() =>
      validateProductionEnv(loadEnv({ ...baseProd, DEMO_MODE: 'true' })),
    ).toThrow(/DEMO_MODE/);

    expect(() =>
      validateProductionEnv(
        loadEnv({
          ...baseProd,
          APP_ENV: 'demo',
          DEMO_MODE: 'true',
          STORAGE_PROVIDER: 'local',
          EMAIL_PROVIDER: 'console',
          VIDEO_PROVIDER: 'fake',
        }),
      ),
    ).not.toThrow();
  });

  it('supports demo login, blocks registration/uploads, and resets synthetic demo data cleanly', async () => {
    const demoEnv = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      APP_ENV: 'demo',
      DATABASE_URL: ctx.env.DATABASE_URL,
      JWT_ACCESS_SECRET: ctx.env.JWT_ACCESS_SECRET,
      MFA_ENCRYPTION_KEY: ctx.env.MFA_ENCRYPTION_KEY,
      FILE_SIGNING_SECRET: ctx.env.FILE_SIGNING_SECRET,
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_should_be_ignored_in_demo',
      EMAIL_FROM: 'Heli Care <noreply@clinic.example>',
      MALWARE_SCANNER: 'noop',
    });

    // Even if resend was configured in env, demo forces console/noop email adapter
    const demoEmailProvider = buildEmailProviderFromEnv(demoEnv);
    expect(demoEmailProvider).toBeInstanceOf(DevEmailProvider);

    // Uploads blocked in demo unless explicit allow_unscanned
    const demoScanner = buildMalwareScannerFromEnv(demoEnv);
    const demoApp = createApp(ctx.pool, demoEnv, {
      emailProvider: demoEmailProvider,
      malwareScanner: demoScanner,
    });

    const healthRes = await request(demoApp).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.demo).toBe(true);
    expect(healthRes.body.videoSimulated).toBe(true);

    // Registration disabled in demo
    const regRes = await request(demoApp).post('/api/auth/register').send({
      email: 'new.demo.user@patient.example',
      password: 'StrongPassword!2026',
      fullName: 'New Demo User',
      dateOfBirth: '1993-01-01',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(regRes.status).toBe(403);
    expect(regRes.body.error.code).toBe('DEMO_REGISTRATION_DISABLED');

    // One-click demo login works for patient, doctor, admin and is audited
    const patientDemoLogin = await request(demoApp).post('/api/demo/login').send({ role: 'patient' });
    expect(patientDemoLogin.status).toBe(200);
    expect(patientDemoLogin.body.user.role).toBe('patient');
    expect(patientDemoLogin.headers['set-cookie']).toBeDefined();
    const patientToken = patientDemoLogin.body.accessToken as string;

    const doctorDemoLogin = await request(demoApp).post('/api/demo/login').send({ role: 'doctor' });
    expect(doctorDemoLogin.status).toBe(200);
    expect(doctorDemoLogin.body.user.role).toBe('doctor');

    const adminDemoLogin = await request(demoApp).post('/api/demo/login').send({ role: 'admin' });
    expect(adminDemoLogin.status).toBe(200);
    expect(adminDemoLogin.body.user.role).toBe('admin');

    // Demo switching uses its own limiter instead of the strict 5/15m password login limiter
    for (let i = 0; i < 4; i += 1) {
      const switchRes = await request(demoApp).post('/api/demo/login').send({ role: 'patient' });
      expect(switchRes.status).toBe(200);
    }
    const statusRes = await request(demoApp).get('/api/demo/status');
    expect(statusRes.status).toBe(200);

    // Upload blocked in demo without configured scanner
    const blockedUpload = await request(demoApp)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patientToken}`)
      .attach('file', Buffer.from('%PDF-1.4 demo'), { filename: 'demo.pdf', contentType: 'application/pdf' });
    expect(blockedUpload.status).toBe(503);
    expect(blockedUpload.body.error.code).toBe('MALWARE_SCANNER_NOT_CONFIGURED');

    // Add transient user, verify demo reset removes transient user & preserves append-only audit_logs
    await ctx.pool.query(
      `INSERT INTO users (email, password_hash, role, full_name)
       VALUES ('transient.demo@patient.example', 'hash', 'patient', 'Transient Demo')`,
    );
    const storage = new LocalDiskStorageProvider('.uploads-e2e');
    const resetResult = await resetDemoEnvironment(ctx.pool, storage, 'demo');
    expect(resetResult.resetAt).toBeTruthy();

    const leftover = await ctx.pool.query(
      `SELECT id FROM users WHERE email = 'transient.demo@patient.example'`,
    );
    expect(leftover.rowCount).toBe(0);

    const demoResetAudit = await ctx.pool.query(
      `SELECT action FROM audit_logs WHERE action IN ('DEMO_LOGIN', 'DEMO_ENVIRONMENT_RESET')`,
    );
    expect(demoResetAudit.rowCount).toBeGreaterThanOrEqual(2);
  });

  it('redacts canary PII, tokens, emails, and clinical fields from structured logs and Sentry events', async () => {
    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

    const canaryEmail = 'canary.patient.9876@clinic.example';
    const canaryJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJjYW5hcnkifQ.signature12345';
    const canaryDiagnosis = 'CANARY_DIAGNOSIS_HYPERTENSION_VALUE';
    const canaryNotes = 'CANARY_CLINICAL_NOTE_SECRET';

    const logger = createLogger('info', stream);
    logger.info(
      {
        email: canaryEmail,
        diagnosis: canaryDiagnosis,
        clinicalNotes: canaryNotes,
        authorization: `Bearer ${canaryJwt}`,
        nestedMsg: `Contact ${canaryEmail} with Bearer ${canaryJwt}`,
      },
      'Structured telemetry canary test',
    );

    const serializedLogs = chunks.join('');
    expect(serializedLogs).not.toContain(canaryEmail);
    expect(serializedLogs).not.toContain(canaryJwt);
    expect(serializedLogs).not.toContain(canaryDiagnosis);
    expect(serializedLogs).not.toContain(canaryNotes);
    expect(serializedLogs).toContain('[REDACTED]');

    // Sentry DSN parsing & strict beforeSend scrubbing test with canary values
    const parsed = parseSentryDsn('https://publicKey123@o123.ingest.us.sentry.io/456789');
    expect(parsed?.endpoint).toBe('https://o123.ingest.us.sentry.io/api/456789/store/');

    const sentPayloads: string[] = [];
    const tracker = createErrorTracker({
      dsn: 'https://publicKey123@o123.ingest.us.sentry.io/456789',
      environment: 'staging',
      release: '0.9.0',
      fetchFn: (async (_url, init) => {
        sentPayloads.push(String(init?.body ?? ''));
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });

    await tracker.captureException(
      new Error(`Failure for ${canaryEmail} token ${canaryJwt}`),
      {
        requestId: 'req_canary_1',
        method: 'POST',
        path: `/api/patients/123?token=${canaryJwt}`,
        statusCode: 500,
        userId: '33333333-3333-4333-8333-333333333301',
        userRole: 'patient',
        extra: {
          diagnosis: canaryDiagnosis,
          clinicalNotes: canaryNotes,
          cookies: 'hc_refresh=secret-cookie',
          headers: { authorization: `Bearer ${canaryJwt}` },
          safeCode: 'E_TEST_SAFE',
        },
      },
    );

    expect(sentPayloads.length).toBe(1);
    const bodyText = sentPayloads[0];
    expect(bodyText).not.toContain(canaryEmail);
    expect(bodyText).not.toContain(canaryJwt);
    expect(bodyText).not.toContain(canaryDiagnosis);
    expect(bodyText).not.toContain(canaryNotes);
    expect(bodyText).not.toContain('hc_refresh=secret-cookie');
    expect(bodyText).toContain('usr_');
    expect(bodyText).toContain('E_TEST_SAFE');

    const manuallyScrubbed = scrubSentryEvent({
      event_id: 'abc',
      timestamp: new Date().toISOString(),
      platform: 'node',
      level: 'error',
      environment: 'staging',
      release: '0.9.0',
      logger: 'test',
      request: {
        method: 'POST',
        url: '/api/login',
        data: { password: 'canary-password' },
        cookies: { hc_refresh: 'canary-cookie' },
        headers: { cookie: 'canary-cookie' },
      },
      breadcrumbs: [{ message: 'canary-breadcrumb' }],
    });
    expect(manuallyScrubbed.request?.data).toBeUndefined();
    expect(manuallyScrubbed.request?.cookies).toBeUndefined();
    expect(manuallyScrubbed.request?.headers).toBeUndefined();
    expect(manuallyScrubbed.breadcrumbs).toBeUndefined();
  });

  it('enforces email & global video cost guards and serves non-sensitive admin system health', async () => {
    const mockInner = { send: vi.fn(async () => {}) };
    const guarded = new GuardedEmailProvider(mockInner, { perUserMax: 2, globalMax: 3 });

    await guarded.send({ to: 'a@example.org', subject: 's', text: 't' });
    await guarded.send({ to: 'a@example.org', subject: 's', text: 't' });
    await guarded.send({ to: 'a@example.org', subject: 's', text: 't' }); // per-user capped
    await guarded.send({ to: 'b@example.org', subject: 's', text: 't' });
    await guarded.send({ to: 'c@example.org', subject: 's', text: 't' }); // global capped at 3
    expect(mockInner.send).toHaveBeenCalledTimes(3);

    // Global rate limiter cap check
    const limiterApp = express();
    limiterApp.post(
      '/video-join',
      createGlobalActionRateLimiter(60_000, 2, 'cost-guard-test'),
      (_req, res) => res.json({ ok: true }),
    );
    expect((await request(limiterApp).post('/video-join')).status).toBe(200);
    expect((await request(limiterApp).post('/video-join')).status).toBe(200);
    expect((await request(limiterApp).post('/video-join')).status).toBe(429);

    // Admin system-health endpoint RBAC + non-sensitive payload check
    const demoApp = createApp(ctx.pool, { ...ctx.env, APP_ENV: 'demo' });
    const patRes = await request(demoApp).post('/api/demo/login').send({ role: 'patient' });
    const docRes = await request(demoApp).post('/api/demo/login').send({ role: 'doctor' });
    const admRes = await request(demoApp).post('/api/demo/login').send({ role: 'admin' });

    expect((await request(demoApp).get('/api/admin/system-health')).status).toBe(401);
    expect(
      (
        await request(demoApp)
          .get('/api/admin/system-health')
          .set('Authorization', `Bearer ${patRes.body.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(demoApp)
          .get('/api/admin/system-health')
          .set('Authorization', `Bearer ${docRes.body.accessToken}`)
      ).status,
    ).toBe(403);

    const sysRes = await request(demoApp)
      .get('/api/admin/system-health')
      .set('Authorization', `Bearer ${admRes.body.accessToken}`);
    expect(sysRes.status).toBe(200);
    expect(sysRes.body.system.database.connected).toBe(true);
    expect(sysRes.body.system.version.environment).toBe('demo');
    expect(typeof sysRes.body.system.jobs.totalQueued).toBe('number');
    expect(JSON.stringify(sysRes.body)).not.toMatch(/aarav|dyslipidemia|Omega-3/i);
  });
});
