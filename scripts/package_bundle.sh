#!/usr/bin/env bash
# Assemble a self-contained Zan toolchain bundle for a POSIX target and produce
# out/<name>.tar.gz + .sha256.
#
# Usage: scripts/package_bundle.sh <os> <arch> [build-dir]
#   <os>       : linux | macos
#   <arch>     : x64 | arm64
#   [build-dir]: existing CMake build, relative to the worktree or absolute (default build)
#
# Run from a release Git worktree with the built toolchain.
# This ships the compiler + CLIs + stdlib/templates/examples as an SDK.
set -euo pipefail

os="${1:?usage: package_bundle.sh <os> <arch>}"
arch="${2:?usage: package_bundle.sh <os> <arch>}"
build="${3:-build}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

ver="$(tr -d '[:space:]' < VERSION)"
if [[ ! "$ver" =~ ^[0-9A-Za-z][0-9A-Za-z.+-]*$ ||
      ! "$os" =~ ^(linux|macos)$ || ! "$arch" =~ ^(x64|arm64)$ ]]; then
    echo "package_bundle: invalid version or platform: $ver $os $arch" >&2
    exit 1
fi
name="zan-sdk-${ver}-${os}-${arch}"
umask 022
mkdir -p out
staging="$(mktemp -d out/.bundle.XXXXXXXX)"
trap 'rm -rf "$staging"' EXIT
stage="$staging/$name"
mkdir -p "$stage/toolchain"

# compiler (prefer pure-Zan Stage2 promoted as zanc) + companion CLIs
if [ -x "$build/zanc2_stage2" ]; then
    cp "$build/zanc2_stage2" "$stage/toolchain/zanc"
elif [ -x "$build/zanc2" ]; then
    cp "$build/zanc2" "$stage/toolchain/zanc"
else
    cp "$build/zanc" "$stage/toolchain/zanc"
fi
for exe in zan zan-pm zan-lsp zan-dap zanfmt zandoc zan-check; do
    cp "$build/$exe" "$stage/toolchain/"
done

# --emit-lib needs an indexed archive writer for this SDK's host, regardless
# of the archive's target. Prefer the LLVM installation used by the build.
llvm_bin="${LLVM_TOOLS_BINARY_DIR:-}"
llvm_dir="${LLVM_DIR:-}"
configured_cc=""
if [ -f "$build/CMakeCache.txt" ]; then
    while IFS= read -r entry; do
        case "$entry" in
            LLVM_TOOLS_BINARY_DIR:*=*) llvm_bin="${entry#*=}" ;;
            LLVM_DIR:*=*) llvm_dir="${entry#*=}" ;;
            CMAKE_C_COMPILER:*=*) configured_cc="${entry#*=}" ;;
        esac
    done < "$build/CMakeCache.txt"
fi
llvm_ar_candidates=("$build/llvm-ar")
[ -z "$llvm_bin" ] || llvm_ar_candidates+=("$llvm_bin/llvm-ar")
if [ -n "$llvm_dir" ]; then
    llvm_ar_candidates+=("$llvm_dir/../bin/llvm-ar" "$llvm_dir/../../../bin/llvm-ar")
fi
[ -z "$configured_cc" ] || llvm_ar_candidates+=("${configured_cc%/*}/llvm-ar")
[ -z "${LLVM_ROOT:-}" ] || llvm_ar_candidates+=("$LLVM_ROOT/bin/llvm-ar")
[ -z "${LLVM_PATH:-}" ] || llvm_ar_candidates+=("$LLVM_PATH/bin/llvm-ar")
if command -v llvm-ar >/dev/null 2>&1; then
    llvm_ar_candidates+=("$(command -v llvm-ar)")
fi
llvm_ar=""
for candidate in "${llvm_ar_candidates[@]}"; do
    if [ -x "$candidate" ] && [ -f "$candidate" ]; then
        llvm_ar="$candidate"
        break
    fi
done
if [ -z "$llvm_ar" ]; then
    echo "package_bundle: host llvm-ar missing; install the configured LLVM tools" >&2
    exit 1
fi
cp "$llvm_ar" "$stage/toolchain/llvm-ar"
if [ "${ZAN_SDK_RUNTIME_BUNDLES:-0}" = 1 ]; then
    # The compiler selects wasm and darwin with the multicall driver's -flavor.
    sdk_lld="$(command -v ld.lld)"
    cp -L "$sdk_lld" "$stage/toolchain/ld.lld"
fi

# Bundle LLVM shared library next to pure-Zan toolchain/zanc when available.
llvm_lib_candidates=()
[ -z "${ZAN_LLVM_LIB:-}" ] || llvm_lib_candidates+=("$ZAN_LLVM_LIB")
if [ "$os" = macos ]; then
    llvm_lib_name="libLLVM.dylib"
    [ -z "$llvm_dir" ] || llvm_lib_candidates+=("$llvm_dir/../../libLLVM.dylib" "$llvm_dir/../../../lib/libLLVM.dylib")
    [ -z "$llvm_bin" ] || llvm_lib_candidates+=("$llvm_bin/../lib/libLLVM.dylib")
