/**
 * Phase 9B: Composite, partial, and trigram indexes for high-volume
 * appointment lists, analytics windows, audit log filters, notifications, and prescriptions.
 */

exports.up = (pgm) => {
  pgm.sql(`
    CREATE EXTENSION IF NOT EXISTS pg_trgm;

    CREATE INDEX IF NOT EXISTS idx_appointments_patient_status_slot
      ON appointments (patient_id, status, slot_start DESC);

    CREATE INDEX IF NOT EXISTS idx_appointments_doctor_status_slot
      ON appointments (doctor_id, status, slot_start DESC);

    CREATE INDEX IF NOT EXISTS idx_appointments_status_slot
      ON appointments (status, slot_start DESC);

    CREATE INDEX IF NOT EXISTS idx_appointments_slot_start_status
      ON appointments (slot_start DESC, status);

    CREATE INDEX IF NOT EXISTS idx_appointments_created_at_status
      ON appointments (created_at DESC, status);

    CREATE INDEX IF NOT EXISTS idx_audit_logs_role_created
      ON audit_logs (actor_role, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_audit_logs_action_trgm
      ON audit_logs USING gin (action gin_trgm_ops);

    CREATE INDEX IF NOT EXISTS idx_notifications_user_created
      ON notifications (user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_prescriptions_patient_issued_at
      ON prescriptions (patient_id, issued_at DESC, version DESC)
      WHERE status = 'issued';
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS idx_prescriptions_patient_issued_at;
    DROP INDEX IF EXISTS idx_notifications_user_created;
    DROP INDEX IF EXISTS idx_audit_logs_action_trgm;
    DROP INDEX IF EXISTS idx_audit_logs_role_created;
    DROP INDEX IF EXISTS idx_appointments_created_at_status;
    DROP INDEX IF EXISTS idx_appointments_slot_start_status;
    DROP INDEX IF EXISTS idx_appointments_status_slot;
    DROP INDEX IF EXISTS idx_appointments_doctor_status_slot;
    DROP INDEX IF EXISTS idx_appointments_patient_status_slot;
  `);
};
