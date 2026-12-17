import { loadEnv, validateProductionEnv } from './config/env.js';
import { createDbPool } from './db/pool.js';
import { buildEmailProviderFromEnv } from './lib/email.js';
import { buildStorageProviderFromEnv } from './lib/storage.js';
import { createReminderScheduler } from './jobs/reminders.js';

const env = loadEnv();
validateProductionEnv(env);

const useDbSsl = env.DATABASE_SSL ?? env.NODE_ENV === 'production';
const pool = createDbPool(env.DATABASE_URL, { ssl: useDbSsl, max: env.DB_POOL_MAX });
const emailProvider = buildEmailProviderFromEnv(env);
const storageProvider = buildStorageProviderFromEnv(env);
const jobsDatabaseUrl = env.DIRECT_DATABASE_URL || env.DATABASE_URL;

const scheduler = createReminderScheduler(pool, jobsDatabaseUrl, emailProvider, {
  startWorker: true,
  storageProvider,
  appEnv: env.APP_ENV,
  demoResetCron: env.DEMO_RESET_CRON,
  retentionConfig: {
    auditLogsDays: env.RETENTION_AUDIT_LOGS_DAYS,
    notificationsDays: env.RETENTION_NOTIFICATIONS_DAYS,
    expiredTokensDays: env.RETENTION_EXPIRED_TOKENS_DAYS,
    videoRoomsDays: env.RETENTION_VIDEO_ROOMS_DAYS,
    dataExportsDays: env.RETENTION_DATA_EXPORTS_DAYS,
    clinicalAnonymizationDays: env.RETENTION_CLINICAL_ANONYMIZATION_DAYS,
  },
});

async function main() {
  await scheduler.start();
  console.log('Heli Care background worker started (pg-boss reminders & retention).');

  async function shutdown(signal: string) {
    console.log(`Worker received ${signal}, shutting down...`);
    await scheduler.stop();
    await pool.end();
    process.exit(0);
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Worker failed to start:', err);
  process.exit(1);
});
