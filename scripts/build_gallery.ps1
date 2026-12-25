param([switch]$Publish, [switch]$Time, [switch]$CheckViewports)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    # 入口在前。包、图标和内置皮肤由 zanc 根据 using 和 zan.pkg 解析。
    $src = 'examples/gui_gallery/src'
    $sources = @("$src/GuiGallery.zan") + @(Get-ChildItem $src -Recurse -File -Filter '*.zan' |
        Where-Object Name -ne 'GuiGallery.zan' | ForEach-Object FullName)
    $output = if ($Publish) { 'dist/GuiGallery.exe' } else { 'build/GuiGalleryDev.exe' }
    $flags = @('--auto-stdlib', '--subsystem', 'windows', '--link-mode', 'static', '--icon', 'assets/zan.ico')
    if ($Publish) { $flags += '--publish' } else { $flags += @('-DGALLERY_TEST', '-O0') }
    if ($CheckViewports) {
        if ($Publish) { throw 'CheckViewports requires a development build' }
        $sources = @('tests/gui/gallery_viewports.zan') + $sources
        $output = 'build/cases/gui_gallery_viewports.exe'
        $flags = @('--auto-stdlib', '--link-mode', 'static', '-DGALLERY_VIEWPORTS', '-O0')
    }
    if ($Time) { $flags += '--time' }
    $outputLock = "gallery-" + [IO.Path]::GetFileNameWithoutExtension($output)
    & "$PSScriptRoot/build_gate.ps1" -Name $outputLock -Script {
        New-Item -ItemType Directory -Force -Path (Split-Path $output) | Out-Null
        & ./build/zanc.exe @sources @flags -o $output
        if ($LASTEXITCODE -ne 0) { throw "Gallery compilation failed ($LASTEXITCODE)" }
        if ($CheckViewports) {
            $log = 'build/test-out/gallery-viewports.log'
            New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
            $test = Start-Process $output -PassThru -NoNewWindow -RedirectStandardOutput $log
            if (!$test.WaitForExit(90000)) { $test.Kill(); throw 'Gallery viewport checks timed out' }
            Get-Content $log
            if ($test.ExitCode -ne 0 -or !(Select-String -Quiet -SimpleMatch 'GALLERY_VIEWPORTS_OK' $log)) {
                throw "Gallery viewport checks failed ($($test.ExitCode))"
            }
        }
        Write-Output "GALLERY_BUILD_OK $output"
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
