#!/usr/bin/env bash
set -euo pipefail

DB_URL="${1:-${DIRECT_DATABASE_URL:-${DATABASE_URL:-}}}"
OUT_DIR="${2:-./.backups}"
S3_DEST="${3:-}"

if [[ -z "$DB_URL" ]]; then
  echo "Usage: $0 <database_url> [output_dir] [s3_destination]" >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "pg_dump not found on PATH. Install postgresql-client-17." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
TS="$(date -u +%Y%m%d-%H%M%S)"
DUMP_FILE="$OUT_DIR/helicare-$TS.dump"
HASH_FILE="$DUMP_FILE.sha256"

echo "Creating compressed pg_dump backup at $DUMP_FILE ..."
pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="$DUMP_FILE" "$DB_URL"

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$DUMP_FILE" > "$HASH_FILE"
else
  shasum -a 256 "$DUMP_FILE" > "$HASH_FILE"
fi

if [[ -n "$S3_DEST" ]] && command -v aws >/dev/null 2>&1; then
  aws s3 cp "$DUMP_FILE" "$S3_DEST/" --sse AES256
  aws s3 cp "$HASH_FILE" "$S3_DEST/" --sse AES256
fi

echo "Backup complete: $DUMP_FILE"
