import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createReminderScheduler } from '../src/jobs/reminders.js';
import { DevEmailProvider } from '../src/lib/email.js';
import { FakeVideoProvider, LiveKitVideoProvider } from '../src/lib/video.js';
import jwt from 'jsonwebtoken';
import { createAppointmentsService } from '../src/services/appointments.service.js';
import { createVideoService } from '../src/services/video.service.js';
import { seedDatabase } from '../seeds/seed.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 4B Fixes & Phase 5 Video Consultations', () => {
  let ctx: TestDbContext;
  let emailProvider: DevEmailProvider;
  let reminderScheduler: ReturnType<typeof createReminderScheduler>;
  let videoProvider: FakeVideoProvider;
  let app: ReturnType<typeof createApp>;

  let adminToken = '';
  let doctor1Token = '';
  let doctor2Token = '';
  let patient1Token = '';
  let patient2Token = '';

  const doctor1Id = '22222222-2222-4222-8222-222222222201';
  const doctor3UnverifiedId = '22222222-2222-4222-8222-222222222203';
  const patient1Id = '33333333-3333-4333-8333-333333333301';
  const patient2Id = '33333333-3333-4333-8333-333333333302';

  beforeAll(async () => {
    ctx = await startTestDb('helicare_phase5_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);

    emailProvider = new DevEmailProvider();
    reminderScheduler = createReminderScheduler(
      ctx.pool,
      ctx.databaseUrl,
      emailProvider,
      { startWorker: false },
    );
    await reminderScheduler.start();
    videoProvider = new FakeVideoProvider('test-video-signing-secret');

    app = createApp(ctx.pool, ctx.env, {
      emailProvider,
      reminderScheduler,
      videoProvider,
    });

    const login = async (email: string) => {
      const r = await request(app).post('/api/auth/login').send({
        email,
        password: 'DemoPass!2026',
      });
      return r.body.accessToken as string;
    };

    adminToken = await login('ops.admin@clinic.example');
    doctor1Token = await login('dr.ananya@clinic.example');
    doctor2Token = await login('dr.rohan@clinic.example');
    patient1Token = await login('aarav.patel@patient.example');
    patient2Token = await login('nisha.verma@patient.example');

    // Grant Phase 6B video consultation consent for seeded patient1 test flows
    await request(app)
      .post('/api/patient/consents')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ consentType: 'video_consultation' });
  }, 60_000);

  afterAll(async () => {
    await reminderScheduler?.stop().catch(() => {});
    await ctx?.cleanup();
  });

  it('enforces lifecycle time rules (start 10m before through end+grace; complete only after in_progress)', async () => {
    const svc = createAppointmentsService(ctx.pool, reminderScheduler, { graceMinutes: 30 });
    const slotStart = new Date('2032-05-10T10:00:00.000Z');
    const slotEnd = new Date('2032-05-10T10:30:00.000Z');

    const aptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'confirmed', 'Lifecycle window test')
       RETURNING id`,
      [patient1Id, doctor1Id, slotStart.toISOString(), slotEnd.toISOString()],
    );
    const aptId = aptRes.rows[0].id;

    // 1. Completing before starting is rejected
    await expect(
      svc.updateStatusByDoctor(doctor1Id, aptId, 'completed', undefined, undefined, new Date(slotStart.getTime())),
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_STATUS_TRANSITION' });

    // 2. Starting 11 minutes early is rejected (outside 10-minute window)
    const tooEarly = new Date(slotStart.getTime() - 10 * 60_000 - 1_000);
    await expect(
      svc.updateStatusByDoctor(doctor1Id, aptId, 'in_progress', undefined, undefined, tooEarly),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VISIT_WINDOW_NOT_OPEN' });

    // 3. Starting 31 minutes past slotEnd is rejected (past 30-minute grace)
    const tooLate = new Date(slotEnd.getTime() + 30 * 60_000 + 1_000);
    await expect(
      svc.updateStatusByDoctor(doctor1Id, aptId, 'in_progress', undefined, undefined, tooLate),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VISIT_WINDOW_CLOSED' });

    // 4. Starting at exact boundary (slotStart - 10m) succeeds and notifies patient without clinical content
    const atOpenBoundary = new Date(slotStart.getTime() - 10 * 60_000);
    const started = await svc.updateStatusByDoctor(
      doctor1Id,
      aptId,
      'in_progress',
      undefined,
      undefined,
      atOpenBoundary,
    );
    expect(started.status).toBe('in_progress');

    const notifRes = await ctx.pool.query<{ type: string; title: string; body: string }>(
      `SELECT type, title, body FROM notifications
       WHERE user_id = $1 AND type = 'visit_started' AND metadata->>'appointmentId' = $2`,
      [patient1Id, aptId],
    );
    expect(notifRes.rows).toHaveLength(1);
    expect(notifRes.rows[0].body).not.toContain('Lifecycle window test');

    // 5. Completing after in_progress succeeds
    const completed = await svc.updateStatusByDoctor(
      doctor1Id,
      aptId,
      'completed',
      undefined,
      undefined,
      new Date(slotEnd.getTime()),
    );
    expect(completed.status).toBe('completed');
  });

  it('cancels old reminders on reschedule/cancel and keeps reminder jobs idempotent across restarts', async () => {
    const svc = createAppointmentsService(ctx.pool, reminderScheduler);

    // Ensure doc1 works Mondays in 2033 for booking
    const slot1Start = new Date('2033-06-06T04:00:00.000Z'); // Monday 09:30 IST
    const slot1End = new Date('2033-06-06T04:30:00.000Z');
    const slot2Start = new Date('2033-06-06T05:00:00.000Z'); // Monday 10:30 IST
    const slot2End = new Date('2033-06-06T05:30:00.000Z');
    const slot3Start = new Date('2033-06-06T06:00:00.000Z'); // Monday 11:30 IST
    const slot3End = new Date('2033-06-06T06:30:00.000Z');

    const booked = await svc.bookAppointment(patient2Id, {
      doctorId: doctor1Id,
      slotStart: slot1Start.toISOString(),
      slotEnd: slot1End.toISOString(),
      mode: 'video',
      reason: 'Reminder reschedule check',
    });

    const jobsBefore = await ctx.pool.query<{ state: string; data: { slotStartIso?: string } }>(
      `SELECT state, data FROM pgboss.job WHERE data->>'appointmentId' = $1`,
      [booked.id],
    );
    expect(jobsBefore.rows.filter((j) => j.state === 'created')).toHaveLength(2);

    // Reschedule -> cancels old 2 jobs and schedules 2 fresh jobs for slot2Start
    await svc.rescheduleByPatient(patient2Id, booked.id, {
      slotStart: slot2Start.toISOString(),
      slotEnd: slot2End.toISOString(),
    });

    const jobsAfterResched = await ctx.pool.query<{ state: string; data: { slotStartIso?: string } }>(
      `SELECT state, data FROM pgboss.job WHERE data->>'appointmentId' = $1`,
      [booked.id],
    );
    expect(jobsAfterResched.rows.filter((j) => j.state === 'cancelled')).toHaveLength(2);
    const activeNewJobs = jobsAfterResched.rows.filter((j) => j.state === 'created');
    expect(activeNewJobs).toHaveLength(2);
    expect(activeNewJobs.every((j) => j.data.slotStartIso === slot2Start.toISOString())).toBe(true);

    // Stale reminder payload from old slot1 is safely rejected
    const staleAttempt = await reminderScheduler.processReminder({
      appointmentId: booked.id,
      reminderType: '24h',
      slotStartIso: slot1Start.toISOString(),
    });
    expect(staleAttempt).toEqual({ dispatched: false, reason: 'rescheduled_stale_job' });

    // Current reminder payload dispatches once and rejects duplicate replay
    const first = await reminderScheduler.processReminder({
      appointmentId: booked.id,
      reminderType: '24h',
      slotStartIso: slot2Start.toISOString(),
    });
    expect(first).toEqual({ dispatched: true });

    const duplicate = await reminderScheduler.processReminder({
      appointmentId: booked.id,
      reminderType: '24h',
      slotStartIso: slot2Start.toISOString(),
    });
    expect(duplicate).toEqual({ dispatched: false, reason: 'already_dispatched' });

    // Cancelling another future booking cancels all pending jobs in pg-boss
    const booked2 = await svc.bookAppointment(patient2Id, {
      doctorId: doctor1Id,
      slotStart: slot3Start.toISOString(),
      slotEnd: slot3End.toISOString(),
      mode: 'video',
      reason: 'Cancel job cleanup test',
    });
    await svc.cancelByPatient(patient2Id, booked2.id, 'No longer needed');

    const cancelledJobs = await ctx.pool.query<{ state: string }>(
      `SELECT state FROM pgboss.job WHERE data->>'appointmentId' = $1`,
      [booked2.id],
    );
    expect(cancelledJobs.rows.every((j) => j.state === 'cancelled')).toBe(true);
    const afterCancelProcess = await reminderScheduler.processReminder({
      appointmentId: booked2.id,
      reminderType: '1h',
      slotStartIso: slot3Start.toISOString(),
    });
    expect(afterCancelProcess).toEqual({ dispatched: false, reason: 'status_cancelled' });
  });

  it('enforces GET /api/doctor/patients/:patientId/reports (booked denied; confirmed/in_progress/completed allowed; unrelated denied)', async () => {
    // Seed a dummy uploaded report owned by Patient2
    await ctx.pool.query(
      `INSERT INTO medical_reports (patient_id, uploaded_by, original_name, mime_type, size_bytes, storage_provider, storage_key)
       VALUES ($1, $1, 'patient2-panel.pdf', 'application/pdf', 120, 'local', 'test-p2-panel.pdf')`,
      [patient2Id],
    );

    // Doctor2 has NO appointment with Patient2 -> 403
    const unrelatedRes = await request(app)
      .get(`/api/doctor/patients/${patient2Id}/reports`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(unrelatedRes.status).toBe(403);

    // Fresh doctor1 <-> patient2 appointment in 'booked' status (using a dedicated new patient to isolate)
    const regP3 = await request(app).post('/api/auth/register').send({
      email: 'reports.gate.p3@patient.example',
      password: 'GatePass!2026',
      fullName: 'Rohan ReportGate',
      dateOfBirth: '1990-01-15',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(regP3.status).toBe(201);
    const p3Id = regP3.body.user.id as string;

    await ctx.pool.query(
      `INSERT INTO medical_reports (patient_id, uploaded_by, original_name, mime_type, size_bytes, storage_provider, storage_key)
       VALUES ($1, $1, 'p3-lab.pdf', 'application/pdf', 140, 'local', 'test-p3-lab.pdf')`,
      [p3Id],
    );

    const slotStart = new Date(Date.now() - 2 * 60_000);
    const slotEnd = new Date(Date.now() + 28 * 60_000);
    const aptIns = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'booked', 'Reports access gate test')
       RETURNING id`,
      [p3Id, doctor1Id, slotStart.toISOString(), slotEnd.toISOString()],
    );
    const gateAptId = aptIns.rows[0].id;

    // Booked only -> 403
    const bookedDenied = await request(app)
      .get(`/api/doctor/patients/${p3Id}/reports`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(bookedDenied.status).toBe(403);

    // Confirmed -> 200; in_progress -> 200; completed -> 200
    for (const nextStatus of ['confirmed', 'in_progress', 'completed'] as const) {
      const tr = await request(app)
        .patch(`/api/doctor/appointments/${gateAptId}/status`)
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ status: nextStatus });
      expect(tr.status).toBe(200);

      const allowedRes = await request(app)
        .get(`/api/doctor/patients/${p3Id}/reports`)
        .set('Authorization', `Bearer ${doctor1Token}`);
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.body.reports).toHaveLength(1);
      expect(allowedRes.body.reports[0].originalName).toBe('p3-lab.pdf');
    }
  });

  it('zero-fills analytics days, defines active doctors as active+verified, and supports admin filters', async () => {
    const beforeAnalytics = await request(app)
      .get('/api/admin/analytics?days=7')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(beforeAnalytics.status).toBe(200);
    expect(beforeAnalytics.body.analytics.appointmentsPerDay.length).toBeGreaterThanOrEqual(7);
    const beforeActiveDoctors = beforeAnalytics.body.analytics.summary.activeDoctorsCount as number;
    expect(beforeActiveDoctors).toBe(beforeAnalytics.body.analytics.summary.verifiedDoctorsCount);

    // Verify Doctor3 (currently active=true, is_verified=false) -> activeDoctorsCount increments by 1
    await request(app)
      .patch(`/api/admin/doctors/${doctor3UnverifiedId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isVerified: true });

    const afterVerify = await request(app)
      .get('/api/admin/analytics?days=7')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterVerify.body.analytics.summary.activeDoctorsCount).toBe(beforeActiveDoctors + 1);

    // Restore unverified state so rest of assertions keep seeded posture
    await request(app)
      .patch(`/api/admin/doctors/${doctor3UnverifiedId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isVerified: false });

    // Admin filters: doctorId & date
    const docFiltered = await request(app)
      .get(`/api/admin/appointments?doctorId=${doctor1Id}&page=1&limit=10`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(docFiltered.status).toBe(200);
    expect(docFiltered.body.appointments.every((a: { doctorId: string }) => a.doctorId === doctor1Id)).toBe(true);

    const roleAuditFiltered = await request(app)
      .get('/api/admin/audit-logs?actorRole=doctor')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(roleAuditFiltered.status).toBe(200);
    expect(roleAuditFiltered.body.logs.every((l: { actor_role: string }) => l.actor_role === 'doctor')).toBe(true);
  });

  it('enforces Phase 5 video join windows, permissions, privacy defaults, and token redaction', async () => {
    const slotStart = new Date('2032-08-15T12:00:00.000Z');
    const slotEnd = new Date('2032-08-15T12:30:00.000Z');

    const videoAptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'confirmed', 'Video boundary check')
       RETURNING id`,
      [patient1Id, doctor1Id, slotStart.toISOString(), slotEnd.toISOString()],
    );
    const videoAptId = videoAptRes.rows[0].id;

    const clinicAptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, '2032-08-16T12:00:00.000Z', '2032-08-16T12:30:00.000Z', 'in_clinic', 'confirmed', 'Clinic visit')
       RETURNING id`,
      [patient1Id, doctor1Id],
    );
    const clinicAptId = clinicAptRes.rows[0].id;

    const cancelledAptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, '2032-08-17T12:00:00.000Z', '2032-08-17T12:30:00.000Z', 'video', 'cancelled', 'Cancelled call')
       RETURNING id`,
      [patient1Id, doctor1Id],
    );
    const cancelledAptId = cancelledAptRes.rows[0].id;

    // Wrong patient / wrong doctor / admin -> 403
    const p2Join = await request(app)
      .post(`/api/appointments/${videoAptId}/video/join`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Join.status).toBe(403);

    const d2Join = await request(app)
      .post(`/api/appointments/${videoAptId}/video/join`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(d2Join.status).toBe(403);

    const adminJoin = await request(app)
      .post(`/api/appointments/${videoAptId}/video/join`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminJoin.status).toBe(403);

    // Unauthenticated -> 401
    const unauthJoin = await request(app).post(`/api/appointments/${videoAptId}/video/join`);
    expect(unauthJoin.status).toBe(401);

    // In-clinic & cancelled -> 400
    const clinicJoin = await request(app)
      .post(`/api/appointments/${clinicAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(clinicJoin.status).toBe(400);
    expect(clinicJoin.body.error.code).toBe('NOT_VIDEO_APPOINTMENT');

    const cancelledJoin = await request(app)
      .post(`/api/appointments/${cancelledAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(cancelledJoin.status).toBe(400);
    expect(cancelledJoin.body.error.code).toBe('VIDEO_UNAVAILABLE_FOR_STATUS');

    // Join window boundaries using VideoService
    const vSvc = createVideoService(ctx.pool, videoProvider, { graceMinutes: 30 });
    const p1Actor = { id: patient1Id, role: 'patient' as const };
    const d1Actor = { id: doctor1Id, role: 'doctor' as const };

    // 1 second before 10-minute join window opens -> rejected
    await expect(
      vSvc.joinRoom(p1Actor, videoAptId, undefined, new Date(slotStart.getTime() - 10 * 60_000 - 1_000)),
    ).rejects.toMatchObject({ statusCode: 400, code: 'JOIN_WINDOW_NOT_OPEN' });

    // Exact open boundary (-10m) -> patient succeeds, waitingRoomRequired = true
    const pJoinAtOpen = await vSvc.joinRoom(
      p1Actor,
      videoAptId,
      undefined,
      new Date(slotStart.getTime() - 10 * 60_000),
    );
    expect(pJoinAtOpen.provider).toBe('fake');
    expect(pJoinAtOpen.waitingRoomRequired).toBe(true);
    expect(pJoinAtOpen.recordingEnabled).toBe(false);
    expect(pJoinAtOpen.transcriptionEnabled).toBe(false);
    expect(pJoinAtOpen.token).toMatch(/^fake_/);

    // Doctor joins -> reuses the same room lazily
    const dJoin = await vSvc.joinRoom(d1Actor, videoAptId, undefined, new Date(slotStart.getTime()));
    expect(dJoin.roomName).toBe(pJoinAtOpen.roomName);
    expect(dJoin.waitingRoomRequired).toBe(false);

    // Doctor ends grace window boundary: +30m allowed, +30m+1s rejected
    const pJoinAtClose = await vSvc.joinRoom(
      p1Actor,
      videoAptId,
      undefined,
      new Date(slotEnd.getTime() + 30 * 60_000),
    );
    expect(pJoinAtClose.roomName).toBe(pJoinAtOpen.roomName);

    await expect(
      vSvc.joinRoom(p1Actor, videoAptId, undefined, new Date(slotEnd.getTime() + 30 * 60_000 + 1_000)),
    ).rejects.toMatchObject({ statusCode: 400, code: 'JOIN_WINDOW_CLOSED' });

    // Leave room writes VIDEO_ROOM_LEFT & audit logs contain ZERO tokens
    const leaveRes = await vSvc.leaveRoom(p1Actor, videoAptId);
    expect(leaveRes).toEqual({ ok: true });

    const auditRows = await ctx.pool.query<{ action: string; metadata: Record<string, unknown> }>(
      `SELECT action, metadata FROM audit_logs
       WHERE action IN ('VIDEO_ROOM_JOINED', 'VIDEO_ROOM_LEFT', 'VIDEO_ACCESS_DENIED')`,
    );
    expect(auditRows.rows.some((r) => r.action === 'VIDEO_ROOM_JOINED')).toBe(true);
    expect(auditRows.rows.some((r) => r.action === 'VIDEO_ROOM_LEFT')).toBe(true);
    expect(auditRows.rows.some((r) => r.action === 'VIDEO_ACCESS_DENIED')).toBe(true);

    const auditText = JSON.stringify(auditRows.rows);
    expect(auditText).not.toContain(pJoinAtOpen.token);
    expect(auditText).not.toContain(dJoin.token);
  });

  it('signs valid unrecorded LiveKit Cloud JWT participant tokens and selects livekit in APP_ENV=demo', async () => {
    const lkUrl = 'wss://helicare-test.livekit.cloud/';
    const lkKey = 'APItestkey123';
    const lkSecret = 'super-secret-livekit-test-signing-key-32b';
    const lk = new LiveKitVideoProvider({ url: lkUrl, apiKey: lkKey, apiSecret: lkSecret });

    const exp = new Date(Date.now() + 30 * 60_000);
    const room = await lk.ensurePrivateRoom({
      appointmentId: '44444444-4444-4444-8444-444444444499',
      expiresAt: exp,
    });
    expect(room.provider).toBe('livekit');
    expect(room.roomUrl).toBe('wss://helicare-test.livekit.cloud');
    expect(room.roomName).toBe('hc-44444444444444448444');

    const token = await lk.createParticipantToken({
      roomName: room.roomName,
      userId: patient1Id,
      userName: 'Aarav Patel',
      role: 'patient',
      expiresAt: exp,
    });
    const decoded = jwt.verify(token, lkSecret) as {
      iss: string;
      sub: string;
      name: string;
      nbf: number;
      exp: number;
      video: Record<string, unknown>;
    };
    expect(decoded.iss).toBe(lkKey);
    expect(decoded.sub).toBe(patient1Id);
    expect(decoded.name).toBe('Aarav Patel');
    expect(decoded.video).toEqual({
      room: room.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    expect(decoded.video.roomRecord).toBeUndefined();

    // Missing credentials rejected at construction
    expect(() => new LiveKitVideoProvider({ url: '', apiKey: lkKey, apiSecret: lkSecret })).toThrow();

    // Demo app automatically selects livekit when LIVEKIT_* creds are configured
    const demoApp = createApp(ctx.pool, {
      ...ctx.env,
      APP_ENV: 'demo',
      DEMO_MODE: true,
      VIDEO_PROVIDER: 'livekit',
      LIVEKIT_URL: lkUrl,
      LIVEKIT_API_KEY: lkKey,
      LIVEKIT_API_SECRET: lkSecret,
    });
    const statusRes = await request(demoApp).get('/api/demo/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.videoSimulated).toBe(false);
    const healthRes = await request(demoApp).get('/health');
    expect(healthRes.body.videoSimulated).toBe(false);
  });
});
