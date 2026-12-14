import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import {
  buildRandomStorageKey,
  MalwareScanner,
  NoopMalwareScanner,
  sanitizeUploadFilename,
  signReportDownloadToken,
  StorageProvider,
  validateMagicBytes,
  verifyReportDownloadToken,
} from '../lib/storage.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';

export function createReportsService(
  pool: Pool,
  storage: StorageProvider,
  env: AppEnv,
  malwareScanner: MalwareScanner = new NoopMalwareScanner(),
) {
  return {
    async uploadReport(
      actor: AuthenticatedUser,
      input: {
        fileBuffer: Buffer;
        mimeType: string;
        originalName: string;
        sizeBytes: number;
        patientId?: string;
        appointmentId?: string;
      },
      ipAddress?: string,
    ) {
      if (input.sizeBytes <= 0 || input.sizeBytes > env.MAX_UPLOAD_BYTES) {
        throw new AppError(
          400,
          'FILE_TOO_LARGE',
          `File size must be between 1 byte and ${env.MAX_UPLOAD_BYTES} bytes`,
        );
      }

      const verifiedMime = validateMagicBytes(input.fileBuffer, input.mimeType);
      if (!verifiedMime) {
        throw new AppError(
          400,
          'INVALID_FILE_TYPE',
          'Only valid PDF, PNG, and JPEG files are permitted',
        );
      }

      const scanResult = await malwareScanner.scan(input.fileBuffer, verifiedMime);
      if (!scanResult.clean) {
        throw new AppError(
          400,
          'MALWARE_DETECTED',
          scanResult.reason ?? 'Uploaded file failed security scanning',
        );
      }

      let targetPatientId = actor.id;
      if (actor.role === 'patient') {
        if (input.patientId && input.patientId !== actor.id) {
          throw new ForbiddenError('Patients can only upload reports for themselves');
        }
      } else if (actor.role === 'doctor') {
        if (!input.patientId) {
          throw new AppError(400, 'PATIENT_ID_REQUIRED', 'patientId is required for doctor uploads');
        }
        const rel = await pool.query<{ exists: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM appointments
             WHERE doctor_id = $1 AND patient_id = $2
               AND status IN ('confirmed', 'in_progress', 'completed')
           ) AS exists`,
          [actor.id, input.patientId],
        );
        if (!rel.rows[0]?.exists) {
          throw new ForbiddenError('Doctor does not have an appointment with this patient');
        }
        targetPatientId = input.patientId;
      }

      if (input.appointmentId) {
        const aptRes = await pool.query<{ patient_id: string; doctor_id: string }>(
          'SELECT patient_id, doctor_id FROM appointments WHERE id = $1',
          [input.appointmentId],
        );
        const aptRow = aptRes.rows[0];
        if (
          !aptRow ||
          aptRow.patient_id !== targetPatientId ||
          (actor.role === 'doctor' && aptRow.doctor_id !== actor.id)
        ) {
          throw new ForbiddenError('Appointment does not belong to this patient/doctor pair');
        }
      }

      const storageKey = buildRandomStorageKey(verifiedMime);
      await storage.putObject(storageKey, input.fileBuffer, verifiedMime);

      try {
        return await withTransaction(pool, async (client) => {
          const safeOriginal = sanitizeUploadFilename(input.originalName);
          const ins = await client.query<{
            id: string;
            patient_id: string;
            original_name: string;
            mime_type: string;
            size_bytes: number;
            created_at: Date;
          }>(
            `INSERT INTO medical_reports
               (patient_id, uploaded_by, appointment_id, original_name, mime_type, size_bytes,
                storage_provider, storage_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, patient_id, original_name, mime_type, size_bytes, created_at`,
            [
              targetPatientId,
              actor.id,
              input.appointmentId ?? null,
              safeOriginal,
              verifiedMime,
              input.sizeBytes,
              storage.providerName,
              storageKey,
            ],
          );

          const row = ins.rows[0];
          await recordAuditLog(client, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'REPORT_UPLOADED',
            resourceType: 'medical_report',
            resourceId: row.id,
            ipAddress,
            metadata: { mimeType: verifiedMime, sizeBytes: input.sizeBytes },
          });

          return {
            id: row.id,
            patientId: row.patient_id,
            originalName: row.original_name,
            mimeType: row.mime_type,
            sizeBytes: row.size_bytes,
            createdAt: row.created_at.toISOString(),
          };
        });
      } catch (err) {
        await storage.deleteObject(storageKey).catch(() => {});
        throw err;
      }
    },

    async listForPatient(
      patientId: string,
      options: { page?: number; limit?: number } = {},
      ipAddress?: string,
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM medical_reports WHERE patient_id = $1',
        [patientId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query<{
        id: string;
        patient_id: string;
        appointment_id: string | null;
        original_name: string;
        mime_type: string;
        size_bytes: number;
        created_at: Date;
      }>(
        `SELECT id, patient_id, appointment_id, original_name, mime_type, size_bytes, created_at
         FROM medical_reports
         WHERE patient_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [patientId, limit, offset],
      );

      await recordAuditLog(pool, {
        actorId: patientId,
        actorRole: 'patient',
        action: 'REPORT_LIST_READ',
        resourceType: 'medical_report',
        resourceId: patientId,
        ipAddress,
        metadata: { count: res.rows.length },
      });

      return {
        reports: res.rows.map((r) => ({
          id: r.id,
          patientId: r.patient_id,
          appointmentId: r.appointment_id,
          originalName: r.original_name,
          mimeType: r.mime_type,
          sizeBytes: r.size_bytes,
          createdAt: r.created_at.toISOString(),
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async listPatientReportsForDoctor(
      doctorId: string,
      patientId: string,
      options: { page?: number; limit?: number } = {},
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
          action: 'REPORT_ACCESS_DENIED',
          resourceType: 'medical_report',
          resourceId: patientId,
          ipAddress,
        });
        throw new ForbiddenError(
          'Doctors can only read reports of patients with a confirmed, in-progress, or completed appointment',
        );
      }

      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM medical_reports WHERE patient_id = $1',
        [patientId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query<{
        id: string;
        patient_id: string;
        appointment_id: string | null;
        original_name: string;
        mime_type: string;
        size_bytes: number;
        created_at: Date;
      }>(
        `SELECT id, patient_id, appointment_id, original_name, mime_type, size_bytes, created_at
         FROM medical_reports
         WHERE patient_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [patientId, limit, offset],
      );

      await recordAuditLog(pool, {
        actorId: doctorId,
        actorRole: 'doctor',
        action: 'REPORT_LIST_READ',
        resourceType: 'medical_report',
        resourceId: patientId,
        ipAddress,
        metadata: { patientId, count: res.rows.length },
      });

      return {
        reports: res.rows.map((r) => ({
          id: r.id,
          patientId: r.patient_id,
          appointmentId: r.appointment_id,
          originalName: r.original_name,
          mimeType: r.mime_type,
          sizeBytes: r.size_bytes,
          createdAt: r.created_at.toISOString(),
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async issueSignedDownloadUrl(
      actor: AuthenticatedUser,
      reportId: string,
      ipAddress?: string,
    ) {
      const res = await pool.query<{ id: string; patient_id: string }>(
        'SELECT id, patient_id FROM medical_reports WHERE id = $1',
        [reportId],
      );
      const report = res.rows[0];
      if (!report) {
        throw new NotFoundError('Report not found');
      }

      if (actor.role === 'patient' && report.patient_id !== actor.id) {
        throw new ForbiddenError('You can only access your own medical reports');
      }
      if (actor.role === 'doctor') {
        const rel = await pool.query<{ exists: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM appointments
             WHERE doctor_id = $1 AND patient_id = $2
               AND status IN ('confirmed', 'in_progress', 'completed')
           ) AS exists`,
          [actor.id, report.patient_id],
        );
        if (!rel.rows[0]?.exists) {
          throw new ForbiddenError('Doctor does not have a confirmed or active appointment with this patient');
        }
      }

      const ttlSec = 300;
      const token = signReportDownloadToken(
        {
          reportId: report.id,
          userId: actor.id,
          expiresAtMs: Date.now() + ttlSec * 1000,
        },
        env.FILE_SIGNING_SECRET,
      );

      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'REPORT_URL_ISSUED',
        resourceType: 'medical_report',
        resourceId: report.id,
        ipAddress,
      });

      return {
        downloadUrl: `/api/reports/${report.id}/file?token=${encodeURIComponent(token)}`,
        expiresInSeconds: ttlSec,
      };
    },

    async downloadWithSignedToken(
      reportId: string,
      token: string | undefined,
      ipAddress?: string,
    ) {
      if (!token) {
        throw new UnauthorizedError('Signed download token is required', 'FILE_TOKEN_REQUIRED');
      }
      const verified = verifyReportDownloadToken(token, env.FILE_SIGNING_SECRET);
      if (!verified || verified.reportId !== reportId) {
        throw new UnauthorizedError('Invalid or expired download token', 'INVALID_FILE_TOKEN');
      }

      const res = await pool.query<{
        id: string;
        storage_key: string;
        mime_type: string;
        original_name: string;
      }>(
        'SELECT id, storage_key, mime_type, original_name FROM medical_reports WHERE id = $1',
        [reportId],
      );
      const report = res.rows[0];
      if (!report) {
        throw new NotFoundError('Report not found');
      }

      const buffer = await storage.getObject(report.storage_key);

      await recordAuditLog(pool, {
        actorId: verified.userId,
        actorRole: 'authorized_token',
        action: 'REPORT_DOWNLOADED',
        resourceType: 'medical_report',
        resourceId: report.id,
        ipAddress,
      });

      return {
        buffer,
        mimeType: report.mime_type,
        originalName: report.original_name,
      };
    },
  };
}
