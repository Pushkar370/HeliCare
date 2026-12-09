import { loadEnv } from './config/env.js';
import { createDbPool } from './db/pool.js';
import { DevEmailProvider, ExternalEmailAdapterStub } from './lib/email.js';
import { createReminderScheduler } from './jobs/reminders.js';
import { createApp } from './app.js';

const env = loadEnv();
const pool = createDbPool(env.DATABASE_URL);

const emailProvider =
  env.EMAIL_PROVIDER === 'resend'
    ? new ExternalEmailAdapterStub()
    : new DevEmailProvider({
        logFilePath: env.EMAIL_PROVIDER === 'file' ? '.uploads/dev-emails.log' : undefined,
      });

const reminderScheduler = env.ENABLE_REMINDER_WORKER
  ? createReminderScheduler(pool, env.DATABASE_URL, emailProvider, { startWorker: true })
  : undefined;

const app = createApp(pool, env, { emailProvider, reminderScheduler });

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
