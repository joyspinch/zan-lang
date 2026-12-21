#!/usr/bin/env bash
# Build the Lua runtime that System.Scripting.Lua dlopen()s and stage it into
# <repo>/../zan-packages-split/zan-scripting/src/Zan/Scripting/drivers/<target>. Run on the
# matching native host (linux-x64 / linux-arm64 / macos-x64 / macos-arm64).
#
#   scripts/stage_lua.sh linux-x64
#   ANDROID_NDK_HOME=/path/to/ndk scripts/stage_lua.sh android-arm64
#
# Lua distributes source only; building it here keeps the 5.4 ABI identical to
# the Windows DLL produced by stage_lua.ps1.
set -euo pipefail

TARGET="${1:?usage: stage_lua.sh <linux-x64|linux-arm64|macos-x64|macos-arm64|android-x64|android-arm64> [version]}"
VERSION="${2:-5.4.6}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/../zan-packages-split/zan-scripting/src/Zan/Scripting/drivers/$TARGET"
WORK="$ROOT/_scratch/zan-lua-$VERSION"
SRC="$WORK/lua-$VERSION/src"

mkdir -p "$DEST" "$WORK"

if [ ! -f "$WORK/lua-$VERSION.tar.gz" ]; then
    curl -fsSL "https://www.lua.org/ftp/lua-$VERSION.tar.gz" \
        -o "$WORK/lua-$VERSION.tar.gz"
fi
if [ "$VERSION" = 5.4.6 ]; then
    if command -v sha256sum >/dev/null; then hash=(sha256sum); else hash=(shasum -a 256); fi
    echo "7d5ea1b9cb6aa0b59ca3dde1c6adcb57ef83a1ba8e5432c0ecd06bf439b3ad88  $WORK/lua-$VERSION.tar.gz" | "${hash[@]}" -c -
fi
[ -d "$SRC" ] || tar -xzf "$WORK/lua-$VERSION.tar.gz" -C "$WORK"

# lua.c / luac.c are the CLI drivers (each defines main()).
SOURCES=$(cd "$SRC" && ls *.c | grep -v -e '^lua\.c$' -e '^luac\.c$')

case "$TARGET" in
    android-x64|android-arm64)
        NDK="${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to an installed Android NDK}"
        case "$(uname -s)" in
            Darwin) HOST=darwin-x86_64 ;;
            MINGW*|MSYS*) HOST=windows-x86_64 ;;
            Linux) HOST=linux-x86_64 ;;
            *) echo "Unsupported NDK host" >&2; exit 2 ;;
        esac
        ARCH=x86_64
        if [ "$TARGET" = android-arm64 ]; then ARCH=aarch64; fi
        SONAME="liblua5.4.so"
        (cd "$SRC" && "$NDK/toolchains/llvm/prebuilt/$HOST/bin/clang" \
            --target="$ARCH-linux-android28" -O2 -fPIC -DLUA_USE_LINUX -shared \
            -Wl,-soname,"$SONAME" -Wl,-z,max-page-size=16384 -Wl,--no-undefined \
            -Wl,-s -o "$DEST/$SONAME" $SOURCES -lm -ldl)
        ;;
    macos-*)
        SONAME="liblua5.4.dylib"
        (cd "$SRC" && cc -O2 -fPIC -DLUA_USE_MACOSX -dynamiclib \
            -install_name "@rpath/$SONAME" -o "$DEST/$SONAME" $SOURCES)
        ;;
    linux-*)
        SONAME="liblua5.4.so.0"
        (cd "$SRC" && cc -O2 -fPIC -DLUA_USE_LINUX -shared \
            -Wl,-soname,"$SONAME" -o "$DEST/$SONAME" $SOURCES -lm -ldl)
        ln -sf "$SONAME" "$DEST/liblua5.4.so"
        ;;
    *)
        echo "unknown target: $TARGET" >&2
        exit 2
        ;;
esac

# The bundle manifest is what zanc copies next to a published executable.
printf '%s\n' "$SONAME" > "$DEST/lua.bundle"

# Dev convenience: a program looks beside its own exe, which for repo builds is
# build/.
if [[ "$TARGET" != android-* ]]; then
    mkdir -p "$ROOT/build"
    cp "$DEST/$SONAME" "$ROOT/build/"
fi

echo "STAGE_LUA_OK $DEST/$SONAME"
