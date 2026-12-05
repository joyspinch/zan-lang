#!/usr/bin/env bash
# Refresh the win-x64 MinGW bundle from a non-Windows host (macOS) so
# `zanc --target win-x64` links. CI (drivers.yml) does not yet refresh
# toolchain/win-x64/mingw/lib; until it does, this is the repair path.
#
#   scripts/refresh_cross_bundles.sh [repo-root]
#
# What it does (background: docs/BUILD_TOOLCHAIN.md "win-x64 交叉链接包"):
#   win-x64: replaces the mixed-generation MinGW bundle (TDM libsupc++ next
#      to an old CRT) with one consistent MSYS2 MINGW64 snapshot: GCC 16.2
#      runtime + winpthreads + mingw-w64 CRT, adds an __imp__set_errno thunk,
#      and builds the missing zanrt_crash.o
# (The GUI is pure Zan now; the old linux-x64 libzan_gui.a refresh step is gone.)
# Afterwards rebuild zanc (ninja -C build zanc) so it re-stages toolchain/.
#
# Needs: zig (https://ziglang.org, 0.17+), llvm-ar, curl, bsdtar with zstd.
set -euo pipefail

SDK=$(cd "${1:-$(dirname "$0")/..}" && pwd)
ZIG=${ZIG:-zig}
LLVM_BIN=${LLVM_BIN:-$(dirname "$(command -v llvm-ar || echo /usr/bin/llvm-ar)")}
AR="$LLVM_BIN/llvm-ar"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

fetch() { # url sha256 out
    curl -fsSL "$1" -o "$3"
    echo "$2  $3" | shasum -a 256 -c - >/dev/null || { echo "checksum mismatch: $1" >&2; exit 1; }
}

echo "== win-x64 MinGW bundle (MSYS2 MINGW64 snapshot)"
M=https://repo.msys2.org/mingw/mingw64
fetch $M/mingw-w64-x86_64-gcc-16.2.0-7-any.pkg.tar.zst \
    a804b652af7176620c99906e9e58d90f8447838a4489b6cedc451ad8492de201 "$WORK/gcc.zst"
fetch $M/mingw-w64-x86_64-winpthreads-14.0.0.r598.ge3d18511f-1-any.pkg.tar.zst \
    d875a6a969f01cc64caeebd337430d00528964123ce29c02873bb5c6c3c914b8 "$WORK/wp.zst"
fetch $M/mingw-w64-x86_64-crt-git-13.0.0.r380.gb83511db8-1-any.pkg.tar.zst \
    f2d7563f8684de1b8b65d22e6667570c1adc6a2fa63b91cdc7a94a2f0797ea35 "$WORK/crt.zst"
for p in gcc wp crt; do mkdir -p "$WORK/$p" && tar xf "$WORK/$p.zst" -C "$WORK/$p"; done
LIB="$SDK/toolchain/win-x64/mingw/lib"
for f in $(ls "$LIB"); do
    [ -f "$WORK/crt/mingw64/lib/$f" ] && cp "$WORK/crt/mingw64/lib/$f" "$LIB/$f"
done
G="$WORK/gcc/mingw64/lib/gcc/x86_64-w64-mingw32/16.2.0"
cp "$G/libgcc.a" "$G/libgcc_eh.a" "$G/crtbegin.o" "$G/crtend.o" "$LIB/"
cp "$WORK/gcc/mingw64/lib/libsupc++.a" "$LIB/"
cp "$WORK/wp/mingw64/lib/libwinpthread.a" "$LIB/"
"$ZIG" cc -target x86_64-windows-gnu -O2 -g0 -c "$SDK/toolchain/win-x64/mingw/zan_set_errno_imp.c" -o "$WORK/zan_set_errno_imp.o"
"$AR" q "$LIB/libwinpthread.a" "$WORK/zan_set_errno_imp.o" && "$AR" s "$LIB/libwinpthread.a"
"$ZIG" cc -target x86_64-windows-gnu -O2 -ffunction-sections -fdata-sections -g0 -std=c11 \
    -I "$SDK/src/runtime_c" -c "$SDK/src/runtime_c/rt_crash.c" -o "$SDK/toolchain/win-x64/zanrt_crash.o"

echo "done. Now rebuild zanc in $SDK (e.g. ninja -C build zanc) to re-stage toolchain/."
