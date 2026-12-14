import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../seeds/seed.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('API Contracts: Pagination Bounds, Validation & Consistent Error Envelope', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;
  let patientToken: string;
  let doctorToken: string;
  let adminToken: string;

  beforeAll(async () => {
    ctx = await startTestDb('helicare_api_contracts_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);
    app = createApp(ctx.pool, {
      ...ctx.env,
      LOGIN_RATE_LIMIT_MAX: 200,
      PUBLIC_RATE_LIMIT_MAX: 200,
    });

    const login = async (email: string) => {
      const r = await request(app).post('/api/auth/login').send({
        email,
        password: 'DemoPass!2026',
      });
      expect(r.status).toBe(200);
      return r.body.accessToken as string;
    };

    patientToken = await login('aarav.patel@patient.example');
    doctorToken = await login('dr.ananya@clinic.example');
    adminToken = await login('ops.admin@clinic.example');
  }, 60_000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('enforces pagination limits and returns valid pagination metadata across all list endpoints', async () => {
    const paginatedEndpoints: Array<{
      path: string;
      token: string | null;
      listKey: string;
      overLimit: number;
    }> = [
      { path: '/api/doctors', token: null, listKey: 'doctors', overLimit: 51 },
      { path: '/api/patient/appointments', token: patientToken, listKey: 'appointments', overLimit: 101 },
      { path: '/api/patient/prescriptions', token: patientToken, listKey: 'prescriptions', overLimit: 101 },
      { path: '/api/patient/records', token: patientToken, listKey: 'records', overLimit: 101 },
      { path: '/api/patient/reports', token: patientToken, listKey: 'reports', overLimit: 101 },
      { path: '/api/patient/data-requests', token: patientToken, listKey: 'requests', overLimit: 101 },
      { path: '/api/doctor/appointments', token: doctorToken, listKey: 'appointments', overLimit: 101 },
      { path: '/api/doctor/prescriptions', token: doctorToken, listKey: 'prescriptions', overLimit: 101 },
      { path: '/api/notifications', token: patientToken, listKey: 'notifications', overLimit: 101 },
      { path: '/api/admin/doctors', token: adminToken, listKey: 'doctors', overLimit: 101 },
      { path: '/api/admin/appointments', token: adminToken, listKey: 'appointments', overLimit: 101 },
      { path: '/api/admin/audit-logs', token: adminToken, listKey: 'logs', overLimit: 201 },
      { path: '/api/admin/data-requests', token: adminToken, listKey: 'requests', overLimit: 101 },
    ];

    for (const ep of paginatedEndpoints) {
      let okReq = request(app).get(`${ep.path}?page=1&limit=5`);
      if (ep.token) okReq = okReq.set('Authorization', `Bearer ${ep.token}`);
      const okRes = await okReq;
      expect(okRes.status, `${ep.path} valid pagination`).toBe(200);
      expect(Array.isArray(okRes.body[ep.listKey])).toBe(true);
      expect(okRes.body.pagination).toMatchObject({
        page: 1,
        limit: 5,
      });
      expect(typeof okRes.body.pagination.total).toBe('number');
      expect(typeof okRes.body.pagination.totalPages).toBe('number');

      let badLimitReq = request(app).get(`${ep.path}?limit=${ep.overLimit}`);
      if (ep.token) badLimitReq = badLimitReq.set('Authorization', `Bearer ${ep.token}`);
      const badLimitRes = await badLimitReq;
      expect(badLimitRes.status, `${ep.path} over max limit`).toBe(400);
      expect(badLimitRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(badLimitRes.body.error.requestId).toMatch(/^req_/);

      let badPageReq = request(app).get(`${ep.path}?page=0`);
      if (ep.token) badPageReq = badPageReq.set('Authorization', `Bearer ${ep.token}`);
      const badPageRes = await badPageReq;
      expect(badPageRes.status, `${ep.path} page < 1`).toBe(400);
      expect(badPageRes.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('returns the standard error envelope and validates payloads across every endpoint group', async () => {
    const invalidRequests = [
      // auth
      request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' }),
      // doctors / slots
      request(app).get('/api/doctors/not-a-uuid/slots'),
      // appointments
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patientToken}`)
        .send({ doctorId: 'bad-id', slotStart: 'invalid', slotEnd: 'invalid', mode: 'plane' }),
      // prescriptions
      request(app)
        .post('/api/doctor/prescriptions')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ appointmentId: 'bad', diagnosis: '', items: [] }),
      // records
      request(app)
        .post('/api/doctor/records')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ appointmentId: 'bad', recordType: 'unknown', title: '', clinicalNotes: '' }),
      // reports
      request(app)
        .get('/api/reports/not-a-uuid/download-url')
        .set('Authorization', `Bearer ${patientToken}`),
      // notifications
      request(app)
        .patch('/api/notifications/not-a-uuid/read')
        .set('Authorization', `Bearer ${patientToken}`),
      // admin
      request(app)
        .get('/api/admin/analytics?days=500')
        .set('Authorization', `Bearer ${adminToken}`),
      // mfa
      request(app)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ code: '1' }),
      // privacy
      request(app)
        .post('/api/patient/consents')
        .set('Authorization', `Bearer ${patientToken}`)
        .send({ consentType: 'invalid_consent' }),
      // unknown 404 route
      request(app).get('/api/nonexistent-endpoint'),
    ];

    for (const p of invalidRequests) {
      const res = await p;
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(res.body).toHaveProperty('error');
      expect(typeof res.body.error.code).toBe('string');
      expect(typeof res.body.error.message).toBe('string');
      expect(Array.isArray(res.body.error.details)).toBe(true);
      expect(typeof res.body.error.requestId).toBe('string');
    }
  });
});
