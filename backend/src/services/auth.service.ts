import crypto from 'node:crypto';
import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  EmailProvider,
} from '../lib/email.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../lib/password.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  signMfaChallengeToken,
  UserRole,
  verifyMfaChallengeToken,
} from '../lib/tokens.js';
import { recordAuditLog } from './audit.service.js';
import { createMfaService, isMfaMandatoryForRole } from './mfa.service.js';

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  dateOfBirth: string;
  phone?: string;
  acceptDataProcessing: true;
  acceptTelehealthTerms: true;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthResult {
  mfaRequired?: boolean;
  mfaChallengeToken?: string;
  accessToken?: string;
  refreshToken?: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    emailVerified: boolean;
    mfaEnabled?: boolean;
    mfaSetupRequired?: boolean;
    mustChangePassword?: boolean;
  };
}

export async function cleanupExpiredRefreshTokens(pool: Pool): Promise<number> {
  const res = await pool.query(
    `DELETE FROM refresh_tokens
     WHERE expires_at < now() - interval '1 day'
        OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days')`,
  );
  return res.rowCount ?? 0;
}

export function createAuthService(
  pool: Pool,
  env: AppEnv,
  emailProvider?: EmailProvider,
  mfaService?: ReturnType<typeof createMfaService>,
) {
  const refreshExpiryDate = () =>
    new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  return {
    async register(input: RegisterInput, ipAddress?: string, userAgent?: string): Promise<AuthResult> {
      const normalizedEmail = input.email.trim().toLowerCase();
      validatePasswordStrength(input.password, { email: normalizedEmail });

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
      if (existing.rowCount && existing.rowCount > 0) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
      }

      const passwordHash = await hashPassword(input.password);
      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const rawVerifToken = generateRefreshToken();
      const verifHash = hashRefreshToken(rawVerifToken);
      const familyId = crypto.randomUUID();

      const user = await withTransaction(pool, async (client) => {
        const uRes = await client.query<{
          id: string;
          email: string;
          full_name: string;
          role: UserRole;
        }>(
          `INSERT INTO users (email, password_hash, role, full_name)
           VALUES ($1, $2, 'patient', $3)
           RETURNING id, email, full_name, role`,
          [normalizedEmail, passwordHash, input.fullName.trim()],
        );
        const created = uRes.rows[0];

        await client.query(
          `INSERT INTO patient_profiles (user_id, date_of_birth, phone)
           VALUES ($1, $2, $3)`,
          [created.id, input.dateOfBirth, input.phone ?? null],
        );

        await client.query(
          `INSERT INTO consents (user_id, consent_type, policy_version, granted)
           VALUES
             ($1, 'data_processing', 'v1.0', true),
             ($1, 'telehealth_terms', 'v1.0', true)`,
          [created.id],
        );

        await client.query(
          `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [created.id, verifHash, new Date(Date.now() + 24 * 60 * 60 * 1000)],
        );

        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            created.id,
            familyId,
            refreshHash,
            refreshExpiryDate(),
            ipAddress ?? null,
            userAgent?.slice(0, 256) ?? null,
          ],
        );

        await recordAuditLog(client, {
          actorId: created.id,
          actorRole: created.role,
          action: 'AUTH_REGISTER',
          resourceType: 'user',
          resourceId: created.id,
          ipAddress,
        });

        await recordAuditLog(client, {
          actorId: created.id,
          actorRole: created.role,
          action: 'CONSENT_GRANTED',
          resourceType: 'consent',
          resourceId: created.id,
          ipAddress,
          metadata: { policyVersion: 'v1.0', types: ['data_processing', 'telehealth_terms'] },
        });

        return created;
      });

      await emailProvider?.send(buildEmailVerificationEmail(user.email, rawVerifToken));

      const accessToken = signAccessToken(
        { sub: user.id, role: user.role },
        env.JWT_ACCESS_SECRET,
        env.JWT_ACCESS_TTL,
      );

      return {
        accessToken,
        refreshToken: rawRefresh,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          emailVerified: false,
          mfaEnabled: false,
          mfaSetupRequired: false,
        },
      };
    },

    async login(input: LoginInput, ipAddress?: string, userAgent?: string): Promise<AuthResult> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const res = await pool.query<{
        id: string;
        email: string;
        password_hash: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        email_verified_at: Date | null;
        failed_login_attempts: number;
        locked_until: Date | null;
        mfa_enabled: boolean;
        must_change_password: boolean;
      }>(
        `SELECT id, email, password_hash, full_name, role, is_active, email_verified_at,
                failed_login_attempts, locked_until, mfa_enabled, must_change_password
         FROM users WHERE email = $1`,
        [normalizedEmail],
      );

      const user = res.rows[0];
      if (!user) {
        await recordAuditLog(pool, {
          actorId: null,
          actorRole: 'anonymous',
          action: 'AUTH_LOGIN_FAILED',
          resourceType: 'auth',
          ipAddress,
        });
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await recordAuditLog(pool, {
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_LOCKED',
          resourceType: 'auth',
          resourceId: user.id,
          ipAddress,
        });
        // Same generic error response so account existence & lock status are never revealed externally
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const passwordValid = await verifyPassword(user.password_hash, input.password);
      if (!passwordValid) {
        const nextAttempts = (user.failed_login_attempts ?? 0) + 1;
        const threshold = env.LOGIN_LOCKOUT_THRESHOLD ?? 5;
        let lockedUntil: Date | null = null;
        if (nextAttempts >= threshold) {
          const multiplier = Math.pow(2, Math.min(3, nextAttempts - threshold));
          lockedUntil = new Date(
            Date.now() + (env.LOGIN_LOCKOUT_SECONDS ?? 300) * 1000 * multiplier,
          );
        }

        await pool.query(
          `UPDATE users
           SET failed_login_attempts = $1,
               locked_until = COALESCE($2, locked_until),
               updated_at = now()
           WHERE id = $3`,
          [nextAttempts, lockedUntil ? lockedUntil.toISOString() : null, user.id],
        );

        await recordAuditLog(pool, {
          actorId: user.id,
          actorRole: user.role,
          action: lockedUntil ? 'AUTH_LOGIN_LOCKED' : 'AUTH_LOGIN_FAILED',
          resourceType: 'auth',
          resourceId: user.id,
          ipAddress,
          metadata: { attempts: nextAttempts },
        });
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      if (!user.is_active) {
        throw new UnauthorizedError('Account is disabled', 'ACCOUNT_DISABLED');
      }

      if (user.mfa_enabled) {
        await pool.query(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, updated_at = now()
           WHERE id = $1 AND (failed_login_attempts > 0 OR locked_until IS NOT NULL)`,
          [user.id],
        );
        await recordAuditLog(pool, {
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_MFA_CHALLENGE',
          resourceType: 'auth',
          resourceId: user.id,
          ipAddress,
        });
        const mfaChallengeToken = signMfaChallengeToken(
          user.id,
          user.role,
          env.JWT_ACCESS_SECRET,
        );
        return {
          mfaRequired: true,
          mfaChallengeToken,
          user: {
            id: user.id,
            email: user.email,
            fullName: user.full_name,
            role: user.role,
            emailVerified: user.email_verified_at !== null,
            mfaEnabled: true,
            mfaSetupRequired: false,
            mustChangePassword: user.must_change_password,
          },
        };
      }

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const familyId = crypto.randomUUID();

      await withTransaction(pool, async (client) => {
        await client.query(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, updated_at = now()
           WHERE id = $1 AND (failed_login_attempts > 0 OR locked_until IS NOT NULL)`,
          [user.id],
        );
        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            user.id,
            familyId,
            refreshHash,
            refreshExpiryDate(),
            ipAddress ?? null,
            userAgent?.slice(0, 256) ?? null,
          ],
        );
        await recordAuditLog(client, {
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_SUCCESS',
          resourceType: 'auth',
          resourceId: user.id,
          ipAddress,
        });
      });

      const accessToken = signAccessToken(
        { sub: user.id, role: user.role },
        env.JWT_ACCESS_SECRET,
        env.JWT_ACCESS_TTL,
      );

      return {
        mfaRequired: false,
        accessToken,
        refreshToken: rawRefresh,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          emailVerified: user.email_verified_at !== null,
          mfaEnabled: false,
          mfaSetupRequired: isMfaMandatoryForRole(user.role),
          mustChangePassword: user.must_change_password,
        },
      };
    },

    async completeMfaLogin(
      challengeToken: string,
      code: string,
      ipAddress?: string,
      userAgent?: string,
    ): Promise<AuthResult> {
      let claims;
      try {
        claims = verifyMfaChallengeToken(challengeToken, env.JWT_ACCESS_SECRET);
      } catch {
        throw new UnauthorizedError('MFA challenge expired or invalid. Please sign in again.', 'INVALID_MFA_CHALLENGE');
      }

      if (!mfaService) {
        throw new AppError(500, 'MFA_UNCONFIGURED', 'MFA service is not configured');
      }

      await mfaService.verifyChallenge(claims.sub, code, ipAddress, { phase: 'login' });

      const userRes = await pool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        email_verified_at: Date | null;
        mfa_enabled: boolean;
        must_change_password: boolean;
      }>(
        `SELECT id, email, full_name, role, is_active, email_verified_at, mfa_enabled, must_change_password
         FROM users WHERE id = $1`,
        [claims.sub],
      );
      const user = userRes.rows[0];
      if (!user || !user.is_active) {
        throw new UnauthorizedError('Account is inactive or no longer exists', 'ACCOUNT_DISABLED');
      }

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const familyId = crypto.randomUUID();

      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            user.id,
            familyId,
            refreshHash,
            refreshExpiryDate(),
            ipAddress ?? null,
            userAgent?.slice(0, 256) ?? null,
          ],
        );
        await recordAuditLog(client, {
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_SUCCESS',
          resourceType: 'auth',
          resourceId: user.id,
          ipAddress,
          metadata: { mfa: true },
        });
      });

      const accessToken = signAccessToken(
        { sub: user.id, role: user.role },
        env.JWT_ACCESS_SECRET,
        env.JWT_ACCESS_TTL,
      );

      return {
        mfaRequired: false,
        accessToken,
        refreshToken: rawRefresh,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          emailVerified: user.email_verified_at !== null,
          mfaEnabled: user.mfa_enabled,
          mfaSetupRequired: isMfaMandatoryForRole(user.role) && !user.mfa_enabled,
          mustChangePassword: user.must_change_password,
        },
      };
    },

    async refresh(rawToken: string | undefined, ipAddress?: string, userAgent?: string): Promise<AuthResult> {
      if (!rawToken) {
        throw new UnauthorizedError('Missing refresh token', 'MISSING_REFRESH_TOKEN');
      }

      const tokenHash = hashRefreshToken(rawToken);
      const res = await pool.query<{
        id: string;
        user_id: string;
        family_id: string;
        expires_at: Date;
        revoked_at: Date | null;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        email_verified_at: Date | null;
        mfa_enabled: boolean;
        must_change_password: boolean;
      }>(
        `SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at,
                u.email, u.full_name, u.role, u.is_active, u.email_verified_at, u.mfa_enabled,
                u.must_change_password
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1`,
        [tokenHash],
      );

      const row = res.rows[0];
      if (!row) {
        throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
      }

      // Reuse detection: revoked token presented again -> revoke entire family!
      if (row.revoked_at !== null) {
        await withTransaction(pool, async (client) => {
          await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = now()
             WHERE family_id = $1 AND revoked_at IS NULL`,
            [row.family_id],
          );
          await recordAuditLog(client, {
            actorId: row.user_id,
            actorRole: row.role,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            resourceType: 'refresh_token',
            resourceId: row.family_id,
            ipAddress,
          });
        });
        throw new UnauthorizedError('Refresh token reuse detected; session revoked', 'TOKEN_REUSE_DETECTED');
      }

      if (new Date(row.expires_at).getTime() <= Date.now() || !row.is_active) {
        throw new UnauthorizedError('Refresh token expired or inactive', 'REFRESH_TOKEN_EXPIRED');
      }

      const nextRawRefresh = generateRefreshToken();
      const nextRefreshHash = hashRefreshToken(nextRawRefresh);

      await withTransaction(pool, async (client) => {
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            row.user_id,
            row.family_id,
            nextRefreshHash,
            refreshExpiryDate(),
            ipAddress ?? null,
            userAgent?.slice(0, 256) ?? null,
          ],
        );
        await recordAuditLog(client, {
          actorId: row.user_id,
          actorRole: row.role,
          action: 'AUTH_REFRESH',
          resourceType: 'auth',
          resourceId: row.user_id,
          ipAddress,
        });
      });

      const accessToken = signAccessToken(
        { sub: row.user_id, role: row.role },
        env.JWT_ACCESS_SECRET,
        env.JWT_ACCESS_TTL,
      );

      return {
        accessToken,
        refreshToken: nextRawRefresh,
        user: {
          id: row.user_id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
          emailVerified: row.email_verified_at !== null,
          mfaEnabled: row.mfa_enabled,
          mfaSetupRequired: isMfaMandatoryForRole(row.role) && !row.mfa_enabled,
          mustChangePassword: row.must_change_password,
        },
      };
    },

    async logout(rawToken: string | undefined, ipAddress?: string): Promise<void> {
      if (!rawToken) return;
      const tokenHash = hashRefreshToken(rawToken);
      const res = await pool.query<{ user_id: string; role: UserRole }>(
        `UPDATE refresh_tokens rt
         SET revoked_at = now()
         FROM users u
         WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND u.id = rt.user_id
         RETURNING rt.user_id, u.role`,
        [tokenHash],
      );
      if (res.rows[0]) {
        await recordAuditLog(pool, {
          actorId: res.rows[0].user_id,
          actorRole: res.rows[0].role,
          action: 'AUTH_LOGOUT',
          resourceType: 'auth',
          resourceId: res.rows[0].user_id,
          ipAddress,
        });
      }
    },

    async getMe(userId: string) {
      const userRes = await pool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        email_verified_at: Date | null;
        mfa_enabled: boolean;
        must_change_password: boolean;
        created_at: Date;
      }>(
        `SELECT id, email, full_name, role, is_active, email_verified_at, mfa_enabled,
                must_change_password, created_at
         FROM users WHERE id = $1`,
        [userId],
      );
      const user = userRes.rows[0];
      if (!user) {
        throw new UnauthorizedError('User not found');
      }

      const consentsRes = await pool.query<{
        consent_type: string;
        policy_version: string;
        granted: boolean;
        granted_at: Date;
      }>(
        `SELECT consent_type, policy_version, granted, granted_at
         FROM consents WHERE user_id = $1 ORDER BY granted_at DESC`,
        [userId],
      );

      return {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        emailVerified: user.email_verified_at !== null,
        mfaEnabled: user.mfa_enabled,
        mfaSetupRequired: isMfaMandatoryForRole(user.role) && !user.mfa_enabled,
        mustChangePassword: user.must_change_password,
        createdAt: user.created_at,
        consents: consentsRes.rows,
      };
    },

    async acceptDoctorInvite(rawToken: string, newPassword: string, ipAddress?: string) {
      const tokenHash = hashRefreshToken(rawToken);
      const res = await pool.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        used_at: Date | null;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
      }>(
        `SELECT di.id, di.user_id, di.expires_at, di.used_at,
                u.email, u.full_name, u.role, u.is_active
         FROM doctor_invites di
         JOIN users u ON u.id = di.user_id
         WHERE di.token_hash = $1`,
        [tokenHash],
      );

      const invite = res.rows[0];
      if (!invite) {
        throw new AppError(400, 'INVALID_INVITE_TOKEN', 'Invite token is invalid');
      }
      if (invite.used_at !== null) {
        throw new AppError(400, 'INVITE_ALREADY_USED', 'Invite token has already been used');
      }
      if (new Date(invite.expires_at).getTime() <= Date.now()) {
        throw new AppError(400, 'INVITE_EXPIRED', 'Invite token has expired');
      }
      if (!invite.is_active) {
        throw new UnauthorizedError('Doctor account is inactive', 'ACCOUNT_DISABLED');
      }

      validatePasswordStrength(newPassword, { email: invite.email });
      const passwordHash = await hashPassword(newPassword);

      await withTransaction(pool, async (client) => {
        const updatedInvite = await client.query(
          `UPDATE doctor_invites
           SET used_at = now()
           WHERE id = $1 AND used_at IS NULL`,
          [invite.id],
        );
        if (updatedInvite.rowCount !== 1) {
          throw new AppError(400, 'INVITE_ALREADY_USED', 'Invite token has already been used');
        }

        await client.query(
          `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`,
          [passwordHash, invite.user_id],
        );

        await recordAuditLog(client, {
          actorId: invite.user_id,
          actorRole: invite.role,
          action: 'DOCTOR_INVITE_ACCEPTED',
          resourceType: 'doctor_invite',
          resourceId: invite.id,
          ipAddress,
        });
      });

        return {
          user: {
            id: invite.user_id,
            email: invite.email,
            fullName: invite.full_name,
            role: invite.role,
          },
        };
      },

      async requestEmailVerification(email: string, ipAddress?: string): Promise<void> {
        const normalized = email.trim().toLowerCase();
        const res = await pool.query<{
          id: string;
          email: string;
          role: UserRole;
          is_active: boolean;
          email_verified_at: Date | null;
        }>(
          'SELECT id, email, role, is_active, email_verified_at FROM users WHERE email = $1',
          [normalized],
        );
        const user = res.rows[0];
        if (!user || !user.is_active || user.email_verified_at !== null) {
          return;
        }

        const rawToken = generateRefreshToken();
        const tokenHash = hashRefreshToken(rawToken);
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await withTransaction(pool, async (client) => {
          await client.query(
            `UPDATE email_verification_tokens
             SET used_at = now()
             WHERE user_id = $1 AND used_at IS NULL`,
            [user.id],
          );
          await client.query(
            `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, $3)`,
            [user.id, tokenHash, expiresAt],
          );
          await recordAuditLog(client, {
            actorId: user.id,
            actorRole: user.role,
            action: 'AUTH_EMAIL_VERIFICATION_REQUESTED',
            resourceType: 'auth',
            resourceId: user.id,
            ipAddress,
          });
        });

        await emailProvider?.send(buildEmailVerificationEmail(user.email, rawToken));
      },

      async verifyEmail(rawToken: string, ipAddress?: string) {
        const tokenHash = hashRefreshToken(rawToken);
        const res = await pool.query<{
          id: string;
          user_id: string;
          expires_at: Date;
          used_at: Date | null;
          role: UserRole;
        }>(
          `SELECT evt.id, evt.user_id, evt.expires_at, evt.used_at, u.role
           FROM email_verification_tokens evt
           JOIN users u ON u.id = evt.user_id
           WHERE evt.token_hash = $1`,
          [tokenHash],
        );
        const row = res.rows[0];
        if (!row) {
          throw new AppError(400, 'INVALID_VERIFICATION_TOKEN', 'Verification token is invalid');
        }
        if (row.used_at !== null) {
          throw new AppError(400, 'VERIFICATION_TOKEN_USED', 'Verification token has already been used');
        }
        if (new Date(row.expires_at).getTime() <= Date.now()) {
          throw new AppError(400, 'VERIFICATION_TOKEN_EXPIRED', 'Verification token has expired');
        }

        await withTransaction(pool, async (client) => {
          const upd = await client.query(
            `UPDATE email_verification_tokens
             SET used_at = now()
             WHERE id = $1 AND used_at IS NULL`,
            [row.id],
          );
          if (upd.rowCount !== 1) {
            throw new AppError(400, 'VERIFICATION_TOKEN_USED', 'Verification token has already been used');
          }
          await client.query(
            `UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
             WHERE id = $1`,
            [row.user_id],
          );
          await recordAuditLog(client, {
            actorId: row.user_id,
            actorRole: row.role,
            action: 'AUTH_EMAIL_VERIFIED',
            resourceType: 'user',
            resourceId: row.user_id,
            ipAddress,
          });
        });

        return { verified: true };
      },

      async requestPasswordReset(email: string, ipAddress?: string): Promise<void> {
        const normalized = email.trim().toLowerCase();
        const res = await pool.query<{
          id: string;
          email: string;
          role: UserRole;
          is_active: boolean;
        }>('SELECT id, email, role, is_active FROM users WHERE email = $1', [normalized]);
        const user = res.rows[0];
        if (!user || !user.is_active) {
          return;
        }

        const rawToken = generateRefreshToken();
        const tokenHash = hashRefreshToken(rawToken);
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

        await withTransaction(pool, async (client) => {
          await client.query(
            `UPDATE password_reset_tokens
             SET used_at = now()
             WHERE user_id = $1 AND used_at IS NULL`,
            [user.id],
          );
          await client.query(
            `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, $3)`,
            [user.id, tokenHash, expiresAt],
          );
          await recordAuditLog(client, {
            actorId: user.id,
            actorRole: user.role,
            action: 'AUTH_PASSWORD_RESET_REQUESTED',
            resourceType: 'auth',
            resourceId: user.id,
            ipAddress,
          });
        });

        await emailProvider?.send(buildPasswordResetEmail(user.email, rawToken));
      },

      async resetPassword(rawToken: string, newPassword: string, ipAddress?: string) {
        const tokenHash = hashRefreshToken(rawToken);
        const res = await pool.query<{
          id: string;
          user_id: string;
          expires_at: Date;
          used_at: Date | null;
          email: string;
          role: UserRole;
          is_active: boolean;
        }>(
          `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at, u.email, u.role, u.is_active
           FROM password_reset_tokens prt
           JOIN users u ON u.id = prt.user_id
           WHERE prt.token_hash = $1`,
          [tokenHash],
        );
        const row = res.rows[0];
        if (!row) {
          throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid');
        }
        if (row.used_at !== null) {
          throw new AppError(400, 'RESET_TOKEN_USED', 'Reset token has already been used');
        }
        if (new Date(row.expires_at).getTime() <= Date.now()) {
          throw new AppError(400, 'RESET_TOKEN_EXPIRED', 'Reset token has expired');
        }
        if (!row.is_active) {
          throw new UnauthorizedError('Account is disabled', 'ACCOUNT_DISABLED');
        }

        validatePasswordStrength(newPassword, { email: row.email });
        const passwordHash = await hashPassword(newPassword);

        await withTransaction(pool, async (client) => {
          const upd = await client.query(
            `UPDATE password_reset_tokens
             SET used_at = now()
             WHERE id = $1 AND used_at IS NULL`,
            [row.id],
          );
          if (upd.rowCount !== 1) {
            throw new AppError(400, 'RESET_TOKEN_USED', 'Reset token has already been used');
          }

          await client.query(
            `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`,
            [passwordHash, row.user_id],
          );

          // Security requirement: revoke ALL refresh tokens after password reset
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = now()
             WHERE user_id = $1 AND revoked_at IS NULL`,
            [row.user_id],
          );

          await recordAuditLog(client, {
            actorId: row.user_id,
            actorRole: row.role,
            action: 'AUTH_PASSWORD_RESET_COMPLETED',
            resourceType: 'user',
            resourceId: row.user_id,
            ipAddress,
          });
        });

        return { reset: true };
      },

      async listSessions(userId: string, currentRawToken?: string) {
        const currentHash = currentRawToken ? hashRefreshToken(currentRawToken) : null;
        const res = await pool.query<{
          id: string;
          family_id: string;
          token_hash: string;
          ip_address: string | null;
          user_agent: string | null;
          created_at: Date;
          expires_at: Date;
          last_used_at: Date;
        }>(
          `SELECT id, family_id, token_hash, ip_address, user_agent, created_at, expires_at, last_used_at
           FROM refresh_tokens
           WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
           ORDER BY last_used_at DESC, created_at DESC`,
          [userId],
        );

        return res.rows.map((s) => ({
          id: s.id,
          familyId: s.family_id,
          ipAddress: s.ip_address,
          userAgent: s.user_agent,
          createdAt: s.created_at.toISOString(),
          expiresAt: s.expires_at.toISOString(),
          lastUsedAt: s.last_used_at.toISOString(),
          isCurrent: currentHash !== null && s.token_hash === currentHash,
        }));
      },

      async revokeSession(userId: string, actorRole: UserRole, sessionId: string, ipAddress?: string) {
        const res = await pool.query<{ id: string; user_id: string; family_id: string }>(
          'SELECT id, user_id, family_id FROM refresh_tokens WHERE id = $1',
          [sessionId],
        );
        const session = res.rows[0];
        if (!session) {
          throw new NotFoundError('Session not found');
        }
        if (session.user_id !== userId) {
          throw new ForbiddenError('You can only revoke your own sessions');
        }

        await withTransaction(pool, async (client) => {
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = now()
             WHERE id = $1 AND revoked_at IS NULL`,
            [sessionId],
          );
          await recordAuditLog(client, {
            actorId: userId,
            actorRole,
            action: 'AUTH_SESSION_REVOKED',
            resourceType: 'refresh_token',
            resourceId: sessionId,
            ipAddress,
          });
        });

        return { revoked: true };
      },

      async logoutAll(userId: string, actorRole: UserRole, ipAddress?: string) {
        const revokedCount = await withTransaction(pool, async (client) => {
          const upd = await client.query(
            `UPDATE refresh_tokens SET revoked_at = now()
             WHERE user_id = $1 AND revoked_at IS NULL`,
            [userId],
          );
          await recordAuditLog(client, {
            actorId: userId,
            actorRole,
            action: 'AUTH_LOGOUT_ALL',
            resourceType: 'auth',
            resourceId: userId,
            ipAddress,
            metadata: { revokedCount: upd.rowCount ?? 0 },
          });
          return upd.rowCount ?? 0;
        });

        return { revokedCount };
      },

      async changePassword(
        userId: string,
        currentPassword: string,
        newPassword: string,
        currentRawToken?: string,
        ipAddress?: string,
      ) {
        const userRes = await pool.query<{
          id: string;
          email: string;
          password_hash: string;
          role: UserRole;
          is_active: boolean;
        }>(
          'SELECT id, email, password_hash, role, is_active FROM users WHERE id = $1',
          [userId],
        );
        const user = userRes.rows[0];
        if (!user || !user.is_active) {
          throw new UnauthorizedError('User not found or inactive');
        }
        if (!(await verifyPassword(user.password_hash, currentPassword))) {
          await recordAuditLog(pool, {
            actorId: userId,
            actorRole: user.role,
            action: 'AUTH_PASSWORD_CHANGE_FAILED',
            resourceType: 'user',
            resourceId: userId,
            ipAddress,
          });
          throw new UnauthorizedError('Current password is incorrect', 'INVALID_CREDENTIALS');
        }

        validatePasswordStrength(newPassword, { email: user.email });
        const newHash = await hashPassword(newPassword);
        const currentHash = currentRawToken ? hashRefreshToken(currentRawToken) : null;

        const revokedOthersCount = await withTransaction(pool, async (client) => {
          await client.query(
            `UPDATE users
             SET password_hash = $1,
                 must_change_password = false,
                 updated_at = now()
             WHERE id = $2`,
            [newHash, userId],
          );

          const upd = currentHash
            ? await client.query(
                `UPDATE refresh_tokens SET revoked_at = now()
                 WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
                [userId, currentHash],
              )
            : await client.query(
                `UPDATE refresh_tokens SET revoked_at = now()
                 WHERE user_id = $1 AND revoked_at IS NULL`,
                [userId],
              );

          await recordAuditLog(client, {
            actorId: userId,
            actorRole: user.role,
            action: 'AUTH_PASSWORD_CHANGED',
            resourceType: 'user',
            resourceId: userId,
            ipAddress,
            metadata: { revokedOtherSessions: upd.rowCount ?? 0 },
          });

          return upd.rowCount ?? 0;
        });

        return { changed: true, revokedOtherSessions: revokedOthersCount };
      },
    };
  }
