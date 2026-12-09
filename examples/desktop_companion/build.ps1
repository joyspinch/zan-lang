param(
    [string]$Out = "_scratch/zan_goose_pet_v3.exe"
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$ex = Join-Path $root "examples/desktop_companion"
$zanc = Join-Path $root "build/zanc.exe"

$argsList = @(
    "$ex/src/DesktopCompanion.zan",
    "$ex/src/CompanionState.zan",
    "$ex/src/CompanionPanelWindow.zan",
    "--auto-stdlib",
    "--embed", "$ex/src/PetOverlay.html=src/PetOverlay.html",
    "--embed", "$ex/src/CompanionPanel.html=src/CompanionPanel.html"
)
Get-ChildItem "$ex/assets" -Filter "*.png" | Sort-Object Name | ForEach-Object {
    $argsList += "--embed"
    $argsList += "$($_.FullName)=assets/$($_.Name)"
}
$argsList += @("--subsystem", "windows", "-o", (Join-Path $root $Out))

& $zanc @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Built: $(Join-Path $root $Out)"
