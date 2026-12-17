import { PgBoss } from 'pg-boss';
import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { buildAppointmentReminderEmail, EmailProvider } from '../lib/email.js';
import { StorageProvider } from '../lib/storage.js';
import { cleanupExpiredRefreshTokens } from '../services/auth.service.js';
import { insertNotification } from '../services/notifications.service.js';
import { RetentionConfig, runRetentionCleanup } from './retention.js';
import { resetDemoEnvironment } from '../services/demo.service.js';
import type { AppEnv } from '../config/env.js';

export const REMINDER_QUEUE = 'appointment-reminders';
export const TOKEN_CLEANUP_QUEUE = 'auth-token-cleanup';
export const RETENTION_CLEANUP_QUEUE = 'retention-cleanup';
export const DEMO_RESET_QUEUE = 'demo-environment-reset';

export type ReminderType = '24h' | '1h';

export interface ReminderJobPayload {
  appointmentId: string;
  reminderType: ReminderType;
  slotStartIso?: string;
}

export interface JobRuntimeStats {
  lastReminderRunAt: string | null;
  lastTokenCleanupRunAt: string | null;
  lastRetentionRunAt: string | null;
  lastDemoResetAt: string | null;
  lastRetentionStatus: 'idle' | 'ok' | 'error';
  lastRetentionError: string | null;
}

export interface ReminderScheduler {
  start(): Promise<void>;
  stop(): Promise<void>;
  isReady(): boolean;
  getRuntimeStats?(): JobRuntimeStats;
  scheduleAppointmentReminders(appointmentId: string, slotStart: Date): Promise<void>;
  cancelAppointmentReminders(appointmentId: string): Promise<number>;
  processReminder(payload: ReminderJobPayload): Promise<{ dispatched: boolean; reason?: string }>;
}

/**
 * Postgres-backed appointment reminder runner using pg-boss (no Redis required).
 * Idempotency is guaranteed twice:
 * 1) pg-boss singletonKey `${appointmentId}:${reminderType}:${slotStartMs}` prevents duplicate queued jobs
 * 2) reminder_dispatches UNIQUE (appointment_id, reminder_type) prevents duplicate sends across restarts
 * Stale jobs from cancelled/rescheduled times are cancelled in pg-boss and rejected on execution.
 */
export function createReminderScheduler(
  pool: Pool,
  databaseUrl: string,
  emailProvider: EmailProvider,
  options: {
    startWorker?: boolean;
    storageProvider?: StorageProvider;
    retentionConfig?: RetentionConfig;
    appEnv?: AppEnv['APP_ENV'];
    demoResetCron?: string;
  } = {},
): ReminderScheduler {
  const boss = new PgBoss({
    connectionString: databaseUrl,
    schedule: false,
    supervise: false,
  });

  let started = false;
  const runtimeStats: JobRuntimeStats = {
    lastReminderRunAt: null,
    lastTokenCleanupRunAt: null,
    lastRetentionRunAt: null,
    lastDemoResetAt: null,
    lastRetentionStatus: 'idle',
    lastRetentionError: null,
  };

  const processReminder = async (
    payload: ReminderJobPayload,
  ): Promise<{ dispatched: boolean; reason?: string }> => {
    return withTransaction(pool, async (client) => {
      const aptRes = await client.query<{
        id: string;
        patient_id: string;
        status: string;
        slot_start: Date;
        patient_email: string;
        doctor_name: string;
      }>(
        `SELECT a.id, a.patient_id, a.status, a.slot_start, u.email AS patient_email, du.full_name AS doctor_name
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
      if (
        payload.slotStartIso &&
        Math.abs(new Date(apt.slot_start).getTime() - new Date(payload.slotStartIso).getTime()) > 1000
      ) {
        return { dispatched: false, reason: 'rescheduled_stale_job' };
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

  const cancelAppointmentReminders = async (appointmentId: string): Promise<number> => {
    if (!started) return 0;
    const pending = await pool.query<{ id: string }>(
      `SELECT id
       FROM pgboss.job
       WHERE name = $1
         AND state IN ('created', 'retry')
         AND data->>'appointmentId' = $2`,
      [REMINDER_QUEUE, appointmentId],
    );
    const ids = pending.rows.map((r) => r.id);
    if (ids.length === 0) return 0;
    await boss.cancel(REMINDER_QUEUE, ids);
    return ids.length;
  };

  return {
    async start() {
      if (started) return;
      await boss.start();
      await boss.createQueue(REMINDER_QUEUE);
      await boss.createQueue(TOKEN_CLEANUP_QUEUE);
      await boss.createQueue(RETENTION_CLEANUP_QUEUE);
      if (options.appEnv === 'demo') {
        await boss.createQueue(DEMO_RESET_QUEUE);
      }
      if (options.startWorker !== false) {
        await boss.work<ReminderJobPayload>(REMINDER_QUEUE, async (jobs) => {
          const list = Array.isArray(jobs) ? jobs : [jobs];
          for (const job of list) {
            await processReminder(job.data);
          }
          runtimeStats.lastReminderRunAt = new Date().toISOString();
        });
        await boss.work(TOKEN_CLEANUP_QUEUE, async () => {
          await cleanupExpiredRefreshTokens(pool);
          runtimeStats.lastTokenCleanupRunAt = new Date().toISOString();
        });
        await boss.schedule(TOKEN_CLEANUP_QUEUE, '0 */6 * * *', {});
        if (options.storageProvider && options.retentionConfig) {
          const storage = options.storageProvider;
          const retentionCfg = options.retentionConfig;
          await boss.work(RETENTION_CLEANUP_QUEUE, async () => {
            try {
              await runRetentionCleanup(pool, storage, retentionCfg);
              runtimeStats.lastRetentionRunAt = new Date().toISOString();
              runtimeStats.lastRetentionStatus = 'ok';
              runtimeStats.lastRetentionError = null;
            } catch (err) {
              runtimeStats.lastRetentionRunAt = new Date().toISOString();
              runtimeStats.lastRetentionStatus = 'error';
              runtimeStats.lastRetentionError = err instanceof Error ? err.name : 'RetentionError';
              throw err;
            }
          });
          await boss.schedule(RETENTION_CLEANUP_QUEUE, '15 3 * * *', {});

          if (options.appEnv === 'demo') {
            await boss.work(DEMO_RESET_QUEUE, async () => {
              await resetDemoEnvironment(pool, storage, 'demo');
              runtimeStats.lastDemoResetAt = new Date().toISOString();
            });
            await boss.schedule(DEMO_RESET_QUEUE, options.demoResetCron ?? '30 20 * * *', {});
          }
        }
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
      const slotStartIso = slotStart.toISOString();

      for (const r of reminders) {
        const sendAt = new Date(slotStart.getTime() - r.offsetMs);
        if (sendAt.getTime() <= Date.now()) continue;
        await boss.sendAfter(
          REMINDER_QUEUE,
          { appointmentId, reminderType: r.type, slotStartIso },
          { singletonKey: `${appointmentId}:${r.type}:${slotStart.getTime()}` },
          sendAt,
        );
      }
    },

    cancelAppointmentReminders,
    processReminder,
    getRuntimeStats() {
      return { ...runtimeStats };
    },
    isReady() {
      return started;
    },
  };
}
