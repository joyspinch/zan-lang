#!/usr/bin/env python3
"""Report checked-in binaries that are older than the sources they were built
from.

Cross-compilation ships prebuilt runtime objects (toolchain/<target>/*.o) and a
prebuilt GUI driver (packages/Zan.Gui/src/Gui/drivers/<target>/), because neither can be
produced on a machine that is not that target. Nothing rebuilds them, so a
runtime edit silently leaves every cross target on the old code -- twice now
that has cost days: a pre-A2-0b zan_gui.dll made one test take 331 seconds, and
rt_sync.c changes do not reach any non-Windows build until someone reruns the
per-platform build there.

Staleness is decided by git history, not mtimes: an artifact is stale when a
source it is built from has a newer last commit.

The "runtime" group is decided by OWNERSHIP, not by dates (see ci_legs below):
the date rule cannot be the gate for an artifact a CI leg rebuilds, because a
rebuild that comes out byte-identical (a comment-only source edit) leaves the
tree unchanged, so the artifact keeps its old commit date forever and the rule
would report it stale for good -- and because the check job checks out the push
while the refresh leg commits afterwards, the race is structural. What is
decidable from the repository alone is: does a CI leg rebuild this artifact,
and do that leg's trigger paths cover every source the artifact is built from?
That is the same "four sets must agree" rule the recipes, the commit lists and
the trigger paths already have to satisfy (TASKS.md A504).

    python3 scripts/check_toolchain_stale.py

Exits non-zero when anything is stale. Rebuild on the target platform
(scripts/build_macos_rt.sh, scripts/build_gui_driver.ps1, or the platform's
CMake build) and commit the artifact to clear it.

With --verify, every date-stale artifact that this machine can rebuild is
actually rebuilt and byte-compared: an identical rebuild proves the committed
content is already current (downgrades to ok), a differing one is real
staleness. Artifacts with no local builder stay reported as stale.
"""
import re
import subprocess
import sys
import os
import glob
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

def _implementation_sources(directory):
    """Textually included implementations and headers, including nested splits."""
    return sorted(p.replace("\\", "/")
                  for suffix in ("c", "h")
                  for p in glob.glob(f"{directory}/**/*.{suffix}", recursive=True))


RT_IO = ["src/runtime_c/rt_io.c", "src/runtime_c/rt_io.h", "src/runtime_c/rt_co.h",
         "src/runtime_c/rt_timer.h", "src/runtime_c/rt_crash.h",
         "src/common_c/host_oom.h"] + _implementation_sources("src/runtime_c/io")
RT_SYNC = ["src/runtime_c/rt_sync.c", "src/runtime_c/rt_sync.h",
           "src/runtime_c/rt_timer.h", "src/runtime_c/rt_oom.h",
           "src/common_c/zan_abi.h"] + _implementation_sources("src/runtime_c/sync")
RT_FILE = ["src/runtime_c/rt_file.c"] + _implementation_sources("src/runtime_c/file")
RT_DECIMAL = ["src/runtime_c/rt_decimal.c", "src/runtime_c/rt_decimal.h"]
RT_TIMER = ["src/runtime_c/rt_timer.c", "src/runtime_c/rt_timer.h",
            "src/runtime_c/rt_crash.h", "src/runtime_c/rt_oom.h",
            "src/runtime_c/rt_siphash.h", "src/common_c/host_oom.h",
            "src/common_c/zan_abi.h"] + _implementation_sources("src/runtime_c/timer")
RT_CRASH = ["src/runtime_c/rt_crash.c", "src/runtime_c/rt_crash.h"] + \
    _implementation_sources("src/runtime_c/crash")
RT_CRYPTO = ["src/accel_c/zan_hw_accel.c", "src/accel_c/zan_hw_accel.h"] + \
    _implementation_sources("src/accel_c/hw")
RT_WASM = ["src/runtime_c/rt_wasm.c", "src/runtime_c/rt_co.h"]
RT_GUI_MAC = ["src/drivers_c/gui/gui_compat_mac.c"]
RT_GUI_IOS = ["src/drivers_c/gui/" + name for name in (
    "gui_runtime.c", "gui_runtime_ios.c", "gui_runtime_ios_input.c",
    "gui_runtime_ios_font.c", "gui_runtime_raster.c", "gui_runtime_glass.c",
    "gui_runtime_layered.c", "gui_runtime_present.c", "gui_runtime_draw.c",
    "gui_runtime_initial_fill.c", "gui_runtime_glyph.c", "gui_runtime_text.c",
    "gui_runtime_font.c", "gui_runtime_tray.c", "gui_runtime_shims.c",
    "gui_runtime_android.c", "gui_gl_backend.c", "gui_gl_context.c",
    "gui_gl_draw.c", "gui_gl_shaders.c", "gui_gl.h", "gui_backend.h",
    "gui_metal_backend.h", "zan_gui_graphics.h")
] + ["src/drivers_c/image/zan_bitmap.h", "src/common_c/host_oom.h",
     "src/runtime_c/rt_crash.h"]
RT_MEM = ["src/runtime_c/rt_mem.c"]
EMBED = ["src/embed_c/zan_embed_api.c", "src/common_c/host_oom.h"]
INFLATE = ["src/embed_c/zan_inflate.c", "src/common_c/miniz_tinfl.c",
           "src/common_c/miniz.h"]
WASM_GUI = ["src/drivers_c/gui/gui_runtime.c", "src/drivers_c/gui/gui_gl_backend.c",
            "src/drivers_c/gui/gui_gl_context.c", "src/drivers_c/gui/gui_runtime_wasm.c",
            "src/drivers_c/gui/gui_runtime_glyph.c", "src/drivers_c/gui/gui_runtime_text.c",
            "src/drivers_c/gui/gui_runtime_font.c", "src/drivers_c/gui/gui_runtime_tray.c",
            "src/drivers_c/gui/gui_runtime_shims.c", "src/drivers_c/gui/gui_runtime_android.c",
            "src/drivers_c/gui/gui_backend.h", "src/drivers_c/gui/gui_gl.h",
            "src/drivers_c/gui/zan_gui_graphics.h", "src/drivers_c/image/zan_bitmap.h",
            "src/common_c/host_oom.h", "toolchain/wasm32/freetype-shim"]
ANDROID_NDK = []  # NDK-derived: no repo source drives it; never "stale" by src
OHOS_NDK = []     # same for the OHOS SDK sysroot subset (libc.a, crt*, builtins)
ZIG_BUNDLED = []  # zig/wasi/musl sysroot subsets + external prebuilts: no repo source
GUI = [p for p in sorted(glob.glob("src/drivers_c/gui/*"))
       if not p.endswith("gui_image_svg.c")] + [
    "src/drivers_c/gui/zan_gui_graphics.h", "src/runtime_c/rt_crash.h",
    "src/common_c/zan_fortify_compat.c"]
