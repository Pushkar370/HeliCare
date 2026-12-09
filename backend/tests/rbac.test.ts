import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../seeds/seed.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('RBAC, patient ownership enforcement, and audit log privacy', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;

  let patient1Token = '';
  let patient2Token = '';
  let doctor1Token = '';
  let doctor2Token = '';
  let adminToken = '';

  const patient1Id = '33333333-3333-4333-8333-333333333301';
  const patient2Id = '33333333-3333-4333-8333-333333333302';

  beforeAll(async () => {
    ctx = await startTestDb('helicare_rbac_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);
    app = createApp(ctx.pool, ctx.env);

    const login = async (email: string) => {
      const r = await request(app).post('/api/auth/login').send({
        email,
        password: 'DemoPass!2026',
      });
      return r.body.accessToken as string;
    };

    patient1Token = await login('aarav.patel@patient.example');
    patient2Token = await login('nisha.verma@patient.example');
    doctor1Token = await login('dr.ananya@clinic.example'); // no appointment with patient1 in seed
    doctor2Token = await login('dr.rohan@clinic.example'); // has completed appointment with patient1 in seed
    adminToken = await login('ops.admin@clinic.example');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('returns 403 when a user with the wrong role accesses a protected route', async () => {
    const pAdmin = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(pAdmin.status).toBe(403);
    expect(pAdmin.body.error.code).toBe('FORBIDDEN');

    const pDoc = await request(app)
      .get('/api/doctor/workspace-status')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(pDoc.status).toBe(403);

    const dAdmin = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(dAdmin.status).toBe(403);

    const dOk = await request(app)
      .get('/api/doctor/workspace-status')
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(dOk.status).toBe(200);
    expect(dOk.body.doctor.licenseNumber).toBe('SYN-MED-4082');

    const aOk = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aOk.status).toBe(200);
    expect(Array.isArray(aOk.body.logs)).toBe(true);
  });

  it('prevents a patient from reading another patient’s data and logs both allowed & denied access', async () => {
    const ownRes = await request(app)
      .get(`/api/patients/${patient1Id}/summary`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.patient.userId).toBe(patient1Id);

    const otherRes = await request(app)
      .get(`/api/patients/${patient2Id}/summary`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(otherRes.status).toBe(403);
    expect(otherRes.body.error.code).toBe('FORBIDDEN');

    const p2Own = await request(app)
      .get(`/api/patients/${patient2Id}/summary`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Own.status).toBe(200);

    const logs = await ctx.pool.query<{ action: string }>(
      `SELECT action FROM audit_logs
       WHERE action IN ('PATIENT_PROFILE_READ', 'PATIENT_PROFILE_DENIED')`,
    );
    const actions = logs.rows.map((r) => r.action);
    expect(actions).toContain('PATIENT_PROFILE_READ');
    expect(actions).toContain('PATIENT_PROFILE_DENIED');
  });

  it('prevents a doctor from reading a patient they have no appointment with, and allows access when an appointment exists', async () => {
    // doctor1 (Dr. Ananya) has NO appointment with patient1 in seed -> 403
    const denied = await request(app)
      .get(`/api/patients/${patient1Id}/summary`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    // doctor2 (Dr. Rohan) has a completed appointment with patient1 in seed -> 200
    const allowed = await request(app)
      .get(`/api/patients/${patient1Id}/summary`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.patient.userId).toBe(patient1Id);
  });

  it('audits reading audit_logs itself and ensures audit entries contain no personal health data', async () => {
    const res = await request(app)
      .get('/api/admin/audit-logs?limit=20')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const viewedLogs = await ctx.pool.query(
      "SELECT action, metadata FROM audit_logs WHERE action = 'AUDIT_LOG_VIEWED'",
    );
    expect(viewedLogs.rowCount).toBeGreaterThanOrEqual(1);

    const allLogs = await ctx.pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM audit_logs',
    );
    for (const row of allLogs.rows) {
      const serialized = JSON.stringify(row.metadata);
      expect(serialized).not.toMatch(/diagnosis|clinical_notes|vitals|allergies|password|token/i);
    }
  });
});
