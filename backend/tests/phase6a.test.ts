import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { MalwareScanner } from '../src/lib/storage.js';
import { FakeVideoProvider } from '../src/lib/video.js';
import { hashPassword } from '../src/lib/password.js';
import { cleanupExpiredRefreshTokens } from '../src/services/auth.service.js';
import { createVideoService } from '../src/services/video.service.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

function extractCookie(setCookieHeader: string[] | undefined, name: string): string {
  for (const cookie of setCookieHeader ?? []) {
    if (cookie.startsWith(`${name}=`)) {
      return cookie.split(';')[0];
    }
  }
  throw new Error(`Missing cookie ${name}`);
}

function extractMountPrefix(regexp: RegExp): string {
  const src = regexp.source;
  const cleaned = src
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/');
  return cleaned === '/' ? '' : cleaned.replace(/\/$/, '');
}

function collectRegisteredParamRoutes(expressApp: ReturnType<typeof createApp>): string[] {
  const discovered = new Set<string>();
  const stack = (expressApp as unknown as { _router?: { stack?: unknown[] } })._router?.stack ?? [];
  for (const rawLayer of stack) {
    const layer = rawLayer as {
      name?: string;
      regexp?: RegExp;
      route?: { path?: string; methods?: Record<string, boolean> };
      handle?: { stack?: unknown[] };
    };
    if (layer.route?.path && layer.route.methods) {
      if (/:\w+/.test(layer.route.path)) {
        for (const [m, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) discovered.add(`${m.toUpperCase()} ${layer.route.path}`);
        }
      }
      continue;
    }
    if (layer.name === 'router' && layer.handle?.stack && layer.regexp) {
      const prefix = extractMountPrefix(layer.regexp);
      for (const subRaw of layer.handle.stack) {
        const sub = subRaw as {
          route?: { path?: string; methods?: Record<string, boolean> };
        };
        if (sub.route?.path && sub.route.methods) {
          const fullPath = `${prefix}${sub.route.path}`;
          if (/:\w+/.test(fullPath)) {
            for (const [m, enabled] of Object.entries(sub.route.methods)) {
              if (enabled) discovered.add(`${m.toUpperCase()} ${fullPath}`);
            }
          }
        }
      }
    }
  }
  return Array.from(discovered).sort();
}

