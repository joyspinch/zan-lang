# Prepare, plan or stage a release SDK. StageCandidate is for local acceptance.
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Prepare', 'Plan', 'Stage', 'StageCandidate')][string]$Action,
    [string]$Build,
    [string]$OutDir,
    [string]$SelfhostBuild,
    [switch]$IncludeRuntimeBundles
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'sdk_stage.ps1')
if (-not $Build) { $Build = Join-Path $root 'build' }
$scratch = Join-Path $root '_scratch'
$candidate = $Action -eq 'StageCandidate'
if ($IncludeRuntimeBundles -and $Action -ne 'Plan') { throw 'IncludeRuntimeBundles is a Plan option' }
if ($SelfhostBuild -and -not $candidate) { throw 'SelfhostBuild requires StageCandidate' }
if ($candidate -and (-not $OutDir -or -not $SelfhostBuild)) {
    throw 'StageCandidate requires SelfhostBuild and a new OutDir under _scratch'
}
if (-not $OutDir) { $OutDir = Join-Path $root 'dist/win-x64' }
$allowedOutputs = if ($candidate) { @($scratch) } else { @((Join-Path $root 'dist'), $scratch) }
$dist = Assert-SdkStagePath $OutDir $root $allowedOutputs
$buildDir = (Resolve-Path -LiteralPath $Build).Path
if ($buildDir -eq $dist -or $buildDir.StartsWith($dist + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'SDK output must not contain the build directory'
}
if ($candidate -and (Test-Path -LiteralPath $dist)) { throw 'StageCandidate OutDir must be new' }

$work = Join-Path $buildDir 'test-out'
$knowledge = Join-Path $buildDir 'knowledge'
$knowledgeFiles = @('symbols.json', 'gallery.json', 'packages-catalog.json', 'examples-catalog.json')
$mcp = Join-Path $buildDir 'zan-mcp.exe'
if ($Action -eq 'Prepare') {
    $compiler = Join-Path $buildDir 'zanc2_stage2.exe'
    if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
        $compiler = Join-Path $buildDir 'zanc.exe'
    }
    Assert-SdkFile $compiler
    foreach ($name in $knowledgeFiles) {
        $out = Join-Path $knowledge $name
        if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }
    }
    & (Join-Path $PSScriptRoot 'gen_knowledge.ps1') -Zanc $compiler `
        -Stdlib (Join-Path $root 'stdlib') -OutDir $knowledge
    foreach ($name in $knowledgeFiles) { Assert-SdkFile (Join-Path $knowledge $name) }

    $sources = @(Get-ChildItem -LiteralPath (Join-Path $root 'tools/mcp_server') -Filter '*.zan' -File |
        Sort-Object Name | Select-Object -ExpandProperty FullName)
    $sources += @('gallery/GalleryIndex.zan', 'gallery/GalleryResult.zan',
                 'semantic_index/SemanticIndex.zan', 'semantic_index/IndexedField.zan') | ForEach-Object {
        Join-Path $root "tools/shared/$_"
    }
    $arguments = $sources + @('--auto-stdlib', '--stdlib-path', (Join-Path $root 'stdlib'), '--publish', '-o', $mcp)
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    $log = Join-Path $work 'prepare-zan-mcp.log'
    if (Test-Path -LiteralPath $mcp) { Remove-Item -LiteralPath $mcp -Force }
    $process = Start-Process -FilePath $compiler -WorkingDirectory $root -Wait -PassThru -NoNewWindow `
        -ArgumentList @($arguments | ForEach-Object { '"' + $_ + '"' }) `
        -RedirectStandardOutput $log -RedirectStandardError "$log.err"
    if ($process.ExitCode -ne 0) { throw "SDK MCP build failed ($($process.ExitCode)). See $log.err" }
    Assert-SdkFile $mcp
    return
}

$manifest = Join-Path $PSScriptRoot 'sdk_stage_manifest.py'
$toolchain = Join-Path $dist 'toolchain'
$plan = Join-Path $work 'sdk-stage-plan.json'
$stageToolchain = Join-Path $PSScriptRoot 'stage_dev_toolchain.ps1'
$toolchainArgs = @{ Build = $buildDir; Dest = $toolchain; IncludeDebugger = $true; IncludeSelfhost = $true }
if ($SelfhostBuild) { $toolchainArgs.SelfhostBuild = $SelfhostBuild }

function New-SdkPlan([string]$PlanPath, [string]$ToolInputs) {
    & $stageToolchain @toolchainArgs -PreflightOnly -InputList $ToolInputs
    $copies = [Collections.Generic.List[object]]::new()
    function Add-SdkCopy([string]$Source, [string]$Destination, [switch]$Tree, [switch]$SourceOnly) {
        $kind = if ($Tree) { 'Container' } else { 'Leaf' }
        if (-not (Test-Path -LiteralPath $Source -PathType $kind)) { throw "Required SDK input missing: $Source" }
        $copies.Add(@{ source = $Source; destination = $Destination; tree = [bool]$Tree; source_only = [bool]$SourceOnly })
    }
    foreach ($tree in @('stdlib', 'packages')) { Add-SdkCopy (Join-Path $root $tree) $tree -Tree }
    Add-SdkCopy (Join-Path $root 'src/runtime') 'runtime' -Tree -SourceOnly
    Add-SdkCopy (Join-Path $root 'src/accel') 'accel' -Tree -SourceOnly
    foreach ($tree in @('examples', 'templates', 'tools')) { Add-SdkCopy (Join-Path $root $tree) $tree -Tree -SourceOnly }
    Add-SdkCopy (Join-Path $root 'VERSION') 'VERSION'
    foreach ($name in @('zan_installer.py', 'zan_windows_installer.py', 'zan_unix_installer.py', 'zan_mobile_installer.py')) {
        Add-SdkCopy (Join-Path $root "scripts/$name") "scripts/$name"
    }
    Add-SdkCopy (Join-Path $root 'docs/APP_INSTALLER.md') 'docs/APP_INSTALLER.md'
    $compilerList = Join-Path $PSScriptRoot 'compiler_sources.txt'
    Add-SdkCopy $compilerList 'bootstrap/compiler_sources.txt'
    foreach ($line in Get-Content -LiteralPath $compilerList) {
        $entry = $line.Trim()
        if ($entry -and -not $entry.StartsWith('#')) {
            Add-SdkCopy (Join-Path $root "src/$entry.zan") "bootstrap/$entry.zan"
        }
    }
    $core = Join-Path $root 'src/runtime/Core'
    Add-SdkCopy $core 'bootstrap/runtime/Core' -Tree -SourceOnly
    Add-SdkCopy $mcp 'tools/zan-mcp.exe'
    foreach ($name in $knowledgeFiles) { Add-SdkCopy (Join-Path $knowledge $name) "knowledge/$name" }
    Add-SdkCopy (Join-Path $root 'tools/mcp_server/gallery.json') 'knowledge/gallery.seed.json'
    Add-SdkCopy (Join-Path $root 'assets/zan.ico') 'assets/zan.ico'
    $aiPack = Join-Path $root 'tools/ai_pack'
    foreach ($name in @('AGENTS.md', 'mcp.json', 'cursor.mcp.json', 'vscode.mcp.json', 'README.md')) {
        Add-SdkCopy (Join-Path $aiPack $name) "ai/$name"
    }
    Add-SdkCopy (Join-Path $aiPack 'skills') 'ai/skills' -Tree -SourceOnly
    Add-SdkCopy (Join-Path $aiPack 'docs/AI_README.md') 'AI_README.md'
    foreach ($name in @('AI_ONBOARDING.md', 'ai-assist.md', 'MCP_HOSTING.md', 'AI_DEV_INFRASTRUCTURE.md')) {
        Add-SdkCopy (Join-Path $aiPack "docs/$name") "docs/$name"
    }
    $toolPlan = @(Get-Content -LiteralPath $toolInputs -Raw | ConvertFrom-Json)
    ConvertTo-Json -InputObject @{ repo = $root; toolchain = $toolPlan; copies = $copies.ToArray() } -Depth 8 |
        Set-Content -LiteralPath $PlanPath -Encoding UTF8
    if ($IncludeRuntimeBundles) {
        & python -I -B $manifest runtime-bundles --build $buildDir --plan $PlanPath
        if ($LASTEXITCODE -ne 0) { throw 'SDK runtime bundle validation failed' }
    }
    & python -I -B $manifest gallery-plan --plan $PlanPath
    if ($LASTEXITCODE -ne 0) { throw 'SDK gallery payload validation failed' }
}

if ($Action -eq 'Plan') {
    New-SdkPlan $plan (Join-Path $work 'sdk-toolchain-inputs.json')
    return
}

$candidateWork = $null
try {
    if ($candidate) {
        $candidateWork = Join-Path $scratch ('sdk-candidate-plan-' + [Guid]::NewGuid().ToString('N'))
        $plan = Join-Path $candidateWork 'plan.json'
        New-SdkPlan $plan (Join-Path $candidateWork 'toolchain.json')
    } else {
        $identityArgs = @('--repo', $root, '--build', $buildDir, '--plan', $plan, '--ticket', (Join-Path $work 'sdk-stage-preflight.json'))
        & python -I -B $manifest preflight @identityArgs
        if ($LASTEXITCODE -ne 0) { throw 'SDK preflight failed' }
        if (Test-Path -LiteralPath $dist) { Remove-Item -LiteralPath $dist -Recurse -Force }
    }
    & python -I -B $manifest copy-sources --plan $plan --sdk $dist
    if ($LASTEXITCODE -ne 0) { throw 'SDK source copy failed' }
} finally {
    if ($candidateWork -and (Test-Path -LiteralPath $candidateWork)) {
        Remove-Item -LiteralPath $candidateWork -Recurse -Force
    }
}
& $stageToolchain @toolchainArgs

@'
Zan SDK for Windows x64
=======================

  toolchain\zan.exe           Unified CLI (build/run/test/bench/publish/pkg/check/fmt/doc/upgrade)
  toolchain\zanc.exe          Zan compiler with its linker and runtime files
  toolchain\zan-lsp.exe       Language server for editors
  toolchain\zan-dap.exe       Debug adapter with bundled GDB
  toolchain\zanfmt.exe        Formatter
  stdlib, packages            Standard library and official packages
  templates, examples         Project templates and sample code
  bootstrap                  Self-hosted compiler sources
  tools\zan-mcp.exe           MCP server for external AI clients
  scripts\zan_installer.py    Application installers (Python 3.11+, docs\APP_INSTALLER.md)

Build a program with toolchain\zanc.exe hello.zan --auto-stdlib -o hello.exe.
Set up MCP in a project with tools\zan-mcp.exe --init-agent <project-path>.

Publish a static page with WebAssembly (see examples\web_counter\README.md):
  .\toolchain\zanc.exe examples\web_counter\Counter.zan --auto-stdlib --target web --publish -o ..\counter-site
'@ | Set-Content -LiteralPath (Join-Path $dist 'README.txt') -Encoding UTF8
& (Join-Path $PSScriptRoot 'gen_ai_index.ps1') -Dist $dist
Assert-SdkFile (Join-Path $dist 'llms.txt')
if ($candidate) {
    & python -I -B (Join-Path $PSScriptRoot 'sdk_windows_archive.py') inventory-candidate --sdk $dist
    if ($LASTEXITCODE -ne 0) { throw 'SDK candidate inventory failed' }
    return
}
& python -I -B $manifest seal @identityArgs --sdk $dist
if ($LASTEXITCODE -ne 0) { throw 'SDK manifest seal failed' }
& python -I -B $manifest verify --sdk $dist
if ($LASTEXITCODE -ne 0) { throw 'SDK inventory verification failed' }
