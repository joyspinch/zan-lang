#!/bin/sh
# Build the optional standalone macOS CEF subprocess helper from pure Zan source.
#
# Zan.Gui.Cef no longer ships any C driver (libzan_cef.dylib) — the CEF C-API
# engine is pure Zan inside Zan.Gui.Cef (CefEngine.zan). On macOS,
# an app bundle can optionally ship a standalone helper executable compiled from
# ../zan-packages-split/zan-gui-cef/helper/CefHelper.zan so Chromium subprocesses do not
# bounce in the Dock.
#
#   scripts/build_macos_cef.sh [path-to-zanc] [output-dir]
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
ZANC=${1:-"$ROOT/build/zanc"}
OUT_DIR=${2:-"$ROOT/build/cef-helper"}
HELPER_SRC="$ROOT/../zan-packages-split/zan-gui-cef/helper/CefHelper.zan"

mkdir -p "$OUT_DIR"

for pair in arm64:aarch64-apple-darwin x64:x86_64-apple-darwin; do
    sub=${pair%%:*}
    target=${pair#*:}
    out="$OUT_DIR/macos-$sub"
    mkdir -p "$out"
    "$ZANC" "$HELPER_SRC" --auto-stdlib --target "$target" -o "$out/zan_cef_helper"
    chmod 755 "$out/zan_cef_helper"
    echo "built $out/zan_cef_helper (pure Zan, target=$target)"
done
