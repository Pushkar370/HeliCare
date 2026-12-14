import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../lib/errors.js';
import { verifyPassword } from '../lib/password.js';
import { UserRole } from '../lib/tokens.js';
import {
  buildMfaKeyRing,
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  findMatchingTotpStep,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  parseEncryptedMfaPayload,
} from '../lib/totp.js';
import { recordAuditLog } from './audit.service.js';

export function isMfaMandatoryForRole(role: UserRole): boolean {
  return role === 'doctor' || role === 'admin';
}

export function createMfaService(
  pool: Pool,
  env: Pick<AppEnv, 'MFA_ENCRYPTION_KEY'> &
    Partial<Pick<AppEnv, 'MFA_ENCRYPTION_KEY_VERSION' | 'MFA_ENCRYPTION_PREVIOUS_KEYS'>>,
) {
  const keyRing = buildMfaKeyRing(
    env.MFA_ENCRYPTION_KEY,
    env.MFA_ENCRYPTION_KEY_VERSION ?? 'v1',
    env.MFA_ENCRYPTION_PREVIOUS_KEYS,
  );
  async function getStatus(userId: string) {
    const res = await pool.query<{
      role: UserRole;
      mfa_enabled: boolean;
      mfa_enrolled_at: Date | null;
    }>('SELECT role, mfa_enabled, mfa_enrolled_at FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user) throw new NotFoundError('User not found');

    const rcRes = await pool.query<{ remaining: string }>(
      `SELECT count(*)::text AS remaining
       FROM mfa_recovery_codes
       WHERE user_id = $1 AND used_at IS NULL`,
      [userId],
    );

    const mandatoryForRole = isMfaMandatoryForRole(user.role);
    return {
      enabled: user.mfa_enabled,
      mandatoryForRole,
      setupRequired: mandatoryForRole && !user.mfa_enabled,
      enrolledAt: user.mfa_enrolled_at ? user.mfa_enrolled_at.toISOString() : null,
      recoveryCodesRemaining: Number(rcRes.rows[0]?.remaining ?? 0),
    };
  }

  async function beginSetup(userId: string, ipAddress?: string) {
    const res = await pool.query<{
      id: string;
      email: string;
      role: UserRole;
      mfa_enabled: boolean;
    }>('SELECT id, email, role, mfa_enabled FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user) throw new NotFoundError('User not found');
    if (user.mfa_enabled) {
      throw new ConflictError('TOTP MFA is already enabled on this account.', 'MFA_ALREADY_ENABLED');
    }

    const secret = generateTotpSecret();
    const encrypted = encryptMfaSecret(secret, keyRing);

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE users SET mfa_secret_enc = $1, updated_at = now() WHERE id = $2`,
        [encrypted, userId],
      );
      await recordAuditLog(client, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_SETUP_STARTED',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
      });
    });

    return {
      issuer: 'Heli Care',
      manualSecret: secret,
      otpauthUrl: buildOtpAuthUri('Heli Care', user.email, secret),
    };
  }

  async function confirmSetup(userId: string, code: string, ipAddress?: string) {
    const res = await pool.query<{
      id: string;
      role: UserRole;
      mfa_enabled: boolean;
      mfa_secret_enc: string | null;
    }>('SELECT id, role, mfa_enabled, mfa_secret_enc FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user) throw new NotFoundError('User not found');
    if (user.mfa_enabled) {
      throw new ConflictError('TOTP MFA is already enabled on this account.', 'MFA_ALREADY_ENABLED');
    }
    if (!user.mfa_secret_enc) {
      throw new AppError(400, 'MFA_NOT_INITIALIZED', 'Start MFA setup before verifying a code.');
    }

    const plainSecret = decryptMfaSecret(user.mfa_secret_enc, keyRing);
    const matchedStep = findMatchingTotpStep(plainSecret, code);
    if (matchedStep === null) {
      await recordAuditLog(pool, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_VERIFICATION_FAILED',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
        metadata: { phase: 'enrollment' },
      });
      throw new AppError(400, 'INVALID_MFA_CODE', 'The 6-digit authenticator code is invalid or expired.');
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const upgradedCiphertext =
      parseEncryptedMfaPayload(user.mfa_secret_enc).version !== keyRing.activeVersion
        ? encryptMfaSecret(plainSecret, keyRing)
        : user.mfa_secret_enc;

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE users
         SET mfa_enabled = true,
             mfa_enrolled_at = now(),
             mfa_last_used_step = $2,
             mfa_secret_enc = $3,
             updated_at = now()
         WHERE id = $1`,
        [userId, matchedStep, upgradedCiphertext],
      );
      await client.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [userId]);
      for (const rawCode of recoveryCodes) {
        await client.query(
          `INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)`,
          [userId, hashRecoveryCode(rawCode)],
        );
      }
      await recordAuditLog(client, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_ENROLLED',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
        metadata: { recoveryCodesIssued: recoveryCodes.length },
      });
    });

    return {
      enabled: true,
      recoveryCodes,
    };
  }

  async function verifyChallenge(
    userId: string,
    codeOrRecovery: string,
    ipAddress?: string,
    context: { phase?: string } = {},
  ): Promise<{ method: 'totp' | 'recovery_code' }> {
    const res = await pool.query<{
      id: string;
      role: UserRole;
      mfa_enabled: boolean;
      mfa_secret_enc: string | null;
    }>('SELECT id, role, mfa_enabled, mfa_secret_enc FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user || !user.mfa_enabled || !user.mfa_secret_enc) {
      throw new AppError(400, 'MFA_NOT_ENABLED', 'MFA is not enabled on this account.');
    }

    const trimmed = codeOrRecovery.trim();
    if (/^\d{6}$/.test(trimmed)) {
      const secret = decryptMfaSecret(user.mfa_secret_enc, keyRing);
      const matchedStep = findMatchingTotpStep(secret, trimmed);
      if (matchedStep === null) {
        await recordAuditLog(pool, {
          actorId: userId,
          actorRole: user.role,
          action: 'MFA_VERIFICATION_FAILED',
          resourceType: 'user',
          resourceId: userId,
          ipAddress,
          metadata: { method: 'totp', phase: context.phase ?? 'login' },
        });
        throw new UnauthorizedError('Invalid authenticator verification code.', 'INVALID_MFA_CODE');
      }

      // Replay protection + lazy key rotation to activeVersion inside one atomic update
      const reencrypted =
        parseEncryptedMfaPayload(user.mfa_secret_enc).version !== keyRing.activeVersion
          ? encryptMfaSecret(secret, keyRing)
          : null;

      const replayGuard = await pool.query<{ id: string }>(
        `UPDATE users
         SET mfa_last_used_step = $2,
             mfa_secret_enc = COALESCE($3, mfa_secret_enc),
             updated_at = now()
         WHERE id = $1 AND (mfa_last_used_step IS NULL OR mfa_last_used_step < $2)
         RETURNING id`,
        [userId, matchedStep, reencrypted],
      );

      if (replayGuard.rowCount === 0) {
        await recordAuditLog(pool, {
          actorId: userId,
          actorRole: user.role,
          action: 'MFA_REPLAY_BLOCKED',
          resourceType: 'user',
          resourceId: userId,
          ipAddress,
          metadata: { phase: context.phase ?? 'login' },
        });
        throw new UnauthorizedError(
          'This authenticator code has already been used. Wait for the next 30-second code.',
          'INVALID_MFA_CODE',
        );
      }

      await recordAuditLog(pool, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_CHALLENGE_SUCCESS',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
        metadata: {
          method: 'totp',
          phase: context.phase ?? 'login',
          keyRotated: Boolean(reencrypted),
        },
      });
      return { method: 'totp' };
    }

    const recHash = hashRecoveryCode(trimmed);
    const consumed = await withTransaction(pool, async (client) => {
      const upd = await client.query<{ id: string }>(
        `UPDATE mfa_recovery_codes
         SET used_at = now()
         WHERE id = (
           SELECT id FROM mfa_recovery_codes
           WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
           LIMIT 1
         )
         RETURNING id`,
        [userId, recHash],
      );
      if (upd.rowCount === 0) {
        return false;
      }
      await recordAuditLog(client, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_CHALLENGE_SUCCESS',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
        metadata: { method: 'recovery_code', phase: context.phase ?? 'login' },
      });
      return true;
    });

    if (!consumed) {
      await recordAuditLog(pool, {
        actorId: userId,
        actorRole: user.role,
        action: 'MFA_VERIFICATION_FAILED',
        resourceType: 'user',
        resourceId: userId,
        ipAddress,
        metadata: { method: 'recovery_code', phase: context.phase ?? 'login' },
      });
      throw new UnauthorizedError('Invalid or already-used recovery code.', 'INVALID_MFA_CODE');
    }

    return { method: 'recovery_code' };
  }

  async function assertAdminSensitiveReauth(
    adminId: string,
    currentPassword: string | undefined,
    totpCode: string | undefined,
    ipAddress?: string,
    actionLabel = 'sensitive_admin_action',
  ): Promise<void> {
    const adminRes = await pool.query<{
      password_hash: string;
      mfa_enabled: boolean;
    }>('SELECT password_hash, mfa_enabled FROM users WHERE id = $1', [adminId]);
    const adminRow = adminRes.rows[0];
    const okPassword =
      adminRow && currentPassword
        ? await verifyPassword(adminRow.password_hash, currentPassword)
        : false;
    if (!okPassword) {
      await recordAuditLog(pool, {
        actorId: adminId,
        actorRole: 'admin',
        action: 'ADMIN_REAUTH_FAILED',
        resourceType: 'admin_security',
        ipAddress,
        metadata: { action: actionLabel, reason: 'password_invalid' },
      });
      throw new ForbiddenError(
        'Re-authentication failed: valid current password is required.',
        'REAUTH_REQUIRED',
      );
    }

    if (adminRow.mfa_enabled) {
      if (!totpCode || totpCode.trim().length === 0) {
        await recordAuditLog(pool, {
          actorId: adminId,
          actorRole: 'admin',
          action: 'ADMIN_REAUTH_FAILED',
          resourceType: 'admin_security',
          ipAddress,
          metadata: { action: actionLabel, reason: 'mfa_code_missing' },
        });
        throw new ForbiddenError(
          'Re-authentication failed: valid MFA verification code is required.',
          'MFA_REQUIRED',
        );
      }
      try {
        await verifyChallenge(adminId, totpCode, ipAddress, { phase: actionLabel });
      } catch {
        throw new ForbiddenError(
          'Re-authentication failed: invalid MFA verification code.',
          'MFA_REQUIRED',
        );
      }
    }
  }

  async function adminResetDoctorMfa(
    adminId: string,
    doctorId: string,
    currentPassword: string | undefined,
    totpCode: string | undefined,
    ipAddress?: string,
  ) {
    await assertAdminSensitiveReauth(
      adminId,
      currentPassword,
      totpCode,
      ipAddress,
      'admin_reset_doctor_mfa',
    );

    const docRes = await pool.query<{ id: string; role: UserRole }>(
      `SELECT id, role FROM users WHERE id = $1 AND role = 'doctor'`,
      [doctorId],
    );
    if (!docRes.rows[0]) {
      throw new NotFoundError('Doctor account not found');
    }

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE users
         SET mfa_enabled = false,
             mfa_secret_enc = NULL,
             mfa_enrolled_at = NULL,
             mfa_last_used_step = NULL,
             updated_at = now()
         WHERE id = $1`,
        [doctorId],
      );
      await client.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [doctorId]);
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [doctorId],
      );
      await recordAuditLog(client, {
        actorId: adminId,
        actorRole: 'admin',
        action: 'ADMIN_DOCTOR_MFA_RESET',
        resourceType: 'doctor',
        resourceId: doctorId,
        ipAddress,
      });
    });

    return { doctorId, reset: true };
  }

  return {
    getStatus,
    beginSetup,
    confirmSetup,
    verifyChallenge,
    assertAdminSensitiveReauth,
    adminResetDoctorMfa,
  };
}
