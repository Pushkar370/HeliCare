import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { ReminderScheduler } from '../jobs/reminders.js';

export interface SystemHealthSnapshot {
  version: {
    appVersion: string;
    gitSha: string;
    environment: AppEnv['APP_ENV'];
    nodeVersion: string;
    uptimeSeconds: number;
  };
  database: {
    connected: boolean;
    poolTotal: number;
    poolIdle: number;
    poolWaiting: number;
    poolMax: number;
  };
  jobs: {
    workerEnabled: boolean;
    ready: boolean;
    queueDepth: Record<string, { created: number; retry: number; active: number; failed: number }>;
    totalQueued: number;
    failedJobsCount: number;
    lastReminderRunAt: string | null;
    lastTokenCleanupRunAt: string | null;
    lastRetentionRunAt: string | null;
    lastRetentionStatus: 'idle' | 'ok' | 'error';
    lastDemoResetAt: string | null;
  };
  observability: {
    logLevel: string;
    sentryEnabled: boolean;
    sentryRegion: string | null;
    rateLimitStore: AppEnv['RATE_LIMIT_STORE'];
    storageProvider: AppEnv['STORAGE_PROVIDER'];
    emailProvider: AppEnv['EMAIL_PROVIDER'];
    videoProvider: AppEnv['VIDEO_PROVIDER'];
    malwareScannerConfigured: boolean;
  };
}

/**
 * Collects strictly non-sensitive operational telemetry for the Admin System Health view.
 * Contains zero patient data, clinical text, emails, or tokens.
 */
export function createSystemService(
  pool: Pool,
  env: AppEnv,
  deps: { reminderScheduler?: ReminderScheduler; videoProviderName?: string },
) {
  return {
    async getSystemHealth(): Promise<SystemHealthSnapshot> {
      let connected = false;
      try {
        await pool.query('SELECT 1');
        connected = true;
      } catch {
        connected = false;
      }

      const queueDepth: SystemHealthSnapshot['jobs']['queueDepth'] = {};
      let totalQueued = 0;
      let failedJobsCount = 0;

      if (connected) {
        try {
          const tableCheck = await pool.query<{ present: string | null }>(
            `SELECT to_regclass('pgboss.job')::text AS present`,
          );
          if (tableCheck.rows[0]?.present) {
            const jobRes = await pool.query<{ name: string; state: string; count: string }>(
              `SELECT name, state, count(*)::text AS count
               FROM pgboss.job
               WHERE state IN ('created', 'retry', 'active', 'failed')
               GROUP BY name, state`,
            );
            for (const row of jobRes.rows) {
              const bucket = (queueDepth[row.name] ??= {
                created: 0,
                retry: 0,
                active: 0,
                failed: 0,
              });
              const n = Number(row.count);
              if (row.state === 'created') {
                bucket.created = n;
                totalQueued += n;
              } else if (row.state === 'retry') {
                bucket.retry = n;
                totalQueued += n;
              } else if (row.state === 'active') {
                bucket.active = n;
              } else if (row.state === 'failed') {
                bucket.failed = n;
                failedJobsCount += n;
              }
            }
          }
        } catch {
          // pg-boss schema may not be initialized when ENABLE_REMINDER_WORKER=false
        }
      }

      const runtime = deps.reminderScheduler?.getRuntimeStats?.();

      return {
        version: {
          appVersion: env.APP_BUILD_VERSION,
          gitSha: env.APP_GIT_SHA,
          environment: env.APP_ENV,
          nodeVersion: process.version,
          uptimeSeconds: Math.floor(process.uptime()),
        },
        database: {
          connected,
          poolTotal: pool.totalCount,
          poolIdle: pool.idleCount,
          poolWaiting: pool.waitingCount,
          poolMax: env.DB_POOL_MAX,
        },
        jobs: {
          workerEnabled: env.ENABLE_REMINDER_WORKER,
          ready: Boolean(deps.reminderScheduler?.isReady()),
          queueDepth,
          totalQueued,
          failedJobsCount,
          lastReminderRunAt: runtime?.lastReminderRunAt ?? null,
          lastTokenCleanupRunAt: runtime?.lastTokenCleanupRunAt ?? null,
          lastRetentionRunAt: runtime?.lastRetentionRunAt ?? null,
          lastRetentionStatus: runtime?.lastRetentionStatus ?? 'idle',
          lastDemoResetAt: runtime?.lastDemoResetAt ?? null,
        },
        observability: {
          logLevel: env.LOG_LEVEL,
          sentryEnabled: Boolean(env.SENTRY_DSN),
          sentryRegion: env.SENTRY_DSN ? env.SENTRY_REGION : null,
          rateLimitStore: env.RATE_LIMIT_STORE,
          storageProvider: env.STORAGE_PROVIDER,
          emailProvider: env.APP_ENV === 'demo' ? 'console' : env.EMAIL_PROVIDER,
          videoProvider: (deps.videoProviderName as AppEnv['VIDEO_PROVIDER']) ?? env.VIDEO_PROVIDER,
          malwareScannerConfigured: env.MALWARE_SCANNER === 'allow_unscanned',
        },
      };
    },
  };
}
