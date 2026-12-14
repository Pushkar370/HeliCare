import { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { istDateTimeToUtc, istDateToUtcBounds, utcToIstParts } from '../lib/istTime.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { ReminderScheduler } from '../jobs/reminders.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';
import { insertNotification } from './notifications.service.js';
import { MIN_BOOKING_LEAD_MINUTES } from './doctors.service.js';
import { hasActiveConsent } from './privacy.service.js';

export type AppointmentStatus =
  | 'booked'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export const PATIENT_CANCEL_CUTOFF_HOURS = 2;
export const VISIT_EARLY_JOIN_MINUTES = 10;
export const DEFAULT_VISIT_GRACE_MINUTES = 30;

export function getVisitJoinWindow(
  slotStart: Date | string,
  slotEnd: Date | string,
  graceMinutes: number = DEFAULT_VISIT_GRACE_MINUTES,
) {
  const startMs = new Date(slotStart).getTime();
  const endMs = new Date(slotEnd).getTime();
  return {
    opensAt: new Date(startMs - VISIT_EARLY_JOIN_MINUTES * 60_000),
    closesAt: new Date(endMs + graceMinutes * 60_000),
  };
}

export function assertWithinVisitJoinWindow(
  slotStart: Date | string,
  slotEnd: Date | string,
  now: Date = new Date(),
  graceMinutes: number = DEFAULT_VISIT_GRACE_MINUTES,
) {
  const { opensAt, closesAt } = getVisitJoinWindow(slotStart, slotEnd, graceMinutes);
  const nowMs = now.getTime();
  if (nowMs < opensAt.getTime()) {
    throw new AppError(
      400,
      'VISIT_WINDOW_NOT_OPEN',
      `Consultations can only start from ${VISIT_EARLY_JOIN_MINUTES} minutes before the scheduled slot.`,
    );
  }
  if (nowMs > closesAt.getTime()) {
    throw new AppError(
      400,
      'VISIT_WINDOW_CLOSED',
      'The consultation start window has closed after the post-slot grace period.',
    );
  }
}

export const ALLOWED_DOCTOR_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  booked: ['confirmed', 'in_progress', 'cancelled'],
  confirmed: ['in_progress', 'cancelled', 'no_show'],
  in_progress: ['completed'],
  completed: [],
  cancelled: [],
  no_show: [],
};

interface PgLikeError {
  code?: string;
  constraint?: string;
}

