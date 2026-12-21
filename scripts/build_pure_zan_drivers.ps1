<#
.SYNOPSIS
    Compiles pure-Zan native drivers and hardware acceleration kernels into
    shared libraries, import libraries, and static archives, with optional
    installation into packages/.

.DESCRIPTION
    Uses zanc --emit-lib for shared libraries and static archives. The compiler
    selects the target runtime and sysroot. A native export map limits the shared
    ABI to explicit [Export] names. LLVM tools check the resulting symbol tables.
    Audio and video bridges import the package engines via --auto-stdlib.
.PARAMETER OutDir
    Destination directory for built outputs.
    Defaults to `_scratch\p2_dlls` under the repository root.

.PARAMETER Target
    Target platform RID. Defaults to `win-x64`.
    Supported values: `win-x64`, `win-arm64`, `linux-x64`, `linux-arm64`,
    `macos-x64`, `macos-arm64`, `android-arm64`, `android-x64`,
    `ohos-arm64`, `ohos-x64`.

.PARAMETER Only
    Optional list (or comma-separated string) of library names to build,
    e.g. `-Only zan_image` or `-Only zan_image,zan_audio`. Builds all 4 if omitted.

.PARAMETER BuildDir
    Build directory containing zanc.exe. Defaults to build.

.PARAMETER Opt
    Optimization level passed to zanc (`O0`..`O3`, `Os`, `Oz`). Defaults to `O2`.

.PARAMETER RuntimeDir
    Use a verified --precompile-runtime directory for the shared libraries.
    Static drivers continue to embed their own private runtime from source.

.PARAMETER SkipStatic
    Skip building `static/lib<name>.a` static archives.

.PARAMETER Install
    Install built driver artifacts (`<shared>`, `lib<name>.dll.a`, `<name>.def`,
    `static/lib<name>.a`, and updated `static/<name>.libs`) into the corresponding
    `packages/.../drivers/<Target>/` directories. Default off.
    Never removes third-party binaries (`WebView2Loader.dll`, etc.), `*.bundle`
    manifests, or other platform folders.

.PARAMETER Zanc
    Optional explicit path to `zanc.exe`.

.PARAMETER Clang
    Optional path to clang.exe for locating sibling LLVM inspection tools.
#>
[CmdletBinding()]
param(
    [string]$OutDir = "_scratch\p2_dlls",
    [ValidateSet(
        "win-x64", "win-arm64",
        "linux-x64", "linux-arm64",
        "macos-x64", "macos-arm64",
        "android-arm64", "android-x64",
        "ohos-arm64", "ohos-x64"
    )][string]$Target = "win-x64",
    [string[]]$Only = @(),
    [string]$BuildDir = "build",
    [ValidateSet("O0", "O1", "O2", "O3", "Os", "Oz")][string]$Opt = "O2",
    [string]$RuntimeDir = "",
    [switch]$SkipStatic,
    [switch]$Install,
    [string]$Zanc = "",
    [string]$Clang = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "toolchain_paths.ps1")

function Resolve-RepoPath([string]$path) {
    if ([IO.Path]::IsPathRooted($path)) { return $path }
    return (Join-Path $root $path)
}

function Invoke-Checked([string]$exe, [string[]]$argList, [string]$label) {
    & $exe @argList
    if ($LASTEXITCODE -ne 0) {
        throw "BUILD_STEP_FAILED [$label]: $exe exited with code $LASTEXITCODE"
    }
}

$Target = $Target.ToLowerInvariant()
$os = $Target.Split('-')[0]
$isWinTarget = $os -eq 'win'
$isAppleTarget = $os -eq 'macos'
$buildPath = Resolve-RepoPath $BuildDir
$outPath = Resolve-RepoPath $OutDir
$staticOutPath = Join-Path $outPath 'static'
$zancExe = if ($Zanc) { Resolve-RepoPath $Zanc } else { Join-Path $buildPath 'zanc.exe' }
if (-not (Test-Path -LiteralPath $zancExe -PathType Leaf)) { throw "ZANC_NOT_FOUND: $zancExe" }

