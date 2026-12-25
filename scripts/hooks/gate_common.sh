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
    # 包清单单独修改也会改变依赖关系和命名空间的索引范围。
    if ! git diff --cached --name-only -- packages tools/sdk_packages 2>/dev/null |
         grep -Eq '\.zan$|^packages/[^/]+/zan\.pkg$|^tools/sdk_packages/(zan\.(pkg|lock)|policy\.json)$'; then
        return 0
    fi
    "$_gpd_py" -I -B "$_gpd_script" --root "$_gpd_top" >&2 || return 1
    return 0
}

gate_check_retired_c_trees() {
    # 2026-12-10：冻结的 C 归档（src/*_c/、Stage0 C 编译器、C 运行时/驱动）已整体删除，
    # 编译器只由纯 Zan 种子自举（ZAN_BOOTSTRAP_SEED / GitHub release bootstrap-seed）。
    # 删除放行；任何新增或改动 src/*_c/ 下文件都拦截——新能力一律落在纯 Zan 主干。
    _grc_hits="$(git diff --cached --name-only --diff-filter=ACMR 2>/dev/null |
        grep -E '^src/[A-Za-z0-9_]+_c/' || true)"
    if [ -n "$_grc_hits" ]; then
        printf '[gate] BLOCKED: src/*_c/ 冻结 C 归档已退役删除，不允许重新加回。\n' >&2
        printf '[gate] 请在纯 Zan 主干（src/compiler/、src/runtime/、src/drivers/ 等）落地。\n' >&2
        printf '%s\n' "$_grc_hits" | sed 's/^/  - /' >&2
        return 1
    fi
    return 0
}

gate_check_standards_sync() {
    # 2026-12-25：规范唯一真源（docs/standards/ + .agents/skills/）防漂移门禁。
    if ! git diff --cached --name-only 2>/dev/null |
         grep -Eq '^(docs/standards/|\.agents/skills/|tools/ai_pack/skills/)'; then
        return 0
    fi
    _gss_py=""
    if command -v python3 >/dev/null 2>&1; then
        _gss_py="python3"
    elif command -v python >/dev/null 2>&1; then
        _gss_py="python"
    fi
    [ -z "$_gss_py" ] && return 0
    _gss_top="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    _gss_script="$_gss_top/scripts/sync_standards.py"
    [ ! -f "$_gss_script" ] && return 0
    "$_gss_py" -I -B "$_gss_script" --check >&2 || return 1
    return 0
}

gate_check_src_density() {
    # 2026-12-25：CONSTITUTION.md §1.2 目录密度门禁（src/ 下任一目录逻辑类型数 <= 15）。
    if ! git diff --cached --name-only --diff-filter=ACMR 2>/dev/null |
         grep -Eq '^src/.*\.zan$'; then
        return 0
    fi
    _gsd_py=""
    if command -v python3 >/dev/null 2>&1; then
        _gsd_py="python3"
    elif command -v python >/dev/null 2>&1; then
        _gsd_py="python"
    fi
    [ -z "$_gsd_py" ] && return 0
    _gsd_top="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    "$_gsd_py" -I -B - "$_gsd_top" <<'PYEOF'
import os, sys
root = os.path.join(sys.argv[1], "src")
bad = []
for dp, _, fns in os.walk(root):
    zans = [f for f in fns if f.endswith(".zan")]
    if not zans:
        continue
    logical = {f.split(".")[0] for f in zans}
    if len(logical) > 15:
        bad.append((os.path.relpath(dp, sys.argv[1]), len(logical)))
if bad:
    sys.stderr.write("[gate] BLOCKED: src/ directory exceeds CONSTITUTION.md <=15 logical-type cap:\n")
    for d, c in sorted(bad):
        sys.stderr.write(f"  - {d} ({c} logical types)\n")
    sys.exit(1)
PYEOF
}
