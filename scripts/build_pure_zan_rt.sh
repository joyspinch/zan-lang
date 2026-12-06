#!/usr/bin/env bash
# Unified pure-Zan cross-target runtime builder.
# Compiles the pure-Zan runtime modules (src/runtime/) using Stage2.
#
# Usage:
#   scripts/build_pure_zan_rt.sh <target|all> [out-dir] [stage2-bin]
#
# Examples:
#   scripts/build_pure_zan_rt.sh wasm32 /tmp/rt_wasm ./build/zanc2_stage2.exe
#   scripts/build_pure_zan_rt.sh linux-x64 /tmp/rt_linux
#   scripts/build_pure_zan_rt.sh all /tmp/rt_all
set -euo pipefail

if [ $# -lt 1 ]; then
    echo "usage: $0 <target|all> [out-dir] [stage2-bin]" >&2
    exit 2
fi

TARGET_ARG="$1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_BASE="${2:-$ROOT/build/pure-zan-rt}"

if [ $# -ge 3 ] && [ -n "$3" ]; then
    ZANC="$3"
elif [ -x "$ROOT/build/zanc2_stage2.exe" ]; then
    ZANC="$ROOT/build/zanc2_stage2.exe"
elif [ -x "$ROOT/build/zanc2_stage2" ]; then
    ZANC="$ROOT/build/zanc2_stage2"
else
    echo "Build zanc2_stage2 first, or pass its path as the third argument." >&2
    exit 2
fi

RT="$ROOT/src/runtime"

IO_SRCS=(
    "$RT/io/rt_io_plat.zan"
    "$RT/io/rt_io_addr.zan"
    "$RT/io/rt_io_gate.zan"
    "$RT/io/rt_io_dns.zan"
    "$RT/io/rt_io_reactor.zan"
    "$RT/io/rt_io_reactor_posix.zan"
    "$RT/io/rt_io_sched.zan"
    "$RT/io/rt_io_sched_worker.zan"
)

TIMER_SRCS=(
    "$RT/timer/rt_timer_abi.zan"
    "$RT/timer/rt_timer_plat.zan"
    "$RT/timer/rt_timer_defer.zan"
    "$RT/timer/rt_timer_diag.zan"
    "$RT/timer/rt_timer_core.zan"
    "$RT/timer/rt_timer_co.zan"
    "$RT/timer/rt_timer_misc.zan"
    "$RT/timer/rt_timer_task.zan"
    "$RT/timer/rt_timer_gc.zan"
    "$RT/timer/rt_timer_gc_collect.zan"
    "$RT/timer/rt_timer_leak.zan"
    "$RT/timer/rt_timer_dbl.zan"
)

CRASH_SRCS=(
    "$RT/crash/rt_crash_win_io.zan"
    "$RT/crash/rt_crash_win_guard.zan"
    "$RT/crash/rt_crash_posix.zan"
)

FILE_SRCS=(
    "$RT/file/rt_file_plat.zan"
    "$RT/file/rt_file_api.zan"
)

SYNC_SRCS=(
    "$RT/sync/rt_sync_plat.zan"
    "$RT/sync/rt_sync_time.zan"
    "$RT/sync/rt_sync_shm.zan"
    "$RT/sync/rt_sync_thread.zan"
    "$RT/sync/rt_sync_table.zan"
    "$RT/sync/rt_sync_table_life.zan"
    "$RT/sync/rt_sync_table_ops.zan"
    "$RT/sync/rt_sync_proc.zan"
    "$RT/sync/rt_sync_net_sandbox.zan"
)

MEM_SRCS=(
    "$RT/mem/rt_mem_slab.zan"
    "$RT/mem/rt_mem_alloc.zan"
)

ALL_TARGETS=(
    win-x64 win-arm64
    linux-x64 linux-musl linux-arm64
    macos-x64 macos-arm64 ios-arm64
    android-x64 android-arm64
    ohos-x64 ohos-arm64
    wasm32
)

compile_obj() {
    local tgt="$1"
    local opt="$2"
    local out="$3"
    shift 3
    echo "  [$tgt] $(basename "$out")"
    "$ZANC" -c "$opt" --no-stdlib --no-runtime-checks --target "$tgt" "$@" -o "$out" >/dev/null
}

build_target() {
    local tgt="$1"
    local outdir="$2"
    mkdir -p "$outdir"
    echo "== Building pure-Zan runtime for $tgt -> $outdir =="

    # Common modules across all targets.
    compile_obj "$tgt" -O2 "$outdir/zanrt_decimal.o" "$RT/rt_decimal.zan"
    compile_obj "$tgt" -O2 "$outdir/zan_embed_api.o" "$RT/zan_embed_api.zan"
    compile_obj "$tgt" -O2 "$outdir/zan_inflate.o"   "$RT/zan_inflate.zan"
    compile_obj "$tgt" -O2 "$outdir/zanrt_co.o"      "$RT/rt_co.zan"
    compile_obj "$tgt" -O2 "$outdir/zanrt_hw_asym.o" "$RT/rt_hw_asym.zan"
    compile_obj "$tgt" -O2 "$outdir/zanrt_file.o"    "${FILE_SRCS[@]}"
    compile_obj "$tgt" -Os "$outdir/zanrt_timer.o"   "${TIMER_SRCS[@]}"
    compile_obj "$tgt" -Os "$outdir/zanrt_crash.o"   "${CRASH_SRCS[@]}"

    if [ "$tgt" = "wasm32" ]; then
        compile_obj "$tgt" -O2 "$outdir/zanrt_syncw.o" "$RT/sync/rt_sync_wasm.zan"
    else
        compile_obj "$tgt" -O2 "$outdir/zanrt_sync.o"  "${SYNC_SRCS[@]}"
        compile_obj "$tgt" -O2 "$outdir/zanrt_io.o"    "${IO_SRCS[@]}"
        compile_obj "$tgt" -O2 "$outdir/zanrt_io_mt.o" -DZAN_CO_DRIVER "${IO_SRCS[@]}"
        compile_obj "$tgt" -O2 "$outdir/zanrt_mem.o"   "${MEM_SRCS[@]}"
    fi
}

if [ "$TARGET_ARG" = "all" ]; then
    for t in "${ALL_TARGETS[@]}"; do
        build_target "$t" "$OUT_BASE/$t"
    done
    echo "Done: built pure-Zan runtime for all ${#ALL_TARGETS[@]} targets under $OUT_BASE"
else
    build_target "$TARGET_ARG" "$OUT_BASE"
    echo "Done: built pure-Zan runtime for $TARGET_ARG under $OUT_BASE"
fi
