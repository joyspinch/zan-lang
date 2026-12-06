#!/usr/bin/env bash
set -euo pipefail

if [[ ${MSYSTEM:-} != MINGW64 ]]; then
  printf 'Run this installer in the MSYS2 MINGW64 shell.\n' >&2
  exit 2
fi

base=https://repo.msys2.org/mingw/mingw64
prefix=mingw-w64-x86_64
llvm_version=20.1.8
gcc_package_version=15.1.0-8
# LLVM 20 imports emulated TLS symbols removed by the current MinGW libstdc++.
# CMake and GDB also need builds that use the same TLS ABI as the pinned GCC.
# GDB 17.1-3 imports the Python 3.14 DLL. libLLVM 20 imports the DllMain
# export removed from later libxml2 builds with the same DLL name.
packages=("$base/$prefix-gcc-$gcc_package_version-any.pkg.tar.zst"
          "$base/$prefix-gcc-libs-$gcc_package_version-any.pkg.tar.zst"
          "$base/$prefix-libxml2-2.14.6-2-any.pkg.tar.zst"
          "$base/$prefix-cmake-4.1.0-1-any.pkg.tar.zst"
          "$base/$prefix-ninja-1.13.2-1-any.pkg.tar.zst"
          "$base/$prefix-python-3.14.10-4-any.pkg.tar.zst")
for component in llvm llvm-libs llvm-tools clang clang-libs lld; do
  packages+=("$base/$prefix-$component-$llvm_version-2-any.pkg.tar.zst")
done
case "${1:-}" in
  '') ;;
  --with-gdb) packages+=("$base/$prefix-gdb-17.1-3-any.pkg.tar.zst") ;;
  *) printf 'Unknown installer option: %s\n' "$1" >&2; exit 2 ;;
esac
pacman --noconfirm -U "${packages[@]}"

# Keep the package and executable checks separate so loader errors are visible.
pacman -Q "$prefix-gcc" "$prefix-gcc-libs" "$prefix-llvm"
actual_version=$(llvm-config --version) || {
  status=$?
  printf 'llvm-config could not report its version (exit %s).\n' "$status" >&2
  exit "$status"
}
if [[ $actual_version != "$llvm_version" ]]; then
  printf 'Expected LLVM %s, found %s.\n' "$llvm_version" "$actual_version" >&2
  exit 1
fi
clang --version
cmake --version
ninja --version
python3 --version
