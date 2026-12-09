import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import {
  buildRandomStorageKey,
  signReportDownloadToken,
  StorageProvider,
  validateMagicBytes,
  verifyReportDownloadToken,
} from '../lib/storage.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';

export function createReportsService(pool: Pool, storage: StorageProvider, env: AppEnv) {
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
             WHERE doctor_id = $1 AND patient_id = $2 AND status <> 'cancelled'
           ) AS exists`,
          [actor.id, input.patientId],
        );
        if (!rel.rows[0]?.exists) {
          throw new ForbiddenError('Doctor does not have an appointment with this patient');
        }
        targetPatientId = input.patientId;
      }

      const storageKey = buildRandomStorageKey(verifiedMime);
      await storage.putObject(storageKey, input.fileBuffer, verifiedMime);

      try {
        return await withTransaction(pool, async (client) => {
          const safeOriginal = input.originalName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120);
          const ins = await client.query<{
            id: string;
            patient_id: string;
            mime_type: string;
            size_bytes: number;
            created_at: Date;
          }>(
            `INSERT INTO medical_reports
               (patient_id, uploaded_by, appointment_id, original_name, mime_type, size_bytes,
                storage_provider, storage_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, patient_id, mime_type, size_bytes, created_at`,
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
             WHERE doctor_id = $1 AND patient_id = $2 AND status <> 'cancelled'
           ) AS exists`,
          [actor.id, report.patient_id],
        );
        if (!rel.rows[0]?.exists) {
          throw new ForbiddenError('Doctor does not have an appointment with this patient');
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
