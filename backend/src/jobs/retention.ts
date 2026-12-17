import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { StorageProvider } from '../lib/storage.js';
import { recordAuditLog } from '../services/audit.service.js';

export interface RetentionConfig {
  auditLogsDays: number;
  notificationsDays: number;
  expiredTokensDays: number;
  videoRoomsDays: number;
  dataExportsDays: number;
  clinicalAnonymizationDays: number;
}

export interface RetentionSummary {
  expiredTokensDeleted: number;
  notificationsDeleted: number;
  videoRoomsDeleted: number;
  exportFilesPurged: number;
  accountsAnonymized: number;
  auditLogsEligibleForArchive: number;
}

/**
 * Idempotent data retention and post-retention erasure anonymization runner.
 * Never deletes items within their active retention window, and never triggers
 * destructive CASCADE deletes on medical records / prescriptions.
 */
export async function runRetentionCleanup(
  pool: Pool,
  storage: StorageProvider,
  config: RetentionConfig,
  now: Date = new Date(),
): Promise<RetentionSummary> {
  const tokensCutoff = new Date(now.getTime() - config.expiredTokensDays * 86_400_000).toISOString();
  const notifCutoff = new Date(now.getTime() - config.notificationsDays * 86_400_000).toISOString();
  const videoCutoff = new Date(now.getTime() - config.videoRoomsDays * 86_400_000).toISOString();
  const exportsCutoff = new Date(now.getTime() - config.dataExportsDays * 86_400_000).toISOString();
  const auditCutoff = new Date(now.getTime() - config.auditLogsDays * 86_400_000).toISOString();
  const nowIso = now.toISOString();

  // 1. Expired auth tokens & invite/reset/verification tokens beyond retention window
  const [rtDel, evDel, prDel, diDel] = await Promise.all([
    pool.query(
      `DELETE FROM refresh_tokens
       WHERE expires_at < $1::timestamptz
          OR (revoked_at IS NOT NULL AND revoked_at < $1::timestamptz)`,
      [tokensCutoff],
    ),
    pool.query(
      `DELETE FROM email_verification_tokens
       WHERE expires_at < $1::timestamptz
          OR (used_at IS NOT NULL AND used_at < $1::timestamptz)`,
      [tokensCutoff],
    ),
    pool.query(
      `DELETE FROM password_reset_tokens
       WHERE expires_at < $1::timestamptz
          OR (used_at IS NOT NULL AND used_at < $1::timestamptz)`,
      [tokensCutoff],
    ),
    pool.query(
      `DELETE FROM doctor_invites
       WHERE expires_at < $1::timestamptz
          OR (used_at IS NOT NULL AND used_at < $1::timestamptz)`,
      [tokensCutoff],
    ),
    pool.query(
      `DELETE FROM rate_limit_buckets WHERE reset_at < $1::timestamptz`,
      [nowIso],
    ).catch(() => ({ rowCount: 0 })),
  ]);
  const expiredTokensDeleted =
    (rtDel.rowCount ?? 0) +
    (evDel.rowCount ?? 0) +
    (prDel.rowCount ?? 0) +
    (diDel.rowCount ?? 0);

  // 2. Old notifications beyond retention window
  const notifDel = await pool.query(
    `DELETE FROM notifications WHERE created_at < $1::timestamptz`,
    [notifCutoff],
  );
  const notificationsDeleted = notifDel.rowCount ?? 0;

  // 3. Stale expired video room metadata
  const videoDel = await pool.query(
    `DELETE FROM video_rooms
     WHERE expires_at < $1::timestamptz
       AND doctor_present = false
       AND patient_present = false`,
    [videoCutoff],
  );
  const videoRoomsDeleted = videoDel.rowCount ?? 0;

  // 4. Expired export archives -> delete binary object & scrub storage_key
  const staleExports = await pool.query<{ id: string; storage_key: string }>(
    `SELECT id, storage_key
     FROM patient_data_requests
     WHERE request_type = 'export'
       AND storage_key IS NOT NULL
       AND download_expires_at IS NOT NULL
       AND download_expires_at < $1::timestamptz`,
    [exportsCutoff],
  );
  let exportFilesPurged = 0;
  for (const exp of staleExports.rows) {
    await storage.deleteObject(exp.storage_key).catch(() => {});
    await pool.query(
      `UPDATE patient_data_requests
       SET storage_key = NULL, updated_at = now()
       WHERE id = $1 AND storage_key IS NOT NULL`,
      [exp.id],
    );
    exportFilesPurged += 1;
  }

  // 5. Post-retention erasure requests -> anonymize personal identifiers instead of blind clinical deletion
  const dueErasures = await pool.query<{ id: string; patient_id: string }>(
    `SELECT id, patient_id
     FROM patient_data_requests
     WHERE request_type = 'erasure'
       AND status = 'completed'
       AND anonymized_at IS NULL
       AND erasure_after IS NOT NULL
       AND erasure_after <= $1::timestamptz`,
    [nowIso],
  );

  let accountsAnonymized = 0;
  for (const req of dueErasures.rows) {
    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE users
         SET email = 'anonymized-' || id || '@redacted.invalid',
             full_name = 'Anonymized Patient',
             password_hash = 'REDACTED',
             is_active = false,
             mfa_enabled = false,
             mfa_secret_enc = NULL,
             anonymized_at = $2::timestamptz,
             updated_at = now()
         WHERE id = $1`,
        [req.patient_id, nowIso],
      );
      await client.query(
        `UPDATE patient_profiles
         SET phone = NULL,
             allergies = NULL,
             emergency_contact = NULL,
             gender = NULL,
             updated_at = now()
         WHERE user_id = $1`,
        [req.patient_id],
      );
      await client.query(
        `UPDATE patient_data_requests
         SET anonymized_at = $2::timestamptz, updated_at = now()
         WHERE id = $1`,
        [req.id, nowIso],
      );
      await recordAuditLog(client, {
        actorId: null,
        actorRole: 'system',
        action: 'PATIENT_IDENTIFIERS_ANONYMIZED',
        resourceType: 'patient_data_request',
        resourceId: req.id,
        metadata: { retentionSatisfied: true },
      });
    });
    accountsAnonymized += 1;
  }

  // 6. Audit logs cannot be DELETEd at runtime (immutable DB trigger); count rows eligible for partition archival
  const auditCount = await pool.query<{ cnt: string }>(
    `SELECT count(*)::text AS cnt FROM audit_logs WHERE created_at < $1::timestamptz`,
    [auditCutoff],
  );
  const auditLogsEligibleForArchive = Number(auditCount.rows[0]?.cnt ?? 0);

  return {
    expiredTokensDeleted,
    notificationsDeleted,
    videoRoomsDeleted,
    exportFilesPurged,
    accountsAnonymized,
    auditLogsEligibleForArchive,
  };
}
