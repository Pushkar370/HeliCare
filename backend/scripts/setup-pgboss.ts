import { PgBoss } from 'pg-boss';
import { loadEnv } from '../src/config/env.js';

/**
 * Installs / migrates the pg-boss schema and queues using the owner/migration database role
 * BEFORE applying scripts/setup-least-privilege-role.sql for runtime `helicare_app`.
 */
async function main() {
  const env = loadEnv();
  const boss = new PgBoss({
    connectionString: env.DIRECT_DATABASE_URL || env.DATABASE_URL,
    schedule: false,
    supervise: false,
  });
  await boss.start();
  await boss.createQueue('appointment-reminders');
  await boss.createQueue('auth-token-cleanup');
  await boss.createQueue('data-export-jobs');
  await boss.createQueue('retention-cleanup');
  await boss.stop({ graceful: true, timeout: 3000 });
  console.log('pg-boss schema and queues initialized cleanly.');
}

main().catch((err) => {
  console.error('Failed to initialize pg-boss schema:', err);
  process.exit(1);
});
