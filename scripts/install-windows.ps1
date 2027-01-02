# Zen Agentic Extension - Windows installer (PowerShell)
# Usage: powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
#
# Builds the Rust native host, registers the native messaging manifest for
# Zen Browser / Firefox, and prints load instructions.

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$NativeHostDir = Join-Path $ProjectDir "native-host"
$ExtId = "zen-agentic-ai@localhost"
$HostName = "zen_agentic_native"

Write-Host "=== Zen Agentic Extension Installer (Windows) ==="

# --- Step 0: prerequisites -------------------------------------------------
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host "X Rust/Cargo not found. Install from https://rustup.rs/ then re-run." -ForegroundColor Red
    exit 1
}

# --- Step 1: build native host ---------------------------------------------
Write-Host "Step 1: Building native host..."
Push-Location $NativeHostDir
cargo build --release --quiet
Pop-Location

$BinaryPath = Join-Path $NativeHostDir "target\release\zen-agentic-native.exe"
if (-not (Test-Path $BinaryPath)) {
    Write-Host "X Build failed - binary not found at $BinaryPath" -ForegroundColor Red
    exit 1
}
Write-Host "OK Binary: $BinaryPath"

# --- Step 2: register native messaging manifest ----------------------------
Write-Host "Step 2: Registering native messaging manifest..."

$candidates = @(
    (Join-Path $env:APPDATA "Zen\NativeMessagingHosts"),
    (Join-Path $env:APPDATA "Mozilla\NativeMessagingHosts")
)

$chosen = $null
foreach ($dir in $candidates) {
    $browserRoot = Split-Path -Parent (Split-Path -Parent $dir)
    if (Test-Path $browserRoot) { $chosen = $dir; break }
}
if (-not $chosen) { $chosen = $candidates[0] }

New-Item -ItemType Directory -Force -Path $chosen | Out-Null

$manifest = @{
    name               = $HostName
    description        = "Zen Agentic AI Native Host"
    path               = $BinaryPath
    type               = "stdio"
    allowed_extensions = @($ExtId)
} | ConvertTo-Json

$manifestPath = Join-Path $chosen "$HostName.json"
# Write UTF-8 WITHOUT BOM: Windows PowerShell 5.1's -Encoding utf8 adds a BOM,
# and Firefox/Zen reject native messaging manifests that start with one.
[System.IO.File]::WriteAllText($manifestPath, $manifest, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "OK Manifest written: $manifestPath"

# --- Step 3: smoke test ------------------------------------------------------
Write-Host "Step 3: Running smoke test..."
# Prefer python3, then python, then the py launcher (common on Windows).
$Python = $null
foreach ($candidate in @("python3", "python", "py")) {
    if (Get-Command $candidate -ErrorAction SilentlyContinue) { $Python = $candidate; break }
}
if (-not $Python) {
    Write-Host "! Python not found - skipping smoke test (ML backend needs Python 3)." -ForegroundColor Yellow
} else {
    $pyArgs = @()
    if ($Python -eq "py") { $pyArgs = @("-3") }
    & $Python @pyArgs (Join-Path $ProjectDir "scripts\smoke_test.py") --binary $BinaryPath
    if ($LASTEXITCODE -eq 0) {
        Write-Host "OK Smoke test passed" -ForegroundColor Green
    } else {
        Write-Host "! Smoke test reported failures (exit $LASTEXITCODE)" -ForegroundColor Yellow
    }
}

# --- Summary -----------------------------------------------------------------
Write-Host ""
Write-Host "=== Installation Complete ===" -ForegroundColor Green
Write-Host ""
Write-Host "Load the extension:"
Write-Host "  1. Open Zen Browser"
Write-Host "  2. Navigate to about:debugging#/runtime/this-firefox"
Write-Host "  3. Click 'Load Temporary Add-on'"
Write-Host "  4. Select: $ProjectDir\webextension\manifest.json"
Write-Host ""
Write-Host "Note: screen capture is macOS-only for now; on Windows the native host reports it honestly as unavailable. Everything else (MCP tools, agent tasks, sessions) works."
