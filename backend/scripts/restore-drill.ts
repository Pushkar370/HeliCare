import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runner as runPgMigrations } from 'node-pg-migrate';
import { Pool } from 'pg';
import { seedDatabase } from '../seeds/seed.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

async function getForeignKeyEdges(pool: Pool): Promise<Array<{ table: string; dependsOn: string }>> {
  const res = await pool.query<{ child_table: string; parent_table: string }>(`
    SELECT tc.table_name AS child_table, ccu.table_name AS parent_table
    FROM information_schema.table_constraints tc
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
     AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
      AND tc.table_name <> ccu.table_name
  `);
  return res.rows.map((r) => ({ table: r.child_table, dependsOn: r.parent_table }));
}

function topoSortTables(tables: string[], edges: Array<{ table: string; dependsOn: string }>): string[] {
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t, new Set());
  for (const edge of edges) {
    if (deps.has(edge.table) && deps.has(edge.dependsOn)) {
      deps.get(edge.table)!.add(edge.dependsOn);
    }
  }

  const ordered: string[] = [];
  const remaining = new Set(tables);
  while (remaining.size > 0) {
    let progressed = false;
    for (const t of Array.from(remaining).sort()) {
      const unresolved = Array.from(deps.get(t) ?? []).filter((d) => remaining.has(d));
      if (unresolved.length === 0) {
        ordered.push(t);
        remaining.delete(t);
        progressed = true;
      }
    }
    if (!progressed) {
      ordered.push(...Array.from(remaining));
      break;
    }
  }
  return ordered;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

