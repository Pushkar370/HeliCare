import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AppError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { buildNewRecordEmail, EmailProvider } from '../lib/email.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';
import { insertNotification } from './notifications.service.js';

export type RecordType = 'consultation_note' | 'vitals' | 'lab_summary';

export interface CreateMedicalRecordInput {
  appointmentId: string;
  recordType: RecordType;
  title: string;
  diagnosis?: string;
  clinicalNotes: string;
  vitals?: Record<string, unknown>;
}

export function createRecordsService(pool: Pool, emailProvider: EmailProvider) {
  function mapRow(r: Record<string, unknown>) {
    return {
      id: r.id as string,
      patientId: r.patient_id as string,
      doctorId: r.doctor_id as string,
      doctorName: (r.doctor_name as string | undefined) ?? undefined,
      appointmentId: (r.appointment_id as string | null) ?? null,
      recordType: r.record_type as RecordType,
      title: r.title as string,
      diagnosis: (r.diagnosis as string | null) ?? null,
      clinicalNotes: r.clinical_notes as string,
      vitals: (r.vitals as Record<string, unknown> | null) ?? null,
      createdAt: (r.created_at as Date).toISOString(),
    };
  }

  return {
    async createRecord(
      doctorId: string,
      input: CreateMedicalRecordInput,
      ipAddress?: string,
    ) {
      let patientEmailToNotify: string | null = null;

      const record = await withTransaction(pool, async (client) => {
        const aptRes = await client.query<{
          id: string;
          patient_id: string;
          doctor_id: string;
          status: string;
          patient_email: string;
        }>(
          `SELECT a.id, a.patient_id, a.doctor_id, a.status, u.email AS patient_email
           FROM appointments a
           JOIN users u ON u.id = a.patient_id
           WHERE a.id = $1`,
          [input.appointmentId],
        );
        const apt = aptRes.rows[0];
        if (!apt) {
          throw new NotFoundError('Appointment not found');
        }
        if (apt.doctor_id !== doctorId) {
          throw new ForbiddenError('Only the treating doctor can add records for this appointment');
        }
        if (!['confirmed', 'in_progress', 'completed'].includes(apt.status)) {
          throw new AppError(
            400,
            'INVALID_APPOINTMENT_STATUS',
            `Cannot create a medical record for an appointment in '${apt.status}' status`,
          );
        }

        const ins = await client.query(
          `INSERT INTO medical_records
             (patient_id, doctor_id, appointment_id, record_type, title, diagnosis, clinical_notes, vitals)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
           RETURNING *`,
          [
            apt.patient_id,
            doctorId,
            apt.id,
            input.recordType,
            input.title.trim(),
            input.diagnosis?.trim() ?? null,
            input.clinicalNotes.trim(),
            input.vitals ? JSON.stringify(input.vitals) : null,
          ],
        );
        const created = ins.rows[0];

        // Audit entry contains ONLY opaque IDs/types — never clinical_notes, diagnosis, vitals, or title
        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'RECORD_CREATED',
          resourceType: 'medical_record',
          resourceId: created.id as string,
          ipAddress,
          metadata: {
            appointmentId: apt.id,
            patientId: apt.patient_id,
            recordType: input.recordType,
          },
        });

        await insertNotification(client, {
          userId: apt.patient_id,
          type: 'record_added',
          title: 'New consultation summary',
          body: 'A new clinical summary has been added to your Heli Care account. Log in to view it.',
          metadata: { recordId: created.id },
        });

        patientEmailToNotify = apt.patient_email;
        return mapRow(created);
      });

      if (patientEmailToNotify) {
        await emailProvider.send(buildNewRecordEmail(patientEmailToNotify));
      }

      return record;
    },

    async listForPatient(
      patientId: string,
      options: { page?: number; limit?: number },
      ipAddress?: string,
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM medical_records WHERE patient_id = $1',
        [patientId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT r.*, du.full_name AS doctor_name
         FROM medical_records r
         JOIN users du ON du.id = r.doctor_id
         WHERE r.patient_id = $1
         ORDER BY r.created_at DESC
         LIMIT $2 OFFSET $3`,
        [patientId, limit, offset],
      );

      await recordAuditLog(pool, {
        actorId: patientId,
        actorRole: 'patient',
        action: 'RECORD_LIST_READ',
        resourceType: 'medical_record',
        resourceId: patientId,
        ipAddress,
        metadata: { count: res.rows.length },
      });

      return {
        records: res.rows.map(mapRow),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async listPatientRecordsForDoctor(
      doctorId: string,
      patientId: string,
      options: { page?: number; limit?: number },
      ipAddress?: string,
    ) {
      const rel = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS(
           SELECT 1 FROM appointments
           WHERE doctor_id = $1 AND patient_id = $2
             AND status IN ('confirmed', 'in_progress', 'completed')
         ) AS exists`,
        [doctorId, patientId],
      );
      if (!rel.rows[0]?.exists) {
        await recordAuditLog(pool, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'RECORD_ACCESS_DENIED',
          resourceType: 'medical_record',
          resourceId: patientId,
          ipAddress,
        });
        throw new ForbiddenError('Doctors can only read records of patients they have an appointment with');
      }

      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM medical_records WHERE patient_id = $1',
        [patientId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT r.*, du.full_name AS doctor_name
         FROM medical_records r
         JOIN users du ON du.id = r.doctor_id
         WHERE r.patient_id = $1
         ORDER BY r.created_at DESC
         LIMIT $2 OFFSET $3`,
        [patientId, limit, offset],
      );

      await recordAuditLog(pool, {
        actorId: doctorId,
        actorRole: 'doctor',
        action: 'RECORD_LIST_READ',
        resourceType: 'medical_record',
        resourceId: patientId,
        ipAddress,
        metadata: { patientId, count: res.rows.length },
      });

      return {
        records: res.rows.map(mapRow),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async getById(actor: AuthenticatedUser, recordId: string, ipAddress?: string) {
      const res = await pool.query(
        `SELECT r.*, du.full_name AS doctor_name
         FROM medical_records r
         JOIN users du ON du.id = r.doctor_id
         WHERE r.id = $1`,
        [recordId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundError('Medical record not found');
      }

      if (actor.role === 'patient' && row.patient_id !== actor.id) {
        await recordAuditLog(pool, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'RECORD_ACCESS_DENIED',
          resourceType: 'medical_record',
          resourceId: recordId,
          ipAddress,
        });
        throw new ForbiddenError('You can only read your own medical records');
      }

      if (actor.role === 'doctor') {
        const rel = await pool.query<{ exists: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM appointments
             WHERE doctor_id = $1 AND patient_id = $2
               AND status IN ('confirmed', 'in_progress', 'completed')
           ) AS exists`,
          [actor.id, row.patient_id],
        );
        if (!rel.rows[0]?.exists) {
          await recordAuditLog(pool, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'RECORD_ACCESS_DENIED',
            resourceType: 'medical_record',
            resourceId: recordId,
            ipAddress,
          });
          throw new ForbiddenError('You do not have an appointment with this patient');
        }
      }

      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'RECORD_READ',
        resourceType: 'medical_record',
        resourceId: recordId,
        ipAddress,
        metadata: { recordType: row.record_type },
      });

      return mapRow(row);
    },
  };
}
