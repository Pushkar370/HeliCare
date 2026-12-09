exports.shorthands = undefined;

/**
 * Phase 3B migration:
 * - Prescriptions: draft/issued lifecycle, versioning (supersedes_id, version),
 *   and DB-level immutability triggers once issued
 * - Medical records: structured diagnosis + updated_at
 * - Medical report uploads: private storage metadata table
 * - Email verification & password reset tokens (hashed, single-use, expiring)
 * - Appointment reminder dispatch idempotency table
 */
exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS email_verified_at timestamptz NULL;

    -- Prescriptions: support drafts, immutable issued versions, and linked corrections
    ALTER TABLE prescriptions DROP CONSTRAINT IF EXISTS prescriptions_appointment_id_key;
    ALTER TABLE prescriptions
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'issued')),
      ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1
        CHECK (version >= 1),
      ADD COLUMN IF NOT EXISTS supersedes_id uuid NULL REFERENCES prescriptions(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

    ALTER TABLE prescriptions ALTER COLUMN issued_at DROP NOT NULL;
    ALTER TABLE prescriptions ALTER COLUMN issued_at DROP DEFAULT;

    -- Backfill existing seeded rows as issued
    UPDATE prescriptions
    SET status = 'issued',
        issued_at = COALESCE(issued_at, now())
    WHERE status = 'draft' AND issued_at IS NOT NULL;

    ALTER TABLE prescriptions
      ADD CONSTRAINT prescriptions_appointment_version_key UNIQUE (appointment_id, version);
    ALTER TABLE prescriptions
      ADD CONSTRAINT prescriptions_supersedes_id_key UNIQUE (supersedes_id);
    CREATE INDEX idx_prescriptions_patient ON prescriptions(patient_id, status, issued_at DESC);
    CREATE INDEX idx_prescriptions_doctor ON prescriptions(doctor_id, created_at DESC);

    -- Enforce immutability on issued prescriptions & their items at DB level
    CREATE OR REPLACE FUNCTION prevent_issued_prescription_mutation()
    RETURNS trigger AS $$
    BEGIN
      IF OLD.status = 'issued' THEN
        RAISE EXCEPTION 'Issued prescriptions are immutable: % is not permitted; create a new version instead', TG_OP
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    CREATE TRIGGER trg_prescriptions_issued_immutable
    BEFORE UPDATE OR DELETE ON prescriptions
    FOR EACH ROW EXECUTE FUNCTION prevent_issued_prescription_mutation();

    CREATE OR REPLACE FUNCTION prevent_issued_prescription_items_mutation()
    RETURNS trigger AS $$
    DECLARE
      parent_status text;
      target_rx_id uuid;
    BEGIN
      target_rx_id := COALESCE(NEW.prescription_id, OLD.prescription_id);
      SELECT status INTO parent_status FROM prescriptions WHERE id = target_rx_id;
      IF parent_status = 'issued' THEN
        RAISE EXCEPTION 'Cannot mutate items of an issued prescription'
          USING ERRCODE = '42501';
      END IF;
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    CREATE TRIGGER trg_prescription_items_issued_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON prescription_items
    FOR EACH ROW EXECUTE FUNCTION prevent_issued_prescription_items_mutation();

    -- Medical records diagnosis & updated_at
    ALTER TABLE medical_records
      ADD COLUMN IF NOT EXISTS diagnosis text NULL,
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

    -- Private report uploads metadata
    CREATE TABLE medical_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      patient_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
      uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      appointment_id uuid NULL REFERENCES appointments(id) ON DELETE SET NULL,
      original_name text NOT NULL,
      mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
      size_bytes integer NOT NULL CHECK (size_bytes > 0),
      storage_provider text NOT NULL CHECK (storage_provider IN ('local', 's3')),
      storage_key text UNIQUE NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_medical_reports_patient ON medical_reports(patient_id, created_at DESC);

    -- Email verification & password reset tokens
    CREATE TABLE email_verification_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text UNIQUE NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_email_verification_user ON email_verification_tokens(user_id);

    CREATE TABLE password_reset_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text UNIQUE NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_password_reset_user ON password_reset_tokens(user_id);

    -- Idempotency table for appointment reminder dispatches (24h & 1h)
    CREATE TABLE reminder_dispatches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      reminder_type text NOT NULL CHECK (reminder_type IN ('24h', '1h')),
      dispatched_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (appointment_id, reminder_type)
    );
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS reminder_dispatches;
    DROP TABLE IF EXISTS password_reset_tokens;
    DROP TABLE IF EXISTS email_verification_tokens;
    DROP TABLE IF EXISTS medical_reports;

    ALTER TABLE medical_records
      DROP COLUMN IF EXISTS updated_at,
      DROP COLUMN IF EXISTS diagnosis;

    DROP TRIGGER IF EXISTS trg_prescription_items_issued_immutable ON prescription_items;
    DROP FUNCTION IF EXISTS prevent_issued_prescription_items_mutation();
    DROP TRIGGER IF EXISTS trg_prescriptions_issued_immutable ON prescriptions;
    DROP FUNCTION IF EXISTS prevent_issued_prescription_mutation();

    DROP INDEX IF EXISTS idx_prescriptions_doctor;
    DROP INDEX IF EXISTS idx_prescriptions_patient;
    ALTER TABLE prescriptions DROP CONSTRAINT IF EXISTS prescriptions_supersedes_id_key;
    ALTER TABLE prescriptions DROP CONSTRAINT IF EXISTS prescriptions_appointment_version_key;
    ALTER TABLE prescriptions
      DROP COLUMN IF EXISTS updated_at,
      DROP COLUMN IF EXISTS created_at,
      DROP COLUMN IF EXISTS supersedes_id,
      DROP COLUMN IF EXISTS version,
      DROP COLUMN IF EXISTS status;
    ALTER TABLE prescriptions ALTER COLUMN issued_at SET DEFAULT now();
    UPDATE prescriptions SET issued_at = now() WHERE issued_at IS NULL;
    ALTER TABLE prescriptions ALTER COLUMN issued_at SET NOT NULL;
    ALTER TABLE prescriptions ADD CONSTRAINT prescriptions_appointment_id_key UNIQUE (appointment_id);

    ALTER TABLE users DROP COLUMN IF EXISTS email_verified_at;
  `);
};
