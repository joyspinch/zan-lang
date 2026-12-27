#!/usr/bin/env bash
set -euo pipefail

if [[ ${MSYSTEM:-} != MINGW64 ]]; then
  printf 'Run this installer in the MSYS2 MINGW64 shell.\n' >&2
  exit 2
fi

prefix=mingw-w64-x86_64
min_llvm_major=20

# Install the matched current MSYS2 MINGW64 toolchain instead of pinning old
# GCC 15 / LLVM 20.1.8 archive URLs: MSYS2 split gcc-libs into libgcc (16.2+),
# which conflicts with pinned gcc-libs<16.2.0-4 from transitive dependencies.
packages=(
  "$prefix-gcc"
  "$prefix-llvm"
  "$prefix-llvm-libs"
  "$prefix-llvm-tools"
  "$prefix-clang"
  "$prefix-clang-libs"
  "$prefix-lld"
  "$prefix-ninja"
  "$prefix-python"
)
case "${1:-}" in
  '') ;;
  --with-gdb) packages+=("$prefix-gdb") ;;
  *) printf 'Unknown installer option: %s\n' "$1" >&2; exit 2 ;;
esac
pacman --noconfirm -S --needed "${packages[@]}"

# Keep the package and executable checks separate so loader errors are visible.
pacman -Q "$prefix-gcc" "$prefix-llvm"
actual_version=$(llvm-config --version) || {
  status=$?
  printf 'llvm-config could not report its version (exit %s).\n' "$status" >&2
  exit "$status"
}
actual_major="${actual_version%%.*}"
if [[ ! $actual_major =~ ^[0-9]+$ ]] || (( actual_major < min_llvm_major )); then
  printf 'Expected LLVM >= %s, found %s.\n' "$min_llvm_major" "$actual_version" >&2
  exit 1
fi
set -x
clang --version
cmake --version
ctest --version
ninja --version
python3 --version
