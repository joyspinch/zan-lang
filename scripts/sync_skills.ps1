# sync_skills.ps1 — 三份 skills 副本的漂移报告与全局同步。
#
# skills 有三份副本（见 AGENTS.md 规则 13）：
#   1. 工作区 .agents\skills\          —— 活源（LF 换行），zan-lang 仓库内 zcode 自动优先
#   2. tools\ai_pack\skills\           —— 发布变体（人工维护的措辞适配：去仓库专属节、
#                                         description 尾加"仓库内同名项目级版本优先"提示）
#   3. ~/.agents/skills/              —— 发布包的字节副本，zcode 在仓库外使用
# SDK 发布包的 ai\skills\ 使用第 2 份发布变体。
#
# 用法：
#   scripts\sync_skills.ps1             # 漂移报告（1 vs 2，忽略 CRLF 差异）
#   scripts\sync_skills.ps1 -SyncGlobal # 把 2 字节复制到 3（发布变体同步到全局）
#   scripts\sync_skills.ps1 -CheckGlobal # 只核对 2 和 3，缺失或内容不同返回非零
#
# 报告只定位漂移，不自动合并：工作区→发布包的移植需要人工措辞适配
# （剥离仓库专属节、适配仓库内路径引用），机器自动覆盖会毁掉变体。

[CmdletBinding(DefaultParameterSetName='Report')]
param(
    [Parameter(ParameterSetName='Sync')][switch]$SyncGlobal,
    [Parameter(ParameterSetName='Check')][switch]$CheckGlobal
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ws   = Join-Path $root '.agents\skills'
$pack = Join-Path $root 'tools\ai_pack\skills'
$globalDir = Join-Path $HOME '.agents/skills'

function Read-TextLf($path) {
    if (-not (Test-Path $path)) { return $null }
    return ((Get-Content $path -Raw -Encoding UTF8) -replace "`r`n", "`n")
}

if ($SyncGlobal -or $CheckGlobal) {
    $files = @(Get-ChildItem -LiteralPath $pack -Recurse -File)
    if (!$files.Count) { throw "empty pack: $pack" }
    $changed = 0
    foreach ($source in $files) {
        $relative = $source.FullName.Substring($pack.Length + 1)
        $dst = Join-Path $globalDir $relative
        $hash = (Get-FileHash -LiteralPath $source.FullName).Hash
        if ((Test-Path -LiteralPath $dst -PathType Leaf) -and
            (Get-FileHash -LiteralPath $dst).Hash -eq $hash) { continue }
        $changed++
        if ($CheckGlobal) {
            Write-Output "GLOBAL_DIFF $relative"
            continue
        }
        if (Test-Path -LiteralPath $dst -PathType Container) {
            throw "expected a file, found a directory: $dst"
        }
        # Only update published files. Keep local references and unrelated skills.
        [System.IO.Directory]::CreateDirectory((Split-Path -Parent $dst)) | Out-Null
        Copy-Item -LiteralPath $source.FullName -Destination $dst -Force
        if ((Get-FileHash -LiteralPath $dst).Hash -ne $hash) { throw "copy failed: $dst" }
        Write-Output "SYNC_GLOBAL $relative"
    }
    if ($CheckGlobal -and $changed) { exit 1 }
    Write-Output "GLOBAL_OK files=$($files.Count) updated=$changed"
    exit 0
}

# ---- 漂移报告：工作区(1) vs 发布包(2)，逐 skill 逐文件 ----
$wsSkills  = Get-ChildItem $ws  -Directory | ForEach-Object Name
$packSkills = Get-ChildItem $pack -Directory | ForEach-Object Name
$drift = 0
foreach ($s in ($wsSkills + $packSkills | Sort-Object -Unique)) {
    $wsDir  = Join-Path $ws $s
    $packDir = Join-Path $pack $s
    if ($s -eq 'zan-sdk-agent' -and (Test-Path $wsDir) -and !(Test-Path $packDir)) {
        Write-Output "WORKSPACE_ONLY $s  (仅仓库使用)"
        continue
    }
    if (-not (Test-Path $packDir)) {
        Write-Output "ONLY_WS   $s  (发布包没有此 skill —— 决定是否要随 SDK 发布)"
        $drift++
        continue
    }
    if (-not (Test-Path $wsDir)) {
        Write-Output "ONLY_PACK $s  (工作区没有此 skill —— 疑似只在发布侧维护，检查是否该回移)"
        $drift++
        continue
    }
    $wsFiles  = @(Get-ChildItem $wsDir -Recurse -File | ForEach-Object { $_.FullName.Substring($wsDir.Length + 1) })
    $packFiles = @(Get-ChildItem $packDir -Recurse -File | ForEach-Object { $_.FullName.Substring($packDir.Length + 1) })
    foreach ($f in (@($wsFiles) + @($packFiles) | Sort-Object -Unique)) {
        $a = Read-TextLf (Join-Path $wsDir $f)
        $b = Read-TextLf (Join-Path $packDir $f)
        if ($null -eq $b) { Write-Output "MISSING   $s/$f  (发布包缺此文件)"; $drift++; continue }
        if ($null -eq $a) { Write-Output "EXTRA     $s/$f  (发布包多出此文件)"; $drift++; continue }
        if ($a -cne $b)   { Write-Output "VARIANT   $s/$f  (预期内的变体差异或未移植的更新 —— 人工比对)" ; $drift++ }
    }
}
if ($drift -eq 0) { Write-Output 'IN_SYNC: 工作区与发布包逐文件一致（忽略 CRLF）' }
else { Write-Output "`n$drift 处差异。按规则 13 核对发布变体后用 -SyncGlobal 同步，再用 -CheckGlobal 校验。" }
