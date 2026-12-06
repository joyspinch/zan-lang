#!/bin/sh
# wasm32 (WASI) console runtime objects for the toolchain.yml wasm32-objects job.
# Stage2 builds the production runtime objects. Zig builds the WASI libc
# adapter, standalone Decimal ABI and native crypto archive members.
#
# Deliberately NOT built here (report-only in the staleness table):
#   - zanrt_ehtag.o: needs mozbuild clang's wasm EH backend; zig's clang
#     fails the same compile (recipe in build_cross_rt.cmd).
#   - crt1.o / libc.a / libm.a / libzigc.a / libclang_rt.builtins: wasi
#     sysroot subsets, no repo source drives them.
#
set -eu

if [ "$#" -ne 2 ]; then
    echo "usage: $0 <path-to-zig> <path-to-zanc2-stage2>" >&2
    exit 2
fi

ZIG="$1"
ZANC="$2"
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
RT="$ROOT/src/runtime_c"
ACCEL="$ROOT/src/accel_c"
OUT="$ROOT/toolchain/wasm32"
mkdir -p "$OUT"

STAGE="$OUT/.staging.$$"
trap 'rm -rf "$STAGE"' EXIT INT TERM
rm -rf "$STAGE"
mkdir -p "$STAGE"

# C/WASI libc ABI adapter (variadic snprintf, setjmp, pthread shims).
"$ZIG" cc -target wasm32-wasi -g0 -std=c11 -I "$RT" -O2 -ffunction-sections -fdata-sections \
    -c "$RT/rt_wasm.c" -o "$STAGE/zanrt_wasm.o"
bash "$ROOT/scripts/build_pure_zan_rt.sh" wasm32 "$STAGE" "$ZANC"

# The Stage0 WASI linker supplies no pure-Zan ARC or exception runtime.
"$ZIG" cc -target wasm32-wasi -g0 -std=c11 -I "$RT" -O2 -ffunction-sections -fdata-sections \
    -c "$RT/rt_decimal.c" -o "$STAGE/zanrt_decimal.o"

# Independent HW/SIMD crypto C members and the pure-Zan asymmetric kernel.
set --
for crypto_src in "$ACCEL"/hw/rt_hw_*.c; do
    crypto_name=${crypto_src##*/}
    [ "$crypto_name" = "rt_hw_asym.c" ] && continue
    crypto_obj="$STAGE/zan_crypto_${crypto_name%.c}.o"
    "$ZIG" cc -target wasm32-wasi -g0 -std=c11 -I "$RT" -I "$ACCEL" -O2 -ffunction-sections -fdata-sections -c "$crypto_src" -o "$crypto_obj"
    set -- "$@" "$crypto_obj"
done
"$ZIG" ar rcs "$STAGE/libzancrypto.a" "$@" "$STAGE/zanrt_hw_asym.o"

for f in zanrt_wasm.o zanrt_file.o zanrt_decimal.o zanrt_timer.o zanrt_crash.o \
         libzancrypto.a zan_embed_api.o zan_inflate.o zanrt_syncw.o; do
    rm -f "$OUT/$f"
    mv "$STAGE/$f" "$OUT/$f"
done

echo "built $OUT (console bundle)"
