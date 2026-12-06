#!/bin/sh
# Rebuild the NativeActivity glue and fallback entry archive for both APK ABIs.
# Usage: sh scripts/build_android_activity.sh [NDK root]
set -eu

ndk=${1:-${ANDROID_NDK:-}}
if [ -z "$ndk" ]; then
    printf '%s\n' 'Pass the Android NDK root or set ANDROID_NDK.' >&2
    exit 1
fi
case "$(uname -s)" in
    Linux) host=linux-x86_64; suffix= ;;
    Darwin) host=darwin-x86_64; suffix= ;;
    *) host=windows-x86_64; suffix=.exe ;;
esac
prebuilt="$ndk/toolchains/llvm/prebuilt/$host"
clang="$prebuilt/bin/clang$suffix"
lld="$prebuilt/bin/ld.lld$suffix"
ar="$prebuilt/bin/llvm-ar$suffix"
if [ ! -x "$clang" ] || [ ! -x "$lld" ] || [ ! -x "$ar" ]; then
    printf 'Android NDK tools not found under %s\n' "$prebuilt" >&2
    exit 1
fi

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$root/_scratch"
work=$(mktemp -d "$root/_scratch/android-activity.XXXXXX")
trap 'rm -rf -- "$work"' EXIT

for pair in android-x64:x86_64 android-arm64:aarch64; do
    abi=${pair%%:*}
    triple=${pair#*:}-linux-android28
    out="$root/toolchain/$abi"
    "$clang" --sysroot="$prebuilt/sysroot" -target "$triple" -O2 -g0 -std=c11 \
        -fPIC -ffunction-sections -fdata-sections -c \
        "$out/android_native_app_glue.c" -o "$work/glue.o"
    "$clang" --sysroot="$prebuilt/sysroot" -target "$triple" -O2 -g0 -std=c11 \
        -fPIC -ffunction-sections -fdata-sections -I "$out" -c \
        "$root/toolchain/android/zan_activity_entry.c" -o "$work/entry.o"
    # LLD resolves explicit link inputs before the ELF dependent libraries.
    # Preserve glue's strong undefined android_main so a user's archive can
    # supply the entry before LLD considers this weak fallback.
    printf '%s\n' '#pragma comment(lib, "zan_android_activity_entry")' | \
        "$clang" -target "$triple" -x c -c - -o "$work/dependency.o"
    "$lld" -r "$work/glue.o" "$work/dependency.o" -o "$work/$abi.o"
    "$ar" rcs "$work/$abi.a" "$work/entry.o"
done

for abi in android-x64 android-arm64; do
    mv -f "$work/$abi.a" "$root/toolchain/$abi/libzan_android_activity_entry.a"
    mv -f "$work/$abi.o" "$root/toolchain/$abi/android_native_app_glue.o"
done
