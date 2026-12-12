# Runs the local API (http://localhost:8080) on the STAGING database (utility_dev on myserver).
#   .\deploy\dev-api-staging-db.ps1
# Then start the site separately: cd apps/web; pnpm dev
#
# The database password is read over SSH from /opt/postgres/secrets/utility_dev.env and kept
# only in this process: nothing is printed or written to disk. Ctrl+C stops the API and the tunnel.
# Everything you do locally changes staging data (the same data dev.utility.vslk.tech shows).
# Local migrations are NOT applied here: staging gets them on deploy.

$ErrorActionPreference = 'Stop'
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"
$localPort = 15433  # 15432 is used by db-studio.ps1 and manual tunnels
$serverDir = Join-Path $PSScriptRoot '..\apps\server'

if ((Test-NetConnection 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue).TcpTestSucceeded) {
  throw "Port $localPort is already in use: close the other tunnel or Drizzle Studio first"
}

$line = & $ssh -o BatchMode=yes myserver "grep '^DATABASE_URL=' /opt/postgres/secrets/utility_dev.env"
if (-not $line) { throw 'Could not read DATABASE_URL for utility_dev (is Bitwarden unlocked?)' }
$url = ($line.Trim() -replace '^DATABASE_URL=', '') -replace '@postgres:5432/', "@127.0.0.1:$localPort/"

$tunnel = Start-Process -FilePath $ssh -PassThru -WindowStyle Hidden -ArgumentList @(
  '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
  '-L', "127.0.0.1:${localPort}:127.0.0.1:5432", 'myserver')
try {
  $ready = $false
  for ($i = 0; $i -lt 20 -and -not $ready; $i++) {
    Start-Sleep -Milliseconds 500
    if ($tunnel.HasExited) { throw "SSH tunnel failed (port $localPort busy or SSH key locked)" }
    $ready = (Test-NetConnection 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue).TcpTestSucceeded
  }
  if (-not $ready) { throw 'SSH tunnel did not open' }

  Write-Host 'Tunnel open. Local API on the STAGING database (utility_dev). Ctrl+C to stop.' -ForegroundColor Yellow
  # dotenv does not override variables already set, so this wins over apps/server/.env.local.
  $env:DATABASE_URL = $url
  Push-Location $serverDir
  try { pnpm dev } finally { Pop-Location }
} finally {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  if (-not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
  Write-Host 'Tunnel closed.'
}