else
    llvm_lib_name="libLLVM.so"
    [ -z "$llvm_dir" ] || llvm_lib_candidates+=("$llvm_dir/../../libLLVM.so" "$llvm_dir/../../../lib/libLLVM.so" "$llvm_dir/../../libLLVM-20.so" "$llvm_dir/../../../lib/libLLVM-20.so")
    [ -z "$llvm_bin" ] || llvm_lib_candidates+=("$llvm_bin/../lib/libLLVM.so" "$llvm_bin/../lib/libLLVM-20.so")
fi
for candidate in ${llvm_lib_candidates[@]+"${llvm_lib_candidates[@]}"}; do
    if [ -f "$candidate" ]; then
        cp -L "$candidate" "$stage/toolchain/$llvm_lib_name"
        break
    fi
done

# Stage MCP server binary and offline knowledge/ index when built (required if ZAN_SDK_AI_BUNDLE=1).
if [ -x "$build/zan-mcp" ]; then
    mkdir -p "$stage/tools"
    cp "$build/zan-mcp" "$stage/tools/zan-mcp"
elif [ "${ZAN_SDK_AI_BUNDLE:-0}" = 1 ]; then
    echo "package_bundle: $build/zan-mcp missing (run scripts/prepare_sdk_ai.py prepare first)" >&2
    exit 1
fi
for kfile in symbols.json gallery.json packages-catalog.json examples-catalog.json; do
    if [ -s "$build/knowledge/$kfile" ]; then
        mkdir -p "$stage/knowledge"
        cp "$build/knowledge/$kfile" "$stage/knowledge/$kfile"
    elif [ "${ZAN_SDK_AI_BUNDLE:-0}" = 1 ]; then
        echo "package_bundle: $build/knowledge/$kfile missing (run scripts/prepare_sdk_ai.py prepare first)" >&2
        exit 1
    fi
done

if [ "$os" = macos ]; then
    macos_args=(relocate-macos --sdk "$stage" --build "$build" --archiver "$llvm_ar")
    if [ -n "${sdk_lld:-}" ]; then
        macos_args+=(--linker "$sdk_lld")
    fi
    if [ -n "$llvm_dir" ] && [ -d "$llvm_dir/../.." ]; then
        macos_args+=(--native-dir "$llvm_dir/../..")
    fi
    if command -v brew >/dev/null 2>&1 && zstd_prefix="$(brew --prefix zstd)" && [ -d "$zstd_prefix/lib" ]; then
        macos_args+=(--native-dir "$zstd_prefix/lib")
    fi
    python3 -I -B scripts/sdk_stage_manifest.py "${macos_args[@]}"
fi

# Cross sysroots are separate from the verified runtime bundles.
for sys in linux-musl linux-arm64 win-x64 win-arm64 wasm32 linux-riscv64 macos ios ohos-x64 ohos-arm64; do
    if [ -d "$build/$sys" ]; then
        cp -R "$build/$sys" "$stage/toolchain/"
    fi
done

if [ "${ZAN_SDK_RUNTIME_BUNDLES:-0}" = 1 ]; then
    python3 -I -B scripts/sdk_stage_manifest.py runtime-bundles --build "$build" --sdk "$stage"
fi

# Stage platform-neutral sources (including runtime/ & accel/ kernels) from Git inventory.
python3 -I -B scripts/sdk_stage_manifest.py stage-posix-sources --repo "$root" --sdk "$stage"

cat > "$stage/README.txt" <<EOF
Zan toolchain ${ver} (${os}-${arch})
====================================
This bundle ships the Zan compiler, CLIs, official packages, and AI/MCP pack as an SDK:

  toolchain/zan          unified CLI         (toolchain/zan help)
  toolchain/zanc         the compiler        (toolchain/zanc --version)
  toolchain/zan-pm       package manager
  toolchain/zan-lsp      language server
  toolchain/zan-dap      debug adapter
  toolchain/zanfmt       formatter
  toolchain/zandoc       doc generator
  toolchain/zan-check    one-command check report (compile + leak gate, JSON)
  tools/zan-mcp          MCP server for AI clients (tools/zan-mcp --init-agent <project>)
  scripts/zan_installer.py  application installers (Python 3.11+, docs/APP_INSTALLER.md)
  stdlib/ packages/ runtime/ accel/ templates/ examples/ bootstrap/ ai/ knowledge/ llms.txt

Build and run a program with the host C toolchain (cc on PATH):
  /path/to/${name}/toolchain/zanc hello.zan -o hello --auto-stdlib
  ./hello

Set up MCP + AI Agent rules in a project:
  /path/to/${name}/tools/zan-mcp --init-agent <project-path>

Publish a static page with WebAssembly (see examples/web_counter/README.md):
  ./toolchain/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish -o ../counter-site
EOF

if [ -f "$root/scripts/prepare_sdk_ai.py" ]; then
    python3 -I -B "$root/scripts/prepare_sdk_ai.py" llms-txt --sdk "$stage"
elif [ "${ZAN_SDK_AI_BUNDLE:-0}" = 1 ]; then
    echo "package_bundle: scripts/prepare_sdk_ai.py missing" >&2
    exit 1
fi

archive="${name}.tar.gz"
python3 -I -B scripts/sdk_stage_manifest.py write-archive --sdk "$stage" --archive "$staging/$archive"
mv -f "$staging/$archive" "$staging/$archive.sha256" out/
echo "packaged out/$archive"
