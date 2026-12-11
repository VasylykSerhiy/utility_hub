# Opens the dev or prod database of myserver in Drizzle Studio (https://local.drizzle.studio).
#   .\deploy\db-studio.ps1          -> dev  (utility_dev)
#   .\deploy\db-studio.ps1 prod     -> prod (utility_prod), asks for confirmation
# The database password is read over SSH from /opt/postgres/secrets and kept only in this
# process: nothing is typed, printed or written to disk. Ctrl+C closes Studio and the tunnel.
param([ValidateSet('dev', 'prod')] [string] $Target = 'dev')

$ErrorActionPreference = 'Stop'
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"
$localPort = 15432
$serverDir = Join-Path $PSScriptRoot '..\apps\server'

if ($Target -eq 'prod') {
  Write-Host 'PROD: changes here are seen by real users at once.' -ForegroundColor Red
  if ((Read-Host 'Type prod to continue') -ne 'prod') { exit 1 }
}

foreach ($port in $localPort, 4983) {
  if ((Test-NetConnection 127.0.0.1 -Port $port -WarningAction SilentlyContinue).TcpTestSucceeded) {
    throw "Port $port is already in use: close the other tunnel or Drizzle Studio window first"
  }
}

$db = "utility_$Target"
$line = & $ssh -o BatchMode=yes myserver "grep '^DATABASE_URL=' /opt/postgres/secrets/$db.env"
if (-not $line) { throw "Could not read DATABASE_URL for $db (is Bitwarden unlocked?)" }
$url = ($line.Trim() -replace '^DATABASE_URL=', '') -replace '@postgres:5432/', "@localhost:$localPort/"

$tunnel = Start-Process -FilePath $ssh -PassThru -WindowStyle Hidden -ArgumentList @(
  '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
  '-L', "127.0.0.1:${localPort}:127.0.0.1:5432", 'myserver')
try {
  $ready = $false
  for ($i = 0; $i -lt 20 -and -not $ready; $i++) {
    Start-Sleep -Milliseconds 500
    if ($tunnel.HasExited) { throw "SSH tunnel failed (port $localPort busy or SSH key locked)" }
    $ready = (Test-NetConnection 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue).TcpTestSucceeded
  }
  if (-not $ready) { throw 'SSH tunnel did not open' }

  Write-Host "Tunnel open. Opening $db in Drizzle Studio: https://local.drizzle.studio (Ctrl+C to stop)" -ForegroundColor Green
  Start-Process 'https://local.drizzle.studio'
  $env:DATABASE_URL = $url
  Push-Location $serverDir
  try { pnpm exec drizzle-kit studio --host 127.0.0.1 } finally { Pop-Location }
} finally {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  if (-not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
  Write-Host 'Tunnel closed.'
}
