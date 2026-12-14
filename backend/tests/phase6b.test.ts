import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { runRetentionCleanup } from '../src/jobs/retention.js';
import { hashPassword } from '../src/lib/password.js';
import { LocalDiskStorageProvider } from '../src/lib/storage.js';
import {
  buildMfaKeyRing,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpCode,
  parseEncryptedMfaPayload,
  rotateEncryptedMfaSecret,
} from '../src/lib/totp.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 6B: Privacy, Consent, MFA, Data Rights, Minimization & Retention', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;
  let storage: LocalDiskStorageProvider;

  let adminId: string;
  let adminToken: string;
  let adminMfaSecret: string;

  let doctorId: string;
  let doctorToken: string;
  let doctorMfaSecret: string;
  let doctorRecoveryCodes: string[] = [];

  let patient1Id: string;
  let patient1Token: string;
  let patient2Id: string;
  let patient2Token: string;

  let liveVideoAptId: string;
  let recordId: string;
  let issuedRxId: string;
  let reportId: string;
  let patient1ExportId: string;
  let replayLoginChallengeToken: string;

  const uploadDir = path.resolve(process.cwd(), '.uploads-test-phase6b');

  beforeAll(async () => {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    ctx = await startTestDb('helicare_phase6b_test');
    await ctx.runMigrations('up');

    storage = new LocalDiskStorageProvider(uploadDir);
    const testEnv = {
      ...ctx.env,
      UPLOAD_DIR: uploadDir,
      LOGIN_RATE_LIMIT_MAX: 200,
      MFA_RATE_LIMIT_MAX: 50,
    };
    app = createApp(ctx.pool, testEnv, { storageProvider: storage });

    const adminHash = await hashPassword('AdminPhase6b!2026');
    const aRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, full_name, is_active, email_verified_at)
       VALUES ('p6b.admin@clinic.example', $1, 'admin', 'Privacy Admin', true, now())
       RETURNING id`,
      [adminHash],
    );
    adminId = aRes.rows[0].id;
    const aLogin = await request(app).post('/api/auth/login').send({
      email: 'p6b.admin@clinic.example',
      password: 'AdminPhase6b!2026',
    });
    expect(aLogin.status).toBe(200);
    expect(aLogin.body.user.mfaSetupRequired).toBe(true);
    adminToken = aLogin.body.accessToken as string;

    const docHash = await hashPassword('DoctorPhase6b!2026');
    const dRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, full_name, is_active, email_verified_at)
       VALUES ('p6b.doc@clinic.example', $1, 'doctor', 'Dr. Privacy Rao', true, now())
       RETURNING id`,
      [docHash],
    );
    doctorId = dRes.rows[0].id;
    await ctx.pool.query(
      `INSERT INTO doctor_profiles (user_id, specialty, qualifications, license_number, experience_years, consultation_fee_inr, languages, bio, is_verified)
       VALUES ($1, 'General Medicine', 'MBBS, MD', 'KMC-98765', 10, 800, ARRAY['English', 'Hindi'], 'Verified telehealth clinician.', true)`,
      [doctorId],
    );
    for (let d = 0; d <= 6; d += 1) {
      await ctx.pool.query(
        `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
         VALUES ($1, $2, '00:00', '24:00', 30, true)`,
        [doctorId, d],
      );
    }
    const dLogin = await request(app).post('/api/auth/login').send({
      email: 'p6b.doc@clinic.example',
      password: 'DoctorPhase6b!2026',
    });
    expect(dLogin.status).toBe(200);
    expect(dLogin.body.user.mfaSetupRequired).toBe(true);
    doctorToken = dLogin.body.accessToken as string;

    for (const [idx, email, name] of [
      [1, 'p6b.p1@patient.example', 'Priya DataOwner'],
      [2, 'p6b.p2@patient.example', 'Karan OtherPatient'],
    ] as const) {
      const reg = await request(app).post('/api/auth/register').send({
        email,
        password: 'PatientPhase6b!2026',
        fullName: name,
        dateOfBirth: '1992-08-19',
        phone: '9888877771',
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
      });
      expect(reg.status).toBe(201);
      expect(reg.body.user.mfaSetupRequired).toBe(false);
      await ctx.pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [
        reg.body.user.id,
      ]);
      const login = await request(app).post('/api/auth/login').send({
        email,
        password: 'PatientPhase6b!2026',
      });
      if (idx === 1) {
        patient1Id = reg.body.user.id as string;
        patient1Token = login.body.accessToken as string;
      } else {
        patient2Id = reg.body.user.id as string;
        patient2Token = login.body.accessToken as string;
      }
    }

    await request(app)
      .patch('/api/patient/profile')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ bloodGroup: 'B+', allergies: 'Sulfa drugs' });

    const nowMs = Date.now();
    const aptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, $3, $4, 'video', 'confirmed', 'Phase 6B privacy check')
       RETURNING id`,
      [
        patient1Id,
        doctorId,
        new Date(nowMs - 2 * 60_000).toISOString(),
        new Date(nowMs + 28 * 60_000).toISOString(),
      ],
    );
    liveVideoAptId = aptRes.rows[0].id;

    const recRes = await request(app)
      .post('/api/doctor/records')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        appointmentId: liveVideoAptId,
        recordType: 'consultation_note',
        title: 'Confidential clinical note',
        diagnosis: 'Acute sinusitis',
        clinicalNotes: 'Prescribed nasal saline spray for 7 days.',
      });
    expect(recRes.status).toBe(201);
    recordId = recRes.body.record.id as string;

    const rxDraft = await request(app)
      .post('/api/doctor/prescriptions')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        appointmentId: liveVideoAptId,
        diagnosis: 'Acute sinusitis',
        items: [
          {
            medicationName: 'Xylometazoline Drops',
            dosage: '2 drops',
            frequency: 'Twice daily',
            duration: '5 days',
          },
        ],
      });
    expect(rxDraft.status).toBe(201);
    issuedRxId = rxDraft.body.prescription.id as string;
    await request(app)
      .post(`/api/doctor/prescriptions/${issuedRxId}/issue`)
      .set('Authorization', `Bearer ${doctorToken}`);

    const repRes = await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient1Token}`)
      .field('appointmentId', liveVideoAptId)
      .attach('file', Buffer.from('%PDF-1.4\n%Patient1LabReport'), {
        filename: 'sinus-scan.pdf',
        contentType: 'application/pdf',
      });
    expect(repRes.status).toBe(201);
    reportId = repRes.body.report.id as string;

    await request(app)
      .post('/api/reports/upload')
      .set('Authorization', `Bearer ${patient2Token}`)
      .attach('file', Buffer.from('%PDF-1.4\n%Patient2PrivateReport'), {
        filename: 'p2-secret-other.pdf',
        contentType: 'application/pdf',
      });
  });

  afterAll(async () => {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    await ctx.cleanup();
  });

  it('enrolls TOTP MFA with AES-256-GCM encrypted key-versioned secret at rest', async () => {
    const aSetup = await request(app)
      .post('/api/auth/mfa/setup')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aSetup.status).toBe(200);
    adminMfaSecret = aSetup.body.manualSecret as string;
    expect(adminMfaSecret).toMatch(/^[A-Z2-7]{20,}$/);

    const aVerify = await request(app)
      .post('/api/auth/mfa/verify-setup')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: generateTotpCode(adminMfaSecret) });
    expect(aVerify.status).toBe(200);
    expect(aVerify.body.enabled).toBe(true);
    expect(aVerify.body.recoveryCodes).toHaveLength(8);

    const dSetup = await request(app)
      .post('/api/auth/mfa/setup')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(dSetup.status).toBe(200);
    doctorMfaSecret = dSetup.body.manualSecret as string;

    const dbSec = await ctx.pool.query<{ mfa_secret_enc: string }>(
      'SELECT mfa_secret_enc FROM users WHERE id = $1',
      [doctorId],
    );
    expect(dbSec.rows[0].mfa_secret_enc).not.toBe(doctorMfaSecret);
    expect(dbSec.rows[0].mfa_secret_enc.startsWith('v1:')).toBe(true);

    const dVerify = await request(app)
      .post('/api/auth/mfa/verify-setup')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ code: generateTotpCode(doctorMfaSecret) });
    expect(dVerify.status).toBe(200);
    doctorRecoveryCodes = dVerify.body.recoveryCodes as string[];
  });

  it('requires MFA login challenge before issuing tokens and rejects challenge JWTs as Bearer auth', async () => {
    const chalLogin = await request(app).post('/api/auth/login').send({
      email: 'p6b.doc@clinic.example',
      password: 'DoctorPhase6b!2026',
    });
    expect(chalLogin.status).toBe(200);
    expect(chalLogin.body.mfaRequired).toBe(true);
    expect(chalLogin.body.accessToken).toBeUndefined();
    replayLoginChallengeToken = chalLogin.body.mfaChallengeToken as string;

    const badBearer = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${replayLoginChallengeToken}`);
    expect(badBearer.status).toBe(401);
  });

  it('prevents TOTP replay within the same 30-second time window', async () => {
    // Shift mfa_last_used_step back by 1 step so the current window code succeeds on first attempt
    const currentStep = Math.floor(Date.now() / 1000 / 30);
    await ctx.pool.query('UPDATE users SET mfa_last_used_step = $1 WHERE id = $2', [
      currentStep - 1,
      doctorId,
    ]);

    const currentCode = generateTotpCode(doctorMfaSecret);
    const firstUse = await request(app).post('/api/auth/mfa/challenge').send({
      challengeToken: replayLoginChallengeToken,
      code: currentCode,
    });
    expect(firstUse.status).toBe(200);
    expect(firstUse.body.accessToken).toBeTruthy();

    // Replay the exact same 6-digit code in the same 30s step -> rejected & audited
    const freshChallenge = await request(app).post('/api/auth/login').send({
      email: 'p6b.doc@clinic.example',
      password: 'DoctorPhase6b!2026',
    });
    const replayAttempt = await request(app).post('/api/auth/mfa/challenge').send({
      challengeToken: freshChallenge.body.mfaChallengeToken,
      code: currentCode,
    });
    expect(replayAttempt.status).toBe(401);

    const audit = await ctx.pool.query(
      `SELECT 1 FROM audit_logs WHERE actor_id = $1 AND action = 'MFA_REPLAY_BLOCKED'`,
      [doctorId],
    );
    expect(audit.rowCount).toBeGreaterThanOrEqual(1);
  });

  it('rate-limits wrong MFA verification codes with 429 RATE_LIMITED', async () => {
    const tightMfaApp = createApp(ctx.pool, {
      ...ctx.env,
      UPLOAD_DIR: uploadDir,
      MFA_RATE_LIMIT_MAX: 2,
    });
    for (let i = 0; i < 2; i += 1) {
      const w = await request(tightMfaApp).post('/api/auth/mfa/challenge').send({
        challengeToken: replayLoginChallengeToken,
        code: '000000',
      });
      expect(w.status).toBe(401);
    }
    const limited = await request(tightMfaApp).post('/api/auth/mfa/challenge').send({
      challengeToken: replayLoginChallengeToken,
      code: '000000',
    });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('accepts a recovery code once and rejects reuse (single-use recovery code)', async () => {
    const chal1 = await request(app).post('/api/auth/login').send({
      email: 'p6b.doc@clinic.example',
      password: 'DoctorPhase6b!2026',
    });
    const rcOk = await request(app).post('/api/auth/mfa/challenge').send({
      challengeToken: chal1.body.mfaChallengeToken,
      code: doctorRecoveryCodes[0],
    });
    expect(rcOk.status).toBe(200);
    expect(rcOk.body.accessToken).toBeTruthy();

    const chal2 = await request(app).post('/api/auth/login').send({
      email: 'p6b.doc@clinic.example',
      password: 'DoctorPhase6b!2026',
    });
    const rcReuse = await request(app).post('/api/auth/mfa/challenge').send({
      challengeToken: chal2.body.mfaChallengeToken,
      code: doctorRecoveryCodes[0],
    });
    expect(rcReuse.status).toBe(401);
  });

  it('rotates MFA encryption keys transparently using key versioning', () => {
    const keyV1 = 'old-mfa-encryption-key-v1-32-characters-long';
    const keyV2 = 'new-mfa-encryption-key-v2-32-characters-long';

    const encryptedV1 = encryptMfaSecret('JBSWY3DPEHPK3PXP', keyV1, 'v1');
    expect(parseEncryptedMfaPayload(encryptedV1).version).toBe('v1');

    const ringV2 = buildMfaKeyRing(keyV2, 'v2', `v1:${keyV1}`);
    expect(decryptMfaSecret(encryptedV1, ringV2)).toBe('JBSWY3DPEHPK3PXP');

    const rotatedV2 = rotateEncryptedMfaSecret(encryptedV1, ringV2);
    expect(parseEncryptedMfaPayload(rotatedV2).version).toBe('v2');
    expect(decryptMfaSecret(rotatedV2, ringV2)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('requires re-authentication and MFA for admin doctor MFA reset and audits the reset', async () => {
    const missingTotp = await request(app)
      .post(`/api/admin/doctors/${doctorId}/mfa-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ currentPassword: 'AdminPhase6b!2026' });
    expect(missingTotp.status).toBe(403);
    expect(missingTotp.body.error.code).toBe('MFA_REQUIRED');

    // Reset replay step cleanly so admin code can run reliably regardless of timing
    await ctx.pool.query('UPDATE users SET mfa_last_used_step = NULL WHERE id = $1', [adminId]);

    const okReset = await request(app)
      .post(`/api/admin/doctors/${doctorId}/mfa-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentPassword: 'AdminPhase6b!2026',
        totpCode: generateTotpCode(adminMfaSecret),
      });
    expect(okReset.status).toBe(200);
    expect(okReset.body.reset).toBe(true);

    const resetAudit = await ctx.pool.query(
      `SELECT 1 FROM audit_logs WHERE action = 'ADMIN_DOCTOR_MFA_RESET' AND resource_id = $1`,
      [doctorId],
    );
    expect(resetAudit.rowCount).toBeGreaterThanOrEqual(1);
  });

  it('blocks video join without video_consultation consent and allows join after consent grant', async () => {
    const deniedVideo = await request(app)
      .post(`/api/appointments/${liveVideoAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(deniedVideo.status).toBe(403);
    expect(deniedVideo.body.error.code).toBe('VIDEO_CONSENT_REQUIRED');

    const grantRes = await request(app)
      .post('/api/patient/consents')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ consentType: 'video_consultation', policyVersion: 'v1.0' });
    expect(grantRes.status).toBe(200);
    expect(grantRes.body.current.video_consultation.granted).toBe(true);

    const allowedVideo = await request(app)
      .post(`/api/appointments/${liveVideoAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(allowedVideo.status).toBe(200);
    expect(allowedVideo.body.doctorLicenseNumber).toBe('KMC-98765');
    expect(allowedVideo.body.recordingEnabled).toBe(false);
  });

  it('blocks appointment booking and video join when required consent is withdrawn and audits history', async () => {
    await request(app)
      .post('/api/patient/consents/video_consultation/withdraw')
      .set('Authorization', `Bearer ${patient1Token}`);

    const blockedVideo = await request(app)
      .post(`/api/appointments/${liveVideoAptId}/video/join`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(blockedVideo.status).toBe(403);
    expect(blockedVideo.body.error.code).toBe('VIDEO_CONSENT_REQUIRED');

    await request(app)
      .post('/api/patient/consents/telehealth_terms/withdraw')
      .set('Authorization', `Bearer ${patient1Token}`);

    const tomorrowUtc = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const slotRes = await request(app).get(`/api/doctors/${doctorId}/slots?date=${tomorrowUtc}&days=1`);
    const slot = slotRes.body.days[0].slots[0] as { slotStart: string; slotEnd: string };

    const blockedBook = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        doctorId,
        slotStart: slot.slotStart,
        slotEnd: slot.slotEnd,
        mode: 'video',
        reason: 'Should fail without telehealth consent',
      });
    expect(blockedBook.status).toBe(403);
    expect(blockedBook.body.error.code).toBe('CONSENT_REQUIRED');

    const cAudits = await ctx.pool.query(
      `SELECT action FROM audit_logs WHERE actor_id = $1 AND action IN ('CONSENT_GRANTED', 'CONSENT_WITHDRAWN')`,
      [patient1Id],
    );
    expect(cAudits.rowCount).toBeGreaterThanOrEqual(3);
  });

  it('requires re-authentication (password, or MFA code if enrolled) to request a data export', async () => {
    const missingReauth = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ requestType: 'export', details: 'Missing password check' });
    expect(missingReauth.status).toBe(403);
    expect(missingReauth.body.error.code).toBe('REAUTH_REQUIRED');

    const wrongReauth = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        requestType: 'export',
        details: 'Wrong password check',
        currentPassword: 'WrongPassword!2026',
      });
    expect(wrongReauth.status).toBe(403);
    expect(wrongReauth.body.error.code).toBe('REAUTH_REQUIRED');
  });

  it("generates a data export containing only the requester's data", async () => {
    const expCreate = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        requestType: 'export',
        details: 'Annual personal backup',
        currentPassword: 'PatientPhase6b!2026',
      });
    expect(expCreate.status).toBe(201);
    patient1ExportId = expCreate.body.request.id as string;

    const p2Forbidden = await request(app)
      .get(`/api/patient/data-requests/${patient1ExportId}/download-url`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(p2Forbidden.status).toBe(403);

    const dlUrlRes = await request(app)
      .get(`/api/patient/data-requests/${patient1ExportId}/download-url`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(dlUrlRes.status).toBe(200);

    const fileRes = await request(app).get(dlUrlRes.body.downloadUrl as string);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['x-content-type-options']).toBe('nosniff');
    expect(fileRes.headers['cache-control']).toBe('private, no-store');

    const parsedExport = JSON.parse(fileRes.text) as {
      summaryText: string;
      patientProfile: { email: string };
      medicalRecords: Array<{ title: string }>;
    };
    expect(parsedExport.summaryText).toContain('Priya DataOwner');
    expect(parsedExport.patientProfile.email).toBe('p6b.p1@patient.example');
    expect(parsedExport.medicalRecords.some((m) => m.title === 'Confidential clinical note')).toBe(true);
    expect(JSON.stringify(parsedExport)).not.toContain('p2-secret-other.pdf');
    expect(JSON.stringify(parsedExport)).not.toContain('p6b.p2@patient.example');
  });

  it('expires data export download links after download_expires_at', async () => {
    await ctx.pool.query(
      `UPDATE patient_data_requests SET download_expires_at = now() - interval '1 hour' WHERE id = $1`,
      [patient1ExportId],
    );
    const expUrlAttempt = await request(app)
      .get(`/api/patient/data-requests/${patient1ExportId}/download-url`)
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(expUrlAttempt.status).toBe(410);
    expect(expUrlAttempt.body.error.code).toBe('EXPORT_EXPIRED');
  });

  it('prevents Admin from reading clinical content on any route (data minimization)', async () => {
    const summaryRes = await request(app)
      .get(`/api/patients/${patient1Id}/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.patient).toEqual({
      userId: patient1Id,
      fullName: 'Priya DataOwner',
      isActive: true,
      anonymized: false,
    });
    expect(summaryRes.body.patient.bloodGroup).toBeUndefined();
    expect(summaryRes.body.patient.allergies).toBeUndefined();
    expect(summaryRes.body.patient.dateOfBirth).toBeUndefined();

    for (const pathItem of [
      `/api/records/${recordId}`,
      `/api/doctor/patients/${patient1Id}/records`,
      `/api/doctor/patients/${patient1Id}/reports`,
      `/api/prescriptions/${issuedRxId}`,
      `/api/reports/${reportId}/download-url`,
      '/api/patient/records',
      '/api/patient/prescriptions',
    ]) {
      const r = await request(app).get(pathItem).set('Authorization', `Bearer ${adminToken}`);
      expect(r.status).toBe(403);
    }

    const legalRes = await request(app).get('/api/legal/notice');
    expect(legalRes.status).toBe(200);
    expect(legalRes.body.cookies.essentialOnly).toBe(true);
  });

  it('reviews correction and erasure requests and runs idempotent retention cleanup without touching in-window records', async () => {
    const corrReq = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({ requestType: 'correction', details: 'Update DOB typo' });
    expect(corrReq.status).toBe(201);

    const erasureReq = await request(app)
      .post('/api/patient/data-requests')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({ requestType: 'erasure', details: 'Closing my demo account' });
    expect(erasureReq.status).toBe(201);
    const erasureId = erasureReq.body.request.id as string;

    await ctx.pool.query('UPDATE users SET mfa_last_used_step = NULL WHERE id = $1', [adminId]);
    const approveErasure = await request(app)
      .patch(`/api/admin/data-requests/${erasureId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'completed',
        adminNotes: 'Approved per patient request; clinical retention applies.',
        currentPassword: 'AdminPhase6b!2026',
        totpCode: generateTotpCode(adminMfaSecret),
      });
    expect(approveErasure.status).toBe(200);
    expect(approveErasure.body.erasureAfter).toBeTruthy();

    await ctx.pool.query(
      `INSERT INTO notifications (user_id, type, title, body, created_at)
       VALUES ($1, 'system', 'Old notification', 'Expired', now() - interval '120 days'),
              ($1, 'system', 'Fresh notification', 'Keep me', now() - interval '10 days')`,
      [patient1Id],
    );
    await ctx.pool.query(
      `UPDATE patient_data_requests
       SET download_expires_at = now() - interval '10 days'
       WHERE id = $1`,
      [patient1ExportId],
    );

    const cfg = {
      auditLogsDays: 2555,
      notificationsDays: 90,
      expiredTokensDays: 7,
      videoRoomsDays: 30,
      dataExportsDays: 7,
      clinicalAnonymizationDays: 2555,
    };
    const pass1 = await runRetentionCleanup(ctx.pool, storage, cfg);
    expect(pass1.notificationsDeleted).toBeGreaterThanOrEqual(1);
    expect(pass1.exportFilesPurged).toBe(1);
    expect(pass1.accountsAnonymized).toBe(0);

    const freshNotifLeft = await ctx.pool.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND title = 'Fresh notification'`,
      [patient1Id],
    );
    expect(freshNotifLeft.rowCount).toBe(1);

    const pass2 = await runRetentionCleanup(ctx.pool, storage, cfg);
    expect(pass2.notificationsDeleted).toBe(0);
    expect(pass2.exportFilesPurged).toBe(0);
    expect(pass2.accountsAnonymized).toBe(0);

    await ctx.pool.query(
      `UPDATE patient_data_requests SET erasure_after = now() - interval '1 day' WHERE id = $1`,
      [erasureId],
    );
    const pass3 = await runRetentionCleanup(ctx.pool, storage, cfg);
    expect(pass3.accountsAnonymized).toBe(1);

    const anonCheck = await ctx.pool.query<{ email: string; full_name: string; anonymized_at: Date | null }>(
      'SELECT email, full_name, anonymized_at FROM users WHERE id = $1',
      [patient2Id],
    );
    expect(anonCheck.rows[0].full_name).toBe('Anonymized Patient');
    expect(anonCheck.rows[0].email).toContain('@redacted.invalid');
    expect(anonCheck.rows[0].anonymized_at).not.toBeNull();
  });
});
