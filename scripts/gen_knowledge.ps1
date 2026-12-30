# gen_knowledge.ps1 -- generate the Zan SDK offline knowledge base:
#   <OutDir>\symbols.json   RepoMap API index built from the given stdlib
#   <OutDir>\gallery.json   golden-example catalog (merged from templates/examples)
#
# The SDK knowledge directory backs the MCP zan_api_search and zan_example tools.
#
# Usage:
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
$IsWin = ($env:OS -eq 'Windows_NT') -or ($PSVersionTable.Platform -eq 'Win32NT')
$ExeExt = if ($IsWin) { '.exe' } else { '' }
if (-not $Packages)   { $Packages   = Join-Path $root 'packages' }
if (-not $RepomapSrc) { $RepomapSrc = Join-Path $root 'tools/repomap/RepoMap.zan' }
if (-not $GallerySrc) { $GallerySrc = Join-Path $root 'tools/mcp_server/gallery.json' }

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
  $repomapExe = Join-Path $toolDir ('repomap' + $ExeExt)
  $repomapSources = @(Get-ChildItem -Path (Split-Path -Parent $RepomapSrc) -Filter *.zan -Recurse | Select-Object -ExpandProperty FullName)
  & $Zanc $repomapSources --auto-stdlib -o $repomapExe
  if ($LASTEXITCODE -eq 0 -and (Test-Path $repomapExe)) {
    # RepoMap writes <cwd>\.zanmap\symbols.json; scan stdlib and every package's
    # src/ directory with canonical repo-relative prefixes so MCP lookup works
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

# ---- gallery index via unified zan-mcp --gen-knowledge --------------------
$mcpExe = Join-Path $toolDir ('zan-mcp' + $ExeExt)
if (-not (Test-Path $mcpExe)) { $mcpExe = Join-Path (Join-Path $root 'build') ('zan-mcp' + $ExeExt) }
if ((Test-Path $mcpExe) -and (Test-Path $GallerySrc)) {
  try {
    & $mcpExe --gen-knowledge --root $root --out $OutDir --seed $GallerySrc
    if ($LASTEXITCODE -ne 0) {
      throw "zan-mcp --gen-knowledge failed (exit code $LASTEXITCODE)"
    }
  } catch {
    Write-Output "KNOWLEDGE_WARN: gallery generation failed: $_"
  }
  if (-not (Test-Path (Join-Path $OutDir 'gallery.json'))) {
    Write-Output "KNOWLEDGE_WARN: gallery generation failed; assistant example tool will be empty"
  }
} else {
  Write-Output "KNOWLEDGE_WARN: zan-mcp binary or gallery seed missing; gallery tool will be empty"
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

