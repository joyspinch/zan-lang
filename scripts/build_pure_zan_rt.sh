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

# Keep module lists, defines, optimization levels and archive membership in RuntimeBuilder.
export ZAN_RUNTIME_SRC="$ROOT/src/runtime"
export ZAN_ACCEL_SRC="$ROOT/src/accel"
ALL_TARGETS=(win-x64 win-arm64 linux-x64 linux-arm64 linux-x64-musl linux-arm64-musl
             macos-x64 macos-arm64 ios-arm64 android-x64 android-arm64 ohos-x64 ohos-arm64 wasm32)

build_target() {
    "$ZANC" --target "$1" --precompile-runtime "$2"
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