export function createAppointmentsService(
  pool: Pool,
  reminderScheduler?: ReminderScheduler,
  options: { graceMinutes?: number } = {},
) {
  const graceMinutes = options.graceMinutes ?? DEFAULT_VISIT_GRACE_MINUTES;
  /**
   * Validates that [slotStart, slotEnd) is in the future with minimum lead time,
   * matches an active doctor_availability slot boundary in Asia/Kolkata, and does not
   * fall inside doctor_time_off. Final exclusivity is still enforced atomically by
   * PostgreSQL GiST exclusion constraints.
   */
  async function validateSlotEligibility(
    client: PoolClient,
    doctorId: string,
    slotStart: Date,
    slotEnd: Date,
    now: Date,
  ) {
    if (Number.isNaN(slotStart.getTime()) || Number.isNaN(slotEnd.getTime())) {
      throw new AppError(400, 'INVALID_SLOT', 'Invalid slotStart or slotEnd timestamp');
    }
    if (slotEnd.getTime() <= slotStart.getTime()) {
      throw new AppError(400, 'INVALID_SLOT', 'slotEnd must be after slotStart');
    }
    const minStartMs = now.getTime() + MIN_BOOKING_LEAD_MINUTES * 60_000;
    if (slotStart.getTime() < minStartMs) {
      throw new AppError(
        400,
        'LEAD_TIME_NOT_MET',
        `Appointments must be booked at least ${MIN_BOOKING_LEAD_MINUTES} minutes in advance`,
      );
    }

    const docRes = await client.query<{ is_verified: boolean; is_active: boolean }>(
      `SELECT d.is_verified, u.is_active
       FROM doctor_profiles d
       JOIN users u ON u.id = d.user_id
       WHERE d.user_id = $1`,
      [doctorId],
    );
    const doc = docRes.rows[0];
    if (!doc || !doc.is_verified || !doc.is_active) {
      throw new NotFoundError('Doctor is not available for booking');
    }

    const istStart = utcToIstParts(slotStart);
    const availRes = await client.query<{
      start_time: string;
      end_time: string;
      slot_duration_min: number;
    }>(
      `SELECT start_time::text, end_time::text, slot_duration_min
       FROM doctor_availability
       WHERE doctor_id = $1 AND day_of_week = $2 AND is_active = true`,
      [doctorId, istStart.dayOfWeek],
    );

    const slotDurationMs = slotEnd.getTime() - slotStart.getTime();
    let matchesSchedule = false;

    for (const rule of availRes.rows) {
      const ruleDurationMs = rule.slot_duration_min * 60_000;
      if (slotDurationMs !== ruleDurationMs) continue;

      const winStartMs = istDateTimeToUtc(istStart.dateStr, rule.start_time).getTime();
      const winEndMs = istDateTimeToUtc(istStart.dateStr, rule.end_time).getTime();

      if (
        slotStart.getTime() >= winStartMs &&
        slotEnd.getTime() <= winEndMs &&
        (slotStart.getTime() - winStartMs) % ruleDurationMs === 0
      ) {
        matchesSchedule = true;
        break;
      }
    }

    if (!matchesSchedule) {
      throw new AppError(
        400,
        'OUTSIDE_AVAILABILITY',
        'Requested slot does not match the doctor’s open schedule',
      );
    }

    const timeOff = await client.query(
      `SELECT 1 FROM doctor_time_off
       WHERE doctor_id = $1 AND end_at > $2 AND start_at < $3
       LIMIT 1`,
      [doctorId, slotStart.toISOString(), slotEnd.toISOString()],
    );
    if (timeOff.rowCount && timeOff.rowCount > 0) {
      throw new AppError(400, 'DOCTOR_TIME_OFF', 'Doctor is unavailable during the requested time');
    }
  }

  function mapRow(r: Record<string, unknown>) {
    return {
      id: r.id,
      patientId: r.patient_id,
      doctorId: r.doctor_id,
      doctorName: r.doctor_name ?? undefined,
      patientName: r.patient_name ?? undefined,
      specialty: r.specialty ?? undefined,
      slotStart: (r.slot_start as Date).toISOString(),
      slotEnd: (r.slot_end as Date).toISOString(),
      mode: r.mode,
      status: r.status,
      reason: r.reason,
      cancellationReason: r.cancellation_reason ?? null,
      createdAt: (r.created_at as Date).toISOString(),
    };
  }

  return {
    async bookAppointment(
      patientId: string,
      input: {
        doctorId: string;
        slotStart: string;
        slotEnd: string;
        mode: 'video' | 'in_clinic';
        reason: string;
        idempotencyKey?: string;
      },
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      if (input.idempotencyKey) {
        const existing = await pool.query(
          `SELECT * FROM appointments WHERE idempotency_key = $1 AND patient_id = $2`,
          [input.idempotencyKey, patientId],
        );
        if (existing.rows[0]) {
          return mapRow(existing.rows[0]);
        }
      }

      const slotStart = new Date(input.slotStart);
      const slotEnd = new Date(input.slotEnd);

      try {
        const appointment = await withTransaction(pool, async (client) => {
          const patientUserRes = await client.query<{
            email_verified_at: Date | null;
            is_active: boolean;
          }>('SELECT email_verified_at, is_active FROM users WHERE id = $1', [patientId]);
          const patientUser = patientUserRes.rows[0];
          if (!patientUser || !patientUser.is_active || !patientUser.email_verified_at) {
            throw new ForbiddenError(
              'Please verify your email address before booking an appointment.',
              'EMAIL_NOT_VERIFIED',
            );
          }

          const hasDpConsent = await hasActiveConsent(client, patientId, 'data_processing');
          const hasTermsConsent = await hasActiveConsent(client, patientId, 'telehealth_terms');
          if (!hasDpConsent || !hasTermsConsent) {
            throw new ForbiddenError(
              'Required data processing and telehealth terms consents must be active to book an appointment.',
              'CONSENT_REQUIRED',
            );
          }

          await validateSlotEligibility(client, input.doctorId, slotStart, slotEnd, now);

          const ins = await client.query(
            `INSERT INTO appointments
               (patient_id, doctor_id, slot_start, slot_end, mode, status, reason, idempotency_key)
             VALUES ($1, $2, $3, $4, $5, 'booked', $6, $7)
             RETURNING *`,
            [
              patientId,
              input.doctorId,
              slotStart.toISOString(),
              slotEnd.toISOString(),
              input.mode,
              input.reason.trim(),
              input.idempotencyKey ?? null,
            ],
          );

          const created = ins.rows[0];
          await recordAuditLog(client, {
            actorId: patientId,
            actorRole: 'patient',
            action: 'APPOINTMENT_CREATED',
            resourceType: 'appointment',
            resourceId: created.id,
            ipAddress,
            metadata: {
              doctorId: input.doctorId,
              mode: input.mode,
              slotStart: created.slot_start.toISOString(),
            },
          });

          return mapRow(created);
        });
        await reminderScheduler?.scheduleAppointmentReminders(
          appointment.id as string,
          new Date(appointment.slotStart),
        );
        return appointment;
      } catch (err) {
        const pgErr = err as PgLikeError;
        if (pgErr?.code === '23P01') {
          throw new ConflictError(
            'This appointment slot was just booked by someone else. Please pick another time.',
            'SLOT_UNAVAILABLE',
          );
        }
        throw err;
      }
    },

    async listPatientAppointments(
      patientId: string,
      options: { status?: string; page?: number; limit?: number } = {},
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const values: unknown[] = [patientId];
      let where = 'a.patient_id = $1';
      if (options.status) {
        values.push(options.status);
        where += ` AND a.status = $${values.length}`;
      }
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM appointments a WHERE ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT a.*, u.full_name AS doctor_name, d.specialty
         FROM appointments a
         JOIN doctor_profiles d ON d.user_id = a.doctor_id
         JOIN users u ON u.id = a.doctor_id
         WHERE ${where}
         ORDER BY a.slot_start DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );
      return {
        appointments: res.rows.map(mapRow),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async getAppointmentById(
      actor: AuthenticatedUser,
      appointmentId: string,
      ipAddress?: string,
    ) {
      const res = await pool.query(
        `SELECT a.*, du.full_name AS doctor_name, d.specialty, pu.full_name AS patient_name
         FROM appointments a
         JOIN doctor_profiles d ON d.user_id = a.doctor_id
         JOIN users du ON du.id = a.doctor_id
         JOIN users pu ON pu.id = a.patient_id
         WHERE a.id = $1`,
        [appointmentId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundError('Appointment not found');
      }

      if (actor.role === 'patient' && row.patient_id !== actor.id) {
        await recordAuditLog(pool, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'APPOINTMENT_ACCESS_DENIED',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
        });
        throw new ForbiddenError('You can only view your own appointments');
      }

      if (actor.role === 'doctor' && row.doctor_id !== actor.id) {
        await recordAuditLog(pool, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'APPOINTMENT_ACCESS_DENIED',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
        });
        throw new ForbiddenError('Doctors can only view their own appointments');
      }

      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'APPOINTMENT_READ',
        resourceType: 'appointment',
        resourceId: appointmentId,
        ipAddress,
      });

      return mapRow(row);
    },

    async cancelByPatient(
      patientId: string,
      appointmentId: string,
      cancellationReason?: string,
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const updated = await withTransaction(pool, async (client) => {
        const res = await client.query(
          `SELECT * FROM appointments WHERE id = $1`,
          [appointmentId],
        );
        const apt = res.rows[0];
        if (!apt) {
          throw new NotFoundError('Appointment not found');
        }
        if (apt.patient_id !== patientId) {
          throw new ForbiddenError('You can only cancel your own appointments');
        }
        if (apt.status !== 'booked' && apt.status !== 'confirmed') {
          throw new AppError(
            400,
            'INVALID_STATUS_TRANSITION',
            `Cannot cancel an appointment with status '${apt.status}'`,
          );
        }

        const cutoffMs = PATIENT_CANCEL_CUTOFF_HOURS * 60 * 60 * 1000;
        if (new Date(apt.slot_start).getTime() - now.getTime() < cutoffMs) {
          throw new AppError(
            400,
            'CANCELLATION_WINDOW_CLOSED',
            `Patients cannot cancel within ${PATIENT_CANCEL_CUTOFF_HOURS} hours of the start time`,
          );
        }

        const up = await client.query(
          `UPDATE appointments
           SET status = 'cancelled',
               cancelled_by = $1,
               cancellation_reason = $2,
               updated_at = now()
           WHERE id = $3
           RETURNING *`,
          [patientId, cancellationReason?.trim() ?? null, appointmentId],
        );

        await recordAuditLog(client, {
          actorId: patientId,
          actorRole: 'patient',
          action: 'APPOINTMENT_CANCELLED',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
          metadata: { previousStatus: apt.status },
        });

        return mapRow(up.rows[0]);
      });

      await reminderScheduler?.cancelAppointmentReminders(appointmentId);
      return updated;
    },

    async rescheduleByPatient(
      patientId: string,
      appointmentId: string,
      input: { slotStart: string; slotEnd: string },
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const nextStart = new Date(input.slotStart);
      const nextEnd = new Date(input.slotEnd);

      try {
        const updated = await withTransaction(pool, async (client) => {
          const res = await client.query('SELECT * FROM appointments WHERE id = $1', [
            appointmentId,
          ]);
          const apt = res.rows[0];
          if (!apt) {
            throw new NotFoundError('Appointment not found');
          }
          if (apt.patient_id !== patientId) {
            throw new ForbiddenError('You can only reschedule your own appointments');
          }
          if (apt.status !== 'booked' && apt.status !== 'confirmed') {
            throw new AppError(
              400,
              'INVALID_STATUS_TRANSITION',
              `Cannot reschedule an appointment with status '${apt.status}'`,
            );
          }

          const cutoffMs = PATIENT_CANCEL_CUTOFF_HOURS * 60 * 60 * 1000;
          if (new Date(apt.slot_start).getTime() - now.getTime() < cutoffMs) {
            throw new AppError(
              400,
              'RESCHEDULE_WINDOW_CLOSED',
              `Patients cannot reschedule within ${PATIENT_CANCEL_CUTOFF_HOURS} hours of the start time`,
            );
          }

          await validateSlotEligibility(client, apt.doctor_id, nextStart, nextEnd, now);

          const up = await client.query(
            `UPDATE appointments
             SET slot_start = $1,
                 slot_end = $2,
                 status = 'booked',
                 updated_at = now()
             WHERE id = $3
             RETURNING *`,
            [nextStart.toISOString(), nextEnd.toISOString(), appointmentId],
          );

          await client.query('DELETE FROM reminder_dispatches WHERE appointment_id = $1', [
            appointmentId,
          ]);

          await recordAuditLog(client, {
            actorId: patientId,
            actorRole: 'patient',
            action: 'APPOINTMENT_RESCHEDULED',
            resourceType: 'appointment',
            resourceId: appointmentId,
            ipAddress,
            metadata: {
              previousSlotStart: apt.slot_start.toISOString(),
              nextSlotStart: nextStart.toISOString(),
            },
          });

          return mapRow(up.rows[0]);
        });

        await reminderScheduler?.cancelAppointmentReminders(appointmentId);
        await reminderScheduler?.scheduleAppointmentReminders(appointmentId, nextStart);
        return updated;
      } catch (err) {
        const pgErr = err as PgLikeError;
        if (pgErr?.code === '23P01') {
          throw new ConflictError(
            'The new slot conflicts with an existing appointment. Please pick another time.',
            'SLOT_UNAVAILABLE',
          );
        }
        throw err;
      }
    },

    async listDoctorAppointments(
      doctorId: string,
      filters: { status?: string; date?: string; page?: number; limit?: number },
    ) {
      const { page, limit, offset } = normalizePagination(filters.page, filters.limit);
      const values: unknown[] = [doctorId];
      let where = 'a.doctor_id = $1';

      if (filters.status) {
        values.push(filters.status);
        where += ` AND a.status = $${values.length}`;
      }
      if (filters.date) {
        const { startUtc, endUtc } = istDateToUtcBounds(filters.date);
        values.push(startUtc.toISOString(), endUtc.toISOString());
        where += ` AND a.slot_start >= $${values.length - 1} AND a.slot_start < $${values.length}`;
      }

      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM appointments a WHERE ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT a.*, u.full_name AS patient_name
         FROM appointments a
         JOIN users u ON u.id = a.patient_id
         WHERE ${where}
         ORDER BY a.slot_start ASC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );
      return {
        appointments: res.rows.map(mapRow),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async updateStatusByDoctor(
      doctorId: string,
      appointmentId: string,
      nextStatus: AppointmentStatus,
      cancellationReason?: string,
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const updated = await withTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM appointments WHERE id = $1', [
          appointmentId,
        ]);
        const apt = res.rows[0];
        if (!apt) {
          throw new NotFoundError('Appointment not found');
        }
        if (apt.doctor_id !== doctorId) {
          throw new ForbiddenError('Doctors can only update status for their own appointments');
        }

        const currentStatus = apt.status as AppointmentStatus;
        const allowedNext = ALLOWED_DOCTOR_TRANSITIONS[currentStatus] ?? [];
        if (!allowedNext.includes(nextStatus)) {
          const message =
            nextStatus === 'completed'
              ? 'Visit must be started (in progress) before it can be marked completed.'
              : `Transition from '${currentStatus}' to '${nextStatus}' is not allowed`;
          throw new AppError(400, 'INVALID_STATUS_TRANSITION', message);
        }

        if (nextStatus === 'in_progress') {
          assertWithinVisitJoinWindow(apt.slot_start, apt.slot_end, now, graceMinutes);
        }

        const up = await client.query(
          `UPDATE appointments
           SET status = $1,
               cancelled_by = CASE WHEN $1 = 'cancelled' THEN $2 ELSE cancelled_by END,
               cancellation_reason = CASE WHEN $1 = 'cancelled' THEN COALESCE($3, cancellation_reason) ELSE cancellation_reason END,
               updated_at = now()
           WHERE id = $4
           RETURNING *`,
          [nextStatus, doctorId, cancellationReason?.trim() ?? null, appointmentId],
        );

        if (nextStatus === 'in_progress') {
          await insertNotification(client, {
            userId: apt.patient_id,
            type: 'visit_started',
            title: 'Your doctor is ready',
            body:
              apt.mode === 'video'
                ? 'Your video consultation has started. You can now enter the call room.'
                : 'Your consultation has been marked in progress.',
            metadata: { appointmentId, mode: apt.mode },
          });
        }

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'APPOINTMENT_STATUS_CHANGED',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
          metadata: { from: currentStatus, to: nextStatus },
        });

        return mapRow(up.rows[0]);
      });

      if (nextStatus === 'cancelled' || nextStatus === 'no_show') {
        await reminderScheduler?.cancelAppointmentReminders(appointmentId);
      }

      return updated;
    },

    async listAdminAppointments(filters: {
      status?: string;
      doctorId?: string;
      patientId?: string;
      date?: string;
      page?: number;
      limit?: number;
    }) {
      const { page, limit, offset } = normalizePagination(filters.page, filters.limit);
      const conditions: string[] = [];
      const values: unknown[] = [];

      if (filters.status) {
        values.push(filters.status);
        conditions.push(`a.status = $${values.length}`);
      }
      if (filters.doctorId) {
        values.push(filters.doctorId);
        conditions.push(`a.doctor_id = $${values.length}`);
      }
      if (filters.patientId) {
        values.push(filters.patientId);
        conditions.push(`a.patient_id = $${values.length}`);
      }
      if (filters.date) {
        const { startUtc, endUtc } = istDateToUtcBounds(filters.date);
        values.push(startUtc.toISOString(), endUtc.toISOString());
        conditions.push(`a.slot_start >= $${values.length - 1} AND a.slot_start < $${values.length}`);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM appointments a ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT a.*, du.full_name AS doctor_name, d.specialty, pu.full_name AS patient_name
         FROM appointments a
         JOIN doctor_profiles d ON d.user_id = a.doctor_id
         JOIN users du ON du.id = a.doctor_id
         JOIN users pu ON pu.id = a.patient_id
         ${where}
         ORDER BY a.slot_start DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );
      return {
        appointments: res.rows.map(mapRow),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },
  };
}
