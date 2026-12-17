/**
 * Phase 9A: Forced first-login password change for bootstrapped admins
 * and PostgreSQL-backed rate limiting store for multi-instance deployments.
 */

exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      key text PRIMARY KEY,
      hits integer NOT NULL,
      reset_at timestamptz NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_reset_at
      ON rate_limit_buckets (reset_at);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS idx_rate_limit_buckets_reset_at;
    DROP TABLE IF EXISTS rate_limit_buckets;
    ALTER TABLE users DROP COLUMN IF EXISTS must_change_password;
  `);
};
