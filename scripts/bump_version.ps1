# Increments the SDK release VERSION before configuring the build.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\bump_version.ps1
#         Add  -Part minor|major  to raise that component instead (the lower
#         components reset to 0, as semantic versioning expects).

param([ValidateSet('patch', 'minor', 'major')][string]$Part = 'patch')

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$file = Join-Path $root 'VERSION'
$stream = $null
$attempted = $false

try {
    $stream = [IO.File]::Open($file, 'Open', 'ReadWrite', 'None')
    $snapshot = [IO.MemoryStream]::new()
    try {
        $stream.CopyTo($snapshot)
        $original = $snapshot.ToArray()
        $current = [Text.Encoding]::UTF8.GetString($original).Trim([char]0xfeff).Trim()
    } finally { $snapshot.Dispose() }
    if ($current -notmatch '^(\d+)\.(\d+)\.(\d+)$') {
        throw "VERSION is '$current', expected MAJOR.MINOR.PATCH"
    }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    $patch = [int]$Matches[3]

    if ($Part -eq 'major') { $major = $major + 1; $minor = 0; $patch = 0 }
    elseif ($Part -eq 'minor') { $minor = $minor + 1; $patch = 0 }
    else { $patch = $patch + 1 }

    $next = "$major.$minor.$patch"
    $bytes = [Text.Encoding]::UTF8.GetBytes("$next`n")
    $attempted = $true
    $stream.Position = 0
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.SetLength($bytes.Length)
    $stream.Flush()
} catch {
    Write-Output "BUMP_FAILED: $($_.Exception.Message)"
    if ($attempted) {
        try {
            $stream.Position = 0
            $stream.Write($original, 0, $original.Length)
            $stream.SetLength($original.Length)
            $stream.Flush()
        } catch {
            Write-Output "BUMP_FAILED: Could not restore '$file': $($_.Exception.Message)"
        }
    }
    exit 1
} finally {
    if ($stream) { $stream.Dispose() }
}

Write-Output "VERSION_BUMPED $current -> $next"
# Set $LASTEXITCODE for callers that invoke this script from PowerShell.
exit 0
