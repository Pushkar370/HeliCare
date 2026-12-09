exports.shorthands = undefined;

/**
 * Phase 3A migration:
 * - Adds doctor_invites for single-use expiring clinician onboarding tokens
 * - Expands appointments.status lifecycle to:
 *   booked, confirmed, in_progress, completed, cancelled, no_show
 * - Updates GiST exclusion constraints to block overlaps across active statuses
 */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE doctor_invites (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text UNIQUE NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz NULL,
      created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idx_doctor_invites_user ON doctor_invites(user_id);

    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS no_overlapping_doctor_appointments;
    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS no_overlapping_patient_appointments;
    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;

    UPDATE appointments SET status = 'booked' WHERE status = 'scheduled';

    ALTER TABLE appointments
      ADD CONSTRAINT appointments_status_check
      CHECK (status IN ('booked', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'));

    ALTER TABLE appointments
      ADD CONSTRAINT no_overlapping_doctor_appointments
      EXCLUDE USING gist (
        doctor_id WITH =,
        tstzrange(slot_start, slot_end, '[)') WITH &&
      )
      WHERE (status IN ('booked', 'confirmed', 'in_progress'));

    ALTER TABLE appointments
      ADD CONSTRAINT no_overlapping_patient_appointments
      EXCLUDE USING gist (
        patient_id WITH =,
        tstzrange(slot_start, slot_end, '[)') WITH &&
      )
      WHERE (status IN ('booked', 'confirmed', 'in_progress'));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS no_overlapping_doctor_appointments;
    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS no_overlapping_patient_appointments;
    ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;

    UPDATE appointments SET status = 'scheduled' WHERE status IN ('booked', 'confirmed');

    ALTER TABLE appointments
      ADD CONSTRAINT appointments_status_check
      CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'));

    ALTER TABLE appointments
      ADD CONSTRAINT no_overlapping_doctor_appointments
      EXCLUDE USING gist (
        doctor_id WITH =,
        tstzrange(slot_start, slot_end, '[)') WITH &&
      )
      WHERE (status IN ('scheduled', 'in_progress'));

    ALTER TABLE appointments
      ADD CONSTRAINT no_overlapping_patient_appointments
      EXCLUDE USING gist (
        patient_id WITH =,
        tstzrange(slot_start, slot_end, '[)') WITH &&
      )
      WHERE (status IN ('scheduled', 'in_progress'));

    DROP TABLE IF EXISTS doctor_invites;
  `);
};
