# 共享 CMake 构建入口。独立输出的应用和探针直接调用 zanc，无需持锁。
#
# 用法：
#   pwsh -File scripts/build.ps1                      # 构建全部
#   pwsh -File scripts/build.ps1 -Target zanc         # 只构建某个目标
#   pwsh -File scripts/build.ps1 -Configure            # 先重新配置再构建
#   pwsh -File scripts/build.ps1 -SkipGate             # 逃生口（极少用）
#
# 逃生口的正当用途：闸被别的会话占着且那个会话已死（Mutex 会被内核自动
# 释放，所以这基本不会发生）。用了必须在提交信息里写明原因。

param(
    [string]$Target = '',
    [switch]$Configure,
    [switch]$Sdk,
    [switch]$SkipGate,
    [string]$Build = (Join-Path $PSScriptRoot '../build'),
    [switch]$ReleaseIdentity,
    [string[]]$NativeInput = @(),
    [string[]]$Artifact = @()
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$buildDir = [IO.Path]::GetFullPath($Build)
$gate = Join-Path $PSScriptRoot 'build_gate.ps1'
$identityHelper = Join-Path $PSScriptRoot 'release_build_identity.ps1'
if ($ReleaseIdentity -and $SkipGate) { throw 'Release identity requires the shared build lock' }
if (($NativeInput.Count -gt 0 -or $Artifact.Count -gt 0) -and -not $ReleaseIdentity) {
    throw 'NativeInput and Artifact require -ReleaseIdentity'
}

if (-not (Test-Path (Join-Path $buildDir 'CMakeCache.txt'))) {
    Write-Host "[build] 未配置，先 cmake -B build" -ForegroundColor Yellow
    $Configure = $true
}

$sdkMode = if ($Sdk) { 'ON' } else { 'OFF' }
if (-not $Configure -and -not (Select-String -LiteralPath (Join-Path $buildDir 'CMakeCache.txt') -Pattern "^ZAN_BUILD_SDK:BOOL=$sdkMode$" -Quiet)) {
    $Configure = $true
}
$doConfigure = {
    & cmake -B $buildDir -G Ninja -DCMAKE_BUILD_TYPE=RelWithDebInfo "-DZAN_BUILD_SDK=$sdkMode"
    if ($global:LASTEXITCODE -ne 0) { throw "cmake configure 失败 exit=$global:LASTEXITCODE" }
}

$doBuild = {
    # 编译器先链接到候选文件，由 CMake 在同目录切换。任何失败都要保留
    # 当前可用的编译器，不能根据日志中出现的文件名移走正在使用的程序。
    & cmake --build $buildDir $(if ($Target -ne '') { @('--target', $Target) })
    if ($global:LASTEXITCODE -ne 0) { throw "cmake --build 失败 exit=$global:LASTEXITCODE" }
}

if ($SkipGate) {
    Write-Host "[build] 跳过串行闸（逃生口）" -ForegroundColor Yellow
    if ($Configure) { & $doConfigure }
    & $doBuild
    exit $global:LASTEXITCODE
}

# 只有共享构建树写入与共享测试使用同一把 build 锁。
# 退出码经临时文件回传：`& $gate` 在子作用域里跑，$script: 变量穿不过去
# （各自的 script scope），用临时文件保留本次操作的结果。
$schedPath = Join-Path $PSScriptRoot 'sched.ps1'
$codeFile = Join-Path $env:TEMP "zan_build_code_$PID.txt"
Remove-Item -LiteralPath $codeFile -Force -ErrorAction SilentlyContinue
& $gate -Name 'build' -Script {
    # 顺手回收上一轮留下的副本：过期任务租约、没人引用的仓库外 worktree。
    # 放在闸里跑，跟编译/测试互斥，不会跟别人的构建抢同一个目录。
    if (Test-Path $schedPath) { & $schedPath reap -Apply | Out-Null }
    if ($Configure) { & $doConfigure }
    if ($ReleaseIdentity) { & $identityHelper -Action Capture -Build $buildDir -NativeInput $NativeInput }
    & $doBuild
    if ($ReleaseIdentity) { & $identityHelper -Action Seal -Build $buildDir -Artifact $Artifact }
    Set-Content -Path $codeFile -Value $global:LASTEXITCODE -Encoding ASCII
}.GetNewClosure()
$gateExit = $LASTEXITCODE

$code = 1
if (Test-Path $codeFile) {
    $raw = (Get-Content $codeFile -Raw).Trim()
    if ($raw -match '^\d+$') { $code = [int]$raw }
    Remove-Item -LiteralPath $codeFile -Force -ErrorAction SilentlyContinue
}
if ($gateExit -ne 0) { $code = $gateExit }
if ($code -eq 0) { Write-Host "[build] OK" -ForegroundColor Green }
else { Write-Host "[build] FAILED exit=$code" -ForegroundColor Red }
exit $code