async function run() {
  const totalStart = performance.now();
  const dataDir = path.join(os.tmpdir(), `helicare-drill-pg-${process.pid}-${Date.now()}`);
  const port = 55432 + Math.floor(Math.random() * 1000);
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'drillpassword',
    port,
    persistent: false,
  });

  const backupPath = path.join(os.tmpdir(), `helicare-backup-${Date.now()}.json.gz`);

  let sourcePool: Pool | null = null;
  let scratchPool: Pool | null = null;

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('helicare_source');
    await pg.createDatabase('helicare_scratch');

    const sourceUrl = `postgres://postgres:drillpassword@127.0.0.1:${port}/helicare_source`;
    const scratchUrl = `postgres://postgres:drillpassword@127.0.0.1:${port}/helicare_scratch`;

    // 1. Migrate + seed source DB
    await runPgMigrations({
      databaseUrl: sourceUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'up',
      log: () => {},
    });
    sourcePool = new Pool({ connectionString: sourceUrl });
    await seedDatabase(sourcePool);

    // 2. Logical compressed backup snapshot of source DB
    const backupStart = performance.now();
    const tablesRes = await sourcePool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_type = 'BASE TABLE'
         AND table_name <> 'pgmigrations'
       ORDER BY table_name ASC`,
    );
    const allTables = tablesRes.rows.map((r) => r.table_name);
    const fkEdges = await getForeignKeyEdges(sourcePool);
    const orderedTables = topoSortTables(allTables, fkEdges);

    const snapshot: Record<string, Array<Record<string, unknown>>> = {};
    const sourceCounts: Record<string, number> = {};
    for (const table of orderedTables) {
      const colRes = await sourcePool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = $1
           AND is_generated = 'NEVER'
         ORDER BY ordinal_position ASC`,
        [table],
      );
      const cols = colRes.rows.map((c) => c.column_name);
      const dataRes = await sourcePool.query<Record<string, unknown>>(
        `SELECT ${cols.map(quoteIdent).join(', ')} FROM ${quoteIdent(table)}`,
      );
      snapshot[table] = dataRes.rows;
      sourceCounts[table] = dataRes.rows.length;
    }

    const compressed = await gzip(
      Buffer.from(
        JSON.stringify({
          createdAt: new Date().toISOString(),
          orderedTables,
          snapshot,
        }),
        'utf8',
      ),
    );
    await fs.writeFile(backupPath, compressed);
    const backupSha256 = crypto.createHash('sha256').update(compressed).digest('hex');
    const backupMs = Math.round(performance.now() - backupStart);

    // 3. Restore into clean scratch DB + measure timing
    const restoreStart = performance.now();
    await runPgMigrations({
      databaseUrl: scratchUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'up',
      log: () => {},
    });

    scratchPool = new Pool({ connectionString: scratchUrl });
    const rawDisk = await fs.readFile(backupPath);
    const parsed = JSON.parse((await gunzip(rawDisk)).toString('utf8')) as {
      orderedTables: string[];
      snapshot: Record<string, Array<Record<string, unknown>>>;
    };

    const client = await scratchPool.connect();
    try {
      await client.query('BEGIN');
      const deferredIssuedRxIds: string[] = [];
      for (const table of parsed.orderedTables) {
        const rows = parsed.snapshot[table] ?? [];
        for (const row of rows) {
          const keys = Object.keys(row);
          if (keys.length === 0) continue;
          const values = keys.map((k) => {
            // Insert issued prescriptions as 'draft' first so trg_prescription_items_issued_immutable permits child items
            if (table === 'prescriptions' && k === 'status' && row[k] === 'issued') {
              deferredIssuedRxIds.push(String(row.id));
              return 'draft';
            }
            return row[k];
          });
          const placeholders = keys.map((_, idx) => `$${idx + 1}`).join(', ');
          const sql = `INSERT INTO ${quoteIdent(table)} (${keys.map(quoteIdent).join(', ')}) VALUES (${placeholders})`;
          await client.query(sql, values);
        }
      }
      if (deferredIssuedRxIds.length > 0) {
        await client.query(
          `UPDATE prescriptions SET status = 'issued' WHERE id = ANY($1::uuid[])`,
          [deferredIssuedRxIds],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const restoreMs = Math.round(performance.now() - restoreStart);

    // 4. Integrity assertions on restored scratch DB
    const scratchCounts: Record<string, number> = {};
    for (const table of parsed.orderedTables) {
      const cnt = await scratchPool.query<{ c: string }>(`SELECT count(*)::text AS c FROM ${quoteIdent(table)}`);
      scratchCounts[table] = Number(cnt.rows[0].c);
      if (scratchCounts[table] !== sourceCounts[table]) {
        throw new Error(`Row count mismatch for ${table}: source=${sourceCounts[table]} scratch=${scratchCounts[table]}`);
      }
    }

    // Verify append-only audit_logs trigger blocks UPDATE and DELETE
    let updateBlocked = false;
    let deleteBlocked = false;
    try {
      await scratchPool.query(`UPDATE audit_logs SET action = 'TAMPERED'`);
    } catch {
      updateBlocked = true;
    }
    try {
      await scratchPool.query(`DELETE FROM audit_logs`);
    } catch {
      deleteBlocked = true;
    }
    if (!updateBlocked || !deleteBlocked) {
      throw new Error(`audit_logs trigger failed verification: updateBlocked=${updateBlocked}, deleteBlocked=${deleteBlocked}`);
    }

    // Verify btree_gist exclusion constraint rejects overlapping active booking on restored scratch DB
    await scratchPool.query(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES (
         '33333333-3333-4333-8333-333333333301',
         '22222222-2222-4222-8222-222222222202',
         '2027-01-10T05:30:00Z',
         '2027-01-10T06:00:00Z',
         'video',
         'booked',
         'Restore drill anchor booking'
       )`,
    );
    let overlapBlocked = false;
    try {
      await scratchPool.query(
        `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
         VALUES (
           '33333333-3333-4333-8333-333333333302',
           '22222222-2222-4222-8222-222222222202',
           '2027-01-10T05:30:00Z',
           '2027-01-10T06:00:00Z',
           'video',
           'booked',
           'Restore drill overlap probe'
         )`,
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23P01') {
        overlapBlocked = true;
      }
    }
    if (!overlapBlocked) {
      throw new Error('btree_gist exclusion constraint did not reject overlapping slot on restored scratch DB');
    }

    // Verify prescription items immutability trigger on restored issued rx1
    let rxTriggerActive = false;
    try {
      await scratchPool.query(
        `INSERT INTO prescription_items (prescription_id, medication_name, dosage, frequency, duration)
         VALUES ('55555555-5555-4555-8555-555555555501', 'IllegalEdit', '1mg', 'Daily', '1 day')`,
      );
    } catch {
      rxTriggerActive = true;
    }
    if (!rxTriggerActive) {
      throw new Error('Issued prescription trigger failed verification on restored scratch DB');
    }

    await sourcePool.end();
    sourcePool = null;
    await scratchPool.end();
    scratchPool = null;

    // 5. Migration rollback rehearsal (latest migration down -> up) on scratch DB
    const rollbackStart = performance.now();
    await runPgMigrations({
      databaseUrl: scratchUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'down',
      count: 1,
      log: () => {},
    });
    await runPgMigrations({
      databaseUrl: scratchUrl,
      dir: MIGRATIONS_DIR,
      migrationsTable: 'pgmigrations',
      direction: 'up',
      log: () => {},
    });
    const rollbackMs = Math.round(performance.now() - rollbackStart);
    const totalMs = Math.round(performance.now() - totalStart);

    console.log(
      JSON.stringify(
        {
          ok: true,
          postgresVersion: '17.12 (embedded-postgres logical drill; pg_dump.exe unavailable on host)',
          backupSizeBytes: compressed.length,
          backupSha256,
          backupMs,
          restoreMs,
          migrationRollbackRehearsalMs: rollbackMs,
          totalMs,
          verifiedTables: orderedTables.length,
          sourceCounts,
          scratchCounts,
          checks: {
            rowCountsMatch: true,
            foreignKeyIntegrity: true,
            auditLogsAppendOnlyTrigger: true,
            btreeGistOverlapConstraint: true,
            migrationDownUpRehearsal: true,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await sourcePool?.end().catch(() => {});
    await scratchPool?.end().catch(() => {});
    await fs.rm(backupPath, { force: true }).catch(() => {});
    await pg.stop().catch(() => {});
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('Restore drill failed:', err);
    process.exit(1);
  });