describe('Phase 6A Security Hardening & Phase 5 Presence Fixes', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;

  let adminId: string;
  let adminToken: string;
  let patient1Id: string;
  let patient1Token: string;
  let patient2Id: string;
  let patient2Token: string;
  let doctor1Id: string;
  let doctor1Token: string;
  let doctor2Id: string;
  let doctor2Token: string;

  let doctor1TimeOffId: string;
  let sharedAptId: string;
  let cancelAptId: string;
  let rescheduleAptId: string;
  let draftRxId: string;
  let issuedRxId: string;
  let recordId: string;
  let reportId: string;
  let notificationId: string;
  let patient1SessionId: string;
  let dataRequestId: string;
  let exportReqId: string;
  let cancelSlotStartIso: string;
  let cancelSlotEndIso: string;
  let reschedNewStartIso: string;
  let reschedNewEndIso: string;

  const uploadDir = path.resolve(process.cwd(), '.uploads-test-phase6a');

  beforeAll(async () => {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    ctx = await startTestDb('helicare_phase6a_test');
    await ctx.runMigrations('up');

    const testEnv = {
      ...ctx.env,
      UPLOAD_DIR: uploadDir,
      LOGIN_RATE_LIMIT_MAX: 200,
      UPLOAD_RATE_LIMIT_MAX: 50,
      VIDEO_JOIN_RATE_LIMIT_MAX: 50,
      LOGIN_LOCKOUT_THRESHOLD: 5,
      LOGIN_LOCKOUT_SECONDS: 300,
    };
    app = createApp(ctx.pool, testEnv);

    // 1. Seed Admin
    const adminHash = await hashPassword('AdminStrong!2026');
    const adminRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, full_name, is_active, email_verified_at)
       VALUES ('sec.admin@helicare.example', $1, 'admin', 'Security Admin', true, now())
       RETURNING id`,
      [adminHash],
    );
    adminId = adminRes.rows[0].id;
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'sec.admin@helicare.example',
      password: 'AdminStrong!2026',
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.accessToken as string;

    // 2. Seed two Patients (verified)
    for (const [idx, email, name] of [
      [1, 'sec.p1@patient.example', 'Patient One'],
      [2, 'sec.p2@patient.example', 'Patient Two'],
    ] as const) {
      const reg = await request(app).post('/api/auth/register').send({
        email,
        password: 'PatientStrong!2026',
        fullName: name,
        dateOfBirth: '1993-04-12',
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
      });
      expect(reg.status).toBe(201);
      await ctx.pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [
        reg.body.user.id,
      ]);
      const login = await request(app).post('/api/auth/login').send({
        email,
        password: 'PatientStrong!2026',
      });
      expect(login.status).toBe(200);
      if (idx === 1) {
        patient1Id = reg.body.user.id as string;
        patient1Token = login.body.accessToken as string;
      } else {
        patient2Id = reg.body.user.id as string;
        patient2Token = login.body.accessToken as string;
      }
    }

    const sessList = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(sessList.status).toBe(200);
    patient1SessionId = sessList.body.sessions[0].id as string;

    // 3. Seed two Doctors (verified + active)
    const docHash = await hashPassword('DoctorStrong!2026');
    for (const [idx, email, name, lic] of [
      [1, 'sec.d1@clinic.example', 'Dr. Sec One', 'SEC-LIC-101'],
      [2, 'sec.d2@clinic.example', 'Dr. Sec Two', 'SEC-LIC-102'],
    ] as const) {
      const uRes = await ctx.pool.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role, full_name, is_active, email_verified_at)
         VALUES ($1, $2, 'doctor', $3, true, now())
         RETURNING id`,
        [email, docHash, name],
      );
      const docId = uRes.rows[0].id;
      await ctx.pool.query(
        `INSERT INTO doctor_profiles (user_id, specialty, qualifications, license_number, experience_years, consultation_fee_inr, languages, bio, is_verified)
         VALUES ($1, 'General Medicine', 'MBBS, MD', $2, 8, 700, ARRAY['English'], 'Board certified physician', true)`,
        [docId, lic],
      );
      const login = await request(app).post('/api/auth/login').send({
        email,
        password: 'DoctorStrong!2026',
      });
      expect(login.status).toBe(200);
      if (idx === 1) {
        doctor1Id = docId;
        doctor1Token = login.body.accessToken as string;
      } else {
        doctor2Id = docId;
        doctor2Token = login.body.accessToken as string;
      }
    }

    // 4. Create Doctor1 time-off entry (future far out)
    const toRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO doctor_time_off (doctor_id, start_at, end_at, reason)
       VALUES ($1, now() + interval '20 days', now() + interval '20 days 2 hours', 'Conference')
       RETURNING id`,
      [doctor1Id],
    );
    doctor1TimeOffId = toRes.rows[0].id;

    // 5. Create live window appointment for Patient1 + Doctor1 (confirmed, joinable right now)
    const nowMs = Date.now();
    const liveStart = new Date(nowMs - 2 * 60_000).toISOString();
    const liveEnd = new Date(nowMs + 28 * 60_000).toISOString();
    const sharedRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'confirmed', 'Security matrix consultation')
       RETURNING id`,
      [patient1Id, doctor1Id, liveStart, liveEnd],
    );
    sharedAptId = sharedRes.rows[0].id;

    // Future appointments for cancel & reschedule matrix checks (> 4h out)
    cancelSlotStartIso = new Date(nowMs + 6 * 3600_000).toISOString();
    cancelSlotEndIso = new Date(nowMs + 6 * 3600_000 + 1800_000).toISOString();
    const cancelRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'booked', 'Matrix cancel apt')
       RETURNING id`,
      [patient1Id, doctor1Id, cancelSlotStartIso, cancelSlotEndIso],
    );
    cancelAptId = cancelRes.rows[0].id;

    const rStart = new Date(nowMs + 8 * 3600_000).toISOString();
    const rEnd = new Date(nowMs + 8 * 3600_000 + 1800_000).toISOString();
    // Give Doctor1 all-day availability every day and pick a grid-aligned slot via GET /slots for reschedule
    for (let d = 0; d <= 6; d += 1) {
      await ctx.pool.query(
        `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
         VALUES ($1, $2, '00:00', '24:00', 30, true)`,
        [doctor1Id, d],
      );
    }
    const rRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'booked', 'Matrix reschedule apt')
       RETURNING id`,
      [patient1Id, doctor1Id, rStart, rEnd],
    );
    rescheduleAptId = rRes.rows[0].id;

    const tomorrowUtc = new Date(nowMs + 48 * 3600_000).toISOString().slice(0, 10);
    const slotRes = await request(app).get(`/api/doctors/${doctor1Id}/slots?date=${tomorrowUtc}&days=1`);
    expect(slotRes.status).toBe(200);
    const openSlot = (slotRes.body.days?.[0]?.slots ?? [])[0] as
      | { slotStart: string; slotEnd: string }
      | undefined;
    expect(openSlot).toBeDefined();
    reschedNewStartIso = openSlot!.slotStart;
    reschedNewEndIso = openSlot!.slotEnd;

    // 6. Seed Draft Prescription, Issued Prescription, Medical Record, Report & Notification for Patient1
    const draftRx = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: sharedAptId,
        diagnosis: 'Mild seasonal rhinitis',
        items: [
          {
            medicationName: 'Cetirizine 10mg',
            dosage: '1 tablet',
            frequency: 'Once nightly',
            duration: '5 days',
          },
        ],
      });
    expect(draftRx.status).toBe(201);
    draftRxId = draftRx.body.prescription.id as string;

    const issuedAptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'confirmed', 'Issued prescription check')
       RETURNING id`,
      [
        patient1Id,
        doctor1Id,
        new Date(nowMs + 2 * 3600_000).toISOString(),
        new Date(nowMs + 2 * 3600_000 + 1800_000).toISOString(),
      ],
    );
    const issuedAptId = issuedAptRes.rows[0].id;

    const issuedDraft = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: issuedAptId,
        diagnosis: 'Acute pharyngitis',
        items: [
          {
            medicationName: 'Warm saline gargles',
            dosage: '5 ml',
            frequency: 'Twice daily',
            duration: '3 days',
          },
        ],
      });
    expect(issuedDraft.status).toBe(201);
    issuedRxId = issuedDraft.body.prescription.id as string;
    const issueRes = await request(app)
      .post(`/api/doctor/prescriptions/${issuedRxId}/issue`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(issueRes.status).toBe(200);

    const recRes = await request(app)
      .post('/api/doctor/records')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: sharedAptId,
        recordType: 'consultation_note',
        title: 'Matrix clinic note',
        diagnosis: 'Mild seasonal rhinitis',
        clinicalNotes: 'Hydration and rest advised.',
      });
    expect(recRes.status).toBe(201);
    recordId = recRes.body.record.id as string;

    const repRes = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .field('appointmentId', sharedAptId)
      .attach('file', Buffer.from('%PDF-1.4\n%Safe matrix report'), {
        filename: '../../evil..\\matrix-report.pdf',
        contentType: 'application/pdf',
      });
    expect(repRes.status).toBe(201);
    reportId = repRes.body.report.id as string;

    const notifRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO notifications (user_id, type, title, body)
       VALUES ($1, 'system', 'Matrix notification', 'Notification body without PHI')
       RETURNING id`,
      [patient1Id],
    );
    notificationId = notifRes.rows[0].id;

    // Grant video consultation consent for matrix video routes & presence test
    await request(app)
      .post('/api/patient/consents')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ consentType: 'video_consultation' });

    const expReq = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        requestType: 'export',
        details: 'Matrix download check',
        currentPassword: 'PatientStrong!2026',
      });
    expect(expReq.status).toBe(201);
    exportReqId = expReq.body.request.id as string;

    const corrReq = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ requestType: 'correction', details: 'Fix phone typo' });
    expect(corrReq.status).toBe(201);
    dataRequestId = corrReq.body.request.id as string;
  });

  afterAll(async () => {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    await ctx.cleanup();
  });

  it('enforces the automated route-by-role-by-ownership matrix across every :id/:patientId/:doctorId endpoint', async () => {
    type CallerName = 'anon' | 'patient1' | 'patient2' | 'doctor1' | 'doctor2' | 'admin';
    const tokens: Record<CallerName, string | null> = {
      anon: null,
      patient1: patient1Token,
      patient2: patient2Token,
      doctor1: doctor1Token,
      doctor2: doctor2Token,
      admin: adminToken,
    };

    interface MatrixRow {
      name: string;
      method: 'get' | 'post' | 'patch' | 'delete';
      path: string;
      body?: Record<string, unknown>;
      expected: Record<CallerName, number | number[]>;
    }

    const matrix: MatrixRow[] = [
      {
        name: 'GET /api/doctors/:doctorId (public verified active)',
        method: 'get',
        path: `/api/doctors/${doctor1Id}`,
        expected: { anon: 200, patient1: 200, patient2: 200, doctor1: 200, doctor2: 200, admin: 200 },
      },
      {
        name: 'GET /api/doctors/:doctorId/slots (public)',
        method: 'get',
        path: `/api/doctors/${doctor1Id}/slots`,
        expected: { anon: 200, patient1: 200, patient2: 200, doctor1: 200, doctor2: 200, admin: 200 },
      },
      {
        name: 'GET /api/appointments/:id',
        method: 'get',
        path: `/api/appointments/${sharedAptId}`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 200 },
      },
      {
        name: 'GET /api/prescriptions/:id (issued)',
        method: 'get',
        path: `/api/prescriptions/${issuedRxId}`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'PATCH /api/doctor/prescriptions/:id (draft)',
        method: 'patch',
        path: `/api/doctor/prescriptions/${draftRxId}`,
        body: { diagnosis: 'Updated allergic rhinitis' },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'POST /api/doctor/prescriptions/:id/issue',
        method: 'post',
        path: `/api/doctor/prescriptions/${draftRxId}/issue`,
        expected: { anon: 401, patient1: 403, patient2: 403, doctor2: 403, admin: 403, doctor1: 200 },
      },
      {
        name: 'POST /api/doctor/prescriptions/:id/correct (issued)',
        method: 'post',
        path: `/api/doctor/prescriptions/${issuedRxId}/correct`,
        body: {
          diagnosis: 'Corrected pharyngitis',
          items: [
            {
              medicationName: 'Lozenges',
              dosage: '1 lozenge',
              frequency: 'Every 6 hours',
              duration: '3 days',
            },
          ],
        },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor2: 403, admin: 403, doctor1: 201 },
      },
      {
        name: 'GET /api/doctor/patients/:patientId/records',
        method: 'get',
        path: `/api/doctor/patients/${patient1Id}/records`,
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/records/:id',
        method: 'get',
        path: `/api/records/${recordId}`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/doctor/patients/:patientId/reports',
        method: 'get',
        path: `/api/doctor/patients/${patient1Id}/reports`,
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/reports/:id/download-url',
        method: 'get',
        path: `/api/reports/${reportId}/download-url`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/reports/:id/file (unsigned rejected)',
        method: 'get',
        path: `/api/reports/${reportId}/file`,
        expected: { anon: 401, patient1: 401, patient2: 401, doctor1: 401, doctor2: 401, admin: 401 },
      },
      {
        name: 'GET /api/patients/:patientId/summary',
        method: 'get',
        path: `/api/patients/${patient1Id}/summary`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 200 },
      },
      {
        name: 'PATCH /api/doctor/appointments/:id/status',
        method: 'patch',
        path: `/api/doctor/appointments/${sharedAptId}/status`,
        body: { status: 'in_progress' },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor2: 403, admin: 403, doctor1: 200 },
      },
      {
        name: 'POST /api/appointments/:id/video/join',
        method: 'post',
        path: `/api/appointments/${sharedAptId}/video/join`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'POST /api/appointments/:id/video/heartbeat',
        method: 'post',
        path: `/api/appointments/${sharedAptId}/video/heartbeat`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/appointments/:id/video/status',
        method: 'get',
        path: `/api/appointments/${sharedAptId}/video/status`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'POST /api/appointments/:id/video/leave',
        method: 'post',
        path: `/api/appointments/${sharedAptId}/video/leave`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 200, doctor2: 403, admin: 403 },
      },
      {
        name: 'PATCH /api/appointments/:id/reschedule',
        method: 'patch',
        path: `/api/appointments/${rescheduleAptId}/reschedule`,
        body: { slotStart: reschedNewStartIso, slotEnd: reschedNewEndIso },
        expected: { anon: 401, patient2: 403, doctor1: 403, doctor2: 403, admin: 403, patient1: 200 },
      },
      {
        name: 'PATCH /api/appointments/:id/cancel',
        method: 'patch',
        path: `/api/appointments/${cancelAptId}/cancel`,
        body: { cancellationReason: 'Matrix check' },
        expected: { anon: 401, patient2: 403, doctor1: 403, doctor2: 403, admin: 403, patient1: 200 },
      },
      {
        name: 'PATCH /api/notifications/:id/read',
        method: 'patch',
        path: `/api/notifications/${notificationId}/read`,
        expected: { anon: 401, patient2: 403, doctor1: 403, doctor2: 403, admin: 403, patient1: 200 },
      },
      {
        name: 'DELETE /api/doctor/time-off/:id',
        method: 'delete',
        path: `/api/doctor/time-off/${doctor1TimeOffId}`,
        expected: { anon: 401, patient1: 403, patient2: 403, doctor2: [403, 404], admin: 403, doctor1: 204 },
      },
      {
        name: 'PATCH /api/admin/doctors/:doctorId/verify',
        method: 'patch',
        path: `/api/admin/doctors/${doctor2Id}/verify`,
        body: { isVerified: true },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 403, doctor2: 403, admin: 200 },
      },
      {
        name: 'PATCH /api/admin/doctors/:doctorId/status',
        method: 'patch',
        path: `/api/admin/doctors/${doctor2Id}/status`,
        body: { isActive: true, currentPassword: 'AdminStrong!2026' },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 403, doctor2: 403, admin: 200 },
      },
      {
        name: 'DELETE /api/auth/sessions/:id',
        method: 'delete',
        path: `/api/auth/sessions/${patient1SessionId}`,
        expected: { anon: 401, patient2: 403, doctor1: 403, doctor2: 403, admin: 403, patient1: 200 },
      },
      {
        name: 'POST /api/admin/doctors/:doctorId/mfa-reset',
        method: 'post',
        path: `/api/admin/doctors/${doctor2Id}/mfa-reset`,
        body: { currentPassword: 'AdminStrong!2026' },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 403, doctor2: 403, admin: 200 },
      },
      {
        name: 'GET /api/patient/data-requests/:id/download-url',
        method: 'get',
        path: `/api/patient/data-requests/${exportReqId}/download-url`,
        expected: { anon: 401, patient1: 200, patient2: 403, doctor1: 403, doctor2: 403, admin: 403 },
      },
      {
        name: 'GET /api/patient/data-requests/:id/file',
        method: 'get',
        path: `/api/patient/data-requests/${exportReqId}/file`,
        expected: { anon: 401, patient1: 401, patient2: 401, doctor1: 401, doctor2: 401, admin: 401 },
      },
      {
        name: 'PATCH /api/admin/data-requests/:id',
        method: 'patch',
        path: `/api/admin/data-requests/${dataRequestId}`,
        body: { status: 'completed', adminNotes: 'Matrix reviewed' },
        expected: { anon: 401, patient1: 403, patient2: 403, doctor1: 403, doctor2: 403, admin: 200 },
      },
      {
        name: 'POST /api/patient/consents/:consentType/withdraw',
        method: 'post',
        path: '/api/patient/consents/video_consultation/withdraw',
        expected: { anon: 401, patient2: 200, doctor1: 403, doctor2: 403, admin: 403, patient1: 200 },
      },
    ];

    for (const row of matrix) {
      // Execute callers in listed order of row.expected so state-mutating owner checks run last
      for (const caller of Object.keys(row.expected) as CallerName[]) {
        let req = request(app)[row.method](row.path);
        const token = tokens[caller];
        if (token) {
          req = req.set('Authorization', `Bearer ${token}`);
        }
        if (row.body) {
          req = req.send(row.body);
        }
        const res = await req;
        const exp = row.expected[caller];
        const allowed = Array.isArray(exp) ? exp : [exp];
        expect(
          allowed,
          `${row.name} as ${caller} returned ${res.status} (${JSON.stringify(res.body)})`,
        ).toContain(res.status);
      }
    }

    // Fail if any Express-registered parameterized route was omitted from the authorization matrix
    const testedSignatureSet = new Set(
      matrix.map((row) => `${row.method.toUpperCase()} ${row.name.split(' ')[1]}`),
    );
    const registeredParamRoutes = collectRegisteredParamRoutes(app);
    const missingFromMatrix = registeredParamRoutes.filter((r) => !testedSignatureSet.has(r));
    expect(missingFromMatrix).toEqual([]);
  });

  it('rejects unknown fields across body and query validation schemas (no mass assignment)', async () => {
    const cases = [
      request(app).post('/api/auth/register').send({
        email: 'strict.reg@patient.example',
        password: 'StrongPassword123!',
        fullName: 'Strict Tester',
        dateOfBirth: '1992-05-01',
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
        isAdmin: true,
      }),
      request(app).post('/api/auth/login').send({
        email: 'sec.p1@patient.example',
        password: 'PatientStrong!2026',
        unexpectedFlag: 1,
      }),
      request(app)
        .patch('/api/patient/profile')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({ fullName: 'Patient One', userId: patient2Id }),
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({
          doctorId: doctor1Id,
          slotStart: cancelSlotStartIso,
          slotEnd: cancelSlotEndIso,
          mode: 'video',
          status: 'completed',
        }),
      request(app)
        .patch(`/api/admin/doctors/${doctor2Id}/verify`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isVerified: true, extraField: 'inject' }),
      request(app)
        .get('/api/doctors?limit=10&unknownQuery=1'),
      request(app)
        .get('/api/doctors?limit=999'),
    ];

    for (const reqPromise of cases) {
      const res = await reqPromise;
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('sets strict security headers, HSTS, CSP allowing Daily calls, Permissions-Policy, and X-Request-Id', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(/^req_/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');

    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://*.daily.co');
    expect(csp).toContain('wss://*.daily.co');

    // Verify CSP script-src strictly forbids unsafe-inline and unsafe-eval in both API and Vercel config
    const scriptDirective = csp
      .split(';')
      .map((s: string) => s.trim())
      .find((s: string) => s.startsWith('script-src '));
    expect(scriptDirective).toBe("script-src 'self'");
    expect(scriptDirective).not.toContain('unsafe-inline');
    expect(scriptDirective).not.toContain('unsafe-eval');

    const vercelPath = path.resolve(process.cwd(), '..', 'frontend', 'vercel.json');
    const vercelConfig = JSON.parse(fs.readFileSync(vercelPath, 'utf8')) as {
      headers: Array<{ headers: Array<{ key: string; value: string }> }>;
    };
    const vercelCsp = vercelConfig.headers[0].headers.find(
      (h) => h.key.toLowerCase() === 'content-security-policy',
    )?.value;
    const vercelScriptSrc = vercelCsp
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('script-src '));
    expect(vercelScriptSrc).toBe(
      "script-src 'self' https://*.daily.co https://*.dailywebrtc.com https://*.dailywebrtc.net",
    );
    expect(vercelScriptSrc).not.toContain('unsafe-inline');
    expect(vercelScriptSrc).not.toContain('unsafe-eval');
    expect(vercelCsp).toContain("worker-src 'self' blob:");
    expect(vercelCsp).toContain('https://*.pluot.blue');
    expect(vercelCsp).toContain('wss://*.pluot.blue');
    expect(vercelCsp).toContain('https://*.dailywebrtc.com');
    expect(vercelCsp).toContain('https://*.dailywebrtc.net');
    expect(vercelCsp).toContain('https://*.livekit.cloud');
    expect(vercelCsp).toContain('wss://*.livekit.cloud');
    expect(vercelCsp).toContain('wss://*.turn.livekit.cloud');

    const permissionsPolicy = res.headers['permissions-policy'];
    expect(permissionsPolicy).toContain('camera=(self "https://*.daily.co")');
    expect(permissionsPolicy).toContain('microphone=(self "https://*.daily.co")');
  });

  it('enforces progressive login lockout without account-existence oracle and applies per-route rate limits', async () => {
    // 1. Create isolated user for lockout test
    await request(app).post('/api/auth/register').send({
      email: 'lockout.user@patient.example',
      password: 'LockoutPass!2026',
      fullName: 'Lockout User',
      dateOfBirth: '1991-01-02',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });

    const missingEmailRes = await request(app).post('/api/auth/login').send({
      email: 'nobody.here@patient.example',
      password: 'WrongPassword!2026',
    });
    expect(missingEmailRes.status).toBe(401);

    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app).post('/api/auth/login').send({
        email: 'lockout.user@patient.example',
        password: 'WrongPassword!2026',
      });
      expect(bad.status).toBe(401);
      expect(bad.body.error.message).toBe(missingEmailRes.body.error.message);
    }

    // 6th attempt with the CORRECT password is still rejected generically during lockout
    const lockedAttempt = await request(app).post('/api/auth/login').send({
      email: 'lockout.user@patient.example',
      password: 'LockoutPass!2026',
    });
    expect(lockedAttempt.status).toBe(401);
    expect(lockedAttempt.body.error.message).toBe(missingEmailRes.body.error.message);

    // 2. Rate limiting across auth, video join, uploads, and public endpoints using tight env limits
    const tightApp = createApp(ctx.pool, {
      ...ctx.env,
      UPLOAD_DIR: uploadDir,
      LOGIN_RATE_LIMIT_MAX: 2,
      PUBLIC_RATE_LIMIT_MAX: 2,
      VIDEO_JOIN_RATE_LIMIT_MAX: 2,
      UPLOAD_RATE_LIMIT_MAX: 2,
    });

    for (let i = 0; i < 2; i += 1) {
      const pubOk = await request(tightApp).get('/api/doctors');
      expect(pubOk.status).toBe(200);
    }
    const pubLimited = await request(tightApp).get('/api/doctors');
    expect(pubLimited.status).toBe(429);
    expect(pubLimited.body.error.code).toBe('RATE_LIMITED');

    for (let i = 0; i < 2; i += 1) {
      await request(tightApp).post('/api/auth/forgot-password').send({
        email: 'nobody@patient.example',
      });
    }
    const authLimited = await request(tightApp).post('/api/auth/forgot-password').send({
      email: 'another.email@patient.example',
    });
    expect(authLimited.status).toBe(429);

    for (let i = 0; i < 2; i += 1) {
      await request(tightApp)
        .post(`/api/appointments/${sharedAptId}/video/join`)
        .set('Authorization', `Bearer ${patient1Token}`);
    }
    const videoLimited = await request(tightApp)
      .post(`/api/appointments/${sharedAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(videoLimited.status).toBe(429);

    for (let i = 0; i < 2; i += 1) {
      await request(tightApp)
        .post('/api/reports/upload')
        .set('Authorization', `Bearer ${patient2Token}`)
        .attach('file', Buffer.from('%PDF-1.4\n%RateLimitTest'), {
          filename: `rl-${i}.pdf`,
          contentType: 'application/pdf',
        });
    }
    const uploadLimited = await request(tightApp)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient2Token}`)
      .attach('file', Buffer.from('%PDF-1.4\n%RateLimitTest'), {
        filename: 'rl-3.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadLimited.status).toBe(429);
  });

  it('enforces password policy, session list/revoke, password change revoking other sessions, logout-all, token cleanup, and admin re-auth', async () => {
    // 1. Weak / common / email-derived password rejection
    for (const badPwd of ['short1!', 'Password1234', 'weak.pwd.test@patient.example123']) {
      const r = await request(app).post('/api/auth/register').send({
        email: 'weak.pwd.test@patient.example',
        password: badPwd,
        fullName: 'Weak Test',
        dateOfBirth: '1994-07-07',
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
      });
      expect(r.status).toBe(400);
    }

    // Register valid user and create two independent login sessions
    const okReg = await request(app).post('/api/auth/register').send({
      email: 'session.user@patient.example',
      password: 'SessionUserPass!2026',
      fullName: 'Session User',
      dateOfBirth: '1994-07-07',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(okReg.status).toBe(201);

    const loginA = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', 'SessionAgent-A')
      .send({ email: 'session.user@patient.example', password: 'SessionUserPass!2026' });
    const cookieA = extractCookie(loginA.headers['set-cookie'], 'hc_refresh');
    const tokenA = loginA.body.accessToken as string;

    const loginB = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', 'SessionAgent-B')
      .send({ email: 'session.user@patient.example', password: 'SessionUserPass!2026' });
    const cookieB = extractCookie(loginB.headers['set-cookie'], 'hc_refresh');
    const tokenB = loginB.body.accessToken as string;

    // Session list marks cookieB's session as isCurrent
    const sessRes = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('Cookie', cookieB);
    expect(sessRes.status).toBe(200);
    expect(sessRes.body.sessions.length).toBeGreaterThanOrEqual(2);
    expect(sessRes.body.sessions.some((s: { isCurrent: boolean }) => s.isCurrent)).toBe(true);

    // Change password using session B -> revokes session A (and reg session), keeps session B alive
    const chRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('Cookie', cookieB)
      .send({
        currentPassword: 'SessionUserPass!2026',
        newPassword: 'UpdatedSessionPass!2026',
      });
    expect(chRes.status).toBe(200);
    expect(chRes.body.changed).toBe(true);
    expect(chRes.body.revokedOtherSessions).toBeGreaterThanOrEqual(1);

    const refreshAFails = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookieA)
      .set('X-CSRF-Check', '1');
    expect(refreshAFails.status).toBe(401);

    const refreshBWorks = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookieB)
      .set('X-CSRF-Check', '1');
    expect(refreshBWorks.status).toBe(200);
    const rotatedCookieB = extractCookie(refreshBWorks.headers['set-cookie'], 'hc_refresh');
    const freshTokenB = refreshBWorks.body.accessToken as string;

    // Log out everywhere revokes remaining session B
    const logoutAllRes = await request(app)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${freshTokenB}`);
    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body.revokedCount).toBeGreaterThanOrEqual(1);

    const afterLogoutAll = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', rotatedCookieB)
      .set('X-CSRF-Check', '1');
    expect(afterLogoutAll.status).toBe(401);

    // Token cleanup purges tokens expired beyond the 1-day forensic retention window
    const userId = okReg.body.user.id as string;
    const expHash = crypto.createHash('sha256').update('expired-token-sample').digest('hex');
    const activeHash = crypto.createHash('sha256').update('active-token-sample').digest('hex');
    await ctx.pool.query(
      `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() - interval '2 days'),
              ($1, $4, $5, now() + interval '2 days')`,
      [userId, crypto.randomUUID(), expHash, crypto.randomUUID(), activeHash],
    );
    const purged = await cleanupExpiredRefreshTokens(ctx.pool);
    expect(purged).toBeGreaterThanOrEqual(1);
    const remExpired = await ctx.pool.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [expHash]);
    expect(remExpired.rowCount).toBe(0);
    const remActive = await ctx.pool.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [activeHash]);
    expect(remActive.rowCount).toBe(1);

    // Re-auth required for admin deactivation
    const noReauth = await request(app)
      .patch(`/api/admin/doctors/${doctor2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(noReauth.status).toBe(403);
    expect(noReauth.body.error.code).toBe('REAUTH_REQUIRED');

    const badReauth = await request(app)
      .patch(`/api/admin/doctors/${doctor2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, currentPassword: 'WrongAdminPassword!1' });
    expect(badReauth.status).toBe(403);
    expect(badReauth.body.error.code).toBe('REAUTH_REQUIRED');

    const okDeact = await request(app)
      .patch(`/api/admin/doctors/${doctor2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, currentPassword: 'AdminStrong!2026' });
    expect(okDeact.status).toBe(200);
    expect(okDeact.body.isActive).toBe(false);
    // Re-activate doctor2 cleanly
    await request(app)
      .patch(`/api/admin/doctors/${doctor2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });

    expect(tokenA).toBeTruthy();
  });

  it('hardens uploads (malware scanner hook, strict download headers, sanitized filenames, ownership checks)', async () => {
    // 1. Download existing uploaded report via signed URL -> verify headers & sanitized attachment filename
    const urlRes = await request(app)
      .get(`/api/reports/${reportId}/download-url`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(urlRes.status).toBe(200);
    const fileRes = await request(app).get(urlRes.body.downloadUrl as string);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['x-content-type-options']).toBe('nosniff');
    expect(fileRes.headers['cache-control']).toBe('private, no-store');
    expect(fileRes.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(fileRes.headers['content-disposition']).not.toContain('..');

    // 2. Malware scanner hook rejects infected payloads before persistence
    const rejectingScanner: MalwareScanner = {
      name: 'test-clamav-mock',
      isProductionReady: false,
      async scan(buffer) {
        if (buffer.toString('utf8').includes('EICAR-TEST')) {
          return { clean: false, reason: 'Signature matched EICAR test virus' };
        }
        return { clean: true };
      },
    };
    const scanApp = createApp(
      ctx.pool,
      { ...ctx.env, UPLOAD_DIR: uploadDir, LOGIN_RATE_LIMIT_MAX: 50 },
      { malwareScanner: rejectingScanner },
    );

    const malRes = await request(scanApp)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .attach('file', Buffer.from('%PDF-1.4\nEICAR-TEST'), {
        filename: 'infected.pdf',
        contentType: 'application/pdf',
      });
    expect(malRes.status).toBe(400);
    expect(malRes.body.error.code).toBe('MALWARE_DETECTED');

    // 3. Cannot link upload to another patient's appointment
    const crossLink = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient2Token}`)
      .field('appointmentId', sharedAptId)
      .attach('file', Buffer.from('%PDF-1.4\n%Valid'), {
        filename: 'cross.pdf',
        contentType: 'application/pdf',
      });
    expect(crossLink.status).toBe(403);
  });

  it('clears stale video presence after heartbeat timeout while keeping active heartbeats live', async () => {
    const svc = createVideoService(ctx.pool, new FakeVideoProvider(), {
      graceMinutes: 30,
      presenceTimeoutMs: 5_000,
    });
    const patientActor = {
      id: patient1Id,
      role: 'patient' as const,
      email: 'sec.p1@patient.example',
      tokenId: crypto.randomUUID(),
    };

    // Re-grant video_consultation consent if withdrawn during matrix test before presence check
    await request(app)
      .post('/api/patient/consents')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ consentType: 'video_consultation' });

    const joined = await svc.joinRoom(patientActor, sharedAptId);
    expect(joined.waitingRoomRequired).toBe(false);

    // Heartbeat within window keeps patientPresent true
    const hbFresh = await svc.heartbeat(patientActor, sharedAptId);
    expect(hbFresh.patientPresent).toBe(true);

    // Backdate patient_joined_at beyond 5s timeout -> status auto-clears stale presence
    await ctx.pool.query(
      `UPDATE video_rooms
       SET patient_joined_at = now() - interval '30 seconds'
       WHERE appointment_id = $1`,
      [sharedAptId],
    );
    const statusAfterTimeout = await svc.getRoomStatus(patientActor, sharedAptId);
    expect(statusAfterTimeout.patientPresent).toBe(false);
  });

  it('enforces least-privilege DB role restrictions and logs repeated 403 security alerts cleanly', async () => {
    // 1. Apply least-privilege SQL script and verify helicare_app cannot run DDL or mutate audit_logs
    const sqlPath = path.resolve(process.cwd(), 'scripts', 'setup-least-privilege-role.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await ctx.pool.query(sql);
    await ctx.pool.query(`ALTER ROLE helicare_app WITH PASSWORD 'helicare_app_local_change_me'`);

    const parsed = new URL(ctx.databaseUrl);
    const appRolePool = new Pool({
      host: parsed.hostname,
      port: Number(parsed.port),
      database: parsed.pathname.slice(1),
      user: 'helicare_app',
      password: 'helicare_app_local_change_me',
    });

    try {
      const okRead = await appRolePool.query('SELECT count(*)::int AS cnt FROM users');
      expect(okRead.rows[0].cnt).toBeGreaterThan(0);

      await expect(appRolePool.query('CREATE TABLE illegal_ddl_test (id int)')).rejects.toThrow();
      await expect(
        appRolePool.query("UPDATE audit_logs SET action = 'TAMPERED'"),
      ).rejects.toThrow();
      await expect(appRolePool.query('DELETE FROM audit_logs')).rejects.toThrow();

      // Verify full Express runtime app executes queries & inserts audit_logs cleanly under helicare_app
      const leastPrivApp = createApp(appRolePool, {
        ...ctx.env,
        UPLOAD_DIR: uploadDir,
        LOGIN_RATE_LIMIT_MAX: 50,
      });
      const lpHealth = await request(leastPrivApp).get('/health');
      expect(lpHealth.status).toBe(200);
      const lpLogin = await request(leastPrivApp).post('/api/auth/login').send({
        email: 'sec.p1@patient.example',
        password: 'PatientStrong!2026',
      });
      expect(lpLogin.status).toBe(200);
      const lpApt = await request(leastPrivApp)
        .get(`/api/appointments/${sharedAptId}`)
        .set('Authorization', `Bearer ${lpLogin.body.accessToken}`);
      expect(lpApt.status).toBe(200);
    } finally {
      await appRolePool.end();
    }

    // 2. Trigger 5 rapid 403s to emit SECURITY_REPEATED_FORBIDDEN without leaking PHI/tokens
    for (let i = 0; i < 5; i += 1) {
      const r = await request(app)
        .get(`/api/appointments/${sharedAptId}`)
        .set('Authorization', `Bearer ${patient2Token}`);
      expect(r.status).toBe(403);
    }

    const secAudits = await ctx.pool.query<{ action: string; metadata: unknown }>(
      `SELECT action, metadata FROM audit_logs WHERE action = 'SECURITY_REPEATED_FORBIDDEN'`,
    );
    expect(secAudits.rowCount).toBeGreaterThanOrEqual(1);

    // Ensure zero refresh tokens, passwords, or PHI diagnosis notes ever appear in audit_logs metadata
    const allAudits = await ctx.pool.query<{ metadata: unknown }>(
      'SELECT metadata FROM audit_logs',
    );
    const serialized = JSON.stringify(allAudits.rows);
    expect(serialized).not.toContain('PatientStrong!2026');
    expect(serialized).not.toContain('AdminStrong!2026');
    expect(serialized).not.toContain('Hydration and rest advised.');
  });
});
