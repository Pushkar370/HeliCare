import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../seeds/seed.js';
import { hashRefreshToken } from '../src/lib/tokens.js';
import { startTestDb, TestDbContext } from './helpers/testDb.js';

describe('Phase 3A: Doctors, onboarding invites, availability slots (IST/UTC), and appointments', () => {
  let ctx: TestDbContext;
  let app: ReturnType<typeof createApp>;

  let adminToken = '';
  let doctor1Token = '';
  let doctor2Token = '';
  let patient1Token = '';
  let patient2Token = '';

  const doctor1Id = '22222222-2222-4222-8222-222222222201';
  const doctor2Id = '22222222-2222-4222-8222-222222222202';

  beforeAll(async () => {
    ctx = await startTestDb('helicare_phase3a_test');
    await ctx.runMigrations('up');
    await seedDatabase(ctx.pool);
    app = createApp(ctx.pool, {
      ...ctx.env,
      ALLOW_DEV_INVITE_TOKEN_RESPONSE: true,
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
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('invite token allows a newly onboarded doctor to set password once and cannot be reused or used after expiry', async () => {
    // 1. Admin creates a doctor with a fresh invite token
    const createRes = await request(app)
      .post('/api/admin/doctors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dr.meera@clinic.example',
        fullName: 'Dr. Meera Iyer',
        specialty: 'Dermatology',
        qualifications: 'MBBS, DDVL',
        licenseNumber: 'SYN-DRM-7731',
        experienceYears: 8,
        consultationFeeInr: 850,
        languages: ['English', 'Tamil'],
        bio: 'Synthetic dermatology profile.',
        isVerified: true,
        inviteExpiresHours: 24,
      });

    expect(createRes.status).toBe(201);
    const inviteToken = createRes.body.inviteToken as string;
    expect(inviteToken).toBeTruthy();

    // 2. Accept invite works once
    const acceptRes = await request(app).post('/api/auth/accept-invite').send({
      token: inviteToken,
      password: 'DoctorNewPass!2026',
    });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.user.role).toBe('doctor');

    // 3. Reusing the same invite token fails
    const reuseRes = await request(app).post('/api/auth/accept-invite').send({
      token: inviteToken,
      password: 'AnotherPass!2026',
    });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.error.code).toBe('INVITE_ALREADY_USED');

    // 4. Doctor can log in with the newly set password
    const docLogin = await request(app).post('/api/auth/login').send({
      email: 'dr.meera@clinic.example',
      password: 'DoctorNewPass!2026',
    });
    expect(docLogin.status).toBe(200);

    // 5. Expired invite token is rejected
    const expiredCreate = await request(app)
      .post('/api/admin/doctors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dr.expired@clinic.example',
        fullName: 'Dr. Expired',
        specialty: 'ENT',
        qualifications: 'MBBS, MS',
        licenseNumber: 'SYN-ENT-1111',
        experienceYears: 4,
        consultationFeeInr: 600,
      });
    expect(expiredCreate.status).toBe(201);
    const expiredToken = expiredCreate.body.inviteToken as string;

    await ctx.pool.query(
      `UPDATE doctor_invites SET expires_at = now() - interval '1 hour' WHERE token_hash = $1`,
      [hashRefreshToken(expiredToken)],
    );

    const expiredAccept = await request(app).post('/api/auth/accept-invite').send({
      token: expiredToken,
      password: 'DoctorNewPass!2026',
    });
    expect(expiredAccept.status).toBe(400);
    expect(expiredAccept.body.error.code).toBe('INVITE_EXPIRED');
  });

  it('public doctor listing returns patient-safe fields only and reflects verify/deactivate/reactivate', async () => {
    const publicList = await request(app).get('/api/doctors?specialty=Dermatology');
    expect(publicList.status).toBe(200);
    expect(publicList.body.doctors).toHaveLength(1);
    const doc = publicList.body.doctors[0];
    expect(doc.fullName).toBe('Dr. Meera Iyer');
    expect(doc.email).toBeUndefined();
    expect(doc.phone).toBeUndefined();

    // Unverified seeded doctor (SYN-PED-9045) is hidden from public list
    const pedList = await request(app).get('/api/doctors?specialty=Pediatrics');
    expect(pedList.body.doctors).toHaveLength(0);

    // Deactivate Dr. Meera -> hidden from public list and blocked from /me
    const meeraLogin = await request(app).post('/api/auth/login').send({
      email: 'dr.meera@clinic.example',
      password: 'DoctorNewPass!2026',
    });
    const meeraToken = meeraLogin.body.accessToken as string;

    const deact = await request(app)
      .patch(`/api/admin/doctors/${doc.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, currentPassword: 'DemoPass!2026' });
    expect(deact.status).toBe(200);

    const afterDeact = await request(app).get(`/api/doctors/${doc.id}`);
    expect(afterDeact.status).toBe(404);

    const blockedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${meeraToken}`);
    expect(blockedMe.status).toBe(401);

    // Reactivate Dr. Meera -> visible again
    const react = await request(app)
      .patch(`/api/admin/doctors/${doc.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(react.status).toBe(200);

    const afterReact = await request(app).get(`/api/doctors/${doc.id}`);
    expect(afterReact.status).toBe(200);
  });

  it('slot generation respects weekly schedule, time-off exceptions, and Asia/Kolkata midnight boundaries', async () => {
    // Configure Dr. Ananya on a future Tuesday (2030-01-15 is Tuesday, dayOfWeek = 2)
    // with an early-morning IST window 00:00 - 01:30 (crosses UTC day boundary!)
    const putAvail = await request(app)
      .put('/api/doctor/availability')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        rules: [
          { dayOfWeek: 2, startTime: '00:00', endTime: '01:30', slotDurationMin: 30, isActive: true },
          { dayOfWeek: 3, startTime: '09:30', endTime: '11:00', slotDurationMin: 30, isActive: true },
        ],
      });
    expect(putAvail.status).toBe(200);

    // Add time-off overlapping 2030-01-15 00:15 IST to 00:45 IST (which is 2030-01-14T18:45Z to 19:15Z)
    const addOff = await request(app)
      .post('/api/doctor/time-off')
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({
        startAt: '2030-01-14T18:45:00.000Z',
        endAt: '2030-01-14T19:15:00.000Z',
        reason: 'Midnight maintenance / break',
      });
    expect(addOff.status).toBe(201);

    // Query slots starting on 2030-01-15 (Tuesday IST) for 2 days
    const slotsRes = await request(app).get(`/api/doctors/${doctor1Id}/slots?date=2030-01-15&days=2`);
    expect(slotsRes.status).toBe(200);
    expect(slotsRes.body.timezone).toBe('Asia/Kolkata');

    // Tuesday 2030-01-15 IST has 00:00-00:30, 00:30-01:00, 01:00-01:30
    // Time-off knocks out BOTH 00:00-00:30 (18:30Z-19:00Z) and 00:30-01:00 (19:00Z-19:30Z),
    // leaving ONLY 01:00-01:30 IST = 2030-01-14T19:30:00.000Z .. 20:00:00.000Z
    const tueDay = slotsRes.body.days[0];
    expect(tueDay.date).toBe('2030-01-15');
    expect(tueDay.slots).toEqual([
      {
        slotStart: '2030-01-14T19:30:00.000Z',
        slotEnd: '2030-01-14T20:00:00.000Z',
      },
    ]);

    // Wednesday 2030-01-16 IST 09:30-11:00 produces 3 slots
    const wedDay = slotsRes.body.days[1];
    expect(wedDay.date).toBe('2030-01-16');
    expect(wedDay.slots).toHaveLength(3);
  });

  it('handles two simultaneous booking requests for the same slot: one succeeds (201) and one gets 409 SLOT_UNAVAILABLE', async () => {
    const slotStart = '2030-01-16T04:00:00.000Z'; // 09:30 IST on Wed 2030-01-16
    const slotEnd = '2030-01-16T04:30:00.000Z';

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({
          doctorId: doctor1Id,
          slotStart,
          slotEnd,
          mode: 'video',
          reason: 'Concurrent race test A',
        }),
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient2Token}`)
        .send({
          doctorId: doctor1Id,
          slotStart,
          slotEnd,
          mode: 'video',
          reason: 'Concurrent race test B',
        }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.error.code).toBe('SLOT_UNAVAILABLE');
  });

  it('allows a cancelled slot to be rebooked, supports reschedule (>2h), and rejects within 2h cutoff', async () => {
    const slotStart = '2030-01-16T04:30:00.000Z'; // 10:00 IST
    const slotEnd = '2030-01-16T05:00:00.000Z';
    const nextSlotStart = '2030-01-16T05:00:00.000Z'; // 10:30 IST
    const nextSlotEnd = '2030-01-16T05:30:00.000Z';

    const bookRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        doctorId: doctor1Id,
        slotStart,
        slotEnd,
        mode: 'in_clinic',
        reason: 'Checkup',
      });
    expect(bookRes.status).toBe(201);
    const aptId = bookRes.body.appointment.id as string;

    // Reschedule >2h before start succeeds
    const reschedRes = await request(app)
      .patch(`/api/appointments/${aptId}/reschedule`)
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ slotStart: nextSlotStart, slotEnd: nextSlotEnd });
    expect(reschedRes.status).toBe(200);
    expect(reschedRes.body.appointment.slotStart).toBe(nextSlotStart);

    // Cancel >2h before start succeeds
    const cancelRes = await request(app)
      .patch(`/api/appointments/${aptId}/cancel`)
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({ cancellationReason: 'Travel conflict' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.appointment.status).toBe('cancelled');

    // Rebooking the cancelled slot succeeds
    const rebook = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        doctorId: doctor1Id,
        slotStart: nextSlotStart,
        slotEnd: nextSlotEnd,
        mode: 'video',
        reason: 'Rebooked slot',
      });
    expect(rebook.status).toBe(201);

    // Move appointment to 1 hour from now directly in DB to verify 2h cancellation cutoff
    const nearFuture = new Date(Date.now() + 60 * 60 * 1000);
    const nearEnd = new Date(nearFuture.getTime() + 30 * 60 * 1000);
    const nearRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ('33333333-3333-4333-8333-333333333302', $1, $2, $3, 'video', 'booked', 'Soon visit')
       RETURNING id`,
      [doctor2Id, nearFuture.toISOString(), nearEnd.toISOString()],
    );

    const lateCancel = await request(app)
      .patch(`/api/appointments/${nearRes.rows[0].id}/cancel`)
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({});
    expect(lateCancel.status).toBe(400);
    expect(lateCancel.body.error.code).toBe('CANCELLATION_WINDOW_CLOSED');
  });

  it('rejects invalid appointment lifecycle transitions and enforces doctor ownership on status updates', async () => {
    const listRes = await request(app)
      .get('/api/doctor/appointments?status=booked')
      .set('Authorization', `Bearer ${doctor1Token}`);
    expect(listRes.status).toBe(200);
    const aptId = listRes.body.appointments[0].id as string;

    // Doctor 2 cannot update Doctor 1's appointment -> 403
    const wrongDoc = await request(app)
      .patch(`/api/doctor/appointments/${aptId}/status`)
      .set('Authorization', `Bearer ${doctor2Token}`)
      .send({ status: 'confirmed' });
    expect(wrongDoc.status).toBe(403);

    // Invalid jump: booked -> completed -> 400
    const badTransition = await request(app)
      .patch(`/api/doctor/appointments/${aptId}/status`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({ status: 'completed' });
    expect(badTransition.status).toBe(400);
    expect(badTransition.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Starting an appointment far in the future (2030) before the 10-minute window fails with 400 VISIT_WINDOW_NOT_OPEN
    const tooEarlyStart = await request(app)
      .patch(`/api/doctor/appointments/${aptId}/status`)
      .set('Authorization', `Bearer ${doctor1Token}`)
      .send({ status: 'in_progress' });
    expect(tooEarlyStart.status).toBe(400);
    expect(tooEarlyStart.body.error.code).toBe('VISIT_WINDOW_NOT_OPEN');

    // Valid chain inside the active window: booked -> confirmed -> in_progress -> completed
    const activeStart = new Date(Date.now() - 2 * 60 * 1000);
    const activeEnd = new Date(Date.now() + 28 * 60 * 1000);
    const activeAptRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ('33333333-3333-4333-8333-333333333302', $1, $2, $3, 'video', 'booked', 'Active window lifecycle test')
       RETURNING id`,
      [doctor1Id, activeStart.toISOString(), activeEnd.toISOString()],
    );
    const activeAptId = activeAptRes.rows[0].id;

    for (const next of ['confirmed', 'in_progress', 'completed']) {
      const step = await request(app)
        .patch(`/api/doctor/appointments/${activeAptId}/status`)
        .set('Authorization', `Bearer ${doctor1Token}`)
        .send({ status: next });
      expect(step.status).toBe(200);
      expect(step.body.appointment.status).toBe(next);
    }
  });

  it('enforces the role-by-endpoint access matrix across all Phase 3A routes', async () => {
    const fakeUuid = '99999999-9999-4999-8999-999999999999';

    const checks: Array<{
      method: 'get' | 'post' | 'put' | 'patch' | 'delete';
      path: string;
      token: string;
      expected: number;
      body?: Record<string, unknown>;
    }> = [
      // Admin-only routes rejected for patient and doctor
      { method: 'get', path: '/api/admin/doctors', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/admin/doctors', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/admin/appointments', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/admin/appointments', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/admin/appointments', token: adminToken, expected: 200 },

      // Doctor-only routes rejected for patient and admin
      { method: 'get', path: '/api/doctor/availability', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/doctor/availability', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/doctor/appointments', token: patient1Token, expected: 403 },
      { method: 'get', path: '/api/doctor/appointments', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/doctor/availability', token: doctor1Token, expected: 200 },

      // Patient-only routes rejected for doctor and admin
      { method: 'get', path: '/api/patient/appointments', token: doctor1Token, expected: 403 },
      { method: 'get', path: '/api/patient/appointments', token: adminToken, expected: 403 },
      { method: 'get', path: '/api/patient/appointments', token: patient1Token, expected: 200 },
      {
        method: 'post',
        path: '/api/appointments',
        token: doctor1Token,
        expected: 403,
        body: {},
      },
      {
        method: 'patch',
        path: `/api/appointments/${fakeUuid}/cancel`,
        token: doctor1Token,
        expected: 403,
      },

      // Unauthenticated request rejected -> 401
      { method: 'get', path: '/api/patient/appointments', token: '', expected: 401 },
    ];

    for (const c of checks) {
      const req = request(app)[c.method](c.path);
      if (c.token) req.set('Authorization', `Bearer ${c.token}`);
      if (c.body) req.send(c.body);
      const res = await req;
      expect(res.status).toBe(c.expected);
    }

    // Patient 1 cannot see Patient 2's appointments or cancel Patient 2's appointment
    const p1Apts = await request(app)
      .get('/api/patient/appointments')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p2Apts = await request(app)
      .get('/api/patient/appointments')
      .set('Authorization', `Bearer ${patient2Token}`);
    const p1Ids = new Set((p1Apts.body.appointments as Array<{ id: string }>).map((a) => a.id));
    for (const apt of p2Apts.body.appointments as Array<{ id: string }>) {
      expect(p1Ids.has(apt.id)).toBe(false);
    }
    const p2FirstId = (p2Apts.body.appointments as Array<{ id: string }>)[0]?.id;
    if (p2FirstId) {
      const hijackCancel = await request(app)
        .patch(`/api/appointments/${p2FirstId}/cancel`)
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({});
      expect(hijackCancel.status).toBe(403);
    }
  });
});
