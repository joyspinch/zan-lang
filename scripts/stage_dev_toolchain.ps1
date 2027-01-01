# Stage the Windows toolchain for local use or SDK packaging.
# Plan and validate every required input before touching the destination.
param(
    [string]$Build = '',
    [string]$Dest = '',
    [switch]$IncludeDebugger,
    [switch]$PreflightOnly,
    [string]$InputList = '',
    [switch]$IncludeSelfhost,
    [switch]$SelfhostDefault,
    [string]$SelfhostBuild
)
$ErrorActionPreference = 'Stop'
# pwsh -> Python -> Windows PowerShell can inherit pwsh's incompatible Utility
# module first on PSModulePath. Load the selected host's own hashing commands.
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1') -ErrorAction Stop
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'sdk_stage.ps1')
if (-not $Build) { $Build = Join-Path $root 'build' }
if (-not $Dest) { $Dest = Join-Path $Build 'toolchain' }
$Build = [IO.Path]::GetFullPath($Build)
if (-not (Test-Path -LiteralPath $Build -PathType Container)) { throw "STAGE_FAILED: no build directory: $Build" }
$destFull = Assert-SdkStagePath $Dest $root @((Join-Path $root 'build'), (Join-Path $root 'dist'), (Join-Path $root '_scratch'))
$actions = [Collections.Generic.List[object]]::new()
$missing = [Collections.Generic.List[string]]::new()

