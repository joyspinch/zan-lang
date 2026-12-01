<#
.SYNOPSIS
    Compiles pure-Zan native drivers and hardware acceleration kernels into
    Windows x64 shared libraries (.dll) and import libraries (.lib).

.DESCRIPTION
    Builds any or all of the 6 pure-Zan shared libraries using
    `build/zanc.exe --auto-stdlib --emit-obj -O2` followed by
    `clang --target=x86_64-w64-windows-gnu -shared -fuse-ld=lld`:
      - zan_image     (src/drivers/Image/*.zan)
      - zan_audio     (src/drivers/Audio/*.zan)
      - zan_video     (src/drivers/Video/*.zan)
      - zan_game      (src/drivers/Game/*.zan)
      - zan_gui       (src/drivers/Gui/{Core,Font,Platform,Gpu,Abi}/*.zan)
      - zan_hw_accel  (src/accel/*.zan)

    COFF export tables (.def) are generated deterministically from `[Export]`
    attributes in each library's Zan sources so zero internal symbols leak.

.PARAMETER OutDir
    Destination directory for built .obj/.def/.dll/.lib outputs.
    Defaults to `_scratch\p2_dlls` under the repository root.

.PARAMETER Only
    Optional list (or comma-separated string) of library names to build,
    e.g. `-Only zan_gui` or `-Only zan_image,zan_audio`. Builds all 6 if omitted.

.PARAMETER BuildDir
    Path to the CMake build directory containing `zanc.exe`, `libzantimer.a`,
    `zanrt_file.obj`, and `zanrt_sync.obj`. Defaults to `build`.

.PARAMETER Opt
    Optimization level passed to zanc (`O0`..`O3`, `Os`, `Oz`). Defaults to `O2`.

.PARAMETER Zanc
    Optional explicit path to `zanc.exe`.

.PARAMETER Clang
    Optional explicit path to `clang.exe`.
#>
[CmdletBinding()]
param(
    [string]$OutDir = "_scratch\p2_dlls",
    [string[]]$Only = @(),
    [string]$BuildDir = "build",
    [ValidateSet("O0", "O1", "O2", "O3", "Os", "Oz")][string]$Opt = "O2",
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

$buildPath = Resolve-RepoPath $BuildDir
$outPath = Resolve-RepoPath $OutDir
New-Item -ItemType Directory -Force -Path $outPath | Out-Null

# Locate zanc.exe
$zancExe = if ($Zanc) {
    Resolve-RepoPath $Zanc
} else {
    Join-Path $buildPath "zanc.exe"
}
if (-not (Test-Path -LiteralPath $zancExe -PathType Leaf)) {
    throw "ZANC_NOT_FOUND: $zancExe (build zanc first or pass -Zanc)"
}

# Locate clang and llvm-readobj (for export verification)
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

# Declarative build matrix for all 6 pure-Zan shared libraries
$specs = [ordered]@{
    "zan_image" = @{
        SourceDirs = @("src\drivers\Image")
        RtObjects  = @("libzantimer.a", "zanrt_file.obj")
        SysLibs    = @("kernel32")
    }
    "zan_audio" = @{
        SourceDirs = @("src\drivers\Audio")
        RtObjects  = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        SysLibs    = @("kernel32", "winmm", "ole32")
    }
    "zan_video" = @{
        SourceDirs = @("src\drivers\Video")
        RtObjects  = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        SysLibs    = @("kernel32")
    }
    "zan_game" = @{
        SourceDirs = @("src\drivers\Game")
        RtObjects  = @("libzantimer.a", "zanrt_sync.obj")
        SysLibs    = @("kernel32", "user32", "gdi32", "opengl32")
    }
    "zan_gui" = @{
        SourceDirs = @(
            "src\drivers\Gui\Core",
            "src\drivers\Gui\Font",
            "src\drivers\Gui\Platform",
            "src\drivers\Gui\Gpu",
            "src\drivers\Gui\Abi"
        )
        RtObjects  = @("libzantimer.a", "zanrt_file.obj", "zanrt_sync.obj")
        SysLibs    = @("kernel32", "user32", "gdi32", "shell32", "dwmapi", "shcore", "imm32", "ole32", "opengl32")
    }
    "zan_hw_accel" = @{
        SourceDirs = @("src\accel")
        RtObjects  = @("libzantimer.a")
        SysLibs    = @("kernel32")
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
Write-Output ("PURE_ZAN_DRIVERS_BUILD targets=" + ($selected -join ",") + " opt=-" + $Opt + " out=" + $outPath)

foreach ($name in $selected) {
    $spec = $specs[$name]
    $sw = [Diagnostics.Stopwatch]::StartNew()

    $sources = Collect-ZanSources $spec.SourceDirs
    $exports = Extract-ExportSymbols $sources
    if ($exports.Count -eq 0) {
        throw "NO_EXPORTS_FOUND: $name"
    }

    # Verify required runtime link inputs exist
    $rtInputs = New-Object System.Collections.Generic.List[string]
    foreach ($rtFile in $spec.RtObjects) {
        $rtFull = Join-Path $buildPath $rtFile
        if (-not (Test-Path -LiteralPath $rtFull -PathType Leaf)) {
            throw "MISSING_RUNTIME_OBJECT: $rtFull (build runtime objects in $buildPath first)"
        }
        $rtInputs.Add($rtFull)
    }

    $objFile = Join-Path $outPath "$name.obj"
    $defFile = Join-Path $outPath "$name.def"
    $dllFile = Join-Path $outPath "$name.dll"
    $libFile = Join-Path $outPath "$name.lib"

    # Step 1: Compile pure-Zan sources to COFF x86-64 object file
    $zancArgs = New-Object System.Collections.Generic.List[string]
    foreach ($s in $sources) { $zancArgs.Add($s) }
    $zancArgs.Add("--auto-stdlib")
    $zancArgs.Add("--emit-obj")
    $zancArgs.Add("-$Opt")
    $zancArgs.Add("-o")
    $zancArgs.Add($objFile)
    Invoke-Checked $zancExe $zancArgs.ToArray() "$name/zanc"

    # Step 2: Emit deterministic COFF module-definition file (.def)
    $defLines = New-Object System.Collections.Generic.List[string]
    $defLines.Add("LIBRARY $name.dll")
    $defLines.Add("EXPORTS")
    foreach ($sym in $exports) {
        $defLines.Add("    $sym")
    }
    [IO.File]::WriteAllLines($defFile, $defLines.ToArray(), [Text.Encoding]::ASCII)

    # Step 3: Link shared library (.dll) + import library (.lib) via clang + lld
    $linkArgs = New-Object System.Collections.Generic.List[string]
    $linkArgs.Add("--target=x86_64-w64-windows-gnu")
    $linkArgs.Add("-shared")
    $linkArgs.Add("-fuse-ld=lld")
    $linkArgs.Add($objFile)
    foreach ($rt in $rtInputs) { $linkArgs.Add($rt) }
    $linkArgs.Add($defFile)
    $linkArgs.Add("-Wl,--gc-sections")
    $linkArgs.Add("-Wl,--strip-all")
    $linkArgs.Add("-Wl,--out-implib,$libFile")
    $linkArgs.Add("-Wl,-Bstatic")
    $linkArgs.Add("-lstdc++")
    $linkArgs.Add("-lgcc")
    $linkArgs.Add("-lgcc_eh")
    $linkArgs.Add("-lwinpthread")
    $linkArgs.Add("-Wl,-Bdynamic")
    foreach ($syslib in $spec.SysLibs) {
        $linkArgs.Add("-l$syslib")
    }
    $linkArgs.Add("-o")
    $linkArgs.Add($dllFile)
    Invoke-Checked $clangExe $linkArgs.ToArray() "$name/link"

    if (-not (Test-Path -LiteralPath $dllFile -PathType Leaf)) {
        throw "MISSING_OUTPUT_DLL: $dllFile"
    }
    if (-not (Test-Path -LiteralPath $libFile -PathType Leaf)) {
        throw "MISSING_OUTPUT_LIB: $libFile"
    }

    # Step 4: Verify COFF export table count matches expected [Export] count
    $verifiedExports = $exports.Count
    if ($readobjExe) {
        $roOut = & $readobjExe --coff-exports $dllFile
        if ($LASTEXITCODE -ne 0) {
            throw "READOBJ_FAILED: $dllFile"
        }
        $actualCount = (@($roOut | Select-String -Pattern '^\s*Name:\s+\S+')).Count
        if ($actualCount -ne $exports.Count) {
            throw "EXPORT_COUNT_MISMATCH [$name]: expected $($exports.Count), got $actualCount"
        }
        $verifiedExports = $actualCount
    }

    $dllBytes = (Get-Item -LiteralPath $dllFile).Length
    $libBytes = (Get-Item -LiteralPath $libFile).Length
    $sw.Stop()
    Write-Output ("PURE_ZAN_DLL_OK {0,-13} files={1,2} exports={2,3} dll={3,7}B lib={4,6}B time={5:N2}s" -f `
        $name, $sources.Count, $verifiedExports, $dllBytes, $libBytes, $sw.Elapsed.TotalSeconds)
}

$totalSw.Stop()
Write-Output ("PURE_ZAN_DRIVERS_DONE count={0} elapsed={1:N2}s" -f $selected.Count, $totalSw.Elapsed.TotalSeconds)
