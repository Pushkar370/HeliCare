import { loadEnv } from './config/env.js';
import { createDbPool } from './db/pool.js';
import { createApp } from './app.js';

const env = loadEnv();
const pool = createDbPool(env.DATABASE_URL);
const app = createApp(pool, env);

const server = app.listen(env.PORT, () => {
  console.log(`Heli Care API listening on http://localhost:${env.PORT}`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
