import crypto from 'node:crypto';
import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { verifyPassword } from '../lib/password.js';
import {
  signReportDownloadToken,
  StorageProvider,
  verifyReportDownloadToken,
} from '../lib/storage.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';
import { createMfaService } from './mfa.service.js';

export type ConsentType = 'data_processing' | 'telehealth_terms' | 'video_consultation';
export const CURRENT_CONSENT_VERSION = 'v1.0';

export type DataRequestType = 'export' | 'correction' | 'erasure';

export async function hasActiveConsent(
  db: Pick<Pool, 'query'>,
  userId: string,
  consentType: ConsentType,
): Promise<boolean> {
  const res = await db.query<{ granted: boolean }>(
    `SELECT granted
     FROM consents
     WHERE user_id = $1 AND consent_type = $2
     ORDER BY granted_at DESC, id DESC
     LIMIT 1`,
    [userId, consentType],
  );
  return Boolean(res.rows[0]?.granted);
}

export function createPrivacyService(
  pool: Pool,
  storage: StorageProvider,
  env: AppEnv,
  mfaService: ReturnType<typeof createMfaService>,
) {
  async function getConsentState(userId: string) {
    const res = await pool.query<{
      id: string;
      consent_type: ConsentType;
      policy_version: string;
      granted: boolean;
      granted_at: Date;
      withdrawn_at: Date | null;
    }>(
      `SELECT id, consent_type, policy_version, granted, granted_at, withdrawn_at
       FROM consents
       WHERE user_id = $1
       ORDER BY granted_at DESC, id DESC`,
      [userId],
    );

    const latestByType: Record<
      ConsentType,
      { granted: boolean; policyVersion: string; updatedAt: string | null }
    > = {
      data_processing: { granted: false, policyVersion: CURRENT_CONSENT_VERSION, updatedAt: null },
      telehealth_terms: { granted: false, policyVersion: CURRENT_CONSENT_VERSION, updatedAt: null },
      video_consultation: { granted: false, policyVersion: CURRENT_CONSENT_VERSION, updatedAt: null },
    };

    const seen = new Set<ConsentType>();
    for (const row of res.rows) {
      if (!seen.has(row.consent_type)) {
        seen.add(row.consent_type);
        latestByType[row.consent_type] = {
          granted: row.granted,
          policyVersion: row.policy_version,
          updatedAt: (row.withdrawn_at ?? row.granted_at).toISOString(),
        };
      }
    }

    return {
      current: latestByType,
      history: res.rows.map((r) => ({
        id: r.id,
        consentType: r.consent_type,
        policyVersion: r.policy_version,
        granted: r.granted,
        grantedAt: r.granted_at.toISOString(),
        withdrawnAt: r.withdrawn_at ? r.withdrawn_at.toISOString() : null,
      })),
    };
  }

  async function grantConsent(
    actor: AuthenticatedUser,
    consentType: ConsentType,
    policyVersion: string = CURRENT_CONSENT_VERSION,
    ipAddress?: string,
  ) {
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO consents (user_id, consent_type, policy_version, granted, granted_at, withdrawn_at)
         VALUES ($1, $2, $3, true, now(), NULL)`,
        [actor.id, consentType, policyVersion],
      );
      await recordAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'CONSENT_GRANTED',
        resourceType: 'consent',
        resourceId: actor.id,
        ipAddress,
        metadata: { consentType, policyVersion },
      });
    });

    return getConsentState(actor.id);
  }

  async function withdrawConsent(
    actor: AuthenticatedUser,
    consentType: ConsentType,
    ipAddress?: string,
  ) {
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO consents (user_id, consent_type, policy_version, granted, granted_at, withdrawn_at)
         VALUES ($1, $2, $3, false, now(), now())`,
        [actor.id, consentType, CURRENT_CONSENT_VERSION],
      );
      await recordAuditLog(client, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'CONSENT_WITHDRAWN',
        resourceType: 'consent',
        resourceId: actor.id,
        ipAddress,
        metadata: { consentType, policyVersion: CURRENT_CONSENT_VERSION },
      });
    });

    return getConsentState(actor.id);
  }

  async function processExportRequest(requestId: string): Promise<void> {
    const reqRes = await pool.query<{
      id: string;
      patient_id: string;
      request_type: DataRequestType;
      status: string;
    }>(
      `SELECT id, patient_id, request_type, status
       FROM patient_data_requests WHERE id = $1`,
      [requestId],
    );
    const reqRow = reqRes.rows[0];
    if (!reqRow || reqRow.request_type !== 'export' || reqRow.status === 'completed') {
      return;
    }

    const patientId = reqRow.patient_id;
    const [profileRes, consentsRes, aptsRes, rxRes, recRes, repRes] = await Promise.all([
      pool.query(
        `SELECT u.id, u.email, u.full_name, u.created_at,
                p.date_of_birth::text AS date_of_birth, p.gender, p.phone,
                p.blood_group, p.allergies, p.emergency_contact
         FROM users u
         LEFT JOIN patient_profiles p ON p.user_id = u.id
         WHERE u.id = $1`,
        [patientId],
      ),
      pool.query(
        `SELECT consent_type, policy_version, granted, granted_at, withdrawn_at
         FROM consents WHERE user_id = $1 ORDER BY granted_at DESC`,
        [patientId],
      ),
      pool.query(
        `SELECT a.id, a.slot_start, a.slot_end, a.mode, a.status, a.reason,
                du.full_name AS doctor_name, dp.license_number AS doctor_license_number
         FROM appointments a
         JOIN users du ON du.id = a.doctor_id
         JOIN doctor_profiles dp ON dp.user_id = a.doctor_id
         WHERE a.patient_id = $1
         ORDER BY a.slot_start DESC`,
        [patientId],
      ),
      pool.query(
        `SELECT p.id, p.appointment_id, p.status, p.version, p.diagnosis,
                p.general_instructions, p.issued_at, du.full_name AS doctor_name,
                dp.license_number AS doctor_license_number
         FROM prescriptions p
         JOIN users du ON du.id = p.doctor_id
         JOIN doctor_profiles dp ON dp.user_id = p.doctor_id
         WHERE p.patient_id = $1 AND p.status = 'issued'
         ORDER BY p.issued_at DESC`,
        [patientId],
      ),
      pool.query(
        `SELECT m.id, m.appointment_id, m.record_type, m.title, m.diagnosis,
                m.clinical_notes, m.vitals, m.created_at, du.full_name AS doctor_name
         FROM medical_records m
         JOIN users du ON du.id = m.doctor_id
         WHERE m.patient_id = $1
         ORDER BY m.created_at DESC`,
        [patientId],
      ),
      pool.query(
        `SELECT id, appointment_id, original_name, mime_type, size_bytes, created_at
         FROM medical_reports
         WHERE patient_id = $1
         ORDER BY created_at DESC`,
        [patientId],
      ),
    ]);

    const profile = profileRes.rows[0] ?? {};
    const exportedAt = new Date();
    const summaryText = [
      `Heli Care Personal Data Export Summary`,
      `Patient: ${profile.full_name ?? 'Unknown'} (${profile.email ?? ''})`,
      `Exported At (UTC): ${exportedAt.toISOString()}`,
      `Appointments Included: ${aptsRes.rowCount ?? 0}`,
      `Issued Prescriptions Included: ${rxRes.rowCount ?? 0}`,
      `Medical Records Included: ${recRes.rowCount ?? 0}`,
      `Uploaded Reports Metadata Included: ${repRes.rowCount ?? 0}`,
      `Consent Events Included: ${consentsRes.rowCount ?? 0}`,
    ].join('\n');

    const bundle = JSON.stringify(
      {
        exportedAt: exportedAt.toISOString(),
        summaryText,
        patientProfile: profile,
        consents: consentsRes.rows,
        appointments: aptsRes.rows,
        prescriptions: rxRes.rows,
        medicalRecords: recRes.rows,
        uploadedReports: repRes.rows,
      },
      null,
      2,
    );
    const buffer = Buffer.from(bundle, 'utf8');
    const storageKey = `exports/${crypto.randomUUID()}.json`;
    await storage.putObject(storageKey, buffer, 'application/json');

    const downloadExpiresAt = new Date(
      exportedAt.getTime() + Math.min(env.RETENTION_DATA_EXPORTS_DAYS, 7) * 24 * 60 * 60_000,
    );

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE patient_data_requests
         SET status = 'completed',
             storage_key = $2,
             file_size_bytes = $3,
             download_expires_at = $4,
             updated_at = now()
         WHERE id = $1`,
        [requestId, storageKey, buffer.length, downloadExpiresAt.toISOString()],
      );
      await recordAuditLog(client, {
        actorId: patientId,
        actorRole: 'patient',
        action: 'DATA_EXPORT_READY',
        resourceType: 'patient_data_request',
        resourceId: requestId,
        metadata: { sizeBytes: buffer.length },
      });
    });
  }

  async function createDataRequest(
    patientId: string,
    input: {
      requestType: DataRequestType;
      details?: string;
      currentPassword?: string;
      totpCode?: string;
    },
    ipAddress?: string,
  ) {
    if (input.requestType === 'export') {
      const userRes = await pool.query<{ password_hash: string; mfa_enabled: boolean }>(
        'SELECT password_hash, mfa_enabled FROM users WHERE id = $1',
        [patientId],
      );
      const u = userRes.rows[0];
      if (!u) {
        throw new NotFoundError('Patient account not found');
      }

      let reauthenticated = false;
      if (input.totpCode && input.totpCode.trim().length > 0) {
        if (u.mfa_enabled) {
          try {
            await mfaService.verifyChallenge(patientId, input.totpCode, ipAddress, {
              phase: 'data_export',
            });
            reauthenticated = true;
          } catch {
            reauthenticated = false;
          }
        }
      } else if (input.currentPassword && input.currentPassword.length > 0) {
        reauthenticated = await verifyPassword(u.password_hash, input.currentPassword);
      }

      if (!reauthenticated) {
        await recordAuditLog(pool, {
          actorId: patientId,
          actorRole: 'patient',
          action: 'DATA_EXPORT_REAUTH_FAILED',
          resourceType: 'patient_data_request',
          resourceId: patientId,
          ipAddress,
        });
        throw new ForbiddenError(
          'Re-authentication with your password (or MFA code if enrolled) is required to request a data export.',
          'REAUTH_REQUIRED',
        );
      }
    }

    const reqRow = await withTransaction(pool, async (client) => {
      const ins = await client.query<{
        id: string;
        patient_id: string;
        request_type: DataRequestType;
        status: string;
        details: string;
        created_at: Date;
      }>(
        `INSERT INTO patient_data_requests (patient_id, request_type, status, details)
         VALUES ($1, $2, $3, $4)
         RETURNING id, patient_id, request_type, status, details, created_at`,
        [
          patientId,
          input.requestType,
          input.requestType === 'export' ? 'processing' : 'pending',
          input.details?.trim() ?? '',
        ],
      );
      const row = ins.rows[0];
      await recordAuditLog(client, {
        actorId: patientId,
        actorRole: 'patient',
        action: `DATA_${input.requestType.toUpperCase()}_REQUESTED`,
        resourceType: 'patient_data_request',
        resourceId: row.id,
        ipAddress,
      });
      return row;
    });

    if (input.requestType === 'export') {
      await processExportRequest(reqRow.id);
    }

    const latest = await pool.query<{
      id: string;
      request_type: DataRequestType;
      status: string;
      details: string;
      file_size_bytes: number | null;
      download_expires_at: Date | null;
      admin_notes: string | null;
      erasure_after: Date | null;
      anonymized_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, request_type, status, details, file_size_bytes, download_expires_at,
              admin_notes, erasure_after, anonymized_at, created_at, updated_at
       FROM patient_data_requests WHERE id = $1`,
      [reqRow.id],
    );
    const r = latest.rows[0];
    return {
      id: r.id,
      requestType: r.request_type,
      status: r.status,
      details: r.details,
      fileSizeBytes: r.file_size_bytes,
      downloadExpiresAt: r.download_expires_at ? r.download_expires_at.toISOString() : null,
      adminNotes: r.admin_notes,
      erasureAfter: r.erasure_after ? r.erasure_after.toISOString() : null,
      anonymizedAt: r.anonymized_at ? r.anonymized_at.toISOString() : null,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  async function listPatientDataRequests(
    patientId: string,
    options: { page?: number; limit?: number } = {},
  ) {
    const { page, limit, offset } = normalizePagination(options.page, options.limit);
    const countRes = await pool.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM patient_data_requests WHERE patient_id = $1',
      [patientId],
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const res = await pool.query<{
      id: string;
      request_type: DataRequestType;
      status: string;
      details: string;
      file_size_bytes: number | null;
      download_expires_at: Date | null;
      admin_notes: string | null;
      erasure_after: Date | null;
      anonymized_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, request_type, status, details, file_size_bytes, download_expires_at,
              admin_notes, erasure_after, anonymized_at, created_at, updated_at
       FROM patient_data_requests
       WHERE patient_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [patientId, limit, offset],
    );

    return {
      requests: res.rows.map((r) => ({
        id: r.id,
        requestType: r.request_type,
        status: r.status,
        details: r.details,
        fileSizeBytes: r.file_size_bytes,
        downloadExpiresAt: r.download_expires_at ? r.download_expires_at.toISOString() : null,
        adminNotes: r.admin_notes,
        erasureAfter: r.erasure_after ? r.erasure_after.toISOString() : null,
        anonymizedAt: r.anonymized_at ? r.anonymized_at.toISOString() : null,
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
      })),
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  async function issueExportDownloadUrl(patientId: string, requestId: string, ipAddress?: string) {
    const res = await pool.query<{
      id: string;
      patient_id: string;
      request_type: DataRequestType;
      status: string;
      storage_key: string | null;
      download_expires_at: Date | null;
    }>(
      `SELECT id, patient_id, request_type, status, storage_key, download_expires_at
       FROM patient_data_requests WHERE id = $1`,
      [requestId],
    );
    const row = res.rows[0];
    if (!row || row.request_type !== 'export') {
      throw new NotFoundError('Data export request not found');
    }
    if (row.patient_id !== patientId) {
      throw new ForbiddenError('You can only download your own data export');
    }
    if (row.status !== 'completed' || !row.storage_key) {
      throw new AppError(409, 'EXPORT_NOT_READY', 'Your data export file is not ready yet.');
    }
    if (row.download_expires_at && row.download_expires_at.getTime() <= Date.now()) {
      throw new AppError(410, 'EXPORT_EXPIRED', 'This data export file has expired.');
    }

    const token = signReportDownloadToken(
      {
        reportId: row.id,
        userId: patientId,
        expiresAtMs: Date.now() + 300_000,
      },
      env.FILE_SIGNING_SECRET,
    );
    await recordAuditLog(pool, {
      actorId: patientId,
      actorRole: 'patient',
      action: 'DATA_EXPORT_DOWNLOAD_ISSUED',
      resourceType: 'patient_data_request',
      resourceId: row.id,
      ipAddress,
    });

    return {
      downloadUrl: `/api/patient/data-requests/${row.id}/file?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 300,
    };
  }

  async function streamExportFile(requestId: string, rawToken: string, ipAddress?: string) {
    const claims = verifyReportDownloadToken(rawToken, env.FILE_SIGNING_SECRET);
    if (!claims || claims.reportId !== requestId) {
      throw new UnauthorizedError('Invalid or expired export download link', 'INVALID_FILE_TOKEN');
    }

    const res = await pool.query<{
      id: string;
      patient_id: string;
      storage_key: string | null;
      download_expires_at: Date | null;
    }>(
      `SELECT id, patient_id, storage_key, download_expires_at
       FROM patient_data_requests
       WHERE id = $1 AND request_type = 'export' AND status = 'completed'`,
      [requestId],
    );
    const row = res.rows[0];
    if (!row || !row.storage_key) {
      throw new NotFoundError('Export file not found');
    }
    if (row.download_expires_at && row.download_expires_at.getTime() <= Date.now()) {
      throw new AppError(410, 'EXPORT_EXPIRED', 'This export archive has expired.');
    }

    const buffer = await storage.getObject(row.storage_key);
    if (!buffer) {
      throw new NotFoundError('Stored export file not found');
    }

    await recordAuditLog(pool, {
      actorId: claims.userId,
      actorRole: 'authorized_token',
      action: 'DATA_EXPORT_DOWNLOADED',
      resourceType: 'patient_data_request',
      resourceId: row.id,
      ipAddress,
    });

    return {
      filename: `helicare-data-export-${row.id.slice(0, 8)}.json`,
      buffer,
    };
  }

  async function listAdminDataRequests(options: {
    status?: string;
    requestType?: DataRequestType;
    page?: number;
    limit?: number;
  } = {}) {
    const { page, limit, offset } = normalizePagination(options.page, options.limit);
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (options.status) {
      values.push(options.status);
      conditions.push(`r.status = $${values.length}`);
    }
    if (options.requestType) {
      values.push(options.requestType);
      conditions.push(`r.request_type = $${values.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM patient_data_requests r ${where}`,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const res = await pool.query<{
      id: string;
      patient_id: string;
      patient_name: string;
      patient_email: string;
      request_type: DataRequestType;
      status: string;
      details: string;
      admin_notes: string | null;
      reviewed_by: string | null;
      reviewed_at: Date | null;
      erasure_after: Date | null;
      anonymized_at: Date | null;
      created_at: Date;
    }>(
      `SELECT r.id, r.patient_id, u.full_name AS patient_name, u.email AS patient_email,
              r.request_type, r.status, r.details, r.admin_notes, r.reviewed_by,
              r.reviewed_at, r.erasure_after, r.anonymized_at, r.created_at
       FROM patient_data_requests r
       JOIN users u ON u.id = r.patient_id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );

    return {
      requests: res.rows.map((r) => ({
        id: r.id,
        patientId: r.patient_id,
        patientName: r.patient_name,
        patientEmail: r.patient_email,
        requestType: r.request_type,
        status: r.status,
        details: r.details,
        adminNotes: r.admin_notes,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at ? r.reviewed_at.toISOString() : null,
        erasureAfter: r.erasure_after ? r.erasure_after.toISOString() : null,
        anonymizedAt: r.anonymized_at ? r.anonymized_at.toISOString() : null,
        createdAt: r.created_at.toISOString(),
      })),
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  async function reviewAdminDataRequest(
    adminId: string,
    requestId: string,
    input: {
      status: 'completed' | 'rejected';
      adminNotes?: string;
      currentPassword?: string;
      totpCode?: string;
    },
    ipAddress?: string,
  ) {
    const reqRes = await pool.query<{
      id: string;
      patient_id: string;
      request_type: DataRequestType;
      status: string;
    }>(
      'SELECT id, patient_id, request_type, status FROM patient_data_requests WHERE id = $1',
      [requestId],
    );
    const existing = reqRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Data request not found');
    }

    if (existing.request_type === 'erasure' && input.status === 'completed') {
      await mfaService.assertAdminSensitiveReauth(
        adminId,
        input.currentPassword,
        input.totpCode,
        ipAddress,
        'approve_data_erasure',
      );
    }

    const erasureAfter =
      existing.request_type === 'erasure' && input.status === 'completed'
        ? new Date(Date.now() + env.RETENTION_CLINICAL_ANONYMIZATION_DAYS * 24 * 60 * 60_000)
        : null;

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE patient_data_requests
         SET status = $2,
             reviewed_by = $3,
             admin_notes = $4,
             reviewed_at = now(),
             erasure_after = COALESCE($5::timestamptz, erasure_after),
             updated_at = now()
         WHERE id = $1`,
        [
          requestId,
          input.status,
          adminId,
          input.adminNotes?.trim() ?? null,
          erasureAfter ? erasureAfter.toISOString() : null,
        ],
      );

      if (existing.request_type === 'erasure' && input.status === 'completed') {
        // Close account login immediately while preserving clinical records until retention ends
        await client.query(`UPDATE users SET is_active = false, updated_at = now() WHERE id = $1`, [
          existing.patient_id,
        ]);
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [existing.patient_id],
        );
      }

      await recordAuditLog(client, {
        actorId: adminId,
        actorRole: 'admin',
        action: `ADMIN_DATA_REQUEST_${input.status.toUpperCase()}`,
        resourceType: 'patient_data_request',
        resourceId: requestId,
        ipAddress,
        metadata: {
          requestType: existing.request_type,
          erasureScheduledAt: erasureAfter ? erasureAfter.toISOString() : null,
        },
      });
    });

    return {
      id: requestId,
      status: input.status,
      erasureAfter: erasureAfter ? erasureAfter.toISOString() : null,
    };
  }

  return {
    getConsentState,
    grantConsent,
    withdrawConsent,
    processExportRequest,
    createDataRequest,
    listPatientDataRequests,
    issueExportDownloadUrl,
    streamExportFile,
    listAdminDataRequests,
    reviewAdminDataRequest,
  };
}
