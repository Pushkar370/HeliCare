import { Pool } from 'pg';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';

export function createAccessService(pool: Pool) {
  return {
    async getPatientSummary(
      actor: AuthenticatedUser,
      targetPatientId: string,
      ipAddress?: string,
    ) {
      // Patient ownership check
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

      // Doctor relationship check: doctor must have a non-cancelled appointment with this patient
      if (actor.role === 'doctor') {
        const rel = await pool.query<{ exists: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM appointments
             WHERE doctor_id = $1 AND patient_id = $2 AND status <> 'cancelled'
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
        date_of_birth: string;
        blood_group: string | null;
      }>(
        `SELECT p.user_id, u.full_name, u.email, p.date_of_birth::text, p.blood_group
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

    async getAuditLogs(actor: AuthenticatedUser, limit = 50, ipAddress?: string) {
      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'AUDIT_LOG_VIEWED',
        resourceType: 'audit_logs',
        ipAddress,
      });

      const res = await pool.query(
        `SELECT id, actor_id, actor_role, action, resource_type, resource_id, metadata, created_at
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
  };
}
