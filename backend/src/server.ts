import { loadEnv } from './config/env.js';
import { createDbPool } from './db/pool.js';
import { DevEmailProvider, ExternalEmailAdapterStub } from './lib/email.js';
import { LocalDiskStorageProvider, S3StorageAdapterStub } from './lib/storage.js';
import { createReminderScheduler } from './jobs/reminders.js';
import { createApp } from './app.js';

const env = loadEnv();
const useDbSsl = env.DATABASE_SSL ?? env.NODE_ENV === 'production';
const pool = createDbPool(env.DATABASE_URL, { ssl: useDbSsl, max: env.DB_POOL_MAX });

const emailProvider =
  env.EMAIL_PROVIDER === 'resend'
    ? new ExternalEmailAdapterStub()
    : new DevEmailProvider({
        logFilePath: env.EMAIL_PROVIDER === 'file' ? '.uploads/dev-emails.log' : undefined,
      });

const storageProvider =
  env.STORAGE_PROVIDER === 's3'
    ? new S3StorageAdapterStub()
    : new LocalDiskStorageProvider(env.UPLOAD_DIR);

const reminderScheduler = env.ENABLE_REMINDER_WORKER
  ? createReminderScheduler(pool, env.DATABASE_URL, emailProvider, {
      startWorker: true,
      storageProvider,
      retentionConfig: {
        auditLogsDays: env.RETENTION_AUDIT_LOGS_DAYS,
        notificationsDays: env.RETENTION_NOTIFICATIONS_DAYS,
        expiredTokensDays: env.RETENTION_EXPIRED_TOKENS_DAYS,
        videoRoomsDays: env.RETENTION_VIDEO_ROOMS_DAYS,
        dataExportsDays: env.RETENTION_DATA_EXPORTS_DAYS,
        clinicalAnonymizationDays: env.RETENTION_CLINICAL_ANONYMIZATION_DAYS,
      },
    })
  : undefined;

const app = createApp(pool, env, { emailProvider, storageProvider, reminderScheduler });

async function start() {
  if (reminderScheduler) {
    await reminderScheduler.start();
  }

  const server = app.listen(env.PORT, () => {
    console.log(`Heli Care API listening on http://localhost:${env.PORT}`);
  });

  async function shutdown(signal: string) {
    console.log(`Received ${signal}, shutting down...`);
    if (reminderScheduler) {
      await reminderScheduler.stop();
    }
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start Heli Care API:', err);
  process.exit(1);
});
