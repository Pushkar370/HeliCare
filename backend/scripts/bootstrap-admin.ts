import 'dotenv/config';
import { Pool } from 'pg';
import { loadEnv } from '../src/config/env.js';
import { createDbPool, withTransaction } from '../src/db/pool.js';
import { hashPassword, validatePasswordStrength } from '../src/lib/password.js';
import { recordAuditLog } from '../src/services/audit.service.js';

export interface BootstrapAdminInput {
  email: string;
  password: string;
  fullName: string;
}

/**
 * One-time initial clinic administrator bootstrapper.
 * Refuses to run if ANY admin account already exists, and sets `must_change_password = true`
 * alongside mandatory TOTP MFA enrollment on first sign-in.
 */
export async function bootstrapInitialAdmin(
  pool: Pool,
  input: BootstrapAdminInput,
): Promise<{ id: string; email: string }> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (!email || !fullName) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_NAME are required');
  }
  validatePasswordStrength(input.password, { email });

  const existingAdmin = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM users WHERE role = 'admin') AS exists`,
  );
  if (existingAdmin.rows[0]?.exists) {
    throw new Error('Refusing to bootstrap: an administrator account already exists');
  }

  const passwordHash = await hashPassword(input.password);

  return withTransaction(pool, async (client) => {
    const ins = await client.query<{ id: string; email: string }>(
      `INSERT INTO users
         (email, password_hash, role, full_name, email_verified_at, must_change_password, mfa_enabled)
       VALUES ($1, $2, 'admin', $3, now(), true, false)
       RETURNING id, email`,
      [email, passwordHash, fullName],
    );
    const admin = ins.rows[0];
    await recordAuditLog(client, {
      actorId: admin.id,
      actorRole: 'admin',
      action: 'ADMIN_BOOTSTRAPPED',
      resourceType: 'user',
      resourceId: admin.id,
      metadata: { mustChangePassword: true, mfaSetupRequired: true },
    });
    return admin;
  });
}

const isDirectRun = process.argv[1]?.replace(/\\/g, '/').endsWith('/scripts/bootstrap-admin.ts')
  || process.argv[1]?.replace(/\\/g, '/').endsWith('/scripts/bootstrap-admin.js');

if (isDirectRun) {
  const env = loadEnv();
  const useDbSsl = env.DATABASE_SSL ?? env.NODE_ENV === 'production';
  const pool = createDbPool(env.DIRECT_DATABASE_URL || env.DATABASE_URL, { ssl: useDbSsl });
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL ?? '';
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME ?? 'Initial Clinic Administrator';

  bootstrapInitialAdmin(pool, { email, password, fullName })
    .then(async (admin) => {
      console.log(`Initial administrator created (${admin.email}). Password change and MFA enrollment required on first login.`);
      await pool.end();
    })
    .catch(async (err: unknown) => {
      console.error('Admin bootstrap failed:', err instanceof Error ? err.message : err);
      await pool.end();
      process.exit(1);
    });
}
