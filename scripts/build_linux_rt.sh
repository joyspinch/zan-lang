#!/bin/sh
# Rebuild the static-musl runtime objects that `zanc --target linux-x64 |
# linux-musl | linux-arm64 | riscv64` links into socket-async and
# AtomicInt/SharedTable programs.
#
# Runs on any host: `zig cc` carries the musl headers and libc, so no Linux
# machine and no cross toolchain are needed -- the same reason
# scripts/build_macos_rt.sh needs no Mac.
#
#   scripts/build_linux_rt.sh [path-to-zig] [linux-musl|linux-arm64|linux-riscv64]
# Also requires Python 3 to read Zig's actual linker argv for sysroot staging.
#
# 契约：工程辅助自动化与脚本执行规范
# The objects are committed (they are our own code; *.o is gitignored, so
# `git add -f` them). -g0 keeps them the size the previously committed ones
# were: DWARF in an object that is only ever statically linked is dead weight.
set -eu

ZIG=${1:-zig}
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
RT="$ROOT/src/runtime_c"
ACCEL="$ROOT/src/accel_c"
EMBED="$ROOT/src/embed_c"

selection=${2:-all}
case "$selection" in
    all|linux-musl|linux-arm64|linux-riscv64) ;;
    *) printf 'Unknown Linux runtime target: %s\n' "$selection" >&2; exit 2 ;;
esac
work="$ROOT/build/linux-runtime-staging"
mkdir -p "$work"
stage=$(mktemp -d "$work/run.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
"$ZIG" env > "$stage/zig-env.json"
printf '%s\n' '#include <stdexcept>' \
    'int main() { try { throw std::runtime_error("runtime"); } catch (const std::exception &) { return 0; } }' \
    > "$stage/exception.cpp"

for pair in linux-musl:x86_64 linux-arm64:aarch64 linux-riscv64:riscv64; do
    sub=${pair%%:*}
    arch=${pair#*:}
    if [ "$selection" != all ] && [ "$selection" != "$sub" ]; then continue; fi
    out="$stage/$sub"
    mkdir -p "$out"
    # A successful target link selects compatible musl, startup, C++ ABI,
    # unwind and compiler-rt inputs. Never select cache files by recency.
    "$ZIG" c++ -target "$arch-linux-musl" -O2 -static -fexceptions -funwind-tables -v \
        "$stage/exception.cpp" -o "$stage/exception-$arch" > "$stage/link-$sub.log" 2>&1 || {
            cat "$stage/link-$sub.log" >&2
            exit 1
        }
    python3 -I "$ROOT/scripts/stage_linux_sysroot.py" --target "$sub" --zig-env "$stage/zig-env.json" \
        "$stage/link-$sub.log" "$out"
    # No crti/crtn in Zig's own link (musl ships none for e.g. riscv64): stage
    # empty stubs, as musl does, so zanc's fixed cross link line still resolves.
    for crt in crti crtn; do
        if [ ! -f "$out/$crt.o" ]; then
            : > "$stage/$crt-empty.c"
            "$ZIG" cc -target "$arch-linux-musl" -O2 -c "$stage/$crt-empty.c" -o "$out/$crt.o"
        fi
    done
    # -fPIC throughout: the same objects are linked both into static
    # executables (where ld.lld relaxes the PIC sequences) and into shared
    # libraries, which reject the absolute and static-TLS relocations a
    # non-PIC object emits.
    "$ZIG" cc -target "$arch-linux-musl" -g0 -DZAN_IO_STACKLESS_ONLY -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_io.c" -o "$out/zanrt_io.o"
    "$ZIG" cc -target "$arch-linux-musl" -g0 -DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_io.c" -o "$out/zanrt_io_mt.o"
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_sync.c" -o "$out/zanrt_sync.o"
    # File metadata / stream IO runtime (zan_file_*), linked by any program
    # that touches System.IO.File.
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_file.c" -o "$out/zanrt_file.o"
    # 128-bit Decimal runtime: anything that reaches System.Numerics (and
    # therefore NativeMemory) references it, so the cross link injects it for
    # those programs -- without it the link dies on a missing object.
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_decimal.c" -o "$out/zanrt_decimal.o"
    # Every emitted program calls zan_timer_* from its inline coroutine driver,
    # so a cross-link needs this object unconditionally (see main.c).
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_timer.c" -o "$out/zanrt_timer.o"

    # Crash reporter: rt_io.o references zan__crash_install (B-ID106,
    # rt_crash.h split), so the cross link needs this object next to
    # zanrt_timer.o.
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
        -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_crash.c" -o "$out/zanrt_crash.o"
    # Independent feature members keep JSON/CPU users from loading crypto.
    set --
    for crypto_src in "$ACCEL"/hw/rt_hw_*.c; do
        crypto_name=${crypto_src##*/}
        crypto_obj="$out/zan_crypto_${crypto_name%.c}.o"
        "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
            -I "$RT" -I "$ACCEL" -O2 -ffunction-sections -fdata-sections -c "$crypto_src" -o "$crypto_obj"
        set -- "$@" "$crypto_obj"
    done
    rm -f "$out/libzancrypto.a"
    "$ZIG" ar rcs "$out/libzancrypto.a" "$@"
    rm -f "$@"
    # Embedded-resource API + compressed-resource decoder: GUI programs pull
    # skins/icons through the auto-embed path, so the cross link injects these
    # two objects (same flags as the ZAN_INFLATE_OBJ recipe in CMakeLists.txt).
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC -I "$RT" -I "$EMBED" -O2 -ffunction-sections -fdata-sections \
        -c "$EMBED/zan_embed_api.c" -o "$out/zan_embed_api.o"
    "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC -O2 -ffunction-sections -fdata-sections \
        -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO \
        -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS \
        -I "$ROOT/src/common_c" \
        -c "$EMBED/zan_inflate.c" -o "$out/zan_inflate.o"
    # The small-object allocator's memory object: only linux-musl ships it (the
    # other arches use the platform allocator). It was missing here while the
    # stale-check table listed it -- the recipe and the check disagreed about
    # what exists, so the object could never be refreshed and the freshness
    # gate stayed red on it forever.
    if [ "$sub" = linux-musl ]; then
        "$ZIG" cc -target "$arch-linux-musl" -g0 -std=c11 -fPIC \
            -I "$RT" -O2 -ffunction-sections -fdata-sections -c "$RT/rt_mem.c" -o "$out/zanrt_mem.o"
    fi
    # Record evidence before installation; no trace/manifest files enter the
    # toolchain. A failure here leaves the existing target untouched.
    evidence="$ROOT/build/test-out/linux-runtime/$sub"
    mkdir -p "$evidence"
    cp "$out/zig-sysroot-inputs.json" "$evidence/"
    cp "$stage/link-$sub.log" "$evidence/zig-sysroot-link.log"
    # Preserve optional existing libraries in a sibling candidate, then swap
    # directories with rollback on failure. The caller holds the shared build
    # gate throughout; no consumer can observe the brief rename interval.
    python3 -I "$ROOT/scripts/stage_linux_sysroot.py" --publish \
        "$out" "$ROOT/toolchain/$sub"
    echo "built toolchain/$sub: runtime objects, musl startup/libc, C++ ABI, unwind and compiler-rt"
done
