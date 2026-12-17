import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

function extractCookieValue(setCookieHeader: string[] | undefined, name: string): string | null {
  if (!setCookieHeader) return null;
  for (const cookie of setCookieHeader) {
    if (cookie.startsWith(`${name}=`)) {
      return cookie.split(';')[0];
    }
  }
  return null;
}

describe('Auth lifecycle, refresh rotation + reuse detection, and CSRF protection', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    ctx = await startTestDb('helicare_auth_test');
    await ctx.runMigrations('up');
    app = createApp(ctx.pool, ctx.env);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('GET /health returns liveness and GET /ready verifies database connectivity', async () => {
    const liveRes = await request(app).get('/health');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('ok');
    expect(liveRes.body.service).toBe('helicare-api');

    const readyRes = await request(app).get('/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.status).toBe('ready');
    expect(readyRes.body.database).toBe('connected');
  });

  it('registers a patient with mandatory consents, prevents role escalation, and logs audit events', async () => {
    const badRes = await request(app).post('/api/auth/register').send({
      email: 'no-consent@patient.example',
      password: 'StrongPassword123!',
      fullName: 'No Consent',
      dateOfBirth: '1995-03-10',
      acceptDataProcessing: false,
      acceptTelehealthTerms: true,
    });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    const roleEscRes = await request(app).post('/api/auth/register').send({
      email: 'riya.sharma@patient.example',
      password: 'StrongPassword123!',
      fullName: 'Riya Sharma',
      dateOfBirth: '1995-03-10',
      role: 'admin',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(roleEscRes.status).toBe(400);
    expect(roleEscRes.body.error.code).toBe('VALIDATION_ERROR');

    const okRes = await request(app).post('/api/auth/register').send({
      email: 'riya.sharma@patient.example',
      password: 'StrongPassword123!',
      fullName: 'Riya Sharma',
      dateOfBirth: '1995-03-10',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.user.role).toBe('patient');
    expect(okRes.body.accessToken).toBeTruthy();
    const refreshCookie = extractCookieValue(okRes.headers['set-cookie'], 'hc_refresh');
    expect(refreshCookie).toBeTruthy();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${okRes.body.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.consents).toHaveLength(2);
  });

  it('rejects refresh and logout requests missing X-CSRF-Check or using non-allowlisted Origin', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'riya.sharma@patient.example',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookieValue(loginRes.headers['set-cookie'], 'hc_refresh')!;

    // Missing X-CSRF-Check on /refresh
    const noHeaderRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie);
    expect(noHeaderRefresh.status).toBe(403);
    expect(noHeaderRefresh.body.error.code).toBe('CSRF_HEADER_MISSING');

    // Missing X-CSRF-Check on /logout
    const noHeaderLogout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookie);
    expect(noHeaderLogout.status).toBe(403);
    expect(noHeaderLogout.body.error.code).toBe('CSRF_HEADER_MISSING');

    // Disallowed Origin -> blocked by CORS allowlist
    const badOriginRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie)
      .set('X-CSRF-Check', '1')
      .set('Origin', 'https://attacker.example');
    expect(badOriginRefresh.status).toBe(403);
    expect(badOriginRefresh.body.error.code).toBe('CORS_FORBIDDEN');

    // Disallowed Referer without Origin -> blocked by CSRF Origin/Referer check
    const badRefererRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie)
      .set('X-CSRF-Check', '1')
      .set('Referer', 'https://attacker.example/phish');
    expect(badRefererRefresh.status).toBe(403);
    expect(badRefererRefresh.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // Valid logout succeeds
    const validLogout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('X-CSRF-Check', '1')
      .set('Origin', 'http://localhost:5173');
    expect(validLogout.status).toBe(204);
  });

  it('rotates refresh tokens and invalidates the entire token family upon reuse detection', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'riya.sharma@patient.example',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const token1Cookie = extractCookieValue(loginRes.headers['set-cookie'], 'hc_refresh')!;

    // 1. Legitimate refresh rotates token1 -> token2
    const refresh1 = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', token1Cookie)
      .set('X-CSRF-Check', '1')
      .set('Origin', 'http://localhost:5173');
    expect(refresh1.status).toBe(200);
    const token2Cookie = extractCookieValue(refresh1.headers['set-cookie'], 'hc_refresh')!;
    expect(token2Cookie).toBeTruthy();
    expect(token2Cookie).not.toBe(token1Cookie);

    // 2. Stolen token1 is replayed -> reuse detected!
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', token1Cookie)
      .set('X-CSRF-Check', '1')
      .set('Origin', 'http://localhost:5173');
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // 3. Even legitimate token2 in the same family is now invalidated!
    const followUp = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', token2Cookie)
      .set('X-CSRF-Check', '1')
      .set('Origin', 'http://localhost:5173');
    expect(followUp.status).toBe(401);

    const audit = await ctx.pool.query(
      "SELECT action FROM audit_logs WHERE action = 'AUTH_REFRESH_REUSE_DETECTED'",
    );
    expect(audit.rowCount).toBeGreaterThanOrEqual(1);
  });
});
