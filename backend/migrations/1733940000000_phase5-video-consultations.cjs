/** @type {import('node-pg-migrate').ColumnDefinitions | undefined} */
exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS video_rooms (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('daily', 'fake', 'livekit')),
      room_name TEXT NOT NULL UNIQUE,
      room_url TEXT NOT NULL,
      recording_enabled BOOLEAN NOT NULL DEFAULT false,
      transcription_enabled BOOLEAN NOT NULL DEFAULT false,
      doctor_present BOOLEAN NOT NULL DEFAULT false,
      patient_present BOOLEAN NOT NULL DEFAULT false,
      doctor_joined_at TIMESTAMPTZ,
      patient_joined_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_video_rooms_appointment ON video_rooms (appointment_id);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS video_rooms CASCADE;
  `);
};
