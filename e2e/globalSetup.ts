import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() =>
        addr && typeof addr !== 'string' ? resolve(addr.port) : reject(new Error('No free port')),
      );
    });
  });
}

async function waitForHttp(url: string, timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404 || res.status === 200) return;
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

export default async function globalSetup() {
  const repoRoot = process.cwd();
  const backendDir = path.join(repoRoot, 'backend');
  const frontendDir = path.join(repoRoot, 'frontend');
  const backendReq = createRequire(path.join(backendDir, 'package.json'));

  const EmbeddedPostgres = backendReq('embedded-postgres').default;
  const migrate = backendReq('node-pg-migrate').runner;

  const distImport = (rel: string) =>
    import(pathToFileURL(path.join(backendDir, 'dist', rel)).href);

  const { loadEnv } = await distImport('src/config/env.js');
  const { createDbPool } = await distImport('src/db/pool.js');
  const { DevEmailProvider } = await distImport('src/lib/email.js');
  const { LocalDiskStorageProvider } = await distImport('src/lib/storage.js');
  const { createApp } = await distImport('src/app.js');
  const { seedDatabase } = await distImport('seeds/seed.js');

  const { Client } = backendReq('pg') as typeof import('pg');
  const useExternalPg = Boolean(process.env.CI_POSTGRES_HOST);
  const pgPort = useExternalPg ? Number(process.env.CI_POSTGRES_PORT || '5432') : await getFreePort();
  const pgHost = process.env.CI_POSTGRES_HOST || '127.0.0.1';
  const pgDir = useExternalPg ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-pw-pg-'));
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-pw-uploads-'));
  const e2eArtifactsDir = path.join(repoRoot, '.uploads-e2e');
  fs.mkdirSync(e2eArtifactsDir, { recursive: true });
  const emailCapturePath = path.join(e2eArtifactsDir, 'captured-emails.jsonl');
  fs.writeFileSync(emailCapturePath, '', 'utf8');

  let pg: InstanceType<typeof EmbeddedPostgres> | null = null;
  if (useExternalPg) {
    const adminClient = new Client({
      connectionString: `postgres://postgres:postgres@${pgHost}:${pgPort}/postgres`,
    });
    await adminClient.connect();
    await adminClient.query('DROP DATABASE IF EXISTS "helicare_e2e" WITH (FORCE)');
    await adminClient.query('CREATE DATABASE "helicare_e2e"');
    await adminClient.end();
  } else {
    pg = new EmbeddedPostgres({
      databaseDir: pgDir,
      user: 'postgres',
      password: 'postgres',
      port: pgPort,
      persistent: true,
      onLog: () => {},
    });

    await pg.initialise();
    await pg.start();
    await pg.createDatabase('helicare_e2e');
  }

  const databaseUrl = `postgres://postgres:postgres@${pgHost}:${pgPort}/helicare_e2e`;
  await migrate({
    databaseUrl,
    dir: path.join(backendDir, 'migrations'),
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => {},
  });

  const pool = createDbPool(databaseUrl);
  await seedDatabase(pool);
  await pool.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
     VALUES ('22222222-2222-4222-8222-222222222201', 6, '10:00', '16:00', 30, true),
            ('22222222-2222-4222-8222-222222222201', 0, '10:00', '14:00', 30, true)
     ON CONFLICT DO NOTHING`,
  );

  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
    JWT_ACCESS_SECRET: 'e2e-playwright-secret-key-at-least-32-chars',
    MFA_ENCRYPTION_KEY: 'e2e-playwright-mfa-encryption-key-32ch',
    MFA_ENCRYPTION_KEY_VERSION: 'v1',
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    ALLOW_DEV_INVITE_TOKEN_RESPONSE: 'false',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    LOGIN_RATE_LIMIT_MAX: '500',
    PUBLIC_RATE_LIMIT_WINDOW_MS: '60000',
    PUBLIC_RATE_LIMIT_MAX: '5000',
    UPLOAD_RATE_LIMIT_MAX: '500',
    VIDEO_JOIN_RATE_LIMIT_MAX: '500',
    MFA_RATE_LIMIT_MAX: '500',
    UPLOAD_DIR: uploadDir,
    LOG_LEVEL: 'silent',
  });

  const baseEmail = new DevEmailProvider();
  const capturingEmailProvider = {
    sent: baseEmail.sent,
    async send(msg: { to: string; subject: string; text: string }) {
      fs.appendFileSync(
        emailCapturePath,
        `${JSON.stringify({ at: new Date().toISOString(), ...msg })}\n`,
        'utf8',
      );
      await baseEmail.send(msg);
    },
  };

  const storageProvider = new LocalDiskStorageProvider(uploadDir);
  const app = createApp(pool, env, {
    emailProvider: capturingEmailProvider,
    storageProvider,
  });

  const apiServer = http.createServer(app);
  await new Promise<void>((resolve) => apiServer.listen(4000, '127.0.0.1', () => resolve()));

  const viteBinCandidates = [
    path.join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js'),
    path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
  ];
  const viteBin = viteBinCandidates.find((p) => fs.existsSync(p));
  if (!viteBin) {
    throw new Error(`Could not locate vite CLI in ${viteBinCandidates.join(', ')}`);
  }
  const viteProc = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', '5173', '--strictPort'],
    {
      cwd: frontendDir,
      stdio: 'pipe',
      shell: false,
    },
  );

  try {
    await waitForHttp('http://localhost:5173', 25000);
  } catch (err) {
    if (viteProc.pid) {
      try {
        execFileSync('taskkill', ['/pid', String(viteProc.pid), '/f', '/t'], { stdio: 'ignore' });
      } catch {
        viteProc.kill('SIGKILL');
      }
    }
    await new Promise((r) => apiServer.close(r));
    await pool.end().catch(() => {});
    throw err;
  }

  process.env.E2E_DATABASE_URL = databaseUrl;
  process.env.E2E_EMAIL_LOG_PATH = emailCapturePath;
  process.env.E2E_UPLOAD_DIR = uploadDir;
  process.env.E2E_JWT_SECRET = env.JWT_ACCESS_SECRET;
  process.env.E2E_MFA_KEY = env.MFA_ENCRYPTION_KEY;

  (globalThis as Record<string, unknown>).__E2E_STATE__ = {
    pg,
    pgDir,
    uploadDir,
    pool,
    apiServer,
    viteProc,
  };
}
