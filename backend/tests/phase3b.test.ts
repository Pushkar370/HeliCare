import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createReminderScheduler } from '../src/jobs/reminders.js';
import { DevEmailProvider } from '../src/lib/email.js';
import { LocalDiskStorageProvider } from '../src/lib/storage.js';
import { hashRefreshToken } from '../src/lib/tokens.js';
import { seedDatabase } from '../seeds/seed.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 3B & 3A-Fixes: Prescriptions, records, uploads, notifications, reminders, reset flows & analytics', () => {
  let ctx: TestDbContext;
  let uploadDir: string;
  let emailProvider: DevEmailProvider;
  let storageProvider: LocalDiskStorageProvider;
  let reminderScheduler: ReturnType<typeof createReminderScheduler>;
  let app: ReturnType<typeof createApp>;

  let adminToken = '';
  let doctor1Token = '';
  let doctor2Token = '';
  let patient1Token = '';
  let patient2Token = '';

  const doctor1Id = '22222222-2222-4222-8222-222222222201';
  const patient1Id = '33333333-3333-4333-8333-333333333301';

  // Seeded in seeds/seed.ts: completed consultation between doctor2 & patient1
  const seededCompletedAptId = '44444444-4444-4444-8444-444444444401';
  // Created in beforeAll: booked appointment between doctor1 & patient2
  let bookedDoc1Pat2AptId = '';

  beforeAll(async () => {
    ctx = await startTestDb('helicare_phase3b_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);

    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-uploads-'));
    emailProvider = new DevEmailProvider();
    storageProvider = new LocalDiskStorageProvider(uploadDir);
    reminderScheduler = createReminderScheduler(
      ctx.pool,
      ctx.databaseUrl,
      emailProvider,
      { startWorker: false },
    );
    await reminderScheduler.start();

    app = createApp(
      ctx.pool,
      { ...ctx.env, UPLOAD_DIR: uploadDir, MAX_UPLOAD_BYTES: 1024 * 64 },
      { emailProvider, storageProvider, reminderScheduler },
    );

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

    // Book a real future slot with Doctor 1 for Patient 2
    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const slotsRes = await request(app).get(`/api/doctors/${doctor1Id}/slots?date=${futureDate}&days=7`);
    const openDay = (
      slotsRes.body.days as Array<{ slots: Array<{ slotStart: string; slotEnd: string }> }>
    ).find((d) => d.slots.length > 0);
    if (!openDay) {
      throw new Error('Expected at least one open slot for Doctor 1 in next 7 days');
    }
    const openSlot = openDay.slots[0];
    const bookRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        doctorId: doctor1Id,
        slotStart: openSlot.slotStart,
        slotEnd: openSlot.slotEnd,
        mode: 'video',
        reason: 'Phase 3B test booking',
      });
    expect(bookRes.status).toBe(201);
    bookedDoc1Pat2AptId = bookRes.body.appointment.id as string;
  });

  afterAll(async () => {
    if (reminderScheduler) {
      await reminderScheduler.stop();
    }
    if (ctx) {
      await ctx.cleanup();
    }
    if (uploadDir) {
      fs.rmSync(uploadDir, { recursive: true, force: true });
    }
  });

  it('runs on PostgreSQL 17 and enforces rate limiting on public doctor & slot endpoints', async () => {
    const pgVer = await ctx.pool.query<{ version: string }>('SELECT version()');
    expect(pgVer.rows[0].version).toContain('PostgreSQL 17.');

    const tightApp = createApp(
      ctx.pool,
      { ...ctx.env, PUBLIC_RATE_LIMIT_MAX: 2, PUBLIC_RATE_LIMIT_WINDOW_MS: 60000 },
      { emailProvider, storageProvider },
    );

    expect((await request(tightApp).get('/api/doctors')).status).toBe(200);
    expect((await request(tightApp).get(`/api/doctors/${doctor1Id}/slots`)).status).toBe(200);
    const blocked = await request(tightApp).get('/api/doctors');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('supports pagination across list endpoints, GET /api/appointments/:id ownership, and patient own-profile CRUD', async () => {
    const docsRes = await request(app).get('/api/doctors?page=1&limit=1');
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.doctors).toHaveLength(1);
    expect(docsRes.body.pagination).toMatchObject({ page: 1, limit: 1 });
    expect(docsRes.body.pagination.total).toBeGreaterThanOrEqual(2);

    // seededCompletedAptId belongs to patient1 & doctor2
    const aptOwn = await request(app)
      .get(`/api/appointments/${seededCompletedAptId}`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(aptOwn.status).toBe(200);
    expect(aptOwn.body.appointment.id).toBe(seededCompletedAptId);

    const aptOwnDoc = await request(app)
      .get(`/api/appointments/${seededCompletedAptId}`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(aptOwnDoc.status).toBe(200);

    const aptAdmin = await request(app)
      .get(`/api/appointments/${seededCompletedAptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aptAdmin.status).toBe(200);

    const aptOtherPatient = await request(app)
      .get(`/api/appointments/${seededCompletedAptId}`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(aptOtherPatient.status).toBe(403);

    const aptOtherDoc = await request(app)
      .get(`/api/appointments/${seededCompletedAptId}`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(aptOtherDoc.status).toBe(403);

    const profileGet = await request(app)
      .get('/api/patient/profile')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(profileGet.status).toBe(200);
    expect(profileGet.body.profile.userId).toBe(patient1Id);

    const profilePatch = await request(app)
      .patch('/api/patient/profile')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ bloodGroup: 'O+', allergies: 'Penicillin' });
    expect(profilePatch.status).toBe(200);
    expect(profilePatch.body.profile.bloodGroup).toBe('O+');
    expect(profilePatch.body.profile.allergies).toBe('Penicillin');
  });

  it('enforces prescription lifecycle: treating doctor only, draft -> issued immutability, linked correction version, and patient read isolation', async () => {
    // Doctor1 cannot prescribe for Doctor2's completed appointment
    const wrongDoc = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: seededCompletedAptId,
        diagnosis: 'Unauthorized test',
        items: [{ medicationName: 'DrugA', dosage: '10mg', frequency: 'OD', duration: '5d' }],
      });
    expect(wrongDoc.status).toBe(403);

    // Doctor1 cannot prescribe for a booked (unconfirmed/unstarted) appointment
    const bookedAptAttempt = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: bookedDoc1Pat2AptId,
        diagnosis: 'Booked only',
        items: [{ medicationName: 'DrugA', dosage: '10mg', frequency: 'OD', duration: '5d' }],
      });
    expect(bookedAptAttempt.status).toBe(400);
    expect(bookedAptAttempt.body.error.code).toBe('INVALID_APPOINTMENT_STATUS');

    // Doctor1 confirms bookedDoc1Pat2AptId and creates draft prescription v1 for Patient2
    const confirmRes = await request(app)
      .patch(`/api/doctor/appointments/${bookedDoc1Pat2AptId}/status`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({ status: 'confirmed' });
    expect(confirmRes.status).toBe(200);

    const draftRes = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        appointmentId: bookedDoc1Pat2AptId,
        diagnosis: 'Essential hypertension',
        generalInstructions: 'Monitor BP morning and evening.',
        items: [
          {
            medicationName: 'Telmisartan',
            dosage: '40mg',
            frequency: 'Once daily',
            duration: '30 days',
          },
        ],
      });
    expect(draftRes.status).toBe(201);
    const rxId = draftRes.body.prescription.id as string;
    expect(draftRes.body.prescription.status).toBe('draft');
    expect(draftRes.body.prescription.version).toBe(1);

    // Patient2 cannot read an unissued draft
    const patientDraftRead = await request(app)
      .get(`/api/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(patientDraftRead.status).toBe(403);

    // Doctor1 updates draft before issuing
    const editDraft = await request(app)
      .patch(`/api/doctor/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        diagnosis: 'Stage 1 essential hypertension',
        items: [
          {
            medicationName: 'Telmisartan',
            dosage: '20mg',
            frequency: 'Once daily morning',
            duration: '30 days',
          },
        ],
      });
    expect(editDraft.status).toBe(200);
    expect(editDraft.body.prescription.items[0].dosage).toBe('20mg');

    // Doctor1 issues prescription -> immutable + triggers notification & generic non-PHI email
    const emailsBefore = emailProvider.sent.length;
    const issueRes = await request(app)
      .post(`/api/doctor/prescriptions/${rxId}/issue`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(issueRes.status).toBe(200);
    expect(issueRes.body.prescription.status).toBe('issued');
    expect(issueRes.body.prescription.issuedAt).toBeTruthy();
    expect(issueRes.body.prescription.printMeta.clinicName).toBe('Heli Care Clinic');

    const newEmail = emailProvider.sent.slice(emailsBefore).find((m) => m.subject.includes('prescription'));
    expect(newEmail).toBeTruthy();
    expect(newEmail!.text).not.toContain('Telmisartan');
    expect(newEmail!.text).not.toContain('hypertension');

    // Editing issued prescription via API fails with 409 PRESCRIPTION_IMMUTABLE
    const editIssued = await request(app)
      .patch(`/api/doctor/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({ diagnosis: 'Tampered diagnosis' });
    expect(editIssued.status).toBe(409);
    expect(editIssued.body.error.code).toBe('PRESCRIPTION_IMMUTABLE');

    // Direct DB UPDATE/DELETE on issued prescription & items fails at database trigger level
    await expect(
      ctx.pool.query('UPDATE prescriptions SET diagnosis = $1 WHERE id = $2', ['Hacked', rxId]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      ctx.pool.query('DELETE FROM prescription_items WHERE prescription_id = $1', [rxId]),
    ).rejects.toThrow(/Cannot mutate items of an issued prescription/i);

    // Doctor1 creates linked correction version v2
    const corrRes = await request(app)
      .post(`/api/doctor/prescriptions/${rxId}/correct`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        diagnosis: 'Stage 1 essential hypertension (corrected dose)',
        items: [
          {
            medicationName: 'Telmisartan',
            dosage: '40mg',
            frequency: 'Once daily morning',
            duration: '30 days',
          },
        ],
        issueImmediately: true,
      });
    expect(corrRes.status).toBe(201);
    expect(corrRes.body.prescription.version).toBe(2);
    expect(corrRes.body.prescription.supersedesId).toBe(rxId);
    expect(corrRes.body.prescription.status).toBe('issued');

    // Patient2 reads own issued prescriptions; Patient1 and unrelated Doctor2 get 403
    const p2List = await request(app)
      .get('/api/patient/prescriptions?page=1&limit=10')
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2List.status).toBe(200);
    expect(p2List.body.prescriptions.some((p: { id: string }) => p.id === corrRes.body.prescription.id)).toBe(true);

    const p1Forbidden = await request(app)
      .get(`/api/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1Forbidden.status).toBe(403);

    const d2Forbidden = await request(app)
      .get(`/api/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(d2Forbidden.status).toBe(403);
  });

  it('enforces medical records access control and ensures audit entries contain zero clinical content', async () => {
    const secretClinicalNote = 'ULTRA_SECRET_CLINICAL_NOTE_TEXT_991';
    const secretDiagnosis = 'SECRET_DIAGNOSIS_TOKEN_882';
    const secretTitle = 'Private Visit Summary Title 773';

    const createRec = await request(app)
      .post('/api/doctor/records')
      .set('Authorization', `Bearer ${doctor2Token}`)
      .send({
        appointmentId: seededCompletedAptId,
        recordType: 'consultation_note',
        title: secretTitle,
        diagnosis: secretDiagnosis,
        clinicalNotes: secretClinicalNote,
        vitals: { bpSystolic: 122, bpDiastolic: 78 },
      });
    expect(createRec.status).toBe(201);
    const recId = createRec.body.record.id as string;

    // Patient1 can read own record
    const p1Read = await request(app)
      .get(`/api/records/${recId}`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1Read.status).toBe(200);
    expect(p1Read.body.record.clinicalNotes).toBe(secretClinicalNote);

    // Patient2 cannot read Patient1's record
    const p2Read = await request(app)
      .get(`/api/records/${recId}`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Read.status).toBe(403);

    // Doctor1 (no appointment with Patient1) cannot list or read Patient1's records
    const d1List = await request(app)
      .get(`/api/doctor/patients/${patient1Id}/records`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(d1List.status).toBe(403);

    const d1Read = await request(app)
      .get(`/api/records/${recId}`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(d1Read.status).toBe(403);

    // Treating Doctor2 CAN list Patient1's records
    const d2List = await request(app)
      .get(`/api/doctor/patients/${patient1Id}/records?page=1&limit=5`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(d2List.status).toBe(200);
    expect(d2List.body.records.length).toBeGreaterThanOrEqual(1);

    // Verify audit_logs for record access/writes NEVER store clinical text
    const auditRows = await ctx.pool.query<{
      action: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT action, metadata FROM audit_logs
       WHERE resource_type = 'medical_record'
       ORDER BY created_at DESC`,
    );
    expect(auditRows.rows.some((r) => r.action === 'RECORD_CREATED')).toBe(true);
    expect(auditRows.rows.some((r) => r.action === 'RECORD_READ')).toBe(true);
    const serialized = JSON.stringify(auditRows.rows);
    expect(serialized).not.toContain(secretClinicalNote);
    expect(serialized).not.toContain(secretDiagnosis);
    expect(serialized).not.toContain(secretTitle);
  });

  it('rejects invalid/oversized uploads and requires signed authorized URLs for report retrieval', async () => {
    // Disallowed file type / spoofed magic bytes
    const badMime = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .attach('file', Buffer.from('MZ-not-a-pdf'), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(badMime.status).toBe(400);
    expect(badMime.body.error.code).toBe('INVALID_FILE_TYPE');

    // Oversized file (> 64 KB configured on test app)
    const bigPdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(70 * 1024, 65)]);
    const tooBig = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .attach('file', bigPdf, {
        filename: 'big-report.pdf',
        contentType: 'application/pdf',
      });
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.code).toBe('FILE_TOO_LARGE');

    // Valid PDF upload
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Lab Report) >>\n%%EOF\n');
    const upRes = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .attach('file', validPdf, {
        filename: 'cbc-report.pdf',
        contentType: 'application/pdf',
      });
    expect(upRes.status).toBe(201);
    const reportId = upRes.body.report.id as string;

    // Unauthorized direct file fetch fails (401)
    const noTokenFetch = await request(app).get(`/api/reports/${reportId}/file`);
    expect(noTokenFetch.status).toBe(401);

    const tamperedFetch = await request(app).get(`/api/reports/${reportId}/file?token=invalid.tamperedtoken`);
    expect(tamperedFetch.status).toBe(401);

    // Other patient or unrelated doctor (doctor1) cannot mint download URL (403)
    const p2Url = await request(app)
      .get(`/api/reports/${reportId}/download-url`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Url.status).toBe(403);

    const d1Url = await request(app)
      .get(`/api/reports/${reportId}/download-url`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(d1Url.status).toBe(403);

    // Owning patient mints short-lived signed URL and downloads exact bytes
    const urlRes = await request(app)
      .get(`/api/reports/${reportId}/download-url`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.downloadUrl).toContain(`/api/reports/${reportId}/file?token=`);

    const dlRes = await request(app).get(urlRes.body.downloadUrl as string);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    expect(dlRes.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(dlRes.body)).toEqual(validPdf);
  });

  it('keeps pg-boss appointment reminder jobs idempotent across restarts and avoids duplicate sends', async () => {
    const beforeCount = emailProvider.sent.length;
    const first = await reminderScheduler.processReminder({
      appointmentId: bookedDoc1Pat2AptId,
      reminderType: '24h',
    });
    expect(first).toEqual({ dispatched: true });

    // Simulated restart: new scheduler instance re-processing the same appointment+window
    const restartedScheduler = createReminderScheduler(
      ctx.pool,
      ctx.databaseUrl,
      emailProvider,
      { startWorker: false },
    );
    const duplicate = await restartedScheduler.processReminder({
      appointmentId: bookedDoc1Pat2AptId,
      reminderType: '24h',
    });
    expect(duplicate).toEqual({ dispatched: false, reason: 'already_dispatched' });

    const sentSince = emailProvider.sent.slice(beforeCount);
    expect(sentSince).toHaveLength(1);
    expect(sentSince[0].to).toBe('nisha.verma@patient.example');

    const dispatchCount = await ctx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM reminder_dispatches
       WHERE appointment_id = $1 AND reminder_type = '24h'`,
      [bookedDoc1Pat2AptId],
    );
    expect(Number(dispatchCount.rows[0].count)).toBe(1);
  });

  it('enforces single-use expiring verification and password-reset tokens and revokes refresh sessions on reset', async () => {
    // Register a fresh patient for isolated verification/reset assertions
    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({
      email: 'verify.reset@patient.example',
      password: 'InitialPass!2026',
      fullName: 'Kiran Rao',
      dateOfBirth: '1993-04-10',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(reg.status).toBe(201);
    const userId = reg.body.user.id as string;

    // 1. Generic non-enumerating email verification request
    const unknownReq = await request(app)
      .post('/api/auth/request-verification')
      .send({ email: 'nobody.here@patient.example' });
    expect(unknownReq.status).toBe(200);

    const beforeEmails = emailProvider.sent.length;
    const knownReq = await request(app)
      .post('/api/auth/request-verification')
      .send({ email: 'verify.reset@patient.example' });
    expect(knownReq.status).toBe(200);
    expect(knownReq.body.message).toBe(unknownReq.body.message);

    const verifMsg = emailProvider.sent[beforeEmails];
    const verifToken = verifMsg.text.split(': ').pop()!.trim();

    // Token stored hashed in DB
    const storedVerif = await ctx.pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM email_verification_tokens WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [userId],
    );
    expect(storedVerif.rows[0].token_hash).toBe(hashRefreshToken(verifToken));
    expect(storedVerif.rows[0].token_hash).not.toBe(verifToken);

    const verifyOk = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: verifToken });
    expect(verifyOk.status).toBe(200);

    // Second use fails
    const verifyReuse = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: verifToken });
    expect(verifyReuse.status).toBe(400);

    // 2. Password reset request (generic) + expiry check + session revocation
    const unknownForgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody.here@patient.example' });
    expect(unknownForgot.status).toBe(200);

    const beforeResetEmails = emailProvider.sent.length;
    const knownForgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'verify.reset@patient.example' });
    expect(knownForgot.status).toBe(200);
    expect(knownForgot.body.message).toBe(unknownForgot.body.message);

    const resetMsg = emailProvider.sent[beforeResetEmails];
    const match = resetMsg.text.match(/set a new password:\s*([A-Za-z0-9_-]+)/);
    expect(match).toBeTruthy();
    const resetToken = match![1];

    // Confirm expired token cannot be used
    const expiredRes = await ctx.pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() - interval '5 minutes')`,
      [userId, hashRefreshToken('expired-reset-token-example-value')],
    );
    expect(expiredRes.rowCount).toBe(1);
    const expiredAttempt = await request(app).post('/api/auth/reset-password').send({
      token: 'expired-reset-token-example-value',
      newPassword: 'UpdatedPass!2026',
    });
    expect(expiredAttempt.status).toBe(400);

    // Valid reset succeeds and revokes prior refresh cookie
    const resetOk = await request(app).post('/api/auth/reset-password').send({
      token: resetToken,
      newPassword: 'UpdatedPass!2026',
    });
    expect(resetOk.status).toBe(200);

    // Old refresh cookie from registration must now be rejected
    const staleRefresh = await agent
      .post('/api/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Check', '1');
    expect(staleRefresh.status).toBe(401);

    // Token cannot be reused
    const resetReuse = await request(app).post('/api/auth/reset-password').send({
      token: resetToken,
      newPassword: 'SecondPass!2026',
    });
    expect(resetReuse.status).toBe(400);

    // Login with new password succeeds
    const loginNew = await request(app).post('/api/auth/login').send({
      email: 'verify.reset@patient.example',
      password: 'UpdatedPass!2026',
    });
    expect(loginNew.status).toBe(200);
  });

  it('isolates notifications to the owning user and exposes aggregate-only analytics to admins', async () => {
    const p1Notifs = await request(app)
      .get('/api/notifications?page=1&limit=10')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1Notifs.status).toBe(200);
    expect(p1Notifs.body.notifications.length).toBeGreaterThanOrEqual(1);
    const firstNotifId = p1Notifs.body.notifications[0].id as string;

    // Patient2 cannot mark Patient1's notification read
    const p2Mark = await request(app)
      .patch(`/api/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Mark.status).toBe(403);

    // Patient1 marks own notification read + checks unread count
    const p1Mark = await request(app)
      .patch(`/api/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1Mark.status).toBe(200);
    expect(p1Mark.body.notification.readAt).toBeTruthy();

    const p1Unread = await request(app)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1Unread.status).toBe(200);
    expect(typeof p1Unread.body.unreadCount).toBe('number');

    const p1ReadAll = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(p1ReadAll.status).toBe(200);

    // Admin analytics returns aggregates only, zero individual patient data
    const analyticsRes = await request(app)
      .get('/api/admin/analytics?days=30')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsRes.status).toBe(200);
    const { analytics } = analyticsRes.body;
    expect(typeof analytics.summary.totalAppointments).toBe('number');
    expect(typeof analytics.summary.noShowRatePct).toBe('number');
    expect(Array.isArray(analytics.appointmentsByStatus)).toBe(true);
    expect(Array.isArray(analytics.appointmentsPerDay)).toBe(true);
    const serialized = JSON.stringify(analytics);
    expect(serialized).not.toContain('aarav.patel');
    expect(serialized).not.toContain(patient1Id);
  });

  it('enforces the updated role-by-endpoint access matrix across Phase 3B routes', async () => {
    const fakeUuid = '99999999-9999-4999-8999-999999999999';
    const matrix: Array<{
      method: 'get' | 'post' | 'patch';
      path: string;
      token: string;
      body?: Record<string, unknown>;
      expected: number;
    }> = [
      // Admin analytics
      { method: 'get', path: '/api/admin/analytics', token: '', expected: 401 },
      { method: 'get', path: '/api/admin/analytics', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/admin/analytics', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/admin/analytics', token: adminToken, expected: 200 },

      // Patient profile
      { method: 'get', path: '/api/patient/profile', token: '', expected: 401 },
      { method: 'get', path: '/api/patient/profile', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/patient/profile', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/patient/profile', token: patient1Token, expected: 200 },

      // Prescriptions
      { method: 'get', path: '/api/patient/prescriptions', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/patient/prescriptions', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/patient/prescriptions', token: patient1Token, expected: 200 },
      { method: 'get', path: '/api/doctor/prescriptions', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/doctor/prescriptions', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/doctor/prescriptions', token: doctor1Token, expected: 200 },

      // Medical records (doctor2 has seeded apt with patient1; doctor1 does not)
      { method: 'get', path: '/api/patient/records', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/patient/records', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/patient/records', token: patient1Token, expected: 200 },
      { method: 'get', path: `/api/doctor/patients/${patient1Id}/records`, token: patient1Token, expected: 403 },
      { method: 'get', path: `/api/doctor/patients/${patient1Id}/records`, token: adminToken, expected: 403 },
      { method: 'get', path: `/api/doctor/patients/${patient1Id}/records`, token: doctor1Token, expected: 403 },
      { method: 'get', path: `/api/doctor/patients/${patient1Id}/records`, token: doctor2Token, expected: 200 },

      // Reports download-url (admin rejected by requireRole('patient', 'doctor'))
      { method: 'get', path: `/api/reports/${fakeUuid}/download-url`, token: '', expected: 401 },
      { method: 'get', path: `/api/reports/${fakeUuid}/download-url`, token: adminToken, expected: 403 },

      // Notifications (any authenticated role)
      { method: 'get', path: '/api/notifications', token: '', expected: 401 },
      { method: 'get', path: '/api/notifications', token: patient1Token, expected: 200 },
      { method: 'get', path: '/api/notifications', token: doctor1Token, expected: 200 },
      { method: 'get', path: '/api/notifications', token: adminToken, expected: 200 },

      // Single appointment (patient1 & doctor2 own seededCompletedAptId)
      { method: 'get', path: `/api/appointments/${seededCompletedAptId}`, token: '', expected: 401 },
      { method: 'get', path: `/api/appointments/${seededCompletedAptId}`, token: patient1Token, expected: 200 },
      { method: 'get', path: `/api/appointments/${seededCompletedAptId}`, token: doctor2Token, expected: 200 },
      { method: 'get', path: `/api/appointments/${seededCompletedAptId}`, token: doctor1Token, expected: 403 },
      { method: 'get', path: `/api/appointments/${seededCompletedAptId}`, token: adminToken, expected: 200 },
    ];

    for (const row of matrix) {
      let req = request(app)[row.method](row.path);
      if (row.token) {
        req = req.set('Authorization', `Bearer ${row.token}`);
      }
      if (row.body) {
        req = req.send(row.body);
      }
      const res = await req;
      expect(res.status, `${row.method.toUpperCase()} ${row.path}`).toBe(row.expected);
    }
  });

  it('enforces verified-email booking gate, hides inviteToken by default, lists patient reports, and denies clinical history on merely booked appointments', async () => {
    // 1. Admin doctor creation omits inviteToken by default and in production
    const noTokenRes = await request(app)
      .post('/api/admin/doctors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dr.hidden@clinic.example',
        fullName: 'Dr. Kavita Nair',
        specialty: 'Pediatrics',
        qualifications: 'MBBS, MD',
        licenseNumber: 'SYN-PED-9012',
        experienceYears: 6,
        consultationFeeInr: 700,
      });
    expect(noTokenRes.status).toBe(201);
    expect(noTokenRes.body.inviteToken).toBeUndefined();

    const prodApp = createApp(
      ctx.pool,
      { ...ctx.env, NODE_ENV: 'production', ALLOW_DEV_INVITE_TOKEN_RESPONSE: true },
      { emailProvider, storageProvider },
    );
    const prodNoTokenRes = await request(prodApp)
      .post('/api/admin/doctors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dr.prod.hidden@clinic.example',
        fullName: 'Dr. Vivek Joshi',
        specialty: 'Orthopedics',
        qualifications: 'MBBS, MS',
        licenseNumber: 'SYN-ORT-9013',
        experienceYears: 9,
        consultationFeeInr: 950,
      });
    expect(prodNoTokenRes.status).toBe(201);
    expect(prodNoTokenRes.body.inviteToken).toBeUndefined();

    // 2. Patient 1 lists own uploaded reports via GET /api/patient/reports
    const myReportsRes = await request(app)
      .get('/api/patient/reports?page=1&limit=10')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(myReportsRes.status).toBe(200);
    expect(myReportsRes.body.reports.length).toBeGreaterThanOrEqual(1);
    expect(myReportsRes.body.pagination.total).toBeGreaterThanOrEqual(1);

    // 3. Unverified registered patient is blocked from booking (403 EMAIL_NOT_VERIFIED) until verified
    const beforeRegEmailCount = emailProvider.sent.length;
    const unverifiedReg = await request(app).post('/api/auth/register').send({
      email: 'unverified.booker@patient.example',
      password: 'VerifyFirst!2026',
      fullName: 'Meera Joshi',
      dateOfBirth: '1994-06-21',
      acceptDataProcessing: true,
      acceptTelehealthTerms: true,
    });
    expect(unverifiedReg.status).toBe(201);
    expect(unverifiedReg.body.user.emailVerified).toBe(false);
    const unverifiedToken = unverifiedReg.body.accessToken as string;

    const futureDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const slotsRes = await request(app).get(`/api/doctors/${doctor1Id}/slots?date=${futureDate}&days=7`);
    const openDays = (
      slotsRes.body.days as Array<{ slots: Array<{ slotStart: string; slotEnd: string }> }>
    ).filter((d) => d.slots.length >= 2);
    const slotA = openDays[0].slots[0];
    const slotB = openDays[0].slots[1];

    const blockedBook = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${unverifiedToken}`)
      .send({
        doctorId: doctor1Id,
        slotStart: slotA.slotStart,
        slotEnd: slotA.slotEnd,
        mode: 'video',
        reason: 'Should fail until verified',
      });
    expect(blockedBook.status).toBe(403);
    expect(blockedBook.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // Verify email using token sent at registration, then booking succeeds (201)
    const verifEmail = emailProvider.sent[beforeRegEmailCount];
    const verifToken = verifEmail.text.split(': ').pop()!.trim();
    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: verifToken });
    expect(verifyRes.status).toBe(200);

    const allowedBook = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${unverifiedToken}`)
      .send({
        doctorId: doctor1Id,
        slotStart: slotA.slotStart,
        slotEnd: slotA.slotEnd,
        mode: 'video',
        reason: 'Allowed after verification',
      });
    expect(allowedBook.status).toBe(201);

    // 4. Merely booked appointment gives Doctor1 ZERO access to Patient1 history until confirmed
    const p1BookDoc1 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        doctorId: doctor1Id,
        slotStart: slotB.slotStart,
        slotEnd: slotB.slotEnd,
        mode: 'video',
        reason: 'Booked status access check',
      });
    expect(p1BookDoc1.status).toBe(201);
    const doc1Pat1AptId = p1BookDoc1.body.appointment.id as string;

    const bookedRecordsDenied = await request(app)
      .get(`/api/doctor/patients/${patient1Id}/records`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(bookedRecordsDenied.status).toBe(403);

    const bookedSummaryDenied = await request(app)
      .get(`/api/patients/${patient1Id}/summary`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(bookedSummaryDenied.status).toBe(403);

    // Once Doctor1 confirms the appointment, Doctor1 gets full clinical history access (and read is audited)
    const confirmDoc1 = await request(app)
      .patch(`/api/doctor/appointments/${doc1Pat1AptId}/status`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({ status: 'confirmed' });
    expect(confirmDoc1.status).toBe(200);

    const confirmedRecordsAllowed = await request(app)
      .get(`/api/doctor/patients/${patient1Id}/records`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(confirmedRecordsAllowed.status).toBe(200);
    expect(confirmedRecordsAllowed.body.records.length).toBeGreaterThanOrEqual(1);

    // 5. Doctor profile read, doctor patient reports list, admin date/audit filters, and daily status breakdown
    const docProfileRes = await request(app)
      .get('/api/doctor/profile')
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(docProfileRes.status).toBe(200);
    expect(docProfileRes.body.doctor.specialty).toBeTruthy();

    const docReportsRes = await request(app)
      .get(`/api/doctor/patients/${patient1Id}/reports`)
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(docReportsRes.status).toBe(200);
    expect(docReportsRes.body.reports.length).toBeGreaterThanOrEqual(1);

    const adminDateApts = await request(app)
      .get(`/api/admin/appointments?date=2026-12-02&status=completed`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDateApts.status).toBe(200);
    expect(adminDateApts.body.appointments.length).toBeGreaterThanOrEqual(1);

    const adminAuditFiltered = await request(app)
      .get('/api/admin/audit-logs?actorRole=doctor&action=RECORD_LIST_READ')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAuditFiltered.status).toBe(200);
    expect(adminAuditFiltered.body.logs.length).toBeGreaterThanOrEqual(1);

    const adminAnalytics = await request(app)
      .get('/api/admin/analytics?days=30')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAnalytics.status).toBe(200);
    if (adminAnalytics.body.analytics.appointmentsPerDay.length > 0) {
      expect(adminAnalytics.body.analytics.appointmentsPerDay[0].byStatus).toBeTruthy();
    }
  });
});
