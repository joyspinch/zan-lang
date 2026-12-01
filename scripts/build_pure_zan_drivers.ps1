<#
.SYNOPSIS
    Compiles pure-Zan native drivers and hardware acceleration kernels into
    shared libraries, import libraries, and static archives, with optional
    installation into packages/.

.DESCRIPTION
    Builds any or all of the 6 pure-Zan native libraries using
    `build/zanc.exe --auto-stdlib --emit-lib --emit-obj -O2` followed by
    `clang -shared -fuse-ld=lld` and `llvm-ar rcs`:
      - zan_image     (src/drivers/Image/*.zan)
      - zan_audio     (src/drivers/Audio/*.zan)
      - zan_video     (src/drivers/Video/*.zan)
      - zan_game      (src/drivers/Game/*.zan)
      - zan_gui       (src/drivers/Gui/{Core,Font,Platform,Gpu,Abi}/*.zan)
      - zan_hw_accel  (src/accel/*.zan)

    On Windows targets, deterministic COFF export tables (.def) are generated
    from `[Export]` attributes so zero internal symbols leak, import libraries
    are emitted as `lib<name>.dll.a`, and collision-free static archives are
    assembled into `static/lib<name>.a`.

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
    e.g. `-Only zan_gui` or `-Only zan_image,zan_audio`. Builds all 6 if omitted.

.PARAMETER BuildDir
    Path to the CMake build directory containing `zanc.exe` and runtime objects
    (`libzantimer.a`, `zanrt_file.obj`, `zanrt_sync.obj`). Defaults to `build`.

.PARAMETER Opt
    Optimization level passed to zanc (`O0`..`O3`, `Os`, `Oz`). Defaults to `O2`.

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
    Optional explicit path to `clang.exe`.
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

# Target platform descriptor table (cross-build scaffolding)
$targetConfigs = @{
    "win-x64" = @{
        Os            = "windows"
        ClangTriple   = "x86_64-w64-windows-gnu"
        ZancTarget    = "" # native host default on win-x64
        ObjExt        = ".obj"
        SharedPrefix  = ""
        SharedExt     = ".dll"
        HasImportLib  = $true
        RtDir         = ""
    }
    "win-arm64" = @{
        Os            = "windows"
        ClangTriple   = "aarch64-w64-windows-gnu"
        ZancTarget    = "win-arm64"
        ObjExt        = ".obj"
        SharedPrefix  = ""
        SharedExt     = ".dll"
        HasImportLib  = $true
        RtDir         = "cross\win-arm64"
    }
    "linux-x64" = @{
        Os            = "linux"
        ClangTriple   = "x86_64-unknown-linux-gnu"
        ZancTarget    = "linux-x64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\linux-x64"
    }
    "linux-arm64" = @{
        Os            = "linux"
        ClangTriple   = "aarch64-unknown-linux-gnu"
        ZancTarget    = "linux-arm64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\linux-arm64"
    }
    "macos-x64" = @{
        Os            = "macos"
        ClangTriple   = "x86_64-apple-darwin"
        ZancTarget    = "macos-x64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".dylib"
        HasImportLib  = $false
        RtDir         = "cross\macos-x64"
    }
    "macos-arm64" = @{
        Os            = "macos"
        ClangTriple   = "arm64-apple-darwin"
        ZancTarget    = "macos-arm64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".dylib"
        HasImportLib  = $false
        RtDir         = "cross\macos-arm64"
    }
    "android-arm64" = @{
        Os            = "android"
        ClangTriple   = "aarch64-linux-android24"
        ZancTarget    = "android-arm64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\android-arm64"
    }
    "android-x64" = @{
        Os            = "android"
        ClangTriple   = "x86_64-linux-android24"
        ZancTarget    = "android-x64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\android-x64"
    }
    "ohos-arm64" = @{
        Os            = "ohos"
        ClangTriple   = "aarch64-linux-ohos"
        ZancTarget    = "ohos-arm64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\ohos-arm64"
    }
    "ohos-x64" = @{
        Os            = "ohos"
        ClangTriple   = "x86_64-linux-ohos"
        ZancTarget    = "ohos-x64"
        ObjExt        = ".o"
        SharedPrefix  = "lib"
        SharedExt     = ".so"
        HasImportLib  = $false
        RtDir         = "cross\ohos-x64"
    }
}

$tcfg = $targetConfigs[$Target]
$buildPath = Resolve-RepoPath $BuildDir
$rtBasePath = if ($tcfg.RtDir) { Join-Path $buildPath $tcfg.RtDir } else { $buildPath }
$outPath = Resolve-RepoPath $OutDir
$staticOutPath = Join-Path $outPath "static"
New-Item -ItemType Directory -Force -Path $outPath | Out-Null
if (-not $SkipStatic) {
    New-Item -ItemType Directory -Force -Path $staticOutPath | Out-Null
}

# Locate zanc.exe
$zancExe = if ($Zanc) {
    Resolve-RepoPath $Zanc
} else {
    Join-Path $buildPath "zanc.exe"
}
if (-not (Test-Path -LiteralPath $zancExe -PathType Leaf)) {
    throw "ZANC_NOT_FOUND: $zancExe (build zanc first or pass -Zanc)"
}

# Locate clang, llvm-readobj, llvm-ar
$clangTried = $null
$clangExe = if ($Clang) {
    $cmd = Get-Command $Clang -ErrorAction SilentlyContinue
    if ($cmd) { $cmd.Source } else { Resolve-RepoPath $Clang }
} else {
    Resolve-ZanExecutable -Name "clang" `
        -EnvVars @("ZAN_CLANG", "CC") `
        -Commands @("clang.exe", "clang") `
        -Roots (Get-ZanLLVMRoots) `
        -Relative @("bin\clang.exe", "clang.exe") `
        -Tried ([ref]$clangTried)
}
if (-not $clangExe -or -not (Test-Path -LiteralPath $clangExe -PathType Leaf)) {
    throw (Format-ZanProbeFailure -Name "clang" -EnvVars @("ZAN_CLANG", "LLVM_ROOT") -Tried $clangTried)
}

$clangDir = Split-Path -Parent $clangExe
$readobjExe = Join-Path $clangDir "llvm-readobj.exe"
if (-not (Test-Path -LiteralPath $readobjExe -PathType Leaf)) {
    $roCmd = Get-Command "llvm-readobj" -ErrorAction SilentlyContinue
    $readobjExe = if ($roCmd) { $roCmd.Source } else { "" }
}
$arExe = Join-Path $clangDir "llvm-ar.exe"
if (-not (Test-Path -LiteralPath $arExe -PathType Leaf)) {
    $arCmd = Get-Command "llvm-ar" -ErrorAction SilentlyContinue
    $arExe = if ($arCmd) { $arCmd.Source } else { "" }
}
if (-not $SkipStatic -and -not $arExe) {
    throw "LLVM_AR_NOT_FOUND: llvm-ar.exe required to build static archives (or pass -SkipStatic)"
}

# Declarative build matrix for all 6 pure-Zan native libraries
$specs = [ordered]@{
    "zan_image" = @{
        SourceDirs      = @("src\drivers\Image")
        RtObjects       = @("libzantimer.a", "zanrt_file.obj")
        StaticRtObjects = @("zanrt_file.obj")
        SysLibsWin      = @("kernel32")
        StaticLibsWin   = @("# Pure-Zan decoder/cache: no extra system-library dependency.")
        PackageDir      = "packages\Zan.Drawing\src\System\Drawing\Imaging\drivers"
    }
    "zan_audio" = @{
        SourceDirs      = @("src\drivers\Audio")
        RtObjects       = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        StaticRtObjects = @("zanrt_file.obj", "zanrt_sync.obj")
        SysLibsWin      = @("kernel32", "winmm", "ole32")
        StaticLibsWin   = @("ole32", "winmm")
        PackageDir      = "packages\Zan.Desktop\src\System\Media\drivers"
    }
    "zan_video" = @{
        SourceDirs      = @("src\drivers\Video")
        RtObjects       = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        StaticRtObjects = @("zanrt_file.obj", "zanrt_sync.obj")
        SysLibsWin      = @("kernel32")
        StaticLibsWin   = @("# Pure-Zan dynamic FFmpeg loader: no extra system-library dependency.")
        PackageDir      = "packages\Zan.Media\src\System\Media\Video\drivers"
    }
    "zan_game" = @{
        SourceDirs      = @("src\drivers\Game")
        RtObjects       = @("libzantimer.a", "zanrt_sync.obj")
        StaticRtObjects = @("zanrt_sync.obj")
        SysLibsWin      = @("kernel32", "user32", "gdi32", "opengl32")
        StaticLibsWin   = @("zan_gui", "zan_image", "dwmapi", "gdi32", "imm32", "user32", "shcore", "ole32", "rpcrt4", "shell32", "opengl32")
        PackageDir      = "packages\Zan.Game\src\Game\Graphics\drivers"
    }
    "zan_gui" = @{
        SourceDirs      = @(
            "src\drivers\Gui\Core",
            "src\drivers\Gui\Font",
            "src\drivers\Gui\Platform",
            "src\drivers\Gui\Gpu",
            "src\drivers\Gui\Abi"
        )
        RtObjects       = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        StaticRtObjects = @("zanrt_file.obj", "zanrt_sync.obj")
        SysLibsWin      = @("kernel32", "user32", "gdi32", "shell32", "dwmapi", "shcore", "imm32", "ole32", "opengl32")
        StaticLibsWin   = @("dwmapi", "gdi32", "imm32", "user32", "shcore", "ole32", "rpcrt4", "shell32")
        PackageDir      = "packages\Zan.Gui\src\Gui\drivers"
    }
    "zan_hw_accel" = @{
        SourceDirs      = @("src\accel")
        RtObjects       = @("libzantimer.a")
        StaticRtObjects = @()
        SysLibsWin      = @("kernel32")
        StaticLibsWin   = @()
        PackageDir      = ""
    }
}

# Parse -Only (supports comma-separated or array values)
$selected = New-Object System.Collections.Generic.List[string]
if ($Only -and $Only.Count -gt 0) {
    foreach ($entry in $Only) {
        foreach ($part in ($entry -split ",")) {
            $trimmed = $part.Trim()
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

function Collect-ZanSources([string[]]$relDirs) {
    $files = New-Object System.Collections.Generic.List[string]
    foreach ($rel in $relDirs) {
        $dirPath = Join-Path $root $rel
        if (-not (Test-Path -LiteralPath $dirPath -PathType Container)) {
            throw "SOURCE_DIR_MISSING: $dirPath"
        }
        $found = Get-ChildItem -LiteralPath $dirPath -Filter "*.zan" -File | Sort-Object Name
        foreach ($f in $found) {
            $files.Add($f.FullName)
        }
    }
    if ($files.Count -eq 0) {
        throw "NO_ZAN_SOURCES_FOUND: $($relDirs -join ', ')"
    }
    return $files.ToArray()
}

function Extract-ExportSymbols([string[]]$sourceFiles) {
    $symSet = New-Object System.Collections.Generic.HashSet[string]([StringComparer]::Ordinal)
    $attrRegex = [regex]'\[Export(?:\("([^"]+)"\))?\]'
    $fnRegex = [regex]'([A-Za-z_][A-Za-z0-9_]*)\s*\('
    foreach ($file in $sourceFiles) {
        $text = [IO.File]::ReadAllText($file)
        foreach ($m in $attrRegex.Matches($text)) {
            $explicit = $m.Groups[1].Value
            if ($explicit) {
                [void]$symSet.Add($explicit)
            } else {
                $start = $m.Index + $m.Length
                $len = [Math]::Min(300, $text.Length - $start)
                if ($len -gt 0) {
                    $fm = $fnRegex.Match($text.Substring($start, $len))
                    if ($fm.Success) {
                        [void]$symSet.Add($fm.Groups[1].Value)
                    }
                }
            }
        }
    }
    $list = New-Object System.Collections.Generic.List[string]
    foreach ($s in $symSet) { $list.Add($s) }
    $list.Sort([StringComparer]::Ordinal)
    return $list.ToArray()
}

$totalSw = [Diagnostics.Stopwatch]::StartNew()
Write-Output ("PURE_ZAN_DRIVERS_BUILD target={0} libs={1} opt=-{2} static={3} install={4} out={5}" -f `
    $Target, ($selected -join ","), $Opt, (-not $SkipStatic), [bool]$Install, $outPath)

foreach ($name in $selected) {
    $spec = $specs[$name]
    $sw = [Diagnostics.Stopwatch]::StartNew()

    $sources = Collect-ZanSources $spec.SourceDirs
    $exports = Extract-ExportSymbols $sources
    if ($exports.Count -eq 0) {
        throw "NO_EXPORTS_FOUND: $name"
    }

    # Verify required runtime link inputs exist for target
    $rtInputs = New-Object System.Collections.Generic.List[string]
    foreach ($rtFile in $spec.RtObjects) {
        $mappedRt = if ($tcfg.ObjExt -ne ".obj" -and $rtFile.EndsWith(".obj")) {
            $rtFile.Substring(0, $rtFile.Length - 4) + $tcfg.ObjExt
        } else {
            $rtFile
        }
        $rtFull = Join-Path $rtBasePath $mappedRt
        if (-not (Test-Path -LiteralPath $rtFull -PathType Leaf)) {
            throw "MISSING_RUNTIME_OBJECT [$Target]: $rtFull (build runtime objects for target '$Target' first)"
        }
        $rtInputs.Add($rtFull)
    }

    $objFile = Join-Path $outPath "$name$($tcfg.ObjExt)"
    $sharedName = "$($tcfg.SharedPrefix)$name$($tcfg.SharedExt)"
    $sharedFile = Join-Path $outPath $sharedName
    $defFile = Join-Path $outPath "$name.def"
    $impLibFile = Join-Path $outPath "lib$name.dll.a"
    $staticLibFile = Join-Path $staticOutPath "lib$name.a"

    # Step 1: Compile pure-Zan sources once in library mode to target object file
    $zancArgs = New-Object System.Collections.Generic.List[string]
    foreach ($s in $sources) { $zancArgs.Add($s) }
    $zancArgs.Add("--auto-stdlib")
    $zancArgs.Add("--emit-lib")
    $zancArgs.Add("--emit-obj")
    if ($tcfg.ZancTarget) {
        $zancArgs.Add("--target")
        $zancArgs.Add($tcfg.ZancTarget)
    }
    $zancArgs.Add("-$Opt")
    $zancArgs.Add("-o")
    $zancArgs.Add($objFile)
    Invoke-Checked $zancExe $zancArgs.ToArray() "$name/zanc"

    # Step 2 + Step 3: Link shared library (plus import lib on Windows)
    $linkArgs = New-Object System.Collections.Generic.List[string]
    $linkArgs.Add("--target=$($tcfg.ClangTriple)")
    $linkArgs.Add("-shared")
    $linkArgs.Add("-fuse-ld=lld")
    $linkArgs.Add($objFile)
    foreach ($rt in $rtInputs) { $linkArgs.Add($rt) }

    if ($tcfg.Os -eq "windows") {
        # Emit deterministic COFF module-definition file (.def)
        $defLines = New-Object System.Collections.Generic.List[string]
        $defLines.Add("LIBRARY $sharedName")
        $defLines.Add("EXPORTS")
        foreach ($sym in $exports) {
            $defLines.Add("    $sym")
        }
        [IO.File]::WriteAllLines($defFile, $defLines.ToArray(), [Text.Encoding]::ASCII)

        $linkArgs.Add($defFile)
        $linkArgs.Add("-Wl,--gc-sections")
        $linkArgs.Add("-Wl,--strip-all")
        $linkArgs.Add("-Wl,--out-implib,$impLibFile")
        $linkArgs.Add("-Wl,-Bstatic")
        $linkArgs.Add("-lstdc++")
        $linkArgs.Add("-lgcc")
        $linkArgs.Add("-lgcc_eh")
        $linkArgs.Add("-lwinpthread")
        $linkArgs.Add("-Wl,-Bdynamic")
        foreach ($syslib in $spec.SysLibsWin) {
            $linkArgs.Add("-l$syslib")
        }
    } elseif ($tcfg.Os -eq "macos") {
        $expListFile = Join-Path $outPath "$name.exp"
        $expLines = $exports | ForEach-Object { "_$_" }
        [IO.File]::WriteAllLines($expListFile, $expLines, [Text.Encoding]::ASCII)
        $linkArgs.Add("-Wl,-exported_symbols_list,$expListFile")
        $linkArgs.Add("-Wl,-install_name,@rpath/$sharedName")
        $linkArgs.Add("-Wl,-dead_strip")
    } else {
        $verScriptFile = Join-Path $outPath "$name.ver"
        $verLines = New-Object System.Collections.Generic.List[string]
        $verLines.Add("{")
        $verLines.Add("  global:")
        foreach ($sym in $exports) { $verLines.Add("    $sym;") }
        $verLines.Add("  local: *;")
        $verLines.Add("};")
        [IO.File]::WriteAllLines($verScriptFile, $verLines.ToArray(), [Text.Encoding]::ASCII)
        $linkArgs.Add("-Wl,--version-script=$verScriptFile")
        $linkArgs.Add("-Wl,--gc-sections")
        $linkArgs.Add("-Wl,--strip-all")
        $linkArgs.Add("-lpthread")
        $linkArgs.Add("-ldl")
        $linkArgs.Add("-lm")
    }
    $linkArgs.Add("-o")
    $linkArgs.Add($sharedFile)
    Invoke-Checked $clangExe $linkArgs.ToArray() "$name/link"

    if (-not (Test-Path -LiteralPath $sharedFile -PathType Leaf)) {
        throw "MISSING_OUTPUT_SHARED: $sharedFile"
    }
    if ($tcfg.HasImportLib -and -not (Test-Path -LiteralPath $impLibFile -PathType Leaf)) {
        throw "MISSING_OUTPUT_IMPLIB: $impLibFile"
    }

    # Step 4: Verify exports and zero MinGW runtime DLL dependencies on Windows
    $verifiedExports = $exports.Count
    if ($tcfg.Os -eq "windows" -and $readobjExe) {
        $roExp = & $readobjExe --coff-exports $sharedFile
        if ($LASTEXITCODE -ne 0) {
            throw "READOBJ_EXPORTS_FAILED: $sharedFile"
        }
        $actualCount = (@($roExp | Select-String -Pattern '^\s*Name:\s+\S+')).Count
        if ($actualCount -ne $exports.Count) {
            throw "EXPORT_COUNT_MISMATCH [$name]: expected $($exports.Count), got $actualCount"
        }
        $verifiedExports = $actualCount

        $roImp = & $readobjExe --coff-imports $sharedFile
        if ($LASTEXITCODE -ne 0) {
            throw "READOBJ_IMPORTS_FAILED: $sharedFile"
        }
        $badDeps = @($roImp | Select-String -Pattern 'Name:\s*(libstdc\+\+|libgcc|libwinpthread)' -CaseSensitive:$false)
        if ($badDeps.Count -gt 0) {
            throw "UNEXPECTED_MINGW_DLL_DEP [$name]: $($badDeps -join '; ')"
        }
    }

    # Step 5: Build collision-free static archive (static/lib<name>.a)
    $staticBytes = 0
    if (-not $SkipStatic) {
        if (Test-Path -LiteralPath $staticLibFile) {
            Remove-Item -LiteralPath $staticLibFile -Force
        }
        $arArgs = New-Object System.Collections.Generic.List[string]
        $arArgs.Add("rcs")
        $arArgs.Add($staticLibFile)
        $arArgs.Add($objFile)
        foreach ($srt in $spec.StaticRtObjects) {
            $mappedSrt = if ($tcfg.ObjExt -ne ".obj" -and $srt.EndsWith(".obj")) {
                $srt.Substring(0, $srt.Length - 4) + $tcfg.ObjExt
            } else {
                $srt
            }
            $srtFull = Join-Path $rtBasePath $mappedSrt
            if (Test-Path -LiteralPath $srtFull -PathType Leaf) {
                $arArgs.Add($srtFull)
            }
        }
        Invoke-Checked $arExe $arArgs.ToArray() "$name/ar"
        $staticBytes = (Get-Item -LiteralPath $staticLibFile).Length
    }

    # Step 6: Optional -Install into packages/.../drivers/<Target>/
    $installedTag = ""
    if ($Install) {
        if (-not $spec.PackageDir) {
            $installedTag = " install=skipped(no-package-dir)"
        } else {
            $pkgTargetDir = Join-Path (Join-Path $root $spec.PackageDir) $Target
            $pkgStaticDir = Join-Path $pkgTargetDir "static"
            if (-not (Test-Path -LiteralPath $pkgTargetDir -PathType Container)) {
                throw "PACKAGE_DRIVER_DIR_MISSING: $pkgTargetDir"
            }
            Copy-Item -LiteralPath $sharedFile -Destination (Join-Path $pkgTargetDir $sharedName) -Force
            if ($tcfg.HasImportLib) {
                Copy-Item -LiteralPath $impLibFile -Destination (Join-Path $pkgTargetDir "lib$name.dll.a") -Force
                Copy-Item -LiteralPath $defFile -Destination (Join-Path $pkgTargetDir "$name.def") -Force
            }
            if (-not $SkipStatic) {
                New-Item -ItemType Directory -Force -Path $pkgStaticDir | Out-Null
                Copy-Item -LiteralPath $staticLibFile -Destination (Join-Path $pkgStaticDir "lib$name.a") -Force
                if ($tcfg.Os -eq "windows" -and $spec.StaticLibsWin.Count -gt 0) {
                    [IO.File]::WriteAllLines(
                        (Join-Path $pkgStaticDir "$name.libs"),
                        $spec.StaticLibsWin,
                        [Text.Encoding]::ASCII
                    )
                }
            }
            $installedTag = " install=OK"
        }
    }

    $sharedBytes = (Get-Item -LiteralPath $sharedFile).Length
    $impBytes = if ($tcfg.HasImportLib) { (Get-Item -LiteralPath $impLibFile).Length } else { 0 }
    $sw.Stop()
    Write-Output ("PURE_ZAN_DRV_OK {0,-13} files={1,2} exports={2,3} shared={3,7}B implib={4,6}B static={5,7}B time={6:N2}s{7}" -f `
        $name, $sources.Count, $verifiedExports, $sharedBytes, $impBytes, $staticBytes, $sw.Elapsed.TotalSeconds, $installedTag)
}

$totalSw.Stop()
Write-Output ("PURE_ZAN_DRIVERS_DONE target={0} count={1} elapsed={2:N2}s" -f $Target, $selected.Count, $totalSw.Elapsed.TotalSeconds)
