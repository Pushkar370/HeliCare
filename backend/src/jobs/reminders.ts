import { PgBoss } from 'pg-boss';
import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { buildAppointmentReminderEmail, EmailProvider } from '../lib/email.js';
import { insertNotification } from '../services/notifications.service.js';

export const REMINDER_QUEUE = 'appointment-reminders';

export type ReminderType = '24h' | '1h';

export interface ReminderJobPayload {
  appointmentId: string;
  reminderType: ReminderType;
}

export interface ReminderScheduler {
  start(): Promise<void>;
  stop(): Promise<void>;
  scheduleAppointmentReminders(appointmentId: string, slotStart: Date): Promise<void>;
  processReminder(payload: ReminderJobPayload): Promise<{ dispatched: boolean; reason?: string }>;
}

/**
 * Postgres-backed appointment reminder runner using pg-boss (no Redis required).
 * Idempotency is guaranteed twice:
 * 1) pg-boss singletonKey `${appointmentId}:${reminderType}` prevents duplicate queued jobs
 * 2) reminder_dispatches UNIQUE (appointment_id, reminder_type) prevents duplicate sends across restarts
 */
export function createReminderScheduler(
  pool: Pool,
  databaseUrl: string,
  emailProvider: EmailProvider,
  options: { startWorker?: boolean } = {},
): ReminderScheduler {
  const boss = new PgBoss({
    connectionString: databaseUrl,
    schedule: false,
    supervise: false,
  });

  let started = false;

  const processReminder = async (
    payload: ReminderJobPayload,
  ): Promise<{ dispatched: boolean; reason?: string }> => {
    return withTransaction(pool, async (client) => {
      const aptRes = await client.query<{
        id: string;
        patient_id: string;
        status: string;
        patient_email: string;
        doctor_name: string;
      }>(
        `SELECT a.id, a.patient_id, a.status, u.email AS patient_email, du.full_name AS doctor_name
         FROM appointments a
         JOIN users u ON u.id = a.patient_id
         JOIN users du ON du.id = a.doctor_id
         WHERE a.id = $1`,
        [payload.appointmentId],
      );

      const apt = aptRes.rows[0];
      if (!apt) {
        return { dispatched: false, reason: 'appointment_not_found' };
      }
      if (apt.status !== 'booked' && apt.status !== 'confirmed') {
        return { dispatched: false, reason: `status_${apt.status}` };
      }

      // Idempotent guard in PostgreSQL
      const dispatchIns = await client.query(
        `INSERT INTO reminder_dispatches (appointment_id, reminder_type)
         VALUES ($1, $2)
         ON CONFLICT (appointment_id, reminder_type) DO NOTHING
         RETURNING id`,
        [payload.appointmentId, payload.reminderType],
      );
      if (dispatchIns.rowCount === 0) {
        return { dispatched: false, reason: 'already_dispatched' };
      }

      const windowLabel = payload.reminderType === '24h' ? '24 hours' : '1 hour';
      await insertNotification(client, {
        userId: apt.patient_id,
        type: 'appointment_reminder',
        title: `Appointment reminder (${windowLabel})`,
        body: `Your upcoming consultation with ${apt.doctor_name} starts in approximately ${windowLabel}.`,
        metadata: { appointmentId: apt.id, reminderType: payload.reminderType },
      });

      await emailProvider.send(buildAppointmentReminderEmail(apt.patient_email, windowLabel));
      return { dispatched: true };
    });
  };

  return {
    async start() {
      if (started) return;
      await boss.start();
      await boss.createQueue(REMINDER_QUEUE);
      if (options.startWorker !== false) {
        await boss.work<ReminderJobPayload>(REMINDER_QUEUE, async (jobs) => {
          const list = Array.isArray(jobs) ? jobs : [jobs];
          for (const job of list) {
            await processReminder(job.data);
          }
        });
      }
      started = true;
    },

    async stop() {
      if (!started) return;
      await boss.stop({ graceful: true, timeout: 3000 });
      started = false;
    },

    async scheduleAppointmentReminders(appointmentId: string, slotStart: Date) {
      if (!started) return;
      const reminders: Array<{ type: ReminderType; offsetMs: number }> = [
        { type: '24h', offsetMs: 24 * 60 * 60 * 1000 },
        { type: '1h', offsetMs: 60 * 60 * 1000 },
      ];

      for (const r of reminders) {
        const sendAt = new Date(slotStart.getTime() - r.offsetMs);
        if (sendAt.getTime() <= Date.now()) continue;
        await boss.sendAfter(
          REMINDER_QUEUE,
          { appointmentId, reminderType: r.type },
          { singletonKey: `${appointmentId}:${r.type}` },
          sendAt,
        );
      }
    },

    processReminder,
  };
}
