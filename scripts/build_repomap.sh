#!/usr/bin/env bash
# build_repomap.sh - Cross-platform (macOS / Linux) script to build tools/repomap and generate .zanmap.
#
# Usage:
#   scripts/build_repomap.sh                    # index repo root -> .zanmap/
#   scripts/build_repomap.sh stdlib             # index subdirectory
#   scripts/build_repomap.sh --skip-build .     # run existing repomap without rebuilding
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

TARGET="."
SKIP_BUILD=0
ZANC_EXPLICIT=""
OUT_DIR=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-build|-SkipBuild)
            SKIP_BUILD=1
            shift
            ;;
        --zanc|-ZancPath)
            ZANC_EXPLICIT="${2:-}"
            shift 2
            ;;
        --out|-OutDir)
            OUT_DIR="${2:-}"
            shift 2
            ;;
        --target|-Target)
            TARGET="${2:-.}"
            shift 2
            ;;
        -h|--help)
            echo "Usage: $0 [--skip-build] [--zanc <path>] [--out <dir>] [target-dir]"
            exit 0
            ;;
        *)
            TARGET="$1"
            shift
            ;;
    esac
done

# Auto-detect libLLVM on macOS if ZAN_LLVM_LIB is not already set
if [[ "$(uname -s)" == "Darwin" && -z "${ZAN_LLVM_LIB:-}" ]]; then
    for cand in \
        "/opt/homebrew/opt/llvm/lib/libLLVM.dylib" \
        "/usr/local/opt/llvm/lib/libLLVM.dylib" \
        "$HOME/.homebrew/opt/llvm/lib/libLLVM.dylib"; do
        if [[ -f "$cand" ]]; then
            export ZAN_LLVM_LIB="$cand"
            break
        fi
    done
fi

resolve_zanc() {
    if [[ -n "$ZANC_EXPLICIT" && -x "$ZANC_EXPLICIT" ]]; then
        echo "$ZANC_EXPLICIT"
        return 0
    fi
    if [[ -n "${ZANC:-}" && -x "${ZANC}" ]]; then
        echo "$ZANC"
        return 0
    fi
    for cand in \
        "$ROOT/build/zanc" \
        "$ROOT/toolchain/zanc" \
        "$ROOT/build/zanc.exe" \
        "$ROOT/toolchain/zanc.exe"; do
        if [[ -x "$cand" ]]; then
            echo "$cand"
            return 0
        fi
    done
    if command -v zanc >/dev/null 2>&1; then
        command -v zanc
        return 0
    fi
    return 1
}

TOOL_DIR="$ROOT/tools/repomap"
mkdir -p "$ROOT/build"
EXE="$ROOT/build/repomap"

if [[ "$SKIP_BUILD" -eq 0 ]]; then
    ZANC_BIN="$(resolve_zanc || true)"
    if [[ -z "$ZANC_BIN" ]]; then
        echo "error: zanc not found (checked build/, toolchain/, ZANC, and PATH)" >&2
        exit 2
    fi
    SRCS=()
    while IFS= read -r f; do
        SRCS+=("$f")
    done < <(find "$TOOL_DIR" -type f -name '*.zan' | sort)
    if [[ "${#SRCS[@]}" -eq 0 ]]; then
        echo "error: no .zan files under $TOOL_DIR" >&2
        exit 2
    fi
    "$ZANC_BIN" "${SRCS[@]}" --auto-stdlib -o "$EXE"
    echo "[repomap] built from ${#SRCS[@]} sources -> $EXE"
fi

if [[ ! -x "$EXE" && -x "$ROOT/toolchain/repomap" ]]; then
    EXE="$ROOT/toolchain/repomap"
fi
if [[ ! -x "$EXE" ]]; then
    echo "error: repomap binary not found at $EXE" >&2
    exit 2
fi

cd "$ROOT"
EXTRA_ARGS=()
if [[ -n "$OUT_DIR" ]]; then
    EXTRA_ARGS+=(--out "$OUT_DIR")
fi
if [[ -n "$ZANC_EXPLICIT" ]]; then
    EXTRA_ARGS+=(--zanc "$ZANC_EXPLICIT")
fi
exec "$EXE" "$TARGET" "${EXTRA_ARGS[@]}"
