import crypto from 'node:crypto';
import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { StorageProvider } from '../lib/storage.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken, UserRole } from '../lib/tokens.js';
import { seedDatabase } from '../../seeds/seed.js';
import { recordAuditLog } from './audit.service.js';

export type DemoRole = 'patient' | 'doctor' | 'admin';

const DEMO_EMAIL_BY_ROLE: Record<DemoRole, string> = {
  patient: 'aarav.patel@patient.example',
  doctor: 'dr.ananya@clinic.example',
  admin: 'ops.admin@clinic.example',
};

const SEEDED_USER_IDS = [
  '11111111-1111-4111-8111-111111111101',
  '22222222-2222-4222-8222-222222222201',
  '22222222-2222-4222-8222-222222222202',
  '22222222-2222-4222-8222-222222222203',
  '33333333-3333-4333-8333-333333333301',
  '33333333-3333-4333-8333-333333333302',
];

export async function demoLogin(
  pool: Pool,
  env: AppEnv,
  role: DemoRole,
  ipAddress?: string,
  userAgent?: string,
) {
  if (env.APP_ENV !== 'demo') {
    throw new ForbiddenError('Demo login is available only in APP_ENV=demo', 'DEMO_DISABLED');
  }

  const email = DEMO_EMAIL_BY_ROLE[role];
  const userRes = await pool.query<{
    id: string;
    email: string;
    role: UserRole;
    full_name: string;
    email_verified_at: Date | null;
    is_active: boolean;
  }>(
    `SELECT id, email, role, full_name, email_verified_at, is_active
     FROM users
     WHERE email = $1 AND role = $2`,
    [email, role],
  );
  const user = userRes.rows[0];
  if (!user || !user.is_active) {
    throw new NotFoundError('Seeded demo user not found');
  }

  const rawRefresh = generateRefreshToken();
  const refreshHash = hashRefreshToken(rawRefresh);
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await pool.query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [user.id, familyId, refreshHash, expiresAt, ipAddress ?? null, userAgent ?? null],
  );

  const accessToken = signAccessToken(
    {
      sub: user.id,
      role: user.role,
    },
    env.JWT_ACCESS_SECRET,
    env.JWT_ACCESS_TTL,
  );

  await recordAuditLog(pool, {
    actorId: user.id,
    actorRole: user.role,
    action: 'DEMO_LOGIN',
    resourceType: 'auth',
    resourceId: user.id,
    ipAddress,
    metadata: { demo: true, role },
  });

  return {
    accessToken,
    refreshToken: rawRefresh,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      emailVerified: Boolean(user.email_verified_at),
      mfaEnabled: false,
      mfaSetupRequired: false,
      mustChangePassword: false,
    },
  };
}

/**
 * Restores synthetic showcase state cleanly for APP_ENV=demo:
 * - Purges uploaded report objects, data export archives, notifications, and auth tokens
 * - Removes non-seed users and user-generated clinical rows while keeping append-only audit_logs intact
 * - Re-applies idempotent synthetic seed data and writes a DEMO_ENVIRONMENT_RESET audit record
 */
