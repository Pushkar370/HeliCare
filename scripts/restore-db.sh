#!/usr/bin/env bash
set -euo pipefail

DUMP_FILE="${1:-}"
TARGET_DB_URL="${2:-}"

if [[ -z "$DUMP_FILE" || -z "$TARGET_DB_URL" ]]; then
  echo "Usage: $0 <dump_file> <target_database_url>" >&2
  exit 1
fi

if ! command -v pg_restore >/dev/null 2>&1; then
  echo "pg_restore not found on PATH. Install postgresql-client-17." >&2
  exit 1
fi

HASH_FILE="$DUMP_FILE.sha256"
if [[ -f "$HASH_FILE" ]]; then
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "$HASH_FILE"
  else
    shasum -a 256 -c "$HASH_FILE"
  fi
fi

echo "Restoring $DUMP_FILE into target database..."
pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$TARGET_DB_URL" "$DUMP_FILE"
echo "Restore completed cleanly."
