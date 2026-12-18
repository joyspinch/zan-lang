#requires -Version 7.3
param(
    [string]$AudioSource = "$HOME/Downloads/mda-sjfgx40wgs15zxg5.mp4",
    [string]$Reference,
    [string]$Portrait,
    [switch]$BuildOnly,
    [switch]$FramesOnly
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$work = Join-Path $root 'build/zan-catch/goose'
New-Item -ItemType Directory -Force $work | Out-Null
$target = Join-Path $work 'turnaround.png'
if ($Reference) {
    $source = (Resolve-Path -LiteralPath $Reference).Path
    if ($source -ne $target) { Copy-Item -LiteralPath $source -Destination $target }
}
if (!(Test-Path -LiteralPath $target)) { throw 'Pass the supplied 750 x 500 PNG via -Reference.' }
$size = ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x $target
if ($LASTEXITCODE -or $size -ne '750x500') { throw 'Expected a 750 x 500 reference sheet.' }
$recording = (Resolve-Path -LiteralPath $AudioSource).Path
$duration = ffprobe -v error -select_streams a:0 -show_entries stream=duration -of csv=p=0 $recording
if ($LASTEXITCODE -or [Math]::Abs([double]$duration-44.605) -gt 0.05) { throw 'Expected the 44.605 s recording.' }
Push-Location $root
try {
    $dest = 'build/zan-catch/goose'
    ffmpeg -loglevel error -y -i $recording -map 0:a:0 -vn -ac 1 -ar 12000 -f s16le "$dest/pulse.raw"
    if ($LASTEXITCODE -or (Get-Item "$dest/pulse.raw").Length -lt 1070400) { throw 'Incomplete audio envelope' }
    $entry = 'Frames'
    $output = 'frames.exe'
    $options = '--link-lib gdi32'
    if (!$FramesOnly) {
        ffmpeg -loglevel error -y -i $recording -map 0:a:0 -vn -ac 2 -ar 44100 -f s16le "$dest/voice.pcm"
        if ($LASTEXITCODE -or (Get-Item "$dest/voice.pcm").Length -lt 7867440) { throw 'Incomplete soundtrack' }
        $entry = 'Stage'
        $output = 'GooseLive.exe'
        $libs = 'ws2_32','mswsock','psapi','advapi32','dwmapi','gdi32','imm32','user32','rpcrt4','ole32','dwrite','winmm'
        $links = ($libs | ForEach-Object { "--link-lib $_" }) -join ' '
        $options = "--embed rodata:$dest/voice.pcm=voice.pcm --default-icon --subsystem windows $links"
    }
    if ($Portrait) {
        $photo = (Resolve-Path -LiteralPath $Portrait).Path
        $size = ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x $photo
        if ($LASTEXITCODE -or $size -ne '768x1152') { throw 'Portrait anchors require the supplied 768 x 1152 image.' }
        ffmpeg -loglevel error -y -i $photo -vf 'crop=200:200:267:261:exact=1' -frames:v 1 "$dest/rose-region.png"
        if ($LASTEXITCODE) { throw 'Cannot extract portrait region' }
        $options += " --embed $dest/rose-region.png=rose-region.png"
    }
    $files = ($entry,'Catch','Character','GooseModel','Details','Hair','Footwear','Rose','Portrait','Features','Partner','Typography','Rhythm','Sets','Turnaround','Geometry' | ForEach-Object { "video/catch/$_.zan" }) -join ' '
    if (!$FramesOnly) { $files += " video/catch/Materials.zan" }
    pwsh -File scripts/build_gate.ps1 -Name zan-catch -Command "build/zanc.exe $files --auto-stdlib -O3 --embed assets/brand/logo/png/zan-mark-128.png=zan-mark.png --embed $dest/turnaround.png=turnaround.png --embed $dest/pulse.raw=pulse.raw $options -o $dest/$output"
    if ($LASTEXITCODE) { throw 'Zan compilation failed' }
    if (!$BuildOnly -and !$FramesOnly) { Start-Process -FilePath "$work/$output" }
} finally { Pop-Location }
