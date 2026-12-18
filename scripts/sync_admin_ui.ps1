<#
.SYNOPSIS
  Build frontend/admin-ui in Zan embedded SPA mode (VITE_BASE_URL=/ui/) and sync
  its dist output into one or more Zan.Mvc server projects' wwwroot/ui directory.

.EXAMPLE
  pwsh -File scripts/sync_admin_ui.ps1 -AllTemplates
  pwsh -File scripts/sync_admin_ui.ps1 -Target templates/server/server-iot -SkipBuild
  pwsh -File scripts/sync_admin_ui.ps1 -Target D:\my-zan-server
#>
[CmdletBinding()]
param(
    [string[]]$Target = @(),
    [switch]$AllTemplates,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$adminUiDir = Join-Path $repoRoot 'frontend/admin-ui'
$distDir = Join-Path $adminUiDir 'dist'

if (-not (Test-Path $adminUiDir)) {
    throw "frontend/admin-ui not found at $adminUiDir"
}

if (-not $SkipBuild) {
    Write-Host "[admin-ui] building SPA bundle (pnpm run build:zan)..."
    Push-Location $adminUiDir
    try {
        & pnpm run build:zan
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm run build:zan failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

$indexHtml = Join-Path $distDir 'index.html'
if (-not (Test-Path $indexHtml)) {
    throw "AdminUI dist not found at $distDir (missing index.html). Run without -SkipBuild first."
}

$targets = New-Object System.Collections.Generic.List[string]
if ($AllTemplates) {
    foreach ($name in @('server-collab', 'server-iot', 'server-licensing')) {
        $targets.Add((Join-Path $repoRoot "templates/server/$name"))
    }
}
foreach ($t in $Target) {
    if ([string]::IsNullOrWhiteSpace($t)) { continue }
    $resolved = if ([System.IO.Path]::IsPathRooted($t)) { $t } else { Join-Path $repoRoot $t }
    $targets.Add($resolved)
}

if ($targets.Count -eq 0) {
    Write-Host "[admin-ui] build ready at $distDir (pass -AllTemplates or -Target <dir> to sync into wwwroot/ui)"
    exit 0
}

foreach ($proj in $targets) {
    if (-not (Test-Path $proj)) {
        throw "Target project directory does not exist: $proj"
    }
    $dest = Join-Path $proj 'wwwroot/ui'
    if (Test-Path $dest) {
        Remove-Item -Recurse -Force $dest
    }
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Copy-Item -Path (Join-Path $distDir '*') -Destination $dest -Recurse -Force
    Write-Host "[admin-ui] synced -> $dest"
}
