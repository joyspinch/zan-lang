#!/bin/sh
# Shared helpers for the git gate hooks in this directory. The hooks are
# enabled via `git config core.hooksPath scripts/hooks` (set automatically at
# CMake configure time -- see the top of the root CMakeLists.txt). Pure POSIX
# sh + git, so they behave identically on Git-for-Windows and Linux.

# ---- helpers ------------------------------------------------------------

# Hooks can fire from odd cwd's; every gate bails out (exit 0, no blocking)
# when invoked outside a work tree.
repo_guard() {
    [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" = "true" ]
}

gate_tmp() {
    # One scratch dir per hook invocation, cleaned by the caller on exit.
    _ZAN_GATE_TMP="$(mktemp -d 2>/dev/null)" || _ZAN_GATE_TMP=""
    if [ -z "$_ZAN_GATE_TMP" ]; then
        # Some minimal environments lack mktemp; fall back deterministically.
        _ZAN_GATE_TMP="${TMPDIR:-/tmp}/zan-gate-$$"
        rm -rf "$_ZAN_GATE_TMP"
        mkdir -p "$_ZAN_GATE_TMP" || return 1
    fi
}

gate_cleanup() {
    [ -n "$_ZAN_GATE_TMP" ] && rm -rf "$_ZAN_GATE_TMP"
}

# Repo-root-relative listing of tracked files changed on the ref being pushed
# (pre-push: $local_sha is the tip being pushed). Empty output if none.
push_changed_paths() {
    _pcp_local="$1"; _pcp_remote="$2"
    if [ -z "$_pcp_local" ] || [ -z "$_pcp_remote" ] ||
       [ "$_pcp_local" = "0000000000000000000000000000000000000000" ] ||
       [ "$_pcp_remote" = "0000000000000000000000000000000000000000" ]; then
        return 0
    fi
    # Commits the remote does not have, oldest first.
    git rev-list --reverse "$_pcp_remote..$_pcp_local" 2>/dev/null
}

# ---- check: conflict markers ---------------------------------------------
# AGENTS.md rules 11/12 / WORKSPACE_CONVENTIONS.md 9.1: committing <<<<<<<
# markers is a forbidden "fix". Bulk one-sided resolves cannot be detected
# directly, but any unresolved UU left behind shows up as leftover markers in
# the content being committed.

# Args: mode -- "staged" (pre-commit: inspect the index) or "push" (pre-push:
# inspect each commit about to leave the machine).
gate_check_conflict_markers() {
    _gcm_mode="$1"
    : > "$_ZAN_GATE_TMP/markers"
    if [ "$_gcm_mode" = "staged" ]; then
        # Only what is actually being committed.
        git grep -IlnE --cached -e '^(<{7}( |$)|\|{7}( |$)|>{7}( |$))' \
            > "$_ZAN_GATE_TMP/markers" 2>/dev/null || true
        _gcm_label="staged content"
    else
        xargs -r -n 50 git grep -IlnE -e '^(<{7}( |$)|\|{7}( |$)|>{7}( |$))' -- \
            < "$_ZAN_GATE_TMP/commits" >> "$_ZAN_GATE_TMP/markers" 2>/dev/null || true
        _gcm_label="commits being pushed"
    fi
    if [ -s "$_ZAN_GATE_TMP/markers" ]; then
        echo "zan-gate: conflict markers found in $_gcm_label:" >&2
        sed 's/^/  /' "$_ZAN_GATE_TMP/markers" >&2
        echo "  (AGENTS.md rules 11/12, WORKSPACE_CONVENTIONS.md 9.1)" >&2
        echo "  UU conflicts are merged BY HAND, not resolved away:" >&2
        echo "    git show :2:<file>   # HEAD side" >&2
        echo "    git show :3:<file>   # in-flight side" >&2
        echo "  Keep committed features unconditionally, fold in genuinely new" >&2
        echo "  work, then 'git add <file>'. One-sided bulk resolves" >&2
        echo "  (checkout --ours/--theirs, reset --hard) are forbidden." >&2
        return 1
    fi
    return 0
}

# ---- check: tracked .zan/.c/.h blobs larger than 8 MiB --------------------
# Accidental binary drops (logs, database files, build products) ride in as
# "source" when they carry a source-looking extension. The repo keeps big
# payloads out of the source tree (AGENTS.md rules 1-3).
GATE_MAX_BLOB_BYTES=8388608

gate_check_blob_size() {
    _gbs_mode="$1"
    : > "$_ZAN_GATE_TMP/bigblobs"
    if [ "$_gbs_mode" = "staged" ]; then
        # 一次批量查完，不要按路径逐个起 git 进程：搬走一个大型模板就是
        # 七八千条暂存路径，逐个 cat-file 在 Windows 上要跑几十分钟，
        # 门禁事实上等于不可用。做法与 pre-push 分支同源：先把暂存路径过一遍
        # 索引拿到 blob 的 sha，再把 "<sha> <路径>" 喂给 --batch-check，
        # %(rest) 给出路径，%(objectsize) 给出大小。
        git diff --cached --raw 2>/dev/null \
            | awk -F'\t' '{ split($1, a, " "); sha = a[4]; if (sha != "" && sha !~ /^0+$/) print sha " " $2 }' \
            | git cat-file --batch-check='%(objecttype) %(objectsize) %(objectname) %(rest)' 2>/dev/null \
            | awk -v max="$GATE_MAX_BLOB_BYTES" '$1 == "blob" && $2 > max { printf "%s %s\n", $2, $4 }' \
            >> "$_ZAN_GATE_TMP/bigblobs"
        _gbs_label="staged"
    else
        _gbs_remote="$2"
        _gbs_local="$3"
        if [ -n "$_gbs_remote" ] && [ -n "$_gbs_local" ] && [ "$_gbs_remote" != "0000000000000000000000000000000000000000" ]; then
            git rev-list --objects "$_gbs_remote..$_gbs_local" 2>/dev/null |
            git cat-file --batch-check='%(objecttype) %(objectsize) %(objectname) %(rest)' 2>/dev/null |
            awk -v max="$GATE_MAX_BLOB_BYTES" '$1 == "blob" && $2 > max { printf "%s %s\n", $2, $4 }' >> "$_ZAN_GATE_TMP/bigblobs"
        else
            while IFS= read -r _gbs_c; do
                [ -n "$_gbs_c" ] || continue
                git diff-tree --no-commit-id --name-only -r -z "$_gbs_c" |
                while IFS= read -r -d '' _gbs_p; do
                    _gbs_sz="$(git cat-file -s "$_gbs_c:$_gbs_p" 2>/dev/null)" || continue
                    [ -n "$_gbs_sz" ] || continue
                    if [ "$_gbs_sz" -gt "$GATE_MAX_BLOB_BYTES" ]; then
                        printf '%s %s\n' "$_gbs_sz" "$_gbs_p"
                    fi
                done
            done < "$_ZAN_GATE_TMP/commits" >> "$_ZAN_GATE_TMP/bigblobs"
        fi
        _gbs_label="pushed"
    fi
    if [ -s "$_ZAN_GATE_TMP/bigblobs" ]; then
        echo "zan-gate: blobs larger than 8 MiB found in $_gbs_label content:" >&2
        sort -rn "$_ZAN_GATE_TMP/bigblobs" | awk '{ printf "  %6.1f MiB  %s\n", $1/1048576, $2 }' >&2
        echo "  (AGENTS.md rules 1-3: build products, logs and dumps belong in" >&2
        echo "  build/ or _scratch/ -- both git-ignored -- not in the source tree.)" >&2
        return 1
    fi
    return 0
}

# ---- check: code standards (scripts/check_code_standards.py) -------------
# WORKSPACE_CONVENTIONS.md §17:
#   1. No hand-written '__' double underscore identifiers in userland .zan sources.
#   2. Strict unidirectional dependencies: stdlib/ must never depend on packages/.
#   3. PascalCase naming for public types and methods in .zan.
#   4. Newly added files must not exceed 3000 lines (functions 400).
#   5. Zan.Gui layering ratchet (scripts/gui_layer_rules.py, baseline only goes down).
gate_check_code_standards() {
    _gcs_mode="$1"
    _gcs_py=""
    if command -v python3 >/dev/null 2>&1; then
        _gcs_py="python3"
    elif command -v python >/dev/null 2>&1; then
        _gcs_py="python"
    fi
    if [ -z "$_gcs_py" ]; then
        return 0
    fi
    _gcs_top="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    _gcs_script="$_gcs_top/scripts/check_code_standards.py"
    if [ ! -f "$_gcs_script" ]; then
        return 0
    fi
    if [ "$_gcs_mode" = "staged" ]; then
        "$_gcs_py" "$_gcs_script" --staged || return 1
    fi
    return 0
}

# ---- check: composite-include (unity) splice order -------------------------
# WORKSPACE_CONVENTIONS.md §10 / scripts/unity_order_check.py: composite
# dispatcher TUs carry order-bearing splices (e.g. rt_io_co_pool.c must be
# spliced before rt_io_co_sched.c so its pthread->Win32 shim is in scope).
# Natural-language comments stating such constraints have rotted twice
# already (irgen_call_async.c A550, reflect_thunks.c); machine-readable
# UNITY-ORDER: markers keep them checked.
gate_check_unity_order() {
    _guo_py=""
    if command -v python3 >/dev/null 2>&1; then
        _guo_py="python3"
    elif command -v python >/dev/null 2>&1; then
        _guo_py="python"
    fi
    if [ -z "$_guo_py" ]; then
        return 0
    fi
    _guo_top="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    _guo_script="$_guo_top/scripts/unity_order_check.py"
    if [ ! -f "$_guo_script" ]; then
        return 0
    fi
    # 只有触及编译器/运行时 .c 的提交才值得全树扫一遍拼接图。
    if ! git diff --cached --name-only -- src/compiler_c src/runtime_c 2>/dev/null |
         grep -q '\.c$'; then
        return 0
    fi
    "$_guo_py" "$_guo_script" --root "$_guo_top" >&2 || return 1
    return 0
}

gate_check_package_deps() {
    _gpd_py=""
    if command -v python3 >/dev/null 2>&1; then
        _gpd_py="python3"
    elif command -v python >/dev/null 2>&1; then
        _gpd_py="python"
    fi
    if [ -z "$_gpd_py" ]; then
        return 0
    fi
    _gpd_top="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    _gpd_script="$_gpd_top/scripts/package_deps_check.py"
    if [ ! -f "$_gpd_script" ]; then
        return 0
    fi
    # 只有触及 packages/ 下 .zan 的提交才重建包依赖图（约 1 秒）。
    if ! git diff --cached --name-only -- packages 2>/dev/null |
         grep -q '\.zan$'; then
        return 0
    fi
    "$_gpd_py" -I -B "$_gpd_script" --root "$_gpd_top" >&2 || return 1
    return 0
}

gate_check_stage0_c_freeze() {
    # 2026-12-01 工程宪法：全部旧 C 目录（src/*_c/）正式冻结，新能力与架构重建均落地
    # 正式纯 Zan 目录（src/compiler/、src/runtime/、src/drivers/、src/lsp/、src/dap/、src/pm/ 等）。
    # 仅阻断 gen0->gen1 自举的致命维护允许 ZAN_ALLOW_STAGE0_C=1 显式放行。
    if [ "${ZAN_ALLOW_STAGE0_C:-0}" = "1" ]; then
        return 0
    fi
    _gsf_hits="$(git diff --cached --name-only -- \
        src/compiler_c src/runtime_c src/lsp_c src/dap_c src/pm_c \
        src/drivers_c src/accel_c src/embed_c src/common_c src/third_party_c 2>/dev/null |
        grep -E '^src/(compiler_c|runtime_c|lsp_c|dap_c|pm_c|drivers_c|accel_c|embed_c|common_c|third_party_c)/' || true)"
    if [ -n "$_gsf_hits" ]; then
        printf '[gate] BLOCKED: 冻结的 C stage0 目录（src/*_c/）已锁。\n' >&2
        printf '[gate] 请在纯 Zan 主干（src/compiler/、src/runtime/、src/drivers/ 等）落地；仅自举致命维护可设 ZAN_ALLOW_STAGE0_C=1 放行。\n' >&2
        printf '%s\n' "$_gsf_hits" | sed 's/^/  - /' >&2
        return 1
    fi
    return 0
}
