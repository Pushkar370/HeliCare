import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runner as runPgMigrations } from 'node-pg-migrate';
import { Pool } from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

interface QueryBenchmarkCase {
  name: string;
  sql: string;
  params: unknown[];
}

async function runExplainAnalyze(pool: Pool, query: QueryBenchmarkCase) {
  const res = await pool.query<{ 'QUERY PLAN': Array<Record<string, unknown>> }>(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.sql}`,
    query.params,
  );
  const root = res.rows[0]?.['QUERY PLAN']?.[0] as {
    'Execution Time'?: number;
    'Planning Time'?: number;
    Plan?: { 'Node Type'?: string; 'Index Name'?: string; Plans?: Array<{ 'Node Type'?: string; 'Index Name'?: string }> };
  };
  const collectNodes = (node: Record<string, unknown> | undefined, acc: string[] = []): string[] => {
    if (!node) return acc;
    const nt = String(node['Node Type'] ?? '');
    const idx = node['Index Name'] ? `(${String(node['Index Name'])})` : '';
    acc.push(`${nt}${idx}`);
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) {
        collectNodes(child as Record<string, unknown>, acc);
      }
    }
    return acc;
  };
  return {
    name: query.name,
    executionTimeMs: Number((root?.['Execution Time'] ?? 0).toFixed(3)),
    planningTimeMs: Number((root?.['Planning Time'] ?? 0).toFixed(3)),
    planSummary: collectNodes(root?.Plan as unknown as Record<string, unknown>).slice(0, 4).join(' -> '),
  };
}

async function run() {
  const dataDir = path.join(os.tmpdir(), `helicare-bench-pg-${process.pid}-${Date.now()}`);
  const port = 56432 + Math.floor(Math.random() * 1000);
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'benchpassword',
    port,
    persistent: false,
  });

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('helicare_bench');
    const dbUrl = `postgres://postgres:benchpassword@127.0.0.1:${port}/helicare_bench`;

    // Apply all migrations EXCEPT the final Phase 9B performance migration first
    const baselineSteps = 8; // migrations 1..8 (up through phase9a)
    await runPgMigrations({
      databaseUrl: dbUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'up',
      count: baselineSteps,
      log: () => {},
    });

    const pool = new Pool({ connectionString: dbUrl });

    // Generate 50k appointments, 50k audit logs, 20k notifications cleanly via generate_series
    await pool.query(`
      WITH docs AS (
        INSERT INTO users (id, email, password_hash, role, full_name, email_verified_at)
        SELECT gen_random_uuid(), 'bench.doc.' || g || '@clinic.example', 'hash', 'doctor', 'Dr. Bench ' || g, now()
        FROM generate_series(1, 20) g
        RETURNING id
      ),
      doc_profiles AS (
        INSERT INTO doctor_profiles (user_id, specialty, qualifications, license_number, experience_years, consultation_fee_inr, languages, is_verified)
        SELECT id, 'General Medicine', 'MBBS, MD', 'LIC-BNCH-' || substr(id::text, 1, 8), 8, 700, ARRAY['English'], true
        FROM docs
        RETURNING user_id
      ),
      pats AS (
        INSERT INTO users (id, email, password_hash, role, full_name, email_verified_at)
        SELECT gen_random_uuid(), 'bench.pat.' || g || '@patient.example', 'hash', 'patient', 'Patient Bench ' || g, now()
        FROM generate_series(1, 500) g
        RETURNING id
      ),
      pat_profiles AS (
        INSERT INTO patient_profiles (user_id, date_of_birth)
        SELECT id, '1992-01-01'::date FROM pats
        RETURNING user_id
      )
      SELECT 1
    `);

    const docIdsRes = await pool.query<{ user_id: string }>(`SELECT user_id FROM doctor_profiles ORDER BY user_id`);
    const patIdsRes = await pool.query<{ user_id: string }>(`SELECT user_id FROM patient_profiles ORDER BY user_id`);
    const sampleDocId = docIdsRes.rows[0].user_id;
    const samplePatId = patIdsRes.rows[0].user_id;

    // Note: keep non-overlapping slots per doctor using unique offsets (each doctor gets 2,500 sequential 30m slots => 50,000 total rows!)
    await pool.query(`
      WITH d AS (
        SELECT user_id, row_number() OVER () - 1 AS didx FROM doctor_profiles
      ),
      p AS (
        SELECT user_id, row_number() OVER () - 1 AS pidx FROM patient_profiles
      ),
      nums AS (
        SELECT g, (g / 2500) AS d_bucket, (g % 2500) AS slot_idx FROM generate_series(0, 49999) g
      )
      INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason, created_at)
      SELECT
        p.user_id,
        d.user_id,
        '2025-01-01T00:00:00Z'::timestamptz + (n.slot_idx * interval '30 minutes') + ((n.d_bucket % 5) * interval '10 days'),
        '2025-01-01T00:30:00Z'::timestamptz + (n.slot_idx * interval '30 minutes') + ((n.d_bucket % 5) * interval '10 days'),
        'video',
        (ARRAY['completed', 'booked', 'confirmed', 'cancelled', 'no_show'])[1 + (n.g % 5)],
        'Benchmark synthetic visit',
        now() - ((n.g % 90) * interval '1 day')
      FROM nums n
      JOIN d ON d.didx = (n.d_bucket % 20)
      JOIN p ON p.pidx = ((n.slot_idx + n.d_bucket * 7) % 500)
    `);

    await pool.query(`
      INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, created_at)
      SELECT
        $1,
        (ARRAY['patient', 'doctor', 'admin'])[1 + (g % 3)],
        (ARRAY['AUTH_LOGIN_SUCCESS', 'PATIENT_RECORD_READ', 'APPOINTMENT_CREATED', 'PRESCRIPTION_ISSUED', 'AUDIT_LOG_VIEWED'])[1 + (g % 5)],
        'benchmark',
        now() - ((g % 60) * interval '1 minute')
      FROM generate_series(1, 50000) g
    `, [samplePatId]);

    await pool.query(`
      INSERT INTO notifications (user_id, type, title, body, created_at, read_at)
      SELECT
        $1,
        'system',
        'Benchmark alert ' || g,
        'Non-PHI synthetic message',
        now() - (g * interval '1 minute'),
        CASE WHEN g % 3 = 0 THEN NULL ELSE now() END
      FROM generate_series(1, 20000) g
    `, [samplePatId]);

    await pool.query('ANALYZE');

    const queries: QueryBenchmarkCase[] = [
      {
        name: 'Slot generation active bookings window (50k appts)',
        sql: `SELECT slot_start, slot_end FROM appointments
              WHERE doctor_id = $1 AND status IN ('booked', 'confirmed', 'in_progress')
                AND slot_end > '2025-02-01T00:00:00Z' AND slot_start < '2025-02-08T00:00:00Z'`,
        params: [sampleDocId],
      },
      {
        name: 'Patient appointments list filtered by status (50k appts)',
        sql: `SELECT id, slot_start, status FROM appointments
              WHERE patient_id = $1 AND status = 'booked'
              ORDER BY slot_start DESC LIMIT 20`,
        params: [samplePatId],
      },
      {
        name: 'Admin appointments monitor filtered by status (50k appts)',
        sql: `SELECT id, slot_start, doctor_id FROM appointments
              WHERE status = 'booked'
              ORDER BY slot_start DESC LIMIT 20`,
        params: [],
      },
      {
        name: 'Audit log role filter + newest sort (50k logs)',
        sql: `SELECT id, action, created_at FROM audit_logs
              WHERE actor_role = 'patient'
              ORDER BY created_at DESC LIMIT 50`,
        params: [],
      },
      {
        name: 'Audit log ILIKE action search (50k logs)',
        sql: `SELECT id, action, created_at FROM audit_logs
              WHERE action ILIKE '%PRESCRIPTION%'
              ORDER BY created_at DESC LIMIT 50`,
        params: [],
      },
      {
        name: 'Notifications list newest first (20k notifications)',
        sql: `SELECT id, title, read_at, created_at FROM notifications
              WHERE user_id = $1
              ORDER BY created_at DESC LIMIT 20`,
        params: [samplePatId],
      },
      {
        name: 'Admin analytics 30d window grouped by status (50k appts)',
        sql: `SELECT status, count(*)::text AS count FROM appointments
              WHERE created_at >= now() - ('30 days')::interval
              GROUP BY status`,
        params: [],
      },
    ];

    type ExplainResult = Awaited<ReturnType<typeof runExplainAnalyze>>;
    const beforeResults: ExplainResult[] = [];
    for (const q of queries) {
      beforeResults.push(await runExplainAnalyze(pool, q));
    }

    // Apply Phase 9B performance indexes migration
    await runPgMigrations({
      databaseUrl: dbUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'up',
      log: () => {},
    });
    await pool.query('ANALYZE');

    const afterResults: ExplainResult[] = [];
    for (const q of queries) {
      afterResults.push(await runExplainAnalyze(pool, q));
    }

    console.log(
      JSON.stringify(
        {
          dataset: { appointments: 50000, auditLogs: 50000, notifications: 20000, doctors: 20, patients: 500 },
          comparison: queries.map((q, idx) => ({
            query: q.name,
            beforeMs: beforeResults[idx].executionTimeMs,
            afterMs: afterResults[idx].executionTimeMs,
            beforePlan: beforeResults[idx].planSummary,
            afterPlan: afterResults[idx].planSummary,
          })),
        },
        null,
        2,
      ),
    );

    await pool.end();
  } finally {
    await pg.stop().catch(() => {});
    await fsPromisesCleanup(dataDir);
  }
}

async function fsPromisesCleanup(dir: string) {
  const fs = await import('node:fs/promises');
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('Benchmark failed:', err);
    process.exit(1);
  });
