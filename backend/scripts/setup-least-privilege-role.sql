-- Least-Privilege Application Database Role Setup (PostgreSQL)
-- Run as database owner/admin during provisioning, NOT at application runtime.
-- Migrations must continue running as a separate owner/migration role.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'helicare_app') THEN
    CREATE ROLE helicare_app LOGIN PASSWORD 'REPLACE_WITH_STRONG_APP_ROLE_PASSWORD'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

-- Schema usage only (no CREATE privilege on public schema -> prevents runtime DDL)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO helicare_app;

-- Standard DML on application tables (no TRUNCATE, TRIGGER, REFERENCES, or DDL)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  users,
  refresh_tokens,
  doctor_invites,
  patient_profiles,
  doctor_profiles,
  doctor_availability,
  doctor_time_off,
  appointments,
  prescriptions,
  prescription_items,
  medical_records,
  medical_reports,
  email_verification_tokens,
  password_reset_tokens,
  reminder_dispatches,
  consents,
  notifications,
  video_rooms,
  mfa_recovery_codes,
  patient_data_requests,
  rate_limit_buckets
TO helicare_app;

-- Append-only ledger: strictly INSERT + SELECT on audit_logs (NEVER UPDATE/DELETE/TRUNCATE)
REVOKE ALL ON TABLE audit_logs FROM helicare_app;
GRANT SELECT, INSERT ON TABLE audit_logs TO helicare_app;

-- Allow pg-boss queue operations if reminder worker runs under the app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'pgboss') THEN
    GRANT USAGE ON SCHEMA pgboss TO helicare_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO helicare_app;
  END IF;
END $$;
