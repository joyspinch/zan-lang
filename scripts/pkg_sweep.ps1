# Whole-tree package health sweep: compile every .zan of each package in one
# unit, so files that no entry program references still get diagnosed. The
# stdlib/package on-demand pull is a dead-code shield -- a "born broken" file
# (the Zan.Game multi-arity Action batch) compiles green until the first
# template actually references it. One run of this script closes that gap for
# the whole package surface; rerun after any package split or bulk edit.
#
# Usage:  powershell -NoProfile -File scripts\pkg_sweep.ps1 [-Zanc build\zanc.exe]
# Output: per-package line in _scratch\pkg_sweep_report.txt (green/RED + first
#         errors); "SWEEP_DONE" marks completion.
#
# Return a nonzero status if any compilation fails or produces no executable.
# Preserve compiler diagnostics in the report, including native linker errors.

param([string]$Zanc = "build\zanc.exe")

$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$zancPath = (Resolve-Path $Zanc).Path
$entry = "_scratch\sweep_entry.zan"
$report = "_scratch\pkg_sweep_report.txt"
$output = "_scratch\sweep_pkg.exe"
$failed = 0
$esc = [char]27
New-Item -ItemType Directory -Force -Path "_scratch" | Out-Null
Set-Content -Path $entry -Value "class SweepEntry {`n    static void Main() { }`n}"
Set-Content -Path $report -Value ""

foreach ($pkg in Get-ChildItem -Directory packages) {
    $files = Get-ChildItem -Recurse -Filter *.zan $pkg.FullName | Sort-Object FullName
    if (-not $files) { Add-Content $report "$($pkg.Name): NO_SOURCES"; continue }
    # Hand the package directory to the compiler: it expands *.zan itself, so
    # the command line stays constant-length no matter how many files the
    # package has. Listing the files ourselves overflowed the ~32K Windows
    # command-line limit for the big SDK packages and the process then never
    # started -- silently, because the failure text carries no compiler
    # diagnostic, so the package used to be reported GREEN while it had never
    # been compiled at all. A failed spawn is now RED, not green.
    if (Test-Path -LiteralPath $output) { Remove-Item -LiteralPath $output }
    $rc = $null
    try {
        # Windows PowerShell 5.1 wraps redirected native stderr as error records.
        $ErrorActionPreference = "Continue"
        $log = (& $zancPath $pkg.FullName $entry --auto-stdlib -o $output 2>&1 | Out-String) -replace "$esc\[[0-9;]*m", ""
        $rc = $LASTEXITCODE
    } catch {
        $log = $_.Exception.Message
    } finally {
        $ErrorActionPreference = "Stop"
    }
    if ($rc -eq 0 -and (Test-Path -LiteralPath $output -PathType Leaf) -and (Get-Item $output).Length -gt 0) {
        Add-Content $report "$($pkg.Name): green ($($files.Count) files)"
    } else {
        $failed++
        Add-Content $report "$($pkg.Name): RED (exit=$rc, $($files.Count) files)"
        ($log -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 8) | Add-Content $report
    }
}
Add-Content $report "SWEEP_DONE"
Get-Content $report
if ($failed -gt 0) { exit 1 }
exit 0
