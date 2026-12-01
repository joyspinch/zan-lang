#!/bin/sh
# wasm32 (WASI) console runtime objects -- the CI-owned subset of
# build_cross_rt.cmd's wasm32 block (toolchain.yml wasm32-objects job).
#
# Flag source of truth: scripts/check_toolchain_stale.py rebuild_cmd()'s
# wasm32 branch (byte-verified against the committed objects on a zig
# 0.15 machine). Keep all three -- this script, the .cmd block and the
# checker table -- in sync when touching flags.
#
# Deliberately NOT built here (same policy as the native feature drivers,
# which stay report-only in the staleness table):
#   - zanrt_gui.o / zanrt_image.o / zanrt_audio.o / zanrt_game.o: the .cmd
#     builds them; the gui one additionally wants an external freetype
#     header checkout plus the prebuilt libfreetype.a, so the pair stays
#     manual (see build_cross_rt.cmd lines ~125-154).
#   - zanrt_ehtag.o: needs mozbuild clang's wasm EH backend; zig's clang
#     fails the same compile (recipe in build_cross_rt.cmd).
#   - crt1.o / libc.a / libm.a / libzigc.a / libclang_rt.builtins: wasi
#     sysroot subsets, no repo source drives them.
#
# Single-threaded target: no rt_io / rt_sync -- the wasm link rejects
# programs that reference them before any object would be needed (main.c's
# wasm_obj_refs_any gates).
set -e

ZIG="$1"
ZANC="${2:-}"
if [ -z "$ZIG" ]; then
    echo "usage: $0 <path-to-zig> [path-to-zanc]" >&2
    exit 2
fi

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
RT="$ROOT/src/runtime_c"
ACCEL="$ROOT/src/accel_c"
EMBED="$ROOT/src/embed_c"
OUT="$ROOT/toolchain/wasm32"
mkdir -p "$OUT"

STAGE="$OUT/.staging.$$"
trap 'rm -rf "$STAGE"' EXIT INT TERM
rm -rf "$STAGE"
mkdir -p "$STAGE"

build() {
    # build <output-name> <source.c> [extra flags...]
    name="$1"; src="$2"; shift 2
    echo "  $name"
    "$ZIG" cc -target wasm32-wasi -g0 "$@" -c "$RT/$src" -o "$STAGE/$name"
}

# Minimal C/WASI libc ABI adapter (variadic snprintf, returns_twice setjmp, pthread shims).
build zanrt_wasm.o rt_wasm.c -std=c11 -I "$RT" -O2 -ffunction-sections -fdata-sections

if [ -n "$ZANC" ]; then
    echo "  [pure-zan] building wasm32 runtime objects with $ZANC"
    bash "$ROOT/scripts/build_pure_zan_rt.sh" wasm32 "$STAGE" "$ZANC"
    # Independent HW/SIMD crypto C members + pure-Zan asymmetric kernel (X25519/RSA).
    set --
    for crypto_src in "$ACCEL"/hw/rt_hw_*.c; do
        crypto_name=${crypto_src##*/}
        [ "$crypto_name" = "rt_hw_asym.c" ] && continue
        crypto_obj="$STAGE/zan_crypto_${crypto_name%.c}.o"
        "$ZIG" cc -target wasm32-wasi -g0 -std=c11 -I "$RT" -I "$ACCEL" -O2 -ffunction-sections -fdata-sections -c "$crypto_src" -o "$crypto_obj"
        set -- "$@" "$crypto_obj"
    done
    set -- "$@" "$STAGE/zanrt_hw_asym.o"
    rm -f "$STAGE/libzancrypto.a"
    "$ZIG" ar rcs "$STAGE/libzancrypto.a" "$@"
    rm -f "$@" "$STAGE/zanrt_co.o"
else
    # file/timer/wasm: -std=c11 (the .cmd's wasm block; a gnu dialect shifts
    # every byte vs the committed objects).
    build zanrt_file.o    rt_file.c    -std=c11  -I "$RT" -O2 -ffunction-sections -fdata-sections
    build zanrt_decimal.o rt_decimal.c -std=c11  -I "$RT" -O2 -ffunction-sections -fdata-sections
    build zanrt_timer.o   rt_timer.c   -std=c11  -I "$RT" -O2 -ffunction-sections -fdata-sections
    build zanrt_crash.o   rt_crash.c   -std=c11  -I "$RT" -O2 -ffunction-sections -fdata-sections
    # Independent feature members keep JSON/CPU users from loading crypto.
    set --
    for crypto_src in "$ACCEL"/hw/rt_hw_*.c; do
        crypto_name=${crypto_src##*/}
        crypto_obj="$STAGE/zan_crypto_${crypto_name%.c}.o"
        "$ZIG" cc -target wasm32-wasi -g0 -std=c11 -I "$RT" -I "$ACCEL" -O2 -ffunction-sections -fdata-sections -c "$crypto_src" -o "$crypto_obj"
        set -- "$@" "$crypto_obj"
    done
    rm -f "$STAGE/libzancrypto.a"
    "$ZIG" ar rcs "$STAGE/libzancrypto.a" "$@"
    rm -f "$@"
    # Embedded-resource API + compressed-resource decoder (matches native targets).
    "$ZIG" cc -target wasm32-wasi -g0 -std=c11 -O2 -ffunction-sections -fdata-sections \
        -I "$RT" -I "$EMBED" -I "$ROOT/src/common_c" \
        -c "$EMBED/zan_embed_api.c" -o "$STAGE/zan_embed_api.o"
    "$ZIG" cc -target wasm32-wasi -g0 -std=c11 -O2 -ffunction-sections -fdata-sections \
        -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO \
        -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS \
        -I "$ROOT/src/common_c" -c "$EMBED/zan_inflate.c" -o "$STAGE/zan_inflate.o"
    # Single-threaded sync equivalents (threads run bodies synchronously,
    # atomics are plain cells): gnu11 exposes what the wasm shells need.
    build zanrt_syncw.o   rt_sync_wasm.c -std=gnu11 -I "$RT" -O2 -ffunction-sections -fdata-sections
fi

for f in zanrt_wasm.o zanrt_file.o zanrt_decimal.o zanrt_timer.o zanrt_crash.o \
         libzancrypto.a zan_embed_api.o zan_inflate.o zanrt_syncw.o; do
    rm -f "$OUT/$f"
    mv "$STAGE/$f" "$OUT/$f"
done

echo "built $OUT (console bundle)"
