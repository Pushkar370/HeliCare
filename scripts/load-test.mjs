import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const repoRoot = process.cwd();
const backendDir = path.join(repoRoot, 'backend');
const backendReq = createRequire(path.join(backendDir, 'package.json'));

const EmbeddedPostgres = backendReq('embedded-postgres').default;
const migrate = backendReq('node-pg-migrate').runner;
const autocannon = backendReq('autocannon');

const distUrl = (relPath) => `file:///${path.join(backendDir, 'dist', relPath).replace(/\\/g, '/')}`;

const { loadEnv } = await import(distUrl('src/config/env.js'));
const { createDbPool } = await import(distUrl('src/db/pool.js'));
const { createApp } = await import(distUrl('src/app.js'));
const { signAccessToken } = await import(distUrl('src/lib/tokens.js'));
const { hashPassword } = await import(distUrl('src/lib/password.js'));
const { seedDatabase } = await import(distUrl('seeds/seed.js'));

function getFreePort() {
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

function runAutocannon(opts) {
  return new Promise((resolve, reject) => {
    autocannon(opts, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

const pgPort = await getFreePort();
const apiPort = await getFreePort();
const pgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-load-pg-'));
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-load-uploads-'));

const pg = new EmbeddedPostgres({
  databaseDir: pgDir,
  user: 'postgres',
  password: 'postgres',
  port: pgPort,
  persistent: true,
  onLog: () => {},
});

let apiServer = null;
let pool = null;
let exitCode = 0;

try {
  console.log('[load] Starting Embedded Postgres 17...');
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('helicare_load');

  const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${pgPort}/helicare_load`;
  await migrate({
    databaseUrl,
    dir: path.join(backendDir, 'migrations'),
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => {},
  });

  pool = createDbPool(databaseUrl);
  await seedDatabase(pool);

  const doc1Id = '22222222-2222-4222-8222-222222222201';
  await pool.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
     VALUES ($1, 0, '09:30', '17:30', 30, true), ($1, 6, '09:30', '17:30', 30, true)
     ON CONFLICT DO NOTHING`,
    [doc1Id],
  );

  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: String(apiPort),
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'load-test-jwt-secret-key-at-least-32-characters',
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    LOGIN_RATE_LIMIT_MAX: '500',
    PUBLIC_RATE_LIMIT_WINDOW_MS: '60000',
    PUBLIC_RATE_LIMIT_MAX: '100000',
    UPLOAD_DIR: uploadDir,
    LOG_LEVEL: 'silent',
  });

  const app = createApp(pool, env);
  apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(apiPort, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${apiPort}`;
  console.log(`[load] API listening at ${baseUrl}`);

  // Provision 50 distinct verified patient users + tokens
  const passwordHash = await hashPassword('LoadPass!2026');
  const tokens = [];
  for (let i = 0; i < 50; i += 1) {
    const res = await pool.query(
      `INSERT INTO users (email, password_hash, role, full_name, email_verified_at)
       VALUES ($1, $2, 'patient', $3, now())
       RETURNING id`,
      [`load.patient.${i}@patient.example`, passwordHash, `Load Patient ${i}`],
    );
    const uid = res.rows[0].id;
    await pool.query(
      `INSERT INTO patient_profiles (user_id, date_of_birth) VALUES ($1, '1993-04-10')`,
      [uid],
    );
    await pool.query(
      `INSERT INTO consents (user_id, consent_type, policy_version, granted)
       VALUES ($1, 'data_processing', 'v1.0', true), ($1, 'telehealth_terms', 'v1.0', true)`,
      [uid],
    );
    tokens.push(signAccessToken({ sub: uid, role: 'patient' }, env.JWT_ACCESS_SECRET, '15m'));
  }

  // Pick a guaranteed open future slot (5 days ahead)
  const targetDay = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const slotsRes = await fetch(
    `${baseUrl}/api/doctors/${doc1Id}/slots?date=${targetDay}&days=2`,
  );
  const slotsJson = await slotsRes.json();
  const openSlot = (slotsJson.days ?? []).flatMap((d) => d.slots ?? [])[0];
  if (!openSlot) {
    throw new Error(`No open slot found on ${targetDay}: ${JSON.stringify(slotsJson)}`);
  }

  const bookingPayload = JSON.stringify({
    doctorId: doc1Id,
    slotStart: openSlot.slotStart,
    slotEnd: openSlot.slotEnd,
    mode: 'video',
    reason: '50-way autocannon contention benchmark',
  });

  // 1. 50 concurrent booking requests racing for 1 identical slot
  let clientSeq = 0;
  const bookingRace = await runAutocannon({
    url: `${baseUrl}/api/appointments`,
    method: 'POST',
    connections: 50,
    amount: 50,
    setupClient(client) {
      const idx = clientSeq % tokens.length;
      clientSeq += 1;
      client.setHeadersAndBody(
        {
          'content-type': 'application/json',
          authorization: `Bearer ${tokens[idx]}`,
        },
        bookingPayload,
      );
    },
  });

  const count201 = bookingRace.statusCodeStats?.['201']?.count ?? 0;
  const count409 = bookingRace.statusCodeStats?.['409']?.count ?? 0;
  const dbRows = await pool.query(
    `SELECT count(*)::int AS cnt FROM appointments WHERE doctor_id = $1 AND slot_start = $2 AND status <> 'cancelled'`,
    [doc1Id, openSlot.slotStart],
  );

  console.log('\n=== LOAD TEST 1: 50 Concurrent Bookings on Single Slot ===');
  console.log(
    JSON.stringify(
      {
        connections: 50,
        totalRequests: 50,
        status201Created: count201,
        status409Conflict: count409,
        errors: bookingRace.errors,
        dbActiveAppointmentsForSlot: dbRows.rows[0].cnt,
        latencyMs: {
          avg: bookingRace.latency.average,
          p50: bookingRace.latency.p50,
          p97_5: bookingRace.latency.p97_5,
          p99: bookingRace.latency.p99,
          max: bookingRace.latency.max,
        },
      },
      null,
      2,
    ),
  );

  if (count201 !== 1 || count409 !== 49 || dbRows.rows[0].cnt !== 1 || bookingRace.errors > 0) {
    throw new Error(
      `Expected exact 1x201 & 49x409 & 1 DB row; got 201=${count201}, 409=${count409}, db=${dbRows.rows[0].cnt}, errors=${bookingRace.errors}`,
    );
  }

  // 2. Read load test: GET /api/doctors
  const listRead = await runAutocannon({
    url: `${baseUrl}/api/doctors?limit=10`,
    method: 'GET',
    connections: 25,
    duration: 5,
  });

  // 3. Read load test: GET /api/doctors/:id/slots
  const slotsRead = await runAutocannon({
    url: `${baseUrl}/api/doctors/${doc1Id}/slots?date=${targetDay}&days=7`,
    method: 'GET',
    connections: 25,
    duration: 5,
  });

  const summarizeRead = (name, r) => ({
    endpoint: name,
    connections: r.connections,
    durationSec: r.duration,
    requestsTotal: r.requests.total,
    reqPerSecAvg: r.requests.average,
    non2xx: r.non2xx,
    errors: r.errors,
    latencyMs: {
      avg: r.latency.average,
      p50: r.latency.p50,
      p97_5: r.latency.p97_5,
      p99: r.latency.p99,
      max: r.latency.max,
    },
  });

  const listSummary = summarizeRead('GET /api/doctors?limit=10', listRead);
  const slotsSummary = summarizeRead('GET /api/doctors/:id/slots', slotsRead);

  console.log('\n=== LOAD TEST 2: Doctor Listing Read Throughput (5s, 25 conn) ===');
  console.log(JSON.stringify(listSummary, null, 2));
  console.log('\n=== LOAD TEST 3: Doctor Slots Read Throughput (5s, 25 conn) ===');
  console.log(JSON.stringify(slotsSummary, null, 2));

  if (listRead.non2xx > 0 || listRead.errors > 0 || slotsRead.non2xx > 0 || slotsRead.errors > 0) {
    throw new Error('Read load tests recorded non-2xx or connection errors');
  }

  console.log('\n[load] All load assertions PASSED.');
} catch (err) {
  console.error('[load] FAILED:', err);
  exitCode = 1;
} finally {
  if (apiServer) await new Promise((r) => apiServer.close(r));
  if (pool) await pool.end().catch(() => {});
  const pgProc = pg.process;
  if (pgProc?.pid) {
    try {
      execFileSync('taskkill', ['/pid', String(pgProc.pid), '/f', '/t'], { stdio: 'ignore' });
    } catch {
      // ignore
    }
  }
  try {
    fs.rmSync(pgDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    fs.rmSync(uploadDir, { recursive: true, force: true });
  } catch {
    // ignore Windows file lock
  }
  process.exit(exitCode);
}
