param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [Parameter(Mandatory = $true)][string]$TargetDatabaseUrl
)

$ErrorActionPreference = "Stop"

$pgRestore = Get-Command pg_restore -ErrorAction SilentlyContinue
if (-not $pgRestore) {
  Write-Error "pg_restore.exe was not found on PATH. Install PostgreSQL 17 client tools."
  exit 1
}

if (-not (Test-Path $DumpFile)) {
  Write-Error "Dump file not found: $DumpFile"
  exit 1
}

$hashFile = "$DumpFile.sha256"
if (Test-Path $hashFile) {
  $expected = ((Get-Content $hashFile -Raw).Trim() -split "\s+")[0].ToLowerInvariant()
  $actual = (Get-FileHash -Path $DumpFile -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($expected -ne $actual) {
    Write-Error "Checksum verification failed! Expected $expected, got $actual"
    exit 1
  }
  Write-Host "SHA-256 checksum verified."
}

Write-Host "Restoring $DumpFile into target database..."
& $pgRestore.Source --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$TargetDatabaseUrl" "$DumpFile"
if ($LASTEXITCODE -ne 0) {
  Write-Error "pg_restore exited with code $LASTEXITCODE"
  exit $LASTEXITCODE
}

Write-Host "Restore completed cleanly."