export async function resetDemoEnvironment(
  pool: Pool,
  storage: StorageProvider,
  appEnv: AppEnv['APP_ENV'],
): Promise<{ clearedObjects: number; resetAt: string }> {
  if (appEnv !== 'demo') {
    throw new ForbiddenError('Demo reset cannot run outside APP_ENV=demo', 'DEMO_RESET_FORBIDDEN');
  }

  const reportKeys = await pool.query<{ storage_key: string }>('SELECT storage_key FROM medical_reports');
  const exportKeys = await pool.query<{ storage_key: string }>(
    'SELECT storage_key FROM patient_data_requests WHERE storage_key IS NOT NULL',
  );
  const allKeys = [...reportKeys.rows, ...exportKeys.rows].map((r) => r.storage_key).filter(Boolean);

  for (const key of allKeys) {
    await storage.deleteObject(key).catch(() => {});
  }

  await withTransaction(pool, async (client) => {
    await client.query('DELETE FROM rate_limit_buckets');
    await client.query('DELETE FROM refresh_tokens');
    await client.query('DELETE FROM email_verification_tokens');
    await client.query('DELETE FROM password_reset_tokens');
    await client.query('DELETE FROM doctor_invites');
    await client.query('DELETE FROM mfa_recovery_codes');
    await client.query('DELETE FROM patient_data_requests');
    await client.query('DELETE FROM notifications');
    await client.query('DELETE FROM medical_reports');

    // Clean draft prescriptions cleanly; use owner-only trigger toggle inside SAVEPOINT for demo-issued rows
    await client.query(
      `DELETE FROM prescription_items
       WHERE prescription_id IN (SELECT id FROM prescriptions WHERE status = 'draft')`,
    );
    await client.query(`DELETE FROM prescriptions WHERE status = 'draft'`);

    const remainingIssued = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM prescriptions WHERE id <> '55555555-5555-4555-8555-555555555501'`,
    );
    if (remainingIssued.rows[0]?.count !== '0') {
      await client.query('SAVEPOINT demo_rx_reset');
      try {
        await client.query('ALTER TABLE prescription_items DISABLE TRIGGER trg_prescription_items_issued_immutable');
        await client.query('ALTER TABLE prescriptions DISABLE TRIGGER trg_prescriptions_issued_immutable');
        await client.query(
          `DELETE FROM prescription_items WHERE prescription_id <> '55555555-5555-4555-8555-555555555501'`,
        );
        await client.query(
          `DELETE FROM prescriptions WHERE id <> '55555555-5555-4555-8555-555555555501'`,
        );
        await client.query('ALTER TABLE prescriptions ENABLE TRIGGER trg_prescriptions_issued_immutable');
        await client.query('ALTER TABLE prescription_items ENABLE TRIGGER trg_prescription_items_issued_immutable');
        await client.query('RELEASE SAVEPOINT demo_rx_reset');
      } catch {
        await client.query('ROLLBACK TO SAVEPOINT demo_rx_reset');
      }
    }

    await client.query(`DELETE FROM medical_records WHERE id <> '66666666-6666-4666-8666-666666666601'`);
    await client.query('DELETE FROM video_rooms');
    await client.query('DELETE FROM reminder_dispatches');
    await client.query(`DELETE FROM appointments WHERE id <> '44444444-4444-4444-8444-444444444401'`);
    await client.query('DELETE FROM consents');
    await client.query('DELETE FROM doctor_time_off');
    await client.query('DELETE FROM doctor_availability');
    await client.query('DELETE FROM patient_profiles WHERE NOT (user_id = ANY($1::uuid[]))', [SEEDED_USER_IDS]);
    await client.query('DELETE FROM doctor_profiles WHERE NOT (user_id = ANY($1::uuid[]))', [SEEDED_USER_IDS]);
    await client.query(
      `UPDATE users
       SET is_active = true,
           mfa_enabled = false,
           mfa_secret_enc = NULL,
           mfa_last_used_step = NULL,
           must_change_password = false,
           anonymized_at = NULL,
           updated_at = now()
       WHERE id = ANY($1::uuid[])`,
      [SEEDED_USER_IDS],
    );
    await client.query('DELETE FROM users WHERE NOT (id = ANY($1::uuid[]))', [SEEDED_USER_IDS]);

    await recordAuditLog(client, {
      actorId: '11111111-1111-4111-8111-111111111101',
      actorRole: 'admin',
      action: 'DEMO_ENVIRONMENT_RESET',
      resourceType: 'system',
      metadata: { demo: true, clearedObjects: allKeys.length },
    });
  });

  await seedDatabase(pool);
  return {
    clearedObjects: allKeys.length,
    resetAt: new Date().toISOString(),
  };
}