function Add-StageInput([string]$Source, [string]$Name, [switch]$Directory, [switch]$Required) {
    $kind = if ($Directory) { 'Container' } else { 'Leaf' }
    if (-not $Source -or -not (Test-Path -LiteralPath $Source -PathType $kind)) {
        if ($Required) { $missing.Add($Name) }
        return
    }
    $full = [IO.Path]::GetFullPath($Source)
    if ($full -eq $destFull -or $full.StartsWith($destFull + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
        ($Directory -and $destFull.StartsWith($full + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase))) {
        throw "STAGE_FAILED: source/destination overlap: $full -> $destFull"
    }
    $actions.Add([pscustomobject]@{ source = $full; name = $Name; directory = [bool]$Directory })
}
if ($SelfhostDefault -and -not $IncludeSelfhost) { throw 'STAGE_FAILED: SelfhostDefault requires IncludeSelfhost' }
# Stage pure-Zan zanc2_stage2.exe (or zanc2.exe) as the default compiler zanc.exe;
# no prebuilt zanc2_rt or host Stage0 runtime objects are shipped in SDKs.
$selfhostCompiler = 'zanc2_stage2.exe'
$seededBuild = [bool]$SelfhostBuild
if ($seededBuild) {
    if (-not $IncludeSelfhost) { throw 'STAGE_FAILED: SelfhostBuild requires IncludeSelfhost' }
    $SelfhostBuild = (Resolve-Path -LiteralPath $SelfhostBuild).Path
} else {
    $SelfhostBuild = $Build
    if (-not (Test-Path -LiteralPath (Join-Path $SelfhostBuild $selfhostCompiler) -PathType Leaf)) {
        if (Test-Path -LiteralPath (Join-Path $SelfhostBuild 'zanc2.exe') -PathType Leaf) {
            $selfhostCompiler = 'zanc2.exe'
        } else {
            $selfhostCompiler = 'zanc.exe'
        }
    }
}
Add-StageInput (Join-Path $SelfhostBuild $selfhostCompiler) 'zanc.exe' -Required
foreach ($exe in @('zan.exe', 'zan-pm.exe', 'zan-lsp.exe', 'zan-dap.exe', 'zanfmt.exe', 'zandoc.exe', 'zan-check.exe', 'ld.lld.exe')) {
    Add-StageInput (Join-Path $Build $exe) $exe -Required
}
if ($IncludeSelfhost -or $selfhostCompiler -ne 'zanc.exe') {
    $llvmDll = Join-Path $SelfhostBuild 'LLVM-C.dll'
    $cache = Join-Path $SelfhostBuild 'CMakeCache.txt'
    if (Test-Path -LiteralPath $cache -PathType Leaf) {
        $arEntry = Select-String -LiteralPath $cache -Pattern '^ZAN_LLVM_AR_EXECUTABLE:[^=]+=(.+)$' | Select-Object -First 1
        if ($arEntry) { $llvmDll = Join-Path (Split-Path -Parent $arEntry.Matches[0].Groups[1].Value) 'LLVM-C.dll' }
    }
    Add-StageInput $llvmDll 'LLVM-C.dll' -Required
}
Add-StageInput (Join-Path $Build 'mingw') 'mingw' -Directory -Required
Add-StageInput (Find-HostLlvmAr $Build) 'llvm-ar.exe' -Required
foreach ($sub in @('linux-musl', 'linux-arm64', 'linux-riscv64', 'win-x64', 'win-arm64', 'wasm32',
                   'macos', 'ios', 'ohos-x64', 'ohos-arm64')) {
    $src = Join-Path $Build $sub
    if (-not (Test-Path -LiteralPath $src -PathType Container)) { $src = Join-Path (Join-Path $root 'toolchain') $sub }
    Add-StageInput $src $sub -Directory -Required:($sub -in @('linux-musl', 'wasm32'))
}
# All self-developed Windows native drivers (gui/image/audio/video/game) are
# now pure-Zan inside packages/; nothing to stage here.
if ($IncludeDebugger) {
    $gdb = Resolve-SdkGdb
    Add-StageInput $gdb 'debugger\bin\gdb.exe' -Required
    $gdbBin = Split-Path -Parent $gdb
    $gdbRoot = Split-Path -Parent $gdbBin
    # MinGW-builds ships bin\gdb.exe as a small launcher that sets PYTHONHOME/PATH
    # to ..\opt and execs sibling bin\gdborig.exe.
    Add-StageInput (Join-Path $gdbBin 'gdborig.exe') 'debugger\bin\gdborig.exe'
    foreach ($dll in (Get-ChildItem -LiteralPath $gdbBin -Filter '*.dll' -File)) {
        Add-StageInput $dll.FullName (Join-Path 'debugger\bin' $dll.Name)
    }
    foreach ($extra in (Get-ChildItem -LiteralPath $gdbBin -File | Where-Object { $_.Name -like 'python*.zip' -or $_.Extension -eq '.pyd' })) {
        Add-StageInput $extra.FullName (Join-Path 'debugger\bin' $extra.Name)
    }
    foreach ($support in @('Lib', 'DLLs')) {
        Add-StageInput (Join-Path $gdbBin $support) (Join-Path 'debugger\bin' $support) -Directory
    }
    $gdbLib = Join-Path $gdbRoot 'lib'
    if (Test-Path -LiteralPath $gdbLib -PathType Container) {
        foreach ($pyDir in (Get-ChildItem -LiteralPath $gdbLib -Filter 'python*' -Directory -ErrorAction SilentlyContinue)) {
            Add-StageInput $pyDir.FullName (Join-Path 'debugger\lib' $pyDir.Name) -Directory
        }
    }
    $gdbOpt = Join-Path $gdbRoot 'opt'
    if (Test-Path -LiteralPath $gdbOpt -PathType Container) {
        Add-StageInput (Join-Path $gdbOpt 'bin') 'debugger\opt\bin' -Directory
        $gdbOptLib = Join-Path $gdbOpt 'lib'
        if (Test-Path -LiteralPath $gdbOptLib -PathType Container) {
            foreach ($pyDir in (Get-ChildItem -LiteralPath $gdbOptLib -Filter 'python*' -Directory -ErrorAction SilentlyContinue)) {
                Add-StageInput $pyDir.FullName (Join-Path 'debugger\opt\lib' $pyDir.Name) -Directory
            }
        }
    }
    Add-StageInput (Join-Path $gdbRoot 'share') 'debugger\share' -Directory
}
Add-StageInput (Join-Path $root 'assets\zan.ico') 'zan.ico' -Required
if ($missing.Count) { throw "STAGE_FAILED: missing required inputs in ${Build}: $($missing -join ', ')" }
# A directory existing is insufficient: the bundled linker/sysroot must be usable.
foreach ($file in @('lib\crt2.o', 'lib\libmingw32.a', 'lib\libkernel32.a')) { Assert-SdkFile (Join-Path (Join-Path $Build 'mingw') $file) }
$linux = $actions | Where-Object { $_.name -eq 'linux-musl' } | Select-Object -First 1
foreach ($file in @('libc.a', 'crt1.o', 'crti.o', 'crtn.o')) {
    Assert-SdkFile (Join-Path $linux.source $file)
}
$wasi = $actions | Where-Object { $_.name -eq 'wasm32' } | Select-Object -First 1
foreach ($file in @('libc.a', 'crt1.o', 'libclang_rt.builtins-wasm32.a', 'zanrt_ehtag.o',
                     'web/Form.zan', 'web/zan-dom.js', 'web/zan-dom.css', 'web/zan-sw.js',
                     'web/zan-icon-192.png', 'web/zan-icon-512.png', 'web/WebCanvas.zan', 'web/zan-canvas.js', 'web/zan-component.js')) {
    $inputFile = Join-Path $wasi.source $file
    Assert-SdkFile $inputFile
    if ($file.StartsWith('web/') -and
        (Get-FileHash -LiteralPath $inputFile).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root "toolchain/wasm32/$file")).Hash) {
        throw "STAGE_FAILED: stale wasm32/$file, rebuild cross_sysroots"
    }
}
# Inventory expands actual directories, not an independently maintained file list.
$inputs = @($actions | ForEach-Object {
    if ($_.directory) { Get-ChildItem -LiteralPath $_.source -Recurse -File | Select-Object -ExpandProperty FullName }
    else { $_.source }
} | Sort-Object -Unique)
foreach ($inputPath in $inputs) {
    if ((Split-Path -Leaf $inputPath) -match '^(zanrt_(?!ehtag\.)\w+\.(o|obj)|zan_(crypto|embed_api|inflate)\.o|libzancrypto\.a)$') {
        throw "STAGE_FAILED: obsolete runtime in sysroot, rebuild cross_sysroots: $inputPath"
    }
}
if ($InputList) {
    $listFull = Assert-SdkStagePath $InputList $root @((Join-Path $root '_scratch'), (Join-Path $root 'build\test-out'))
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $listFull) | Out-Null
    $mappings = @($actions | ForEach-Object {
        $action = $_
        if ($action.directory) {
            Get-ChildItem -LiteralPath $action.source -Recurse -File | ForEach-Object {
                [pscustomobject]@{ source = $_.FullName; destination = (Join-Path $action.name $_.FullName.Substring($action.source.Length + 1)) }
            }
        } else { [pscustomobject]@{ source = $action.source; destination = $action.name } }
    })
    ConvertTo-Json -InputObject $mappings -Depth 5 | Set-Content -LiteralPath $listFull -Encoding UTF8
}
if ($PreflightOnly) {
    if ($IncludeDebugger) {
        $probe = Join-Path (Join-Path $root '_scratch') ('sdk-gdb-probe-' + [Guid]::NewGuid().ToString('N'))
        try {
            New-Item -ItemType Directory -Path $probe -Force | Out-Null
            foreach ($action in ($actions | Where-Object { $_.name -like 'debugger\*' })) {
                $target = Join-Path $probe $action.name.Substring('debugger\'.Length)
                New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
                if ($action.directory) { Copy-Item -LiteralPath $action.source -Destination $target -Recurse -Force }
                else { Copy-Item -LiteralPath $action.source -Destination $target -Force }
            }
            Test-SdkGdb (Join-Path $probe 'bin\gdb.exe')
        } finally { if (Test-Path -LiteralPath $probe) { Remove-Item -LiteralPath $probe -Recurse -Force } }
    }
    Write-Output "STAGE_PREFLIGHT_OK ($($inputs.Count) input files)"
    return
}
New-Item -ItemType Directory -Force -Path $destFull | Out-Null
$copied = 0
foreach ($action in $actions) {
    $dst = Join-Path $destFull $action.name
    if ($action.directory) {
        & robocopy $action.source $dst /MIR /XJ /NJH /NJS /NFL /NDL /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "STAGE_FAILED: robocopy $($action.source) -> $dst ($LASTEXITCODE)" }
    } else {
        # Future mtimes and equal lengths do not imply equal bytes.
        if ((Test-Path -LiteralPath $dst -PathType Leaf) -and
            (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $action.source -Algorithm SHA256).Hash) { continue }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
        Copy-Item -LiteralPath $action.source -Destination $dst -Force
    }
    $copied++
}
if ($IncludeDebugger) { Test-SdkGdb (Join-Path $destFull 'debugger\bin\gdb.exe') }
foreach ($obsolete in @('pkg_stub.exe', 'pack_single.ps1')) { Remove-Item -LiteralPath (Join-Path $destFull $obsolete) -Force -ErrorAction SilentlyContinue }
Write-Output "STAGE_TOOLCHAIN_OK -> $destFull ($copied item(s) updated)"
# Successful robocopy operations may leave a nonzero native status.
exit 0