IMAGE = ["src/drivers_c/image/zan_image.c", "src/drivers_c/image/zan_image.h",
         "src/drivers_c/image/zan_bitmap.h", "src/drivers_c/gui/gui_image_svg.c",
         "src/third_party_c/stb_image.h", "src/third_party_c/libwebp",
         "src/common_c/host_oom.h"]
AUDIO = ["src/drivers_c/audio/zan_audio.c", "src/third_party_c/stb_vorbis.c",
         "src/common_c/host_oom.h"]
GAME = ["src/drivers_c/game/zan_game.c", "src/drivers_c/game/zan_game.h",
        "src/drivers_c/gui/zan_gui_graphics.h", "src/drivers_c/image/zan_image.h",
        "src/drivers_c/image/zan_bitmap.h", "src/drivers_c/gui/gui_gl.h"]

# (path, sources, group). The groups exist so CI can hold the part it can
# rebuild -- `--group runtime`, which zig cc produces for every target from one
# Linux runner -- to a hard failure, while the GUI drivers, whose archives
# bundle the platform's X11/freetype and are still built by hand, only report.
ARTIFACTS = [
    ("toolchain/linux-musl/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/linux-musl/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/linux-musl/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/linux-musl/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/linux-musl/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/linux-arm64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/linux-arm64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/linux-arm64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/linux-arm64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/linux-arm64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/linux-riscv64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/linux-riscv64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/linux-riscv64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/linux-riscv64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/linux-riscv64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    # The rest of each linux bundle (build_cross_rt.cmd's zig block): the timer
    # object every program links, the embedded-resource pair, and --fast-alloc's
    # allocator object (musl-only so far).
    ("toolchain/linux-musl/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/linux-musl/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/linux-musl/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/linux-musl/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/linux-musl/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/linux-musl/zanrt_mem.o", RT_MEM, "runtime"),
    ("toolchain/linux-arm64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/linux-arm64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/linux-arm64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/linux-arm64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/linux-arm64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/linux-riscv64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/linux-riscv64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/linux-riscv64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/linux-riscv64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/linux-riscv64/zan_inflate.o", INFLATE, "runtime"),
    # musl sysroot subset (crt + libc.a; libgcc.a on arm64/riscv64) tracks the
    # external sysroot, not repo sources.
    ("toolchain/linux-musl/crt1.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-musl/crti.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-musl/crtn.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-musl/libc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/crt1.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/crti.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/crtn.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/libc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/libgcc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-riscv64/crt1.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-riscv64/crti.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-riscv64/crtn.o", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-riscv64/libc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-riscv64/libgcc.a", ZIG_BUNDLED, "manual"),
    # GUI text engine sysroot libs (B-ID91): built by hand from external
    # release trees (freetype2/expat/fontconfig) -- no repo source drives
    # them; registered so their presence and commit state stay checkable.
    ("toolchain/linux-musl/libfreetype.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-musl/libfontconfig.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-musl/libexpat.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/libfreetype.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/libfontconfig.a", ZIG_BUNDLED, "manual"),
    ("toolchain/linux-arm64/libexpat.a", ZIG_BUNDLED, "manual"),
    ("toolchain/macos/arm64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/macos/arm64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/macos/arm64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/macos/arm64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/macos/arm64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/macos/arm64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/macos/arm64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/macos/arm64/zanrt_mem.o", RT_MEM, "runtime"),
    ("toolchain/macos/arm64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/macos/arm64/zanrt_gui.o", RT_GUI_MAC, "runtime"),
    ("toolchain/macos/x64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/macos/x64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/macos/x64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/macos/x64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/macos/x64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/macos/x64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/macos/x64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/macos/x64/zanrt_mem.o", RT_MEM, "runtime"),
    ("toolchain/macos/x64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/macos/x64/zanrt_gui.o", RT_GUI_MAC, "runtime"),
    ("toolchain/macos/arm64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/macos/arm64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/macos/x64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/macos/x64/zan_inflate.o", INFLATE, "runtime"),
    # iOS has no CI leg yet (its recipe is still the .cmd one), so nothing
    # refreshes these objects automatically -- they stay "manual" (reported,
    # not gating) until a job of its own exists. Listing them as "runtime"
    # would keep the freshness gate red forever on a target nobody rebuilds.
    ("toolchain/ios/arm64/zanrt_gui.o", RT_GUI_IOS, "manual"),
    # The five companions rebuild locally via zig's ios target plus zig's
    # bundled Darwin headers (-I lib/libc/include/any-macos-any -- the ios
    # os-tag does not wire them the way macos does; 2026-10-02 recipe).
    ("toolchain/ios/arm64/zanrt_io.o", RT_IO, "manual"),
    ("toolchain/ios/arm64/zanrt_io_mt.o", RT_IO, "manual"),
    ("toolchain/ios/arm64/zanrt_sync.o", RT_SYNC, "manual"),
    ("toolchain/ios/arm64/zanrt_file.o", RT_FILE, "manual"),
    ("toolchain/ios/arm64/zanrt_decimal.o", RT_DECIMAL, "manual"),
    ("toolchain/ios/arm64/zanrt_timer.o", RT_TIMER, "manual"),
    ("toolchain/ios/arm64/zanrt_crash.o", RT_CRASH, "manual"),
    ("toolchain/ios/arm64/zanrt_mem.o", RT_MEM, "manual"),
    ("toolchain/ios/arm64/zan_embed_api.o", EMBED, "manual"),
    ("toolchain/ios/arm64/zan_inflate.o", INFLATE, "manual"),
    ("toolchain/ios/libSystem.tbd", ZIG_BUNDLED, "manual"),
    # wasm32 console bundle: the wasm32-objects job (toolchain.yml) owns
    # these since 2026-10-26 -- scripts/build_wasm_rt.sh (bash port of the
    # .cmd's wasm32 block) rebuilds them on one Linux runner. Feature
    # objects below stay "manual" on purpose, same policy as the native
    # feature drivers (the gui one wants an external freetype checkout;
    # ehtag needs mozbuild clang's wasm EH backend).
    ("toolchain/wasm32/zanrt_wasm.o", RT_WASM, "runtime"),
    ("toolchain/wasm32/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/wasm32/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/wasm32/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/wasm32/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/wasm32/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/wasm32/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/wasm32/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/wasm32/zanrt_syncw.o", ["src/runtime_c/rt_sync_wasm.c"], "runtime"),
    # Built with mozbuild clang -fexceptions -mllvm -wasm-enable-eh (zig's
    # clang cannot emit the tag); source lives beside the object. The commit
    # below it keeps the artifact fresh by hand -- see build_cross_rt.cmd.
    ("toolchain/wasm32/zanrt_ehtag.o",
     ["toolchain/wasm32/zanrt_ehtag.c"], "manual"),
    # Independent core/decoder/audio/game objects plus single-threaded sync,
    # all built by build_cross_rt.cmd and selected by actual native references.
    ("toolchain/wasm32/zanrt_gui.o", WASM_GUI, "manual"),
    ("toolchain/wasm32/zanrt_image.o", IMAGE, "manual"),
    ("toolchain/wasm32/zanrt_audio.o", AUDIO, "manual"),
    ("toolchain/wasm32/zanrt_game.o", GAME, "manual"),
    # wasi-libc subset + external prebuilts (freetype archive): no repo source.
    ("toolchain/wasm32/crt1.o", ZIG_BUNDLED, "manual"),
    ("toolchain/wasm32/libc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/wasm32/libm.a", ZIG_BUNDLED, "manual"),
    ("toolchain/wasm32/libzigc.a", ZIG_BUNDLED, "manual"),
    ("toolchain/wasm32/libclang_rt.builtins-wasm32.a", ZIG_BUNDLED, "manual"),
    ("toolchain/wasm32/libfreetype.a", ZIG_BUNDLED, "manual"),
    # Android (bionic) runtime objects: built with the NDK's clang per the
    # recipe in build_cross_rt.cmd -- zig cc has no bionic target. The
    # android-objects job (toolchain.yml) owns these since 2026-10-22: it
    # downloads the NDK, runs scripts/build_android_rt.sh and commits the
    # result, so they are gated like every other CI-owned bundle.
    ("toolchain/android-x64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/android-x64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/android-x64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/android-x64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/android-x64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/android-x64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/android-x64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/android-arm64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/android-arm64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/android-arm64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/android-arm64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/android-arm64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/android-arm64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/android-arm64/libzancrypto.a", RT_CRYPTO, "runtime"),
    # Embedded-resource pair, NDK clang recipe (same block as above).
    ("toolchain/android-x64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/android-x64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/android-arm64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/android-arm64/zan_inflate.o", INFLATE, "runtime"),
    # app-glue object + dynamic crt + the NDK stub/link .so set: NDK-derived.
    ("toolchain/android-x64/android_native_app_glue.o", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/crtbegin_dynamic.o", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libc.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libdl.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libm.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/liblog.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libEGL.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libGLESv2.so", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libaaudio.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/android_native_app_glue.o", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/crtbegin_dynamic.o", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libc.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libdl.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libm.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/liblog.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libEGL.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libGLESv2.so", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libaaudio.so", ANDROID_NDK, "manual"),
    # win-arm64/win-x64 PE objects: built by scripts/build_win_rt.sh with the
    # matching MSYS2 CLANGARM64/MINGW64 clang of the CI drivers.yml job (mingw
    # ABI; zig's own mingw headers are a different vintage, so no byte-stable
    # local builder). That job rebuilds and commits them on every runtime
    # change, so they are gated like the other CI-owned bundles.
    ("toolchain/win-arm64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/win-arm64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/win-arm64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/win-arm64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/win-arm64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/win-arm64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/win-arm64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/win-arm64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/win-arm64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/win-arm64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/win-x64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/win-x64/zanrt_io_mt.o", RT_IO, "runtime"),
    ("toolchain/win-x64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/win-x64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/win-x64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/win-x64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/win-x64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/win-x64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/win-x64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/win-x64/zan_inflate.o", INFLATE, "runtime"),
    # The NDK sysroot subset (crt + libc/libm/libdl + compiler-rt builtins)
    # tracks the NDK itself, not repo sources -- report-only, refreshed by hand.
    ("toolchain/android-x64/libc.a", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libm.a", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libdl.a", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/crtbegin_static.o", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/crtend_android.o", ANDROID_NDK, "manual"),
    ("toolchain/android-x64/libclang_rt.builtins.a", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libc.a", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libm.a", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libdl.a", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/crtbegin_static.o", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/crtend_android.o", ANDROID_NDK, "manual"),
    ("toolchain/android-arm64/libclang_rt.builtins.a", ANDROID_NDK, "manual"),

    # OHOS: the source-derived objects rebuild on any host via the zig
    # fallback (scripts/build_ohos_rt_zig.sh: zig's bundled musl headers +
    # -D__OHOS__, arm64 timer -mcpu=generic+sha2; proven 2026-10-02). The
    # NDK/sysroot subset below tracks the OHOS SDK, not repo sources.
    ("toolchain/ohos-arm64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/ohos-arm64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/ohos-arm64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/ohos-arm64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/ohos-arm64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/ohos-arm64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/ohos-arm64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/ohos-arm64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/ohos-arm64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/ohos-arm64/zap_main.o", ["toolchain/ohos-x64/zap_main.c"], "runtime"),
    ("toolchain/ohos-x64/zanrt_io.o", RT_IO, "runtime"),
    ("toolchain/ohos-x64/zanrt_sync.o", RT_SYNC, "runtime"),
    ("toolchain/ohos-x64/zanrt_file.o", RT_FILE, "runtime"),
    ("toolchain/ohos-x64/zanrt_decimal.o", RT_DECIMAL, "runtime"),
    ("toolchain/ohos-x64/zanrt_timer.o", RT_TIMER, "runtime"),
    ("toolchain/ohos-x64/zanrt_crash.o", RT_CRASH, "runtime"),
    ("toolchain/ohos-x64/libzancrypto.a", RT_CRYPTO, "runtime"),
    ("toolchain/ohos-x64/zan_embed_api.o", EMBED, "runtime"),
    ("toolchain/ohos-x64/zan_inflate.o", INFLATE, "runtime"),
    ("toolchain/ohos-x64/zap_main.o", ["toolchain/ohos-x64/zap_main.c"], "runtime"),
    # The OHOS sysroot subset tracks the NDK release. libdl.a and
    # libpthread.a satisfy the dependent library names of the EH archives.
    # OHOS libc.a provides the dl and pthread symbols.
    ("toolchain/ohos-arm64/libc.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/crt1.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/crti.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/crtn.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/clang_rt.crtbegin.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/clang_rt.crtend.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/libclang_rt.builtins.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/libunwind.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/libc++abi.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/libdl.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-arm64/libpthread.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libc.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/crt1.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/crti.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/crtn.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/clang_rt.crtbegin.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/clang_rt.crtend.o", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libclang_rt.builtins.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libunwind.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libc++abi.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libdl.a", OHOS_NDK, "manual"),
    ("toolchain/ohos-x64/libpthread.a", OHOS_NDK, "manual"),
]

# Keep the existing `gui` policy group for all native feature drivers, while
# tracking each driver's actual source closure instead of a unity aggregate.
for platform in ("win", "linux", "macos", "android", "ohos"):
    for arch in ("x64", "arm64"):
        target = f"{platform}-{arch}"
        for driver, owner, sources in (
            ("zan_gui", "packages/Zan.Gui/src/Gui/drivers", GUI),
            ("zan_image", "packages/Zan.Drawing/src/System/Drawing/Imaging/drivers", IMAGE),
            ("zan_audio", "packages/Zan.Desktop/src/System/Media/drivers", AUDIO),
            ("zan_game", "packages/Zan.Game/src/Game/Graphics/drivers", GAME),
        ):
            suffix = ".dll" if platform == "win" else ".dylib" if platform == "macos" else ".so"
            prefix = "" if platform == "win" else "lib"
            ARTIFACTS.append((f"{owner}/{target}/{prefix}{driver}{suffix}", sources, "gui"))
            ARTIFACTS.append((f"{owner}/{target}/static/lib{driver}.a", sources, "gui"))
            if platform == "win":
                ARTIFACTS.append((f"{owner}/{target}/lib{driver}.dll.a", sources, "gui"))


_commit_cache = {}

def preload_commit_times(paths):
    needed = {p.replace("\\", "/"): p for p in paths}
    try:
        proc = subprocess.Popen(["git", "log", "--format=COMMIT:%ct", "--name-only"],
                                stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="ignore")
    except Exception:
        return
    current_time = None
    found_count = 0
    total_needed = len(needed)
    for line in proc.stdout:
        line = line.strip()
        if not line:
            continue
        if line.startswith("COMMIT:"):
            try:
                current_time = int(line[7:])
            except ValueError:
                current_time = None
        else:
            norm = line.replace("\\", "/")
            if norm in needed:
                orig = needed[norm]
                if orig not in _commit_cache and current_time is not None:
                    _commit_cache[orig] = current_time
                    found_count += 1
                    if found_count == total_needed:
                        break
    try:
        proc.terminate()
    except Exception:
        pass


def last_commit(path):
    """Unix timestamp of the last commit touching `path`, or None if untracked."""
    if path in _commit_cache:
        return _commit_cache[path]
    out = subprocess.run(["git", "log", "-1", "--format=%ct", "--", path],
                         capture_output=True, text=True).stdout.strip()
    val = int(out) if out else None
    _commit_cache[path] = val
    return val


def _find_zig():
    """zig from ZAN_ZIG/ZIG, then PATH, then the usual user-level installs."""
    for var in ("ZAN_ZIG", "ZIG"):
        val = os.environ.get(var)
        if val and os.path.isfile(val):
            return val
    zig = shutil.which("zig")
    if zig:
        return zig
    local_app = os.environ.get("LOCALAPPDATA", "")
    for pattern in [
        os.path.expanduser("~/.mozbuild/zig/*/zig.exe"),
        os.path.expanduser("~/scoop/apps/zig/current/zig.exe"),
        os.path.join(local_app, "Programs", "zig", "zig.exe") if local_app else "",
        os.path.expanduser("~/zig/zig.exe"),
    ]:
        for cand in sorted(glob.glob(pattern), reverse=True) if pattern else []:
            if os.path.isfile(cand):
                return cand
    return None


def _find_ndk():
    ndk = os.environ.get("ANDROID_NDK")
    if not ndk:
        ndks = glob.glob(os.path.expanduser(r"~\AppData\Local\Android\Sdk\ndk\*"))
        if ndks:
            ndk = ndks[-1]
    return ndk


def _find_freetype_inc():
    """FreeType include dir from FREETYPE_INC / ZAN_FREETYPE_ROOT /
    FREETYPE_SRC, then the usual user-level checkouts. None when absent."""
    for var in ("FREETYPE_INC", "ZAN_FREETYPE_ROOT", "FREETYPE_SRC"):
        val = os.environ.get(var)
        if not val:
            continue
        cand = val
        if os.path.isdir(os.path.join(cand, "include")):
            cand = os.path.join(cand, "include")
        if os.path.isfile(os.path.join(cand, "ft2build.h")):
            return cand
    for base in (
        os.path.expanduser("~/firefox/modules/freetype2"),
        os.path.expanduser("~/.mozbuild/firefox/modules/freetype2"),
        os.path.expanduser("~/src/firefox/modules/freetype2"),
    ):
        cand = os.path.join(base, "include")
        if os.path.isfile(os.path.join(cand, "ft2build.h")):
            return cand
    return None


def rebuild_cmd(artifact, zig, ndk):
    """The exact compile that (re)produces `artifact` locally, or None when
    this machine has no builder for it (GUI drivers have off-host builders;
    win-* is CI-built with the matching MSYS2 arch clang of build_win_rt.sh;
    the ohos stub .so pair is NDK-built by hand). Mirrors do_rebuild /
    build_cross_rt.cmd flag for flag."""
    rt = "src/runtime_c"
    accel = "src/accel_c"
    embed = "src/embed_c"
    drv = "src/drivers_c"
    tp = "src/third_party_c"
    d, name = os.path.split(artifact.replace("\\", "/"))
    if d.startswith("toolchain/"):
        d = d[len("toolchain/"):]
    src = name.replace("zanrt_", "rt_").replace(".o", ".c")
    c11 = ["-std=c11"]
    if d == "wasm32":
        # wasi objects are built WITHOUT -fPIC (build_cross_rt.cmd's wasm
        # block; a PIC rebuild differs byte-wise even when semantically same).
        # zanrt_ehtag.o needs mozbuild clang's wasm EH backend -- no builder.
        if not zig or name == "zanrt_ehtag.o":
            return None
        if name == "zan_embed_api.o":
            return [zig, "cc", "-target", "wasm32-wasi", "-g0", "-std=c11",
                    "-O2", "-ffunction-sections", "-fdata-sections",
                    "-I", rt, "-I", embed, "-I", "src/common_c",
                    "-c", f"{embed}/zan_embed_api.c"]
        if name == "zan_inflate.o":
            return [zig, "cc", "-target", "wasm32-wasi", "-g0", "-std=c11",
                    "-O2", "-ffunction-sections", "-fdata-sections",
                    "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS",
                    "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME",
                    "-DMINIZ_NO_ARCHIVE_WRITERS", "-I", "src/common_c",
                    "-c", f"{embed}/zan_inflate.c"]
        if name == "zanrt_gui.o":
            # Core text/drawing only; retain the .cmd's FreeType detection and
            # bitmap-font fallback, with the same static export contract.
            cmd = [zig, "cc", "-target", "wasm32-wasi", "-g0", "-std=gnu11",
                   "-I", rt, "-I", drv, "-I", tp]
            ft_inc = _find_freetype_inc()
            with_freetype = (bool(ft_inc)
                             and os.path.isfile(os.path.join(ft_inc, "ft2build.h"))
                             and os.path.isfile("toolchain/wasm32/libfreetype.a"))
            if with_freetype:
                cmd += ["-I", ft_inc, "-I", "toolchain/wasm32/freetype-shim"]
            cmd += ["-O2", "-ffunction-sections", "-fdata-sections", "-c",
                    f"{drv}/gui/gui_runtime.c", "-DZAN_GUI_WASM",
                    "-DZAN_GUI_STATIC"]
            if with_freetype:
                cmd += ["-DZAN_GUI_FREETYPE"]
            return cmd
        feature_sources = {
            "zanrt_image.o": (f"{drv}/image/zan_image.c", "ZAN_IMAGE_STATIC"),
            "zanrt_audio.o": (f"{drv}/audio/zan_audio.c", "ZAN_AUDIO_STATIC"),
            "zanrt_game.o": (f"{drv}/game/zan_game.c", "ZAN_GAME_STATIC"),
        }
        if name in feature_sources:
            source, static_macro = feature_sources[name]
            cmd = [zig, "cc", "-target", "wasm32-wasi", "-g0", "-std=gnu11",
                   "-I", rt, "-I", drv, "-I", tp]
            if name == "zanrt_image.o":
                cmd += ["-I", f"{tp}/libwebp/src"]
            return cmd + ["-O2", "-ffunction-sections", "-fdata-sections", "-c",
                          source, f"-D{static_macro}"]
        if name == "zanrt_syncw.o":
            return [zig, "cc", "-target", "wasm32-wasi", "-g0", "-std=gnu11",
                    "-I", rt, "-O2", "-ffunction-sections", "-fdata-sections",
                    "-c", f"{rt}/rt_sync_wasm.c"]
        # c11, not `std` (only bound in the linux/macos branches below --
        # NameError'd the moment a wasm object went date-stale): the .cmd's
        # wasm block builds file/timer/wasm with -std=c11.
        return ([zig, "cc", "-target", "wasm32-wasi", "-g0"] + c11
                + ["-I", rt, "-O2", "-ffunction-sections", "-fdata-sections",
                   "-c", f"{rt}/{src}"])
    elif d.startswith("linux-"):
        arch = {"linux-musl": "x86_64", "linux-arm64": "aarch64",
                "linux-riscv64": "riscv64"}[d]
        target, std = f"{arch}-linux-musl", c11
    elif d.startswith("macos/"):
        arch = {"arm64": "aarch64", "x64": "x86_64"}[d.split("/")[1]]
        target, std = f"{arch}-macos.11.0", c11
    elif d.startswith("android-"):
        if not ndk:
            return None
        arch = {"x64": "x86_64", "arm64": "aarch64"}[d.split("-")[1]]
        clang = os.path.join(ndk, r"toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe")
        sysroot = os.path.join(ndk, r"toolchains\llvm\prebuilt\windows-x86_64\sysroot")
        if not os.path.isfile(clang):
            return None
        if name == "zan_embed_api.o":
            return [clang, "--sysroot", sysroot, "-target", f"{arch}-linux-android28",
                    "-g0", "-std=c11", "-fPIC", "-I", rt, "-I", embed, "-I", "src/common_c",
                    "-O2", "-ffunction-sections", "-fdata-sections",
                    "-c", f"{embed}/zan_embed_api.c"]
        if name == "zan_inflate.o":
            return [clang, "--sysroot", sysroot, "-target", f"{arch}-linux-android28",
                    "-g0", "-std=c11", "-fPIC", "-DMINIZ_NO_ARCHIVE_APIS",
                    "-DMINIZ_NO_ZIP_APIS", "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME",
                    "-I", rt, "-I", "src/common_c", "-O2",
                    "-ffunction-sections", "-fdata-sections",
                    "-c", f"{embed}/zan_inflate.c"]
        base = [clang, "--sysroot", sysroot, "-target", f"{arch}-linux-android28"]
        if src == "rt_io.c":
            # io_mt compiles rt_io.c (+ZAN_CO_DRIVER), never rt_io_mt.c.
            cmd = base + ["-g0", "-fPIC", "-I", rt, "-O2",
                          "-ffunction-sections", "-fdata-sections",
                          "-DZAN_IO_STACKLESS_ONLY"]
            if name == "zanrt_io_mt.o":
                cmd += ["-DZAN_CO_DRIVER"]
            return cmd + ["-c", f"{rt}/rt_io.c"]
        return (base + ["-g0", "-fPIC", "-I", rt, "-O2",
                        "-ffunction-sections", "-fdata-sections"] + c11
                + ["-c", f"{rt}/{src}"])
    elif d.startswith("ohos-"):
        # Mirror scripts/build_ohos_rt_zig.sh flag for flag (the NDK path in
        # build_cross_rt.cmd must stay identical too): zig's musl headers plus
        # -D__OHOS__ stand in for the NDK sysroot, and the objects link clean
        # against the committed OHOS musl libc.a subset. zig 0.15 confirms the
        # rebuild is byte-identical regardless of source-path style.
        if not zig:
            return None
        arch = "aarch64" if d.endswith("arm64") else "x86_64"
        if name == "zap_main.o":
            # HAP shell adapter: no -D__OHOS__, no runtime includes.
            return [zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11",
                    "-fPIC", "-O2", "-ffunction-sections", "-fdata-sections",
                    "-c", "toolchain/ohos-x64/zap_main.c"]
        table = {
            "zanrt_io.o":
                (["-DZAN_IO_STACKLESS_ONLY", "-I", rt, "-c", f"{rt}/rt_io.c"]),
            "zanrt_sync.o":
                (c11 + ["-I", rt, "-c", f"{rt}/rt_sync.c"]),
            "zanrt_file.o":
                (c11 + ["-I", rt, "-c", f"{rt}/rt_file.c"]),
            "zanrt_timer.o":
                (c11 + (["-mcpu=generic+sha2"] if arch == "aarch64" else [])
                    + ["-I", rt, "-c", f"{rt}/rt_timer.c"]),
            "zan_embed_api.o":
                (c11 + ["-I", rt, "-I", embed, "-I", "src/common_c", "-c", f"{embed}/zan_embed_api.c"]),
            "zan_inflate.o":
                (c11 + ["-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS",
                        "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME", "-I", rt, "-I", "src/common_c",
                        "-c", f"{embed}/zan_inflate.c"]),
        }
        if name not in table:
            return None  # the OHOS NDK's libEGL/libGLESv3/libfreetype: copied
                         # out of the SDK by build_cross_rt.cmd, not repo-built
        return ([zig, "cc", "-target", f"{arch}-linux-musl", "-D__OHOS__",
                 "-g0", "-fPIC", "-O2", "-ffunction-sections", "-fdata-sections"]
                + table[name])
    elif d.startswith("ios/"):
        # zig's ios os-tag wires no libc include dir; the Darwin headers ship
        # as any-macos-any, so hand them in (-I). Same flags as the macos
        # block, target aarch64-ios.14.0 (matches LC_BUILD_VERSION).
        if not zig:
            return None
        zroot = os.path.dirname(zig)
        base = [zig, "cc", "-target", "aarch64-ios.14.0",
                "-I", os.path.join(zroot, "lib", "libc", "include", "any-macos-any"),
                "-g0", "-fPIC", "-I", rt, "-O2",
                "-ffunction-sections", "-fdata-sections"]
        if name == "zanrt_io.o":
            return base + ["-DZAN_IO_STACKLESS_ONLY", "-c", f"{rt}/rt_io.c"]
        if name == "zanrt_io_mt.o":
            return base + ["-DZAN_IO_STACKLESS_ONLY", "-DZAN_CO_DRIVER",
                           "-c", f"{rt}/rt_io.c"]
        if name == "zanrt_gui.o":
            # Same UIKit translation unit as both explicit cross-build scripts.
            return base + c11 + ["-DZAN_GUI_IOS", "-DZAN_GUI_STATIC", "-I", drv,
                                 "-c", f"{drv}/gui/gui_runtime.c"]
        if name == "zan_embed_api.o":
            return base + c11 + ["-I", embed, "-c", f"{embed}/zan_embed_api.c"]
        if name == "zan_inflate.o":
            # Same flag set as build_cross_rt.cmd's ios line: no -I rt,
            # miniz trim defines + -DMINIZ_NO_ARCHIVE_WRITERS, -I src/common.
            return ([zig, "cc", "-target", "aarch64-ios.14.0",
                     "-I", os.path.join(zroot, "lib", "libc", "include", "any-macos-any"),
                     "-g0", "-std=c11", "-fPIC", "-O2",
                     "-ffunction-sections", "-fdata-sections",
                     "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS",
                     "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME",
                     "-DMINIZ_NO_ARCHIVE_WRITERS",
                     "-I", "src/common_c", "-c", f"{embed}/zan_inflate.c"])
        return base + c11 + ["-c", f"{rt}/{src}"]
    else:
        # win-*: CI builds these with the matching MSYS2 arch clang
        # (build_win_rt.sh, drivers.yml). zig -windows-gnu produces
        # ABI-identical objects with a different byte flavor, so no local
        # byte-verifying builder is assumed here.
        return None
    # The embedded-resource pair for linux/macos: names the zanrt_*→rt_*
    # mapping accidentally gets right, but whose flags the generic tail gets
    # wrong -- inflate drops -I rt and adds -DMINIZ_NO_ARCHIVE_WRITERS.
    if not zig:
        return None
    if d.startswith("macos/") and name == "zanrt_gui.o":
        # macOS GUI shim object compiles gui_compat_mac.c, not rt_gui.c.
        return [zig, "cc", "-target", target, "-g0", "-std=c11", "-fPIC",
                "-I", rt, "-I", drv, "-O2",
                "-ffunction-sections", "-fdata-sections",
                "-c", f"{drv}/gui/gui_compat_mac.c"]
    if name == "zan_embed_api.o":
        return [zig, "cc", "-target", target, "-g0", "-std=c11", "-fPIC",
                "-I", rt, "-I", embed, "-O2",
                "-ffunction-sections", "-fdata-sections",
                "-c", f"{embed}/zan_embed_api.c"]
    if name == "zan_inflate.o":
        return [zig, "cc", "-target", target, "-g0", "-std=c11", "-fPIC", "-O2",
                "-ffunction-sections", "-fdata-sections",
                "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS", "-DMINIZ_NO_STDIO",
                "-DMINIZ_NO_TIME", "-DMINIZ_NO_ARCHIVE_WRITERS", "-I", "src/common_c",
                "-c", f"{embed}/zan_inflate.c"]
    if not zig:
        return None
    cmd = [zig, "cc", "-target", target, "-g0", "-fPIC", "-I", rt, "-O2",
           "-ffunction-sections", "-fdata-sections"]
    if name in ("zanrt_io.o", "zanrt_io_mt.o"):
        # io/io_mt compile rt_io.c with the default gnu dialect -- -std=c11
        # hides the POSIX decls (sigemptyset, clock_gettime) and shifts every
        # byte; io_mt only adds -DZAN_CO_DRIVER (never an rt_io_mt.c).
        cmd += ["-DZAN_IO_STACKLESS_ONLY"]
        if name == "zanrt_io_mt.o":
            cmd += ["-DZAN_CO_DRIVER"]
        return cmd + ["-c", f"{rt}/rt_io.c"]
    return cmd + std + ["-c", f"{rt}/{src}"]


def do_verify(stale_entries):
    """Second opinion for date-detected staleness: actually rebuild each
    artifact and byte-compare. A rebuild identical to the committed object
    proves the committed content already matches current sources (the source
    commits since then changed nothing this object embeds) and downgrades the
    finding; a differing rebuild is real staleness."""
    zig = _find_zig()
    ndk = _find_ndk()
    import hashlib
    still = 0
    for artifact, sources in stale_entries:
        cmd = rebuild_cmd(artifact, zig, ndk)
        if not cmd:
            print(f"STALE {artifact}")
            for src, when in sorted(sources.items(), key=lambda p: -p[1]):
                print(f"        behind {src} by {(when - _commit_cache.get(artifact, when)) // 86400} day(s)")
            print(f"        (no local builder to verify; rebuild on its platform)")
            still += 1
            continue
        tmp = artifact + ".verify"
        r = subprocess.run([c for c in cmd if c] + ["-o", tmp],
                           capture_output=True, text=True)
        if r.returncode != 0:
            print(f"STALE {artifact}  (verify build failed; see below)")
            print(r.stderr.strip()[-400:])
            still += 1
            continue
        def sha(p):
            with open(p, "rb") as f:
                return hashlib.sha256(f.read()).hexdigest()
        same = os.path.isfile(tmp) and sha(tmp) == sha(artifact)
        if os.path.isfile(tmp):
            os.remove(tmp)
        if same:
            print(f"ok    {artifact}  (date-stale but rebuild is byte-identical)")
        else:
            print(f"STALE {artifact}  (rebuild differs -- commit the fresh object)")
            still += 1
    return still


def do_rebuild():
    import os
    zig = _find_zig()
    print(f"Using ZIG: {zig}")

    ndk = _find_ndk()
    print(f"Using NDK: {ndk}")

    rt = "src/runtime_c"
    accel = "src/accel_c"
    embed = "src/embed_c"
    drv = "src/drivers_c"

    if zig:
        for name, arch in [("linux-musl", "x86_64"), ("linux-arm64", "aarch64"), ("linux-riscv64", "riscv64")]:
            outdir = f"toolchain/{name}"
            os.makedirs(outdir, exist_ok=True)
            print(f"Building {name} ({arch})...")
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-DZAN_IO_STACKLESS_ONLY", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", f"{outdir}/zanrt_io.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-DZAN_IO_STACKLESS_ONLY", "-DZAN_CO_DRIVER", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", f"{outdir}/zanrt_io_mt.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_sync.c", "-o", f"{outdir}/zanrt_sync.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_file.c", "-o", f"{outdir}/zanrt_file.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_timer.c", "-o", f"{outdir}/zanrt_timer.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11", "-fPIC", "-I", rt, "-I", embed, "-O2", "-c", f"{embed}/zan_embed_api.c", "-o", f"{outdir}/zan_embed_api.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-linux-musl", "-g0", "-std=c11", "-fPIC", "-O2", "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS", "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME", "-DMINIZ_NO_ARCHIVE_WRITERS", "-I", "src/common_c", "-c", f"{embed}/zan_inflate.c", "-o", f"{outdir}/zan_inflate.o"], check=True)
            if name == "linux-musl":
                subprocess.run([zig, "cc", "-target", "x86_64-linux-musl", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_mem.c", "-o", f"{outdir}/zanrt_mem.o"], check=True)

        for name, arch in [("arm64", "aarch64"), ("x64", "x86_64")]:
            outdir = f"toolchain/macos/{name}"
            os.makedirs(outdir, exist_ok=True)
            print(f"Building macos/{name} ({arch})...")
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-DZAN_IO_STACKLESS_ONLY", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", f"{outdir}/zanrt_io.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-DZAN_IO_STACKLESS_ONLY", "-DZAN_CO_DRIVER", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", f"{outdir}/zanrt_io_mt.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_sync.c", "-o", f"{outdir}/zanrt_sync.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_file.c", "-o", f"{outdir}/zanrt_file.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_timer.c", "-o", f"{outdir}/zanrt_timer.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_decimal.c", "-o", f"{outdir}/zanrt_decimal.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-I", drv, "-O2", "-c", f"{drv}/gui/gui_compat_mac.c", "-o", f"{outdir}/zanrt_gui.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-I", rt, "-I", embed, "-O2", "-c", f"{embed}/zan_embed_api.c", "-o", f"{outdir}/zan_embed_api.o"], check=True)
            subprocess.run([zig, "cc", "-target", f"{arch}-macos.11.0", "-g0", "-std=c11", "-fPIC", "-O2", "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS", "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME", "-DMINIZ_NO_ARCHIVE_WRITERS", "-I", "src/common_c", "-c", f"{embed}/zan_inflate.c", "-o", f"{outdir}/zan_inflate.o"], check=True)

        outdir = "toolchain/wasm32"
        os.makedirs(outdir, exist_ok=True)
        print("Building wasm32...")
        for name in ("zanrt_wasm.o", "zanrt_file.o", "zanrt_timer.o",
                     "zan_inflate.o", "zanrt_gui.o", "zanrt_image.o", "zanrt_audio.o",
                     "zanrt_game.o", "zanrt_syncw.o"):
            artifact = f"{outdir}/{name}"
            cmd = rebuild_cmd(artifact, zig, ndk)
            subprocess.run(cmd + ["-o", artifact], check=True)

        # ohos: delegate to the proven NDK-free recipe rather than duplicating
        # its flag table here (same call shape as build_cross_rt.cmd's fallback).
        print("Building ohos (via scripts/build_ohos_rt_zig.sh)...")
        subprocess.run(["bash", "scripts/build_ohos_rt_zig.sh", zig.replace("\\", "/")], check=True)

        # ios: the ios os-tag wires no libc headers -- hand in zig's bundled
        # Darwin set (any-macos-any). The GUI shim keeps its off-host flavor.
        zroot = os.path.dirname(zig)
        zhdr = os.path.join(zroot, "lib", "libc", "include", "any-macos-any")
        os.makedirs("toolchain/ios/arm64", exist_ok=True)
        print("Building ios/arm64...")
        subprocess.run([zig, "cc", "-target", "aarch64-ios.14.0", "-I", zhdr, "-g0", "-DZAN_IO_STACKLESS_ONLY", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", "toolchain/ios/arm64/zanrt_io.o"], check=True)
        subprocess.run([zig, "cc", "-target", "aarch64-ios.14.0", "-I", zhdr, "-g0", "-DZAN_IO_STACKLESS_ONLY", "-DZAN_CO_DRIVER", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/rt_io.c", "-o", "toolchain/ios/arm64/zanrt_io_mt.o"], check=True)
        for src in ["rt_sync.c", "rt_file.c", "rt_timer.c", "rt_mem.c"]:
            obj = "zanrt_" + src[3:-2] + ".o"
            subprocess.run([zig, "cc", "-target", "aarch64-ios.14.0", "-I", zhdr, "-g0", "-std=c11", "-fPIC", "-I", rt, "-O2", "-c", f"{rt}/{src}", "-o", f"toolchain/ios/arm64/{obj}"], check=True)

    if ndk:
        if sys.platform.startswith("win"):
            ndk_host, clang_name = "windows-x86_64", "clang.exe"
        elif sys.platform == "darwin":
            ndk_host, clang_name = "darwin-x86_64", "clang"
        else:
            ndk_host, clang_name = "linux-x86_64", "clang"
        bindir = os.path.join(ndk, "toolchains", "llvm", "prebuilt", ndk_host, "bin")
        clang = os.path.join(bindir, clang_name)
        sysroot = os.path.join(ndk, "toolchains", "llvm", "prebuilt", ndk_host, "sysroot")
        if os.path.isfile(clang):
            for name, arch in [("android-x64", "x86_64"), ("android-arm64", "aarch64")]:
                outdir = f"toolchain/{name}"
                os.makedirs(outdir, exist_ok=True)
                print(f"Building {name} ({arch})...")
                base_cmd = [clang, "--sysroot", sysroot, "-target", f"{arch}-linux-android28", "-g0", "-fPIC", "-I", rt, "-O2"]
                subprocess.run(base_cmd + ["-DZAN_IO_STACKLESS_ONLY", "-c", f"{rt}/rt_io.c", "-o", f"{outdir}/zanrt_io.o"], check=True)
                subprocess.run(base_cmd + ["-std=c11", "-c", f"{rt}/rt_sync.c", "-o", f"{outdir}/zanrt_sync.o"], check=True)
                subprocess.run(base_cmd + ["-std=c11", "-c", f"{rt}/rt_file.c", "-o", f"{outdir}/zanrt_file.o"], check=True)
                subprocess.run(base_cmd + ["-std=c11", "-c", f"{rt}/rt_timer.c", "-o", f"{outdir}/zanrt_timer.o"], check=True)
                subprocess.run(base_cmd + ["-std=c11", "-I", embed, "-I", "src/common_c", "-c", f"{embed}/zan_embed_api.c", "-o", f"{outdir}/zan_embed_api.o"], check=True)
                subprocess.run(base_cmd + ["-std=c11", "-DMINIZ_NO_ARCHIVE_APIS", "-DMINIZ_NO_ZIP_APIS", "-DMINIZ_NO_STDIO", "-DMINIZ_NO_TIME", "-I", "src/common_c", "-c", f"{embed}/zan_inflate.c", "-o", f"{outdir}/zan_inflate.o"], check=True)

    print("Rebuild completed successfully.")
    return 0


# ---------------------------------------------------------------------
# CI ownership audit
#
# A CI leg "owns" an artifact when its commit list (`git add -f ...`) names
# it, and it "covers" a source when one of its trigger paths matches that
# source.  An artifact stays up to date exactly when some owning leg covers
# all of its sources: that leg re-runs on every source change, rebuilds the
# artifact and commits the result.  A recipe product missing from a commit
# list is built by CI and then thrown away -- the committed object keeps its
# old generation while the build stays green (TASKS.md A501/A504).
# ---------------------------------------------------------------------


def _read_text(path):
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


def _pattern_to_regex(pattern):
    """GitHub path filter -> regex: '**' spans directories, '*' does not."""
    out = []
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if c == "*":
            if pattern[i:i + 2] == "**":
                if pattern[i:i + 3] == "**/":
                    out.append("(?:.*/)?")
                    i += 3
                else:
                    out.append(".*")
                    i += 2
                continue
            out.append("[^/]*")
            i += 1
            continue
        if c == "?":
            out.append("[^/]")
            i += 1
            continue
        out.append(re.escape(c))
        i += 1
    return re.compile("^" + "".join(out) + "$")


def _extract_trigger_paths(text):
    """Every path filter declared under a `paths:` key (push and pull_request)."""
    patterns = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = re.match(r"^(\s*)paths:\s*(.*)$", lines[i])
        if not m:
            i += 1
            continue
        indent = len(m.group(1))
        rest = m.group(2).strip()
        if rest.startswith("["):
            patterns.extend(re.findall(r"['\"]([^'\"]+)['\"]", rest))
            i += 1
            continue
        i += 1
        while i < len(lines):
            item = lines[i]
            if not item.strip():
                i += 1
                continue
            if len(item) - len(item.lstrip()) <= indent:
                break
            m2 = re.match(r"^\s*-\s*(.+?)\s*$", item)
            if m2:
                patterns.append(m2.group(1).strip().strip("'\""))
            i += 1
    return patterns


def _extract_shell_vars(text):
    return {m.group(1): m.group(2)
            for m in re.finditer(r"\$\{?(\w+)\}?\s*=\s*['\"]([^'\"]+)['\"]", text)}


def _extract_add_patterns(text):
    """Path tokens handed to `git add` anywhere in the workflow."""
    patterns = []
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if "git add" not in line:
            continue
        chunk = line
        j = i
        # A commit list continues with a backslash (sh) or a backtick (PowerShell).
        while j + 1 < len(lines) and chunk.rstrip().endswith(("\\", "`")):
            j += 1
            chunk = chunk.rstrip()[:-1] + " " + lines[j].strip()
        body = chunk[chunk.find("git add") + len("git add"):]
        body = re.split(r"[;|]", body)[0]
        body = re.sub(r"(?:^|\s)(?:-f|--force)(?=\s|$)", " ", body)
        for quoted, single, bare in re.findall(r'"([^"]*)"|\'([^\']*)\'|(\S+)', body):
            token = quoted or single or bare
            if token and "/" in token:
                patterns.append(token)
    return patterns


def _expand_add_pattern(pattern, variables):
    def sub_var(m):
        return variables.get(m.group(1), m.group(0))
    pattern = re.sub(r"\$\{(\w+)\}", sub_var, pattern)
    pattern = re.sub(r"\$(\w+)", sub_var, pattern)
    pattern = re.sub(r"\$\{\{[^}]*\}\}", "*", pattern)
    if any(ch in pattern for ch in "*?["):
        return [p.replace("\\", "/") for p in glob.glob(pattern)]
    return [pattern.replace("\\", "/")] if os.path.exists(pattern) else []


def ci_legs():
    """The CI legs that rebuild committed artifacts, with their trigger paths."""
    legs = []
    for wf in sorted(glob.glob(".github/workflows/*.yml") +
                     glob.glob(".github/workflows/*.yaml")):
        text = _read_text(wf)
        variables = _extract_shell_vars(text)
        adds = set()
        for pattern in _extract_add_patterns(text):
            adds.update(_expand_add_pattern(pattern, variables))
        if not adds:
            continue
        legs.append({
            "workflow": os.path.basename(wf),
            "triggers": [_pattern_to_regex(p) for p in _extract_trigger_paths(text)],
            "adds": adds,
        })
    return legs


def _leg_covers(leg, source):
    return any(rx.match(source) for rx in leg["triggers"])


def main():
    if "--rebuild" in sys.argv:
        return do_rebuild()
    group = "all"
    for arg in sys.argv[1:]:
        if arg.startswith("--group="):
            group = arg.split("=", 1)[1]
        elif arg == "--verify":
            pass
        else:
            print(f"usage: {sys.argv[0]} [--group=runtime|gui|all] [--verify]")
            return 2

    all_paths = set()
    for artifact, sources, kind in ARTIFACTS:
        if group != "all" and kind != group:
            continue
        all_paths.add(artifact)
        all_paths.update(sources)
    preload_commit_times(all_paths)

    stale = 0
    stale_list = []
    legs = ci_legs()
    owners = {}
    for leg in legs:
        for artifact in leg["adds"]:
            owners.setdefault(artifact, []).append(leg)
    for artifact, sources, kind in ARTIFACTS:
        if group != "all" and kind != group:
            continue
        built = last_commit(artifact)
        if built is None:
            print(f"skip  {artifact} (not in the repo)")
            continue
        newer = {s: t for s in sources
                 for t in [last_commit(s)] if t and t > built}
        if kind == "runtime":
            # A CI-owned artifact is kept current by its leg, not by dates:
            # the leg rebuilds it on every source change and commits the
            # result, so the commit date is not evidence of anything.
            owning = owners.get(artifact, [])
            if not owning:
                stale += 1
                print(f"STALE {artifact}")
                print("        no CI leg rebuilds it: add it to a leg's commit list")
                continue
            uncovered = [s for s in sources
                         if not any(_leg_covers(leg, s) for leg in owning)]
            if uncovered:
                stale += 1
                print(f"STALE {artifact}")
                print(f"        owner leg ({', '.join(l['workflow'] for l in owning)}) "
                      f"does not re-trigger on: {', '.join(uncovered)}")
                continue
            names = ", ".join(sorted({leg["workflow"] for leg in owning}))
            print(f"ok    {artifact} (owned by {names})")
            if newer:
                print(f"        {len(newer)} source(s) newer than the artifact commit; "
                      f"that leg rebuilds it")
            continue
        if not newer:
            print(f"ok    {artifact}")
            continue
        stale += 1
        stale_list.append((artifact, newer))
        print(f"STALE {artifact}")
        for src, when in sorted(newer.items(), key=lambda p: -p[1]):
            print(f"        behind {src} by {(when - built) // 86400} day(s)")
    if "--verify" in sys.argv:
        print("\nverifying date-stale artifacts by byte-comparing a fresh rebuild...")
        stale = do_verify(stale_list)
        print(f"(verify verdicts above replace the date findings)")
    if stale:
        print(f"\n{stale} artifact(s) need a rebuild on their own platform.")
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
