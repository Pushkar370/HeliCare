param(
  [Parameter(Mandatory = $false)][string]$DatabaseUrl = $env:DIRECT_DATABASE_URL,
  [Parameter(Mandatory = $false)][string]$OutputDir = ".\.backups",
  [Parameter(Mandatory = $false)][string]$S3Destination = ""
)

$ErrorActionPreference = "Stop"

if (-not $DatabaseUrl) {
  $DatabaseUrl = $env:DATABASE_URL
}
if (-not $DatabaseUrl) {
  Write-Error "Set DIRECT_DATABASE_URL or DATABASE_URL (or pass -DatabaseUrl)."
  exit 1
}

$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
if (-not $pgDump) {
  Write-Error "pg_dump.exe was not found on PATH. Install PostgreSQL 17 client tools or use `npm run db:restore-drill` for logical embedded-postgres verification."
  exit 1
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$dumpFile = Join-Path $OutputDir "helicare-$timestamp.dump"
$hashFile = "$dumpFile.sha256"

Write-Host "Creating custom-format pg_dump backup at $dumpFile ..."
& $pgDump.Source --format=custom --compress=9 --no-owner --no-privileges --file="$dumpFile" "$DatabaseUrl"
if ($LASTEXITCODE -ne 0) {
  Write-Error "pg_dump exited with code $LASTEXITCODE"
  exit $LASTEXITCODE
}

$hash = (Get-FileHash -Path $dumpFile -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $(Split-Path -Leaf $dumpFile)" | Out-File -FilePath $hashFile -Encoding ascii
Write-Host "Backup complete. SHA-256: $hash"

if ($S3Destination) {
  $aws = Get-Command aws -ErrorAction SilentlyContinue
  if (-not $aws) {
    Write-Warning "aws CLI not found; skipping remote S3 upload to $S3Destination"
  } else {
    & $aws.Source s3 cp "$dumpFile" "$S3Destination/" --sse AES256
    & $aws.Source s3 cp "$hashFile" "$S3Destination/" --sse AES256
    Write-Host "Uploaded encrypted backup and checksum to $S3Destination"
  }
}
