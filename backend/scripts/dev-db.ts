import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const dataDir = path.resolve('.local-pgdata');

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: 5432,
  persistent: true,
});

async function main() {
  await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase('helicare');
  } catch {
    // Database already exists on persistent directory
  }
  console.log('Embedded PostgreSQL running at postgres://postgres:postgres@localhost:5432/helicare');
  console.log('Press Ctrl+C to stop.');

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((err) => {
  console.error('Failed to start embedded Postgres:', err);
  process.exit(1);
});
