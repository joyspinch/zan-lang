#!/usr/bin/env bash
# Build/stage independent Cocoa GUI, image, audio and game shared/static drivers.
# Usage: scripts/build_macos_gui.sh [macos-arm64|macos-x64|both] (default both)
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != "Darwin" ]; then
    echo "build_macos_gui.sh must run on macOS (needs Cocoa/WebKit headers)" >&2
    exit 1
fi
want="${1:-both}"

build() {
    local target="$1" arch="$2"
    local work="build/native_drivers/$target"
    local gui="packages/Zan.Gui/src/Gui/drivers/$target"
    local flags=(-O2 -g0 -DNDEBUG -fPIC -arch "$arch" -mmacosx-version-min=11.0 -I src/drivers_c -I src/third_party_c -I src/runtime_c)
    local frameworks=(-framework Cocoa -framework CoreText -framework QuartzCore -framework IOSurface -framework WebKit -framework Metal)
    mkdir -p "$work" "$gui/static"
    xcrun clang "${flags[@]}" -DZAN_GUI_COCOA -DZAN_GUI_STATIC -c src/drivers_c/gui/gui_runtime.c -o "$work/gui.o"
    xcrun clang "${flags[@]}" -DZAN_GUI_COCOA -c src/drivers_c/gui/gui_runtime_mac.m -o "$work/cocoa.o"
    # Same TU set as the CMake zan_gui target: the Metal render backend is a
    # required part of the driver, and the shared library carries its own crash
    # handler (a Zan program's runtime supplies it when the archive is linked).
    xcrun clang "${flags[@]}" -DZAN_GUI_COCOA -c src/drivers_c/gui/gui_metal_backend.m -o "$work/metal.o"
    xcrun clang "${flags[@]}" -c src/runtime_c/rt_crash.c -o "$work/crash.o"

    xcrun clang "${flags[@]}" -dynamiclib -install_name @rpath/libzan_gui.dylib -o "$gui/libzan_gui.dylib" "$work/gui.o" "$work/cocoa.o" "$work/metal.o" "$work/crash.o" -lm "${frameworks[@]}"
    rm -f "$gui/static/libzan_gui.a"
    xcrun ar rcs "$gui/static/libzan_gui.a" "$work/gui.o" "$work/cocoa.o" "$work/metal.o"
    printf 'm\nobjc\n@framework/Cocoa\n@framework/CoreText\n@framework/QuartzCore\n@framework/IOSurface\n@framework/WebKit\n@framework/Metal\n' > "$gui/static/zan_gui.libs"
    codesign --force --sign - "$gui/libzan_gui.dylib"
    printf 'libzan_gui.dylib\n' > "$gui/zan_gui.bundle"
    echo "built $gui/libzan_gui.dylib + static/libzan_gui.a"
}
case "$want" in
    macos-arm64) build macos-arm64 arm64 ;;
    macos-x64) build macos-x64 x86_64 ;;
    both) build macos-arm64 arm64; build macos-x64 x86_64 ;;
    *) echo "usage: $0 [macos-arm64|macos-x64|both]" >&2; exit 2 ;;
esac
