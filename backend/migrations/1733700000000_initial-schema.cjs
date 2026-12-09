exports.shorthands = undefined;

/**
 * Initial full Heli Care schema (matches docs/SCHEMA.md).
 * Includes GiST exclusion constraints for double-booking prevention and
 * database-level trigger enforcement for append-only audit_logs.
 */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    CREATE EXTENSION IF NOT EXISTS btree_gist;

    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      role text NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
      full_name text NOT NULL,
      avatar_url text NULL,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE refresh_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      family_id uuid NOT NULL DEFAULT gen_random_uuid(),
      token_hash text UNIQUE NOT NULL,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_refresh_tokens_user_id ON refresh_tokens(user_id);
    CREATE INDEX idx_refresh_tokens_family_id ON refresh_tokens(family_id);

    CREATE TABLE patient_profiles (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      date_of_birth date NOT NULL,
      gender text NULL,
      phone text NULL,
      blood_group text NULL,
      allergies text NULL,
      emergency_contact text NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE doctor_profiles (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      specialty text NOT NULL,
      qualifications text NOT NULL,
      license_number text UNIQUE NOT NULL,
      experience_years integer NOT NULL CHECK (experience_years >= 0),
      consultation_fee_inr integer NOT NULL CHECK (consultation_fee_inr >= 0),
      languages text[] NOT NULL DEFAULT ARRAY['English'],
      bio text NOT NULL DEFAULT '',
      is_verified boolean NOT NULL DEFAULT false,
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE doctor_availability (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      doctor_id uuid NOT NULL REFERENCES doctor_profiles(user_id) ON DELETE CASCADE,
      day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
      start_time time NOT NULL,
      end_time time NOT NULL CHECK (end_time > start_time),
      slot_duration_min integer NOT NULL DEFAULT 30 CHECK (slot_duration_min IN (15, 20, 30, 45, 60)),
      is_active boolean NOT NULL DEFAULT true
    );
    CREATE INDEX idx_doctor_availability_doctor ON doctor_availability(doctor_id, day_of_week);

    CREATE TABLE doctor_time_off (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      doctor_id uuid NOT NULL REFERENCES doctor_profiles(user_id) ON DELETE CASCADE,
      start_at timestamptz NOT NULL,
      end_at timestamptz NOT NULL CHECK (end_at > start_at),
      reason text NULL
    );
    CREATE INDEX idx_doctor_time_off_doctor ON doctor_time_off(doctor_id, start_at);

    CREATE TABLE appointments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      patient_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
      doctor_id uuid NOT NULL REFERENCES doctor_profiles(user_id) ON DELETE RESTRICT,
      slot_start timestamptz NOT NULL,
      slot_end timestamptz NOT NULL CHECK (slot_end > slot_start),
      mode text NOT NULL CHECK (mode IN ('video', 'in_clinic')),
      status text NOT NULL CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled', 'no_show')),
      reason text NOT NULL DEFAULT '',
      video_provider text NULL,
      video_room_name text NULL,
      cancelled_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      cancellation_reason text NULL,
      idempotency_key text UNIQUE NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT no_overlapping_doctor_appointments
        EXCLUDE USING gist (
          doctor_id WITH =,
          tstzrange(slot_start, slot_end, '[)') WITH &&
        )
        WHERE (status IN ('scheduled', 'in_progress')),
      CONSTRAINT no_overlapping_patient_appointments
        EXCLUDE USING gist (
          patient_id WITH =,
          tstzrange(slot_start, slot_end, '[)') WITH &&
        )
        WHERE (status IN ('scheduled', 'in_progress'))
    );
    CREATE INDEX idx_appointments_doctor_slot ON appointments(doctor_id, slot_start);
    CREATE INDEX idx_appointments_patient_slot ON appointments(patient_id, slot_start);

    CREATE TABLE prescriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      appointment_id uuid UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE RESTRICT,
      patient_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
      doctor_id uuid NOT NULL REFERENCES doctor_profiles(user_id) ON DELETE RESTRICT,
      diagnosis text NOT NULL,
      general_instructions text NULL,
      issued_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE prescription_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      prescription_id uuid NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
      medication_name text NOT NULL,
      dosage text NOT NULL,
      frequency text NOT NULL,
      duration text NOT NULL,
      notes text NULL
    );
    CREATE INDEX idx_prescription_items_rx ON prescription_items(prescription_id);

    CREATE TABLE medical_records (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      patient_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
      doctor_id uuid NOT NULL REFERENCES doctor_profiles(user_id) ON DELETE RESTRICT,
      appointment_id uuid NULL REFERENCES appointments(id) ON DELETE SET NULL,
      record_type text NOT NULL CHECK (record_type IN ('consultation_note', 'vitals', 'lab_summary')),
      title text NOT NULL,
      clinical_notes text NOT NULL,
      vitals jsonb NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_medical_records_patient ON medical_records(patient_id, created_at DESC);

    CREATE TABLE consents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      consent_type text NOT NULL CHECK (consent_type IN ('data_processing', 'telehealth_terms')),
      policy_version text NOT NULL,
      granted boolean NOT NULL,
      granted_at timestamptz NOT NULL DEFAULT now(),
      withdrawn_at timestamptz NULL
    );
    CREATE INDEX idx_consents_user ON consents(user_id, consent_type);

    CREATE TABLE notifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type text NOT NULL,
      title text NOT NULL,
      body text NOT NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      read_at timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_notifications_user_unread ON notifications(user_id, read_at, created_at DESC);

    CREATE TABLE audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      actor_role text NOT NULL,
      action text NOT NULL,
      resource_type text NOT NULL,
      resource_id uuid NULL,
      ip_address text NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_audit_logs_created ON audit_logs(created_at DESC);
    CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);

    CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP
        USING ERRCODE = '42501';
    END;
    $$ LANGUAGE plpgsql;

    CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
    DROP FUNCTION IF EXISTS prevent_audit_log_mutation();

    DROP TABLE IF EXISTS audit_logs;
    DROP TABLE IF EXISTS notifications;
    DROP TABLE IF EXISTS consents;
    DROP TABLE IF EXISTS medical_records;
    DROP TABLE IF EXISTS prescription_items;
    DROP TABLE IF EXISTS prescriptions;
    DROP TABLE IF EXISTS appointments;
    DROP TABLE IF EXISTS doctor_time_off;
    DROP TABLE IF EXISTS doctor_availability;
    DROP TABLE IF EXISTS doctor_profiles;
    DROP TABLE IF EXISTS patient_profiles;
    DROP TABLE IF EXISTS refresh_tokens;
    DROP TABLE IF EXISTS users;

    DROP EXTENSION IF EXISTS btree_gist;
  `);
};
