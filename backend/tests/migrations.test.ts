import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, TestDbContext } from './helpers/testDb.js';
import { seedDatabase } from '../seeds/seed.js';

describe('Database migrations, GiST slot constraints, and append-only audit_logs', () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await startTestDb('helicare_migrations_test');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('runs migrations up and down cleanly on an empty database', async () => {
    await ctx.runMigrations('up');

    const tablesUp = await ctx.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    const namesUp = tablesUp.rows.map((r) => r.table_name);
    expect(namesUp).toEqual(
      expect.arrayContaining([
        'users',
        'refresh_tokens',
        'doctor_invites',
        'patient_profiles',
        'doctor_profiles',
        'doctor_availability',
        'doctor_time_off',
        'appointments',
        'prescriptions',
        'prescription_items',
        'medical_records',
        'consents',
        'notifications',
        'audit_logs',
        'video_rooms',
        'mfa_recovery_codes',
        'patient_data_requests',
        'rate_limit_buckets',
      ]),
    );

    // Roll back all migrations down cleanly
    const migrationCount = fs
      .readdirSync(path.resolve(process.cwd(), 'migrations'))
      .filter((f) => f.endsWith('.cjs')).length;
    await ctx.runMigrations('down', migrationCount);

    const tablesDown = await ctx.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name != 'pgmigrations'`,
    );
    expect(tablesDown.rows).toHaveLength(0);

    // Bring schema back up for constraint tests
    await ctx.runMigrations('up');
  });

  it('runs synthetic seed idempotently without duplicate errors', async () => {
    await seedDatabase(ctx.pool);
    await seedDatabase(ctx.pool);

    const users = await ctx.pool.query<{ count: string }>('SELECT count(*)::text AS count FROM users');
    expect(Number(users.rows[0].count)).toBe(6);
  });

  it('rejects overlapping appointments for the same doctor at the DB level', async () => {
    const docId = '22222222-2222-4222-8222-222222222201';
    const pat1Id = '33333333-3333-4333-8333-333333333301';
    const pat2Id = '33333333-3333-4333-8333-333333333302';

    await ctx.pool.query(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, '2026-12-15T10:00:00Z', '2026-12-15T10:30:00Z', 'video', 'booked', 'First booking')`,
      [pat1Id, docId],
    );

    await expect(
      ctx.pool.query(
        `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
         VALUES ($1, $2, '2026-12-15T10:15:00Z', '2026-12-15T10:45:00Z', 'video', 'booked', 'Doctor overlap')`,
        [pat2Id, docId],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('rejects overlapping appointments for the same patient at the DB level', async () => {
    const doc2Id = '22222222-2222-4222-8222-222222222202';
    const pat1Id = '33333333-3333-4333-8333-333333333301';

    await expect(
      ctx.pool.query(
        `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
         VALUES ($1, $2, '2026-12-15T10:00:00Z', '2026-12-15T10:30:00Z', 'video', 'confirmed', 'Patient overlap')`,
        [pat1Id, doc2Id],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('allows a cancelled appointment slot to be rebooked', async () => {
    const docId = '22222222-2222-4222-8222-222222222201';
    const pat2Id = '33333333-3333-4333-8333-333333333302';

    await ctx.pool.query(
      `UPDATE appointments SET status = 'cancelled'
       WHERE doctor_id = $1 AND slot_start = '2026-12-15T10:00:00Z'`,
      [docId],
    );

    const rebookRes = await ctx.pool.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
       VALUES ($1, $2, '2026-12-15T10:00:00Z', '2026-12-15T10:30:00Z', 'video', 'booked', 'Rebooked after cancel')
       RETURNING id`,
      [pat2Id, docId],
    );
    expect(rebookRes.rows[0].id).toBeTruthy();
  });

  it('enforces append-only audit_logs at the database level (rejects UPDATE and DELETE)', async () => {
    const ins = await ctx.pool.query<{ id: string }>(
      `INSERT INTO audit_logs (actor_role, action, resource_type)
       VALUES ('system', 'IMMUTABILITY_TEST', 'audit_logs')
       RETURNING id`,
    );
    const auditId = ins.rows[0].id;

    await expect(
      ctx.pool.query(`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1`, [auditId]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      ctx.pool.query(`DELETE FROM audit_logs WHERE id = $1`, [auditId]),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
