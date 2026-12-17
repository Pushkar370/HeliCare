import path from 'node:path';
import { runner as migrate } from 'node-pg-migrate';
import { Client, Pool } from 'pg';
import { loadEnv, AppEnv } from '../../src/config/env.js';
import { createDbPool } from '../../src/db/pool.js';

export interface TestDbContext {
  pool: Pool;
  databaseUrl: string;
  env: AppEnv;
  runMigrations: (direction: 'up' | 'down', count?: number) => Promise<void>;
  cleanup: () => Promise<void>;
}

export async function startTestDb(dbName: string): Promise<TestDbContext> {
  const host = process.env.CI_POSTGRES_HOST || '127.0.0.1';
  const port = process.env.TEST_PG_PORT;
  if (!port) {
    throw new Error('TEST_PG_PORT not set by globalSetup');
  }

  const adminClient = new Client({
    connectionString: `postgres://postgres:postgres@${host}:${port}/postgres`,
  });
  await adminClient.connect();
  await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await adminClient.query(`CREATE DATABASE "${dbName}"`);
  await adminClient.end();

  const databaseUrl = `postgres://postgres:postgres@${host}:${port}/${dbName}`;
  const pool = createDbPool(databaseUrl);

  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '4001',
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
    JWT_ACCESS_SECRET: 'test-jwt-secret-that-is-longer-than-32-characters',
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    LOGIN_RATE_LIMIT_MAX: '30',
    LOG_LEVEL: 'silent',
  });

  const migrationsDir = path.resolve(process.cwd(), 'migrations');

  const runMigrations = async (direction: 'up' | 'down', count?: number) => {
    await migrate({
      databaseUrl,
      dir: migrationsDir,
      direction,
      count,
      migrationsTable: 'pgmigrations',
      log: () => {},
    });
  };

  const cleanup = async () => {
    await pool.end();
  };

  return { pool, databaseUrl, env, runMigrations, cleanup };
}
