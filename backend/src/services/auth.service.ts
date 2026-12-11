import crypto from 'node:crypto';
import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { AppError, ConflictError, UnauthorizedError } from '../lib/errors.js';
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  EmailProvider,
} from '../lib/email.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  UserRole,
} from '../lib/tokens.js';
import { recordAuditLog } from './audit.service.js';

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
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    emailVerified: boolean;
  };
}

export function createAuthService(
  pool: Pool,
  env: AppEnv,
  emailProvider?: EmailProvider,
) {
  const refreshExpiryDate = () =>
    new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  return {
    async register(input: RegisterInput, ipAddress?: string): Promise<AuthResult> {
      const normalizedEmail = input.email.trim().toLowerCase();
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
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [created.id, familyId, refreshHash, refreshExpiryDate()],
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
        },
      };
    },

    async login(input: LoginInput, ipAddress?: string): Promise<AuthResult> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const res = await pool.query<{
        id: string;
        email: string;
        password_hash: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        email_verified_at: Date | null;
      }>(
        `SELECT id, email, password_hash, full_name, role, is_active, email_verified_at
         FROM users WHERE email = $1`,
        [normalizedEmail],
      );

      const user = res.rows[0];
      if (!user || !(await verifyPassword(user.password_hash, input.password))) {
        await recordAuditLog(pool, {
          actorId: user?.id ?? null,
          actorRole: user?.role ?? 'anonymous',
          action: 'AUTH_LOGIN_FAILED',
          resourceType: 'auth',
          ipAddress,
        });
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      if (!user.is_active) {
        throw new UnauthorizedError('Account is disabled', 'ACCOUNT_DISABLED');
      }

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const familyId = crypto.randomUUID();

      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [user.id, familyId, refreshHash, refreshExpiryDate()],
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
        accessToken,
        refreshToken: rawRefresh,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          emailVerified: user.email_verified_at !== null,
        },
      };
    },

    async refresh(rawToken: string | undefined, ipAddress?: string): Promise<AuthResult> {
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
      }>(
        `SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at,
                u.email, u.full_name, u.role, u.is_active, u.email_verified_at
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
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [row.user_id, row.family_id, nextRefreshHash, refreshExpiryDate()],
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
        created_at: Date;
      }>(
        'SELECT id, email, full_name, role, is_active, email_verified_at, created_at FROM users WHERE id = $1',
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
          role: UserRole;
          is_active: boolean;
        }>(
          `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at, u.role, u.is_active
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
    };
  }
