import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';

export function createAccessService(pool: Pool) {
  return {
    async getOwnPatientProfile(patientId: string, ipAddress?: string) {
      const res = await pool.query<{
        user_id: string;
        email: string;
        full_name: string;
        date_of_birth: string;
        gender: string | null;
        phone: string | null;
        blood_group: string | null;
        allergies: string | null;
        emergency_contact: string | null;
      }>(
        `SELECT p.user_id, u.email, u.full_name, p.date_of_birth::text,
                p.gender, p.phone, p.blood_group, p.allergies, p.emergency_contact
         FROM patient_profiles p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = $1`,
        [patientId],
      );
      const p = res.rows[0];
      if (!p) {
        throw new NotFoundError('Patient profile not found');
      }

      await recordAuditLog(pool, {
        actorId: patientId,
        actorRole: 'patient',
        action: 'PATIENT_PROFILE_READ',
        resourceType: 'patient_profile',
        resourceId: patientId,
        ipAddress,
      });

      return {
        userId: p.user_id,
        email: p.email,
        fullName: p.full_name,
        dateOfBirth: p.date_of_birth,
        gender: p.gender,
        phone: p.phone,
        bloodGroup: p.blood_group,
        allergies: p.allergies,
        emergencyContact: p.emergency_contact,
      };
    },

    async updateOwnPatientProfile(
      patientId: string,
      input: {
        fullName?: string;
        gender?: string | null;
        phone?: string | null;
        bloodGroup?: string | null;
        allergies?: string | null;
        emergencyContact?: string | null;
      },
      ipAddress?: string,
    ) {
      await withTransaction(pool, async (client) => {
        if (input.fullName !== undefined) {
          await client.query(
            `UPDATE users SET full_name = $1, updated_at = now() WHERE id = $2`,
            [input.fullName.trim(), patientId],
          );
        }

        const up = await client.query(
          `UPDATE patient_profiles
           SET gender = CASE WHEN $1::boolean THEN $2 ELSE gender END,
               phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
               blood_group = CASE WHEN $5::boolean THEN $6 ELSE blood_group END,
               allergies = CASE WHEN $7::boolean THEN $8 ELSE allergies END,
               emergency_contact = CASE WHEN $9::boolean THEN $10 ELSE emergency_contact END,
               updated_at = now()
           WHERE user_id = $11
           RETURNING user_id`,
          [
            input.gender !== undefined,
            input.gender ?? null,
            input.phone !== undefined,
            input.phone ?? null,
            input.bloodGroup !== undefined,
            input.bloodGroup ?? null,
            input.allergies !== undefined,
            input.allergies ?? null,
            input.emergencyContact !== undefined,
            input.emergencyContact ?? null,
            patientId,
          ],
        );
        if (!up.rows[0]) {
          throw new NotFoundError('Patient profile not found');
        }

        await recordAuditLog(client, {
          actorId: patientId,
          actorRole: 'patient',
          action: 'PATIENT_PROFILE_UPDATED',
          resourceType: 'patient_profile',
          resourceId: patientId,
          ipAddress,
        });
      });

      return this.getOwnPatientProfile(patientId, ipAddress);
    },

    async getPatientSummary(
      actor: AuthenticatedUser,
      targetPatientId: string,
      ipAddress?: string,
    ) {
      if (actor.role === 'patient' && actor.id !== targetPatientId) {
        await recordAuditLog(pool, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'PATIENT_PROFILE_DENIED',
          resourceType: 'patient_profile',
          resourceId: targetPatientId,
          ipAddress,
        });
        throw new ForbiddenError('Patients can only access their own profile data');
      }

      if (actor.role === 'doctor') {
        const rel = await pool.query<{ exists: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM appointments
             WHERE doctor_id = $1 AND patient_id = $2
               AND status IN ('confirmed', 'in_progress', 'completed')
           ) AS exists`,
          [actor.id, targetPatientId],
        );
        if (!rel.rows[0]?.exists) {
          await recordAuditLog(pool, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'PATIENT_PROFILE_DENIED',
            resourceType: 'patient_profile',
            resourceId: targetPatientId,
            ipAddress,
          });
          throw new ForbiddenError('Doctors can only access profiles of patients they have appointments with');
        }
      }

      const res = await pool.query<{
        user_id: string;
        full_name: string;
        email: string;
        is_active: boolean;
        anonymized_at: Date | null;
        date_of_birth: string;
        blood_group: string | null;
      }>(
        `SELECT p.user_id, u.full_name, u.email, u.is_active, u.anonymized_at,
                p.date_of_birth::text, p.blood_group
         FROM patient_profiles p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = $1`,
        [targetPatientId],
      );

      const profile = res.rows[0];
      if (!profile) {
        throw new NotFoundError('Patient profile not found');
      }

      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'PATIENT_PROFILE_READ',
        resourceType: 'patient_profile',
        resourceId: targetPatientId,
        ipAddress,
      });

      // Data minimization: admins receive non-clinical administrative account fields only
      if (actor.role === 'admin') {
        return {
          userId: profile.user_id,
          fullName: profile.full_name,
          isActive: profile.is_active,
          anonymized: profile.anonymized_at !== null,
        };
      }

      return {
        userId: profile.user_id,
        fullName: profile.full_name,
        email: profile.email,
        dateOfBirth: profile.date_of_birth,
        bloodGroup: profile.blood_group,
      };
    },

    async getDoctorWorkspaceStatus(actor: AuthenticatedUser) {
      const res = await pool.query<{
        user_id: string;
        specialty: string;
        license_number: string;
        is_verified: boolean;
      }>(
        `SELECT user_id, specialty, license_number, is_verified
         FROM doctor_profiles WHERE user_id = $1`,
        [actor.id],
      );
      if (!res.rows[0]) {
        throw new NotFoundError('Doctor profile not found');
      }
      return {
        userId: res.rows[0].user_id,
        specialty: res.rows[0].specialty,
        licenseNumber: res.rows[0].license_number,
        isVerified: res.rows[0].is_verified,
      };
    },

    async getAuditLogs(
      actor: AuthenticatedUser,
      options: { page?: number; limit?: number; action?: string; actorRole?: string },
      ipAddress?: string,
    ) {
      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'AUDIT_LOG_VIEWED',
        resourceType: 'audit_logs',
        ipAddress,
      });

      const { page, limit, offset } = normalizePagination(options.page, options.limit, 50, 200);
      const conditions: string[] = [];
      const values: unknown[] = [];

      if (options.action) {
        values.push(`%${options.action.trim()}%`);
        conditions.push(`action ILIKE $${values.length}`);
      }
      if (options.actorRole) {
        values.push(options.actorRole.trim());
        conditions.push(`actor_role = $${values.length}`);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM audit_logs ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT id, actor_id, actor_role, action, resource_type, resource_id, metadata, created_at
         FROM audit_logs
         ${where}
         ORDER BY created_at DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );
      return {
        logs: res.rows,
        pagination: buildPaginationMeta(page, limit, total),
      };
    },
  };
}
