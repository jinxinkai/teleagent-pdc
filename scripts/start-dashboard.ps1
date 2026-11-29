# TeleAgent PDC launcher + supervisor (Windows / PowerShell 5.1 compatible).
# ASCII only: avoids encoding issues with no-BOM UTF-8 on legacy PowerShell.
# Behavior:
#   - Idempotent: exits if the configured port is already listening.
#   - Supervises "node dist/server/index.js" in the foreground and restarts on crash.
#   - Rapid failures back off (5s * count) and give up after 6 rapid failures.
#   - A run longer than 5 minutes resets the failure counter.
# Usage:
#   1) npm ci && npm run build
#   2) powershell -ExecutionPolicy Bypass -File scripts\start-dashboard.ps1
#   3) Optional: put a shortcut in shell:startup for autostart.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root 'data'
if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$log = Join-Path $logDir 'autostart.log'
$port = if ($env:PORT) { [int]$env:PORT } else { 8590 }
$maxRapidFails = 6

function Write-KaLog([string]$message) {
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $message"
}

function Test-DashboardUp {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

if (Test-DashboardUp) {
  Write-KaLog "already-running (port $port up), supervisor exits"
  exit 0
}

$node = if ($env:TA_NODE) { $env:TA_NODE } else { (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $node -or -not (Test-Path -LiteralPath $node)) {
  Write-KaLog "node not found; set TA_NODE or install Node.js 20+"
  exit 1
}

$entry = Join-Path $root 'dist\server\index.js'
if (-not (Test-Path -LiteralPath $entry)) {
  Write-KaLog "dist/server/index.js missing; run: npm ci && npm run build"
  exit 1
}

Set-Location -LiteralPath $root
Write-KaLog "supervisor: starting (node=$node, entry=$entry, port=$port)"

$rapidFails = 0
while ($true) {
  if (Test-DashboardUp) {
    Write-KaLog "port $port taken over by another instance, supervisor exits"
    exit 0
  }
  $started = Get-Date
  Write-KaLog "launching node (rapidFails=$rapidFails)"
  & $node $entry *>> $log
  $code = $LASTEXITCODE
  $ran = ((Get-Date) - $started).TotalSeconds
  if ($ran -gt 300) { $rapidFails = 0 } else { $rapidFails++ }
  Write-KaLog "node exited code=$code after $([int]$ran)s (rapidFails=$rapidFails)"
  if ($rapidFails -ge $maxRapidFails) {
    Write-KaLog "supervisor giving up after $rapidFails rapid failures; check logs"
    exit 1
  }
  Start-Sleep -Seconds (5 * $rapidFails)
}
