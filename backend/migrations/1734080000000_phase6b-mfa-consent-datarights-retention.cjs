/** @type {import('node-pg-migrate').ColumnDefinitions | undefined} */
exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS mfa_secret_enc TEXT,
      ADD COLUMN IF NOT EXISTS mfa_enrolled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      used_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_mfa_recovery_codes_user ON mfa_recovery_codes(user_id);

    ALTER TABLE consents
      DROP CONSTRAINT IF EXISTS consents_consent_type_check;
    ALTER TABLE consents
      ADD CONSTRAINT consents_consent_type_check
      CHECK (consent_type IN ('data_processing', 'telehealth_terms', 'video_consultation'));

    CREATE TABLE IF NOT EXISTS patient_data_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL CHECK (request_type IN ('export', 'correction', 'erasure')),
      status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
      details TEXT NOT NULL DEFAULT '',
      storage_key TEXT NULL,
      file_size_bytes INT NULL,
      download_expires_at TIMESTAMPTZ NULL,
      reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
      admin_notes TEXT NULL,
      reviewed_at TIMESTAMPTZ NULL,
      erasure_after TIMESTAMPTZ NULL,
      anonymized_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_data_requests_patient ON patient_data_requests(patient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_data_requests_status ON patient_data_requests(status, request_type);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS idx_data_requests_status;
    DROP INDEX IF EXISTS idx_data_requests_patient;
    DROP TABLE IF EXISTS patient_data_requests;

    DELETE FROM consents WHERE consent_type = 'video_consultation';
    ALTER TABLE consents
      DROP CONSTRAINT IF EXISTS consents_consent_type_check;
    ALTER TABLE consents
      ADD CONSTRAINT consents_consent_type_check
      CHECK (consent_type IN ('data_processing', 'telehealth_terms'));

    DROP INDEX IF EXISTS idx_mfa_recovery_codes_user;
    DROP TABLE IF EXISTS mfa_recovery_codes;

    ALTER TABLE users
      DROP COLUMN IF EXISTS anonymized_at,
      DROP COLUMN IF EXISTS mfa_enrolled_at,
      DROP COLUMN IF EXISTS mfa_secret_enc,
      DROP COLUMN IF EXISTS mfa_enabled;
  `);
};
