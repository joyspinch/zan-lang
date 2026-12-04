# gen_knowledge.ps1 -- generate the built-in assistant's offline knowledge base:
#   <OutDir>\symbols.json   RepoMap API index built from the given stdlib
#   <OutDir>\gallery.json   golden-example catalog (merged from templates/examples)
#
# The IDE's assistant (src\ide_zan\AiAgent.zan) reads these next to the IDE
# (<ExeDir>\knowledge, i.e. BaseDir()+"/knowledge") through its api_search /
# example tools, so it answers from a generated index instead of grepping the
# raw stdlib. This is the SAME data the server-side MCP serves, so the built-in
# assistant and external agents share one source of truth.
#
# Usage (called by scripts\build_ide.ps1 and scripts\publish_ide.ps1):
#   scripts\gen_knowledge.ps1 -Zanc <zanc.exe> -Stdlib <stdlib> -OutDir <knowledge>
param(
  [Parameter(Mandatory=$true)][string]$Zanc,
  [Parameter(Mandatory=$true)][string]$Stdlib,
  [Parameter(Mandatory=$true)][string]$OutDir,
  [string]$Packages,
  [string]$RepomapSrc,
  [string]$GallerySrc,
  [string]$WorkDir
)

# A compiler warning on stderr must not abort generation; only exit codes decide.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
if (-not $Packages)   { $Packages   = Join-Path $root 'packages' }
if (-not $RepomapSrc) { $RepomapSrc = Join-Path $root 'tools\repomap\RepoMap.zan' }
if (-not $GallerySrc) { $GallerySrc = Join-Path $root 'tools\mcp_server\gallery.json' }
$genKnowledgeSources = @(
  (Join-Path $root 'tools\genknowledge\GenKnowledge.zan')
  (Join-Path $root 'tools\shared\gallery\GalleryIndex.zan')
  (Join-Path $root 'tools\shared\gallery\GalleryResult.zan')
)

# Everything past a Push-Location must be an absolute path.
$Zanc   = (Resolve-Path $Zanc).Path
$Stdlib = (Resolve-Path $Stdlib).Path
if (Test-Path $Packages) { $Packages = (Resolve-Path $Packages).Path } else { $Packages = '' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path
$toolDir = Split-Path -Parent $Zanc
if (-not $WorkDir) { $WorkDir = Join-Path $toolDir '_knowledge_work' }

# ---- API index (symbols.json) via RepoMap over stdlib + packages/*/src ----
if (Test-Path $RepomapSrc) {
  $repomapExe = Join-Path $toolDir 'repomap.exe'
  $repomapSources = @(Get-ChildItem -Path (Split-Path -Parent $RepomapSrc) -Filter *.zan -Recurse | Select-Object -ExpandProperty FullName)
  & $Zanc $repomapSources --auto-stdlib -o $repomapExe
  if ($LASTEXITCODE -eq 0 -and (Test-Path $repomapExe)) {
    # RepoMap writes <cwd>\.zanmap\symbols.json; scan stdlib and every package's
    # src/ directory with canonical repo-relative prefixes so MCP/IDE lookup works
    # uniformly across core stdlib and all official Zan.* packages.
    if (Test-Path $WorkDir) { Remove-Item $WorkDir -Recurse -Force -ErrorAction SilentlyContinue }
    New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
    $scanSpecs = New-Object System.Collections.Generic.List[string]
    $scanSpecs.Add("stdlib=$($Stdlib -replace '\\', '/')")
    if ($Packages -and (Test-Path $Packages)) {
      $pkgDirs = @(Get-ChildItem -Path $Packages -Directory | Sort-Object Name)
      foreach ($pkgDir in $pkgDirs) {
        $srcDir = Join-Path $pkgDir.FullName 'src'
        if (Test-Path $srcDir) {
          $scanSpecs.Add("packages/$($pkgDir.Name)/src=$($srcDir -replace '\\', '/')")
        }
      }
    }
    Push-Location $WorkDir
    & $repomapExe --no-refs @scanSpecs | Out-Null
    Pop-Location
    $sym = Join-Path $WorkDir '.zanmap\symbols.json'
    if (Test-Path $sym) {
      Copy-Item $sym (Join-Path $OutDir 'symbols.json') -Force
      $n = (Get-Item (Join-Path $OutDir 'symbols.json')).Length
      Write-Output "KNOWLEDGE_INDEX_OK -> $OutDir\symbols.json ($n bytes)"
    } else {
      Write-Output "KNOWLEDGE_WARN: RepoMap produced no symbols.json (assistant api_search falls back to stdlib_grep)"
    }
    Remove-Item $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
  } else {
    Write-Output "KNOWLEDGE_WARN: repomap build failed (assistant api_search falls back to stdlib_grep)"
  }
} else {
  Write-Output "KNOWLEDGE_WARN: $RepomapSrc missing; no API index generated"
}

# ---- gallery index through the cross-platform Zan tool --------------------
if ((Test-Path $genKnowledgeSources) -notcontains $false -and (Test-Path $GallerySrc) -and (Test-Path $Stdlib)) {
  $genKnowledgeExe = Join-Path $toolDir 'genknowledge.exe'
  try {
    & $Zanc @genKnowledgeSources --stdlib-path $Stdlib -o $genKnowledgeExe
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $genKnowledgeExe)) {
      throw "GenKnowledge compile failed (exit code $LASTEXITCODE)"
    }
    $args = @('--root', $root, '--stdlib', $Stdlib, '--out', $OutDir, '--seed', $GallerySrc)
    & $genKnowledgeExe @args
    if ($LASTEXITCODE -ne 0) {
      throw "GenKnowledge execution failed (exit code $LASTEXITCODE)"
    }
  } catch {
    Write-Output "KNOWLEDGE_WARN: GenKnowledge failed: $_"
  }
  if (-not (Test-Path (Join-Path $OutDir 'gallery.json'))) {
    Write-Output "KNOWLEDGE_WARN: gallery generation failed; assistant example tool will be empty"
  }
} else {
  Write-Output "KNOWLEDGE_WARN: GenKnowledge inputs missing; gallery tool will be empty"
}

# ---- package & example catalogs for AI-assisted development ---------------
$genCatalogsScript = Join-Path $root 'scripts\gen_catalogs.ps1'
if (Test-Path $genCatalogsScript) {
  try {
    & $genCatalogsScript -OutDir $OutDir
  } catch {
    Write-Output "KNOWLEDGE_WARN: gen_catalogs failed: $_"
  }
}