function Resolve-InspectionTool([string]$tool) {
    $roots = @(Split-Path -Parent $zancExe) + @(Get-ZanLLVMRoots)
    if ($Clang) {
        $cmd = Get-Command $Clang -ErrorAction SilentlyContinue
        $exe = if ($cmd) { $cmd.Source } else { Resolve-RepoPath $Clang }
        $roots = @(Split-Path -Parent $exe) + $roots
    }
    $tried = $null
    $path = Resolve-ZanExecutable -Name $tool -Commands @("$tool.exe", $tool) `
        -Roots $roots -Relative @("$tool.exe", "bin\$tool.exe") -Tried ([ref]$tried)
    if (-not $path) { throw "MISSING_INSPECTION_TOOL: $tool" }
    return $path
}
$nm = Resolve-InspectionTool 'llvm-nm'
if ($isWinTarget) { $readobj = Resolve-InspectionTool 'llvm-readobj' }

$specs = [ordered]@{
    zan_image = @{
        Source = 'src/drivers/Image/*.zan'
        PackageDir = '../zan-packages-split/zan-drawing/src/Zan/Drawing/Imaging/drivers'
    }
    zan_audio = @{
        Source = 'src/drivers/Audio/AudioAbi.zan'
        PackageDir = '../zan-packages-split/zan-desktop/src/Zan/Desktop/Media/drivers'
    }
    zan_video = @{
        Source = 'src/drivers/Video/VideoAbi.zan'
        PackageDir = '../zan-packages-split/zan-media/src/Zan/Media/drivers'
    }
    zan_hw_accel = @{
        Source = 'src/accel/*.zan'
        PackageDir = ''
    }
}
# Parse -Only (supports comma-separated or array values)
$selected = New-Object System.Collections.Generic.List[string]
if ($Only -and $Only.Count -gt 0) {
    foreach ($entry in $Only) {
        foreach ($part in ($entry -split ",")) {
            $trimmed = $part.Trim().ToLowerInvariant()
            if (-not $trimmed) { continue }
            if (-not $specs.Contains($trimmed)) {
                $valid = ($specs.Keys -join ", ")
                throw "UNKNOWN_PURE_ZAN_DRIVER: '$trimmed' (valid: $valid)"
            }
            if (-not $selected.Contains($trimmed)) {
                $selected.Add($trimmed)
            }
        }
    }
}
if ($selected.Count -eq 0) {
    foreach ($k in $specs.Keys) { $selected.Add($k) }
}

function Get-DriverExports([string[]]$sources) {
    $symbols = [Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
    foreach ($file in $sources) {
        foreach ($match in (Select-String -LiteralPath $file -Pattern '^\s*\[Export\("(\w+)"\)\]')) {
            [void]$symbols.Add($match.Matches[0].Groups[1].Value)
        }
    }
    if (!$symbols.Count) { throw "NO_EXPORTS_FOUND: $sources" }
    return $symbols
}

function Test-DriverSymbols([string]$file, [string[]]$expected, [bool]$archive) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "MISSING_OUTPUT: $file" }
    if ($isWinTarget -and !$archive) {
        $imports = & $readobj --coff-imports $file
        if ($LASTEXITCODE) { throw "READOBJ_IMPORTS_FAILED: $file" }
        if ($imports -match 'Name:\s*(libstdc\+\+|libgcc|libwinpthread)') { throw "UNEXPECTED_MINGW_DLL_DEP: $file" }
        $lines = & $readobj --coff-exports $file
        if ($LASTEXITCODE) { throw "READOBJ_EXPORTS_FAILED: $file" }
        $actual = @(foreach ($line in $lines) { if ($line -match '^\s*Name:\s+(\S+)') { $Matches[1] } })
    } else {
        $flags = @('--defined-only', '--extern-only', '--just-symbol-name')
        if (!$archive -and !$isAppleTarget) { $flags += '--dynamic' }
        $lines = & $nm @flags $file
        if ($LASTEXITCODE) { throw "NM_FAILED: $file" }
        $actual = @(foreach ($line in $lines) {
            if ($isAppleTarget) { $line -creplace '^_', '' } else { $line }
        })
    }
    $diff = @(Compare-Object $expected $actual -CaseSensitive | Where-Object { !$archive -or $_.SideIndicator -eq '<=' })
    if ($diff.Count) { throw "EXPORT_MISMATCH [$file]: $($diff.InputObject -join ', ')" }
    if ($archive) {
        $imports = & $nm --undefined-only --just-symbol-name $file
        if ($LASTEXITCODE) { throw "NM_IMPORTS_FAILED: $file" }
        $missing = @($imports -cmatch '^_?zan_')
        if ($missing.Count) { throw "UNRESOLVED_ZAN_RUNTIME [$file]: $($missing -join ', ')" }
    }
}

New-Item -ItemType Directory -Force -Path $outPath | Out-Null
if (!$SkipStatic) { New-Item -ItemType Directory -Force -Path $staticOutPath | Out-Null }
$totalSw = [Diagnostics.Stopwatch]::StartNew()
foreach ($name in $selected) {
    $spec = $specs[$name]
    $sources = @(Get-ChildItem -Path (Join-Path $root $spec.Source) -File | Sort-Object Name | ForEach-Object { $_.FullName })
    $exports = @(Get-DriverExports $sources)
    $map = Join-Path $outPath "$name.ver"
    $sharedName = "lib$name.so"
    if ($isWinTarget) {
        $sharedName = "$name.dll"
        $map = Join-Path $outPath "$name.def"
        $lines = @("LIBRARY $sharedName", 'EXPORTS') + $exports
    } elseif ($isAppleTarget) {
        $sharedName = "lib$name.dylib"
        $map = Join-Path $outPath "$name.exp"
        $lines = @($exports | ForEach-Object { "_$_" })
    } else {
        $lines = @('{ global:') + @($exports | ForEach-Object { "    $_;" }) + @('  local: *;', '};')
    }
    [IO.File]::WriteAllLines($map, [string[]]$lines, [Text.Encoding]::ASCII)
    $shared = Join-Path $outPath $sharedName
    $common = $sources + @('--auto-stdlib', '--pkg-dir', (Join-Path $root 'packages'), '--target', $Target, '--emit-lib', "-$Opt")
    $sharedFlags = @()
    if ($RuntimeDir) { $sharedFlags = @('--runtime-dir', (Resolve-RepoPath $RuntimeDir)) }
    Invoke-Checked $zancExe ($common + $sharedFlags + @('--export-map', $map, '-o', $shared)) "$name/shared"
    Test-DriverSymbols $shared $exports $false
    $outputs = @($shared)
    # APK/HAP packaging reads .bundle even when --driver-dir points at OutDir.
    Set-Content -LiteralPath (Join-Path $outPath "$name.bundle") -Value $sharedName -Encoding ascii
    if ($isWinTarget) {
        $implib = Join-Path $outPath "lib$name.dll.a"
        Move-Item -LiteralPath (Join-Path $outPath "lib$name.a") -Destination $implib -Force
        $outputs += @($map, $implib)
    }
    if (!$SkipStatic) {
        # Avoid appending a different architecture to an existing archive.
        $archive = Join-Path $staticOutPath "lib$name.a"
        if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
        Invoke-Checked $zancExe ($common + @('--runtime-from-source', '--no-fast-alloc', '-o', $archive)) "$name/static"
        Test-DriverSymbols $archive $exports $true
        $manifest = Join-Path $staticOutPath "$name.libs"
        $libs = @()
        if ($isWinTarget -and $name -eq 'zan_video') { $libs += 'ws2_32' }
        if ($isWinTarget -and $name -eq 'zan_audio') { $libs += 'winmm' }
        if ($os -in 'linux','android','ohos') {
            $libs += 'm'
            if ($name -ne 'zan_image') { $libs += 'dl' }
        }
        [IO.File]::WriteAllLines($manifest, [string[]]$libs, [Text.Encoding]::ASCII)
    }
    if ($Install -and $spec.PackageDir) {
        $base = Join-Path $root $spec.PackageDir
        if (!(Test-Path -LiteralPath (Split-Path -Parent $base) -PathType Container)) { throw "PACKAGE_MODULE_MISSING: $base" }
        $dest = Join-Path $base $Target
        New-Item -ItemType Directory -Force -Path $dest | Out-Null
        foreach ($file in $outputs) { Copy-Item -LiteralPath $file -Destination $dest -Force }
        $bundle = Join-Path $dest "$name.bundle"
        if (!(Test-Path -LiteralPath $bundle)) { Set-Content -LiteralPath $bundle -Value $sharedName -Encoding ascii }
        if (!$SkipStatic) {
            $static = Join-Path $dest 'static'
            New-Item -ItemType Directory -Force -Path $static | Out-Null
            Copy-Item -LiteralPath $archive,$manifest -Destination $static -Force
        }
    }
    Write-Output "PURE_ZAN_DRV_OK $Target $name exports=$($exports.Count) static=$(!$SkipStatic)"
}
Write-Output ("PURE_ZAN_DRIVERS_DONE target={0} count={1} elapsed={2:N2}s" -f $Target, $selected.Count, $totalSw.Elapsed.TotalSeconds)
