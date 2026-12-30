# build_repomap.ps1 - 跨平台重建 tools/repomap 并生成 .zanmap（支持 Windows / macOS / Linux）。
#
# 用法:
#   pwsh -File scripts/build_repomap.ps1                    # 生成 .zanmap（根 = 仓库根）
#   pwsh -File scripts/build_repomap.ps1 -Target stdlib     # 只索引子目录
#   pwsh -File scripts/build_repomap.ps1 -Target /path/proj # 索引外部工程目录
[CmdletBinding()]
param(
    [string]$Target = '.',
    [string]$ZancPath = '',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot

$IsWin = ($env:OS -eq 'Windows_NT') -or ($PSVersionTable.Platform -eq 'Win32NT')
$IsMac = $false
if (-not $IsWin) {
    try {
        if ($IsMacOS) { $IsMac = $true }
    } catch {}
    if (-not $IsMac) {
        $uname = (& uname -s 2>$null)
        if ($uname -eq 'Darwin') { $IsMac = $true }
    }
}
$ExeExt = if ($IsWin) { '.exe' } else { '' }

function Resolve-Zanc {
    param([string]$Explicit, [string]$RepoRoot, [string]$Ext)
    if ($Explicit -and (Test-Path $Explicit)) { return (Resolve-Path $Explicit).Path }
    if ($env:ZANC -and (Test-Path $env:ZANC)) { return (Resolve-Path $env:ZANC).Path }

    $candidates = @(
        (Join-Path (Join-Path $RepoRoot 'build') ("zanc" + $Ext)),
        (Join-Path (Join-Path $RepoRoot 'toolchain') ("zanc" + $Ext)),
        (Join-Path (Join-Path $RepoRoot 'build') 'zanc'),
        (Join-Path (Join-Path $RepoRoot 'toolchain') 'zanc')
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) { return (Resolve-Path $c).Path }
    }
    $cmd = Get-Command ("zanc" + $Ext) -ErrorAction SilentlyContinue
    if (-not $cmd -and $Ext -ne '') {
        $cmd = Get-Command 'zanc' -ErrorAction SilentlyContinue
    }
    if ($cmd) { return $cmd.Source }
    return ''
}

if ($IsMac -and -not $env:ZAN_LLVM_LIB) {
    $llvmCandidates = @(
        '/opt/homebrew/opt/llvm/lib/libLLVM.dylib',
        '/usr/local/opt/llvm/lib/libLLVM.dylib',
        (Join-Path $HOME '.homebrew/opt/llvm/lib/libLLVM.dylib')
    )
    foreach ($lib in $llvmCandidates) {
        if (Test-Path $lib) {
            $env:ZAN_LLVM_LIB = $lib
            break
        }
    }
}

$Zanc = Resolve-Zanc -Explicit $ZancPath -RepoRoot $Root -Ext $ExeExt
if (-not $SkipBuild -and -not $Zanc) {
    Write-Error "zanc not found (checked build/, toolchain/, ZANC, and PATH)"
    exit 2
}

$ToolDir = Join-Path (Join-Path $Root 'tools') 'repomap'
$BuildDir = Join-Path $Root 'build'
if (-not (Test-Path $BuildDir)) { New-Item -ItemType Directory -Path $BuildDir -Force | Out-Null }
$Exe = Join-Path $BuildDir ("repomap" + $ExeExt)

if (-not $SkipBuild) {
    $srcs = @(Get-ChildItem -Recurse -File -Filter '*.zan' $ToolDir |
              Sort-Object FullName |
              ForEach-Object { $_.FullName -replace '\\', '/' })
    if ($srcs.Count -eq 0) { Write-Error "no .zan under $ToolDir"; exit 2 }

    $out = & $Zanc @srcs --auto-stdlib -o $Exe 2>&1 | Out-String
    $bad = ($LASTEXITCODE -ne 0) -or ($out -match '\b[1-9]\d*\s+error\(s\)') -or ($out -match '(?m)^\S.*?:\d+:\d+:\s*error:')
    if ($bad) {
        Write-Output ($out -split "`n" | Where-Object { $_ -match 'error' } | Select-Object -First 10)
        Write-Error "repomap failed to build ($($srcs.Count) sources)"
        exit 1
    }
    Write-Output ("[repomap] built from {0} sources -> {1}" -f $srcs.Count, $Exe)
}

if (-not (Test-Path $Exe)) {
    $fallbackExe = Join-Path (Join-Path $Root 'toolchain') ("repomap" + $ExeExt)
    if (Test-Path $fallbackExe) { $Exe = $fallbackExe }
}
if (-not (Test-Path $Exe)) { Write-Error "repomap binary not found at $Exe"; exit 2 }

Push-Location $Root
try {
    & $Exe $Target
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $code
