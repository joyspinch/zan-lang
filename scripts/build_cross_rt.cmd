@echo off
rem Windows companion to build_linux_rt.sh + build_macos_rt.sh: rebuilds the
rem committed cross-target runtime objects with zig cc. Those .sh scripts need a
rem POSIX shell, and the WSL bash on a Windows box cannot drive the Windows
rem zig.exe (it hands it /mnt/... paths), so keep this in step with them.
rem
rem   scripts\build_cross_rt.cmd [path-to-zig.exe]
rem
rem Run it after touching src\runtime_c\rt_{io,sync,file,timer}.c -- a stale object
rem fails the cross link with an undefined runtime symbol (a program compiled
rem for --target linux-x64 wanting zan_co_live_add, say), not with a warning.
rem Verify with: python scripts\check_toolchain_stale.py
setlocal
set ZIG=%~1
if "%ZIG%"=="" set ZIG=zig
set RT=src\runtime
set DRV=src\drivers_c
set TP=src\third_party_c
set ACCEL=src\accel_c
set EMBED=src\embed_c
where %ZIG% >nul 2>nul || if not exist "%ZIG%" (
  echo zig not found: pass the path to zig.exe as the first argument
  exit /b 1
)

for %%P in (linux-musl:x86_64 linux-arm64:aarch64 linux-riscv64:riscv64) do (
  for /f "tokens=1,2 delims=:" %%A in ("%%P") do (
    if not exist toolchain\%%A mkdir toolchain\%%A
    "%ZIG%" cc -target %%B-linux-musl -g0 -DZAN_IO_STACKLESS_ONLY -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c    -o toolchain\%%A\zanrt_io.o    || exit /b 1
    "%ZIG%" cc -target %%B-linux-musl -g0 -DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c -o toolchain\%%A\zanrt_io_mt.o || exit /b 1
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync.c  -o toolchain\%%A\zanrt_sync.o  || exit /b 1
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\%%A\zanrt_file.o  || exit /b 1
    rem 128-bit Decimal runtime: programs that reach System.Numerics reference
    rem __zan_decimal_*, and the cross link injects this object for them.
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_decimal.c -o toolchain\%%A\zanrt_decimal.o || exit /b 1
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\%%A\zanrt_timer.o || exit /b 1
"%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\%%A\zanrt_crash.o || exit /b 1
    rem One archive member per feature, matching the host and POSIX recipes.
    if exist toolchain\%%A\libzancrypto.a del /q toolchain\%%A\libzancrypto.a
    for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
      "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      "%ZIG%" ar rcs toolchain\%%A\libzancrypto.a toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      del /q toolchain\%%A\zan_crypto_%%~nC.o
    )
    rem Embedded-resource API + decoder: GUI programs pull skins/icons through
    rem the auto-embed path, so the cross link injects these two objects.
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -I %RT% -I %EMBED% -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_embed_api.c -o toolchain\%%A\zan_embed_api.o || exit /b 1
    "%ZIG%" cc -target %%B-linux-musl -g0 -std=c11 -fPIC -O2 -ffunction-sections -fdata-sections -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS -I src\common_c -c %EMBED%\zan_inflate.c -o toolchain\%%A\zan_inflate.o || exit /b 1
    echo built toolchain\%%A
  )
)

rem -target <arch>-macos.11.0 stamps LC_BUILD_VERSION minos 11.0 to match the
rem -platform_version zanc passes to ld64.lld.
for %%P in (arm64:aarch64 x64:x86_64) do (
  for /f "tokens=1,2 delims=:" %%A in ("%%P") do (
    if not exist toolchain\macos\%%A mkdir toolchain\macos\%%A
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -DZAN_IO_STACKLESS_ONLY -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c -o toolchain\macos\%%A\zanrt_io.o || exit /b 1
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c -o toolchain\macos\%%A\zanrt_io_mt.o || exit /b 1
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync.c  -o toolchain\macos\%%A\zanrt_sync.o  || exit /b 1
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\macos\%%A\zanrt_file.o  || exit /b 1
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\macos\%%A\zanrt_timer.o || exit /b 1
"%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\macos\%%A\zanrt_crash.o || exit /b 1
    rem 128-bit Decimal runtime: programs that reach System.Numerics reference
    rem __zan_decimal_*, and the cross link injects this object for them.
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_decimal.c -o toolchain\macos\%%A\zanrt_decimal.o || exit /b 1
    rem One archive member per feature, matching the host and POSIX recipes.
    if exist toolchain\macos\%%A\libzancrypto.a del /q toolchain\macos\%%A\libzancrypto.a
    for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
      "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\macos\%%A\zan_crypto_%%~nC.o || exit /b 1
      "%ZIG%" ar rcs toolchain\macos\%%A\libzancrypto.a toolchain\macos\%%A\zan_crypto_%%~nC.o || exit /b 1
      del /q toolchain\macos\%%A\zan_crypto_%%~nC.o
    )
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -I %DRV% -I %TP% -O2 -ffunction-sections -fdata-sections -c %DRV%\gui\gui_compat_mac.c -o toolchain\macos\%%A\zanrt_gui.o || exit /b 1
    rem Embedded-resource API + decoder for the auto-embed path (GUI skins/icons).
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -I %RT% -I %EMBED% -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_embed_api.c -o toolchain\macos\%%A\zan_embed_api.o || exit /b 1
    "%ZIG%" cc -target %%B-macos.11.0 -g0 -std=c11 -fPIC -O2 -ffunction-sections -fdata-sections -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS -I src\common_c -c %EMBED%\zan_inflate.c -o toolchain\macos\%%A\zan_inflate.o || exit /b 1
    echo built toolchain\macos\%%A
  )
)

rem iOS. The ios os-tag wires no libc headers (unlike macos), so the runtime
rem objects hand in zig's bundled Darwin set (any-macos-any); the .14.0 suffix
rem matches the objects' LC_BUILD_VERSION. Build the complete UIKit GUI runtime.
if not exist toolchain\ios\arm64 mkdir toolchain\ios\arm64
set ZROOT=
for /f "delims=" %%Z in ('where "%ZIG%" 2^>nul') do set "ZROOT=%%~dpZ"
if not defined ZROOT for %%Z in ("%ZIG%") do set "ZROOT=%%~dpZ"
set "IOSHDR=%ZROOT%lib\libc\include\any-macos-any"
if not exist "%IOSHDR%\pthread.h" (
  echo iOS Darwin headers not found next to Zig: "%IOSHDR%"
  exit /b 1
)
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -DZAN_GUI_IOS -DZAN_GUI_STATIC -I %RT% -I %DRV% -O2 -ffunction-sections -fdata-sections -c %DRV%\gui\gui_runtime.c -o toolchain\ios\arm64\zanrt_gui.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=gnu11 -fPIC -DZAN_IMAGE_STATIC -I %RT% -I %DRV% -I %TP% -I %TP%\libwebp\src -O2 -ffunction-sections -fdata-sections -c %DRV%\image\zan_image.c -o toolchain\ios\arm64\zanrt_image.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=gnu11 -fPIC -DZAN_AUDIO_STATIC -I %RT% -I %DRV% -I %TP% -O2 -ffunction-sections -fdata-sections -c %DRV%\audio\zan_audio.c -o toolchain\ios\arm64\zanrt_audio.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=gnu11 -fPIC -DZAN_VIDEO_STATIC -I %RT% -I %DRV% -O2 -ffunction-sections -fdata-sections -c %DRV%\video\zan_video.c -o toolchain\ios\arm64\zanrt_video.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -DZAN_IO_STACKLESS_ONLY -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c    -o toolchain\ios\arm64\zanrt_io.o    || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c -o toolchain\ios\arm64\zanrt_io_mt.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync.c  -o toolchain\ios\arm64\zanrt_sync.o  || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\ios\arm64\zanrt_file.o  || exit /b 1
rem 128-bit Decimal runtime: programs that reach System.Numerics reference
rem __zan_decimal_*, and the iOS link injects this object for them.
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_decimal.c -o toolchain\ios\arm64\zanrt_decimal.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\ios\arm64\zanrt_timer.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\ios\arm64\zanrt_crash.o || exit /b 1
rem One archive member per feature, including the iOS Mach-O target.
if exist toolchain\ios\arm64\libzancrypto.a del /q toolchain\ios\arm64\libzancrypto.a
for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
  "%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\ios\arm64\zan_crypto_%%~nC.o || exit /b 1
  "%ZIG%" ar rcs toolchain\ios\arm64\libzancrypto.a toolchain\ios\arm64\zan_crypto_%%~nC.o || exit /b 1
  del /q toolchain\ios\arm64\zan_crypto_%%~nC.o
)
rem Embedded-resource API + decoder for the auto-embed path (GUI skins/icons),
rem same pair the linux/macos/android blocks above build.
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -I %RT% -I %EMBED% -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_embed_api.c -o toolchain\ios\arm64\zan_embed_api.o || exit /b 1
"%ZIG%" cc -target aarch64-ios.14.0 -I "%IOSHDR%" -g0 -std=c11 -fPIC -O2 -ffunction-sections -fdata-sections -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS -I src\common_c -c %EMBED%\zan_inflate.c -o toolchain\ios\arm64\zan_inflate.o || exit /b 1
echo built toolchain\ios\arm64

rem wasm32 (WASI): single-threaded, so no rt_io / rt_sync -- the wasm link
rem rejects those programs before the object would be needed (see the
rem wasm_obj_refs_any gates). The wasm, file and timer runtime objects are
rem linked into every program.
rem zanrt_ehtag.o is NOT built here: it needs mozbuild clang's wasm EH backend
rem (zig's clang fails the same compile). Recipe:
rem   <mozbuild>\clang\bin\clang.exe --target=wasm32-unknown-wasi ^
rem     -fexceptions -mllvm -wasm-enable-eh -O2 -c ^
rem     toolchain\wasm32\zanrt_ehtag.c -o toolchain\wasm32\zanrt_ehtag.o
rem It defines the __cpp_exception tag and __cxa_throw for try/catch programs
rem (main.c links it only when wasm_eh_used).
if not exist toolchain\wasm32 mkdir toolchain\wasm32
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_wasm.c  -o toolchain\wasm32\zanrt_wasm.o  || exit /b 1
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\wasm32\zanrt_file.o  || exit /b 1
rem 128-bit Decimal runtime: programs that reach System.Numerics reference
rem __zan_decimal_*, and the wasm link injects this object for them.
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_decimal.c -o toolchain\wasm32\zanrt_decimal.o || exit /b 1
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\wasm32\zanrt_timer.o || exit /b 1
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\wasm32\zanrt_crash.o || exit /b 1
rem One archive member per feature, matching the host and POSIX recipes.
if exist toolchain\wasm32\libzancrypto.a del /q toolchain\wasm32\libzancrypto.a
for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
  "%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\wasm32\zan_crypto_%%~nC.o || exit /b 1
  "%ZIG%" ar rcs toolchain\wasm32\libzancrypto.a toolchain\wasm32\zan_crypto_%%~nC.o || exit /b 1
  del /q toolchain\wasm32\zan_crypto_%%~nC.o
)
rem Compressed embedded icons/skins need the same decoder as native targets.
"%ZIG%" cc -target wasm32-wasi -g0 -std=c11 -O2 -ffunction-sections -fdata-sections -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -DMINIZ_NO_ARCHIVE_WRITERS -I src\common_c -c %EMBED%\zan_inflate.c -o toolchain\wasm32\zan_inflate.o || exit /b 1
rem GUI core for wasm32: software drawing/text plus the browser window shell
rem (gui_runtime_wasm.c, included under __wasm__). The independent feature
rem objects below are selected by main.c from emitted symbol references;
rem zanrt_game.o additionally needs zanrt_gui.o and zanrt_image.o.
rem zan_gui_wasm_feed remains the JS host's event-injection export.
rem gnu11 exposes clock_gettime for the shell and alloca for stb_vorbis.
rem ZAN_GUI_FREETYPE: proportional text on wasm32. Needs freetype headers
rem (external checkout, e.g. %FREETYPE_INC%) and the prebuilt
rem toolchain\wasm32\libfreetype.a plus the setjmp/ftmodule shims under
rem toolchain\wasm32\freetype-shim (zig's wasi setjmp hard-errors without the
rem wasm EH proposal; the shim stubs it -- trusted UI fonts never enter the
rem untrusted-font validator paths that reach setjmp). When the header tree or
rem the archive is missing, rebuild WITHOUT the define: programs degrade to the
rem 6x10 bitmap font.
rem FreeType headers come from any checkout of firefox/modules/freetype2: an
rem explicit FREETYPE_INC (the include dir) or ZAN_FREETYPE_ROOT (the source
rem root) wins, otherwise probe the usual user-level checkouts. Without either,
rem the object is built for the bitmap-font fallback (no hard-coded drive).
set FT_INC=%FREETYPE_INC%
if "%FT_INC%"=="" if not "%ZAN_FREETYPE_ROOT%"=="" set FT_INC=%ZAN_FREETYPE_ROOT%\include
if "%FT_INC%"=="" if exist "%USERPROFILE%\firefox\modules\freetype2\include\ft2build.h" set FT_INC=%USERPROFILE%\firefox\modules\freetype2\include
if "%FT_INC%"=="" if exist "%HOME%\firefox\modules\freetype2\include\ft2build.h" set FT_INC=%HOME%\firefox\modules\freetype2\include
if "%FT_INC%"=="" if exist "%USERPROFILE%\.mozbuild\firefox\modules\freetype2\include\ft2build.h" set FT_INC=%USERPROFILE%\.mozbuild\firefox\modules\freetype2\include
if "%FT_INC%"=="" echo note: FreeType headers not found; set FREETYPE_INC or ZAN_FREETYPE_ROOT for proportional text on wasm32 (bitmap fallback otherwise)
if exist "%FT_INC%\ft2build.h" if exist toolchain\wasm32\libfreetype.a goto ft_gui
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -I %TP% -O2 -ffunction-sections -fdata-sections -c %DRV%\gui\gui_runtime.c -DZAN_GUI_WASM -DZAN_GUI_STATIC -o toolchain\wasm32\zanrt_gui.o || exit /b 1
goto gui_done
:ft_gui
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -I %TP% -I "%FT_INC%" -I toolchain\wasm32\freetype-shim -O2 -ffunction-sections -fdata-sections -c %DRV%\gui\gui_runtime.c -DZAN_GUI_WASM -DZAN_GUI_STATIC -DZAN_GUI_FREETYPE -o toolchain\wasm32\zanrt_gui.o || exit /b 1
:gui_done
rem Decoder/cache owns stb_image, the vendored libwebp TU and gui_image_svg.c;
rem it has no window, FreeType or GUI dependency.
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -I %TP% -I %TP%\libwebp\src -O2 -ffunction-sections -fdata-sections -c %DRV%\image\zan_image.c -DZAN_IMAGE_STATIC -o toolchain\wasm32\zanrt_image.o || exit /b 1
rem Game consumes the shared graphics context and image cache via their headers.
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -O2 -ffunction-sections -fdata-sections -c %DRV%\game\zan_game.c -DZAN_GAME_STATIC -o toolchain\wasm32\zanrt_game.o || exit /b 1
rem WASI keeps offline WAV/Vorbis APIs and the existing no-device result;
rem zan_audio.c's WASI path must not require desktop pthread/dlopen backends.
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -I %TP% -O2 -ffunction-sections -fdata-sections -c %DRV%\audio\zan_audio.c -DZAN_AUDIO_STATIC -o toolchain\wasm32\zanrt_audio.o || exit /b 1
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -I %DRV% -O2 -ffunction-sections -fdata-sections -c %DRV%\video\zan_video.c -DZAN_VIDEO_STATIC -o toolchain\wasm32\zanrt_video.o || exit /b 1
rem Single-threaded sync equivalents for wasm32 GUI programs (rt_sync_wasm.c):
rem threads run their body synchronously, atomics are plain cells, the shared
rem table degrades to "unavailable", clocks are real. main.c links this next to
rem zanrt_gui.o so GUI-sized stdlib pull-ins (DataTable export, HttpClient
rem timeout plumbing) satisfy zan_thread_/zan_atomic_int_/zan_monotonic_/
rem zan_shared_table_ references without rt_sync.o.
"%ZIG%" cc -target wasm32-wasi -g0 -std=gnu11 -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync_wasm.c -o toolchain\wasm32\zanrt_syncw.o || exit /b 1
echo built toolchain\wasm32

rem Android (bionic): zig cc has no bionic target, so this block needs the
rem Android NDK (set ANDROID_NDK to its root, e.g.
rem %LOCALAPPDATA%\Android\Sdk\ndk\<version>; defaults to the newest under the
rem SDK). API 28 minimum: rt_sync.c uses glob(), which bionic added in 28.
rem bionic has no shm_open -- the __ANDROID__ shim inside rt_sync.c backs it
rem with files under $ZAN_SHM_DIR (default /data/local/tmp). The NDK sysroot
rem subset itself (crtbegin_static.o, crtend_android.o, libc.a, libm.a,
rem libdl.a, libclang_rt.builtins-<arch>-android.a) is copied from
rem <NDK>\sysroot\usr\lib\<triple>\ and
rem <NDK>\lib\clang\<ver>\lib\linux\ into toolchain\android-<arch>\; libc.a is
rem run through llvm-objcopy --decompress-debug-sections (zstd) so any lld
rem links it. main.c never wraps malloc on Android (zanrt_mem.o + --wrap
rem crashes under bionic's TLS bootstrap), so rt_mem is not built here.
rem The NDK Clang driver locates the matching libc++abi.a and libunwind.a.
if "%ANDROID_NDK%"=="" (
  for /d %%D in ("%LOCALAPPDATA%\Android\Sdk\ndk\*") do set ANDROID_NDK=%%D
)
if not exist "%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe" (
  echo Android NDK not found: set ANDROID_NDK to the NDK root directory
  exit /b 1
)
set NDKBIN=%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\bin
for %%P in (android-x64:x86_64 android-arm64:aarch64) do (
  for /f "tokens=1,2 delims=:" %%A in ("%%P") do (
    if not exist toolchain\%%A mkdir toolchain\%%A
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -DZAN_IO_STACKLESS_ONLY -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c    -o toolchain\%%A\zanrt_io.o    || exit /b 1
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync.c  -o toolchain\%%A\zanrt_sync.o  || exit /b 1
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\%%A\zanrt_file.o  || exit /b 1
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\%%A\zanrt_timer.o || exit /b 1
"%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\%%A\zanrt_crash.o || exit /b 1
    rem One archive member per feature, matching the host and POSIX recipes.
    if exist toolchain\%%A\libzancrypto.a del /q toolchain\%%A\libzancrypto.a
    for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
      "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      "%NDKBIN%\llvm-ar.exe" rcs toolchain\%%A\libzancrypto.a toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      del /q toolchain\%%A\zan_crypto_%%~nC.o
    )
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_decimal.c -o toolchain\%%A\zanrt_decimal.o || exit /b 1
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -I %RT% -I %EMBED% -I src\common_c -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_embed_api.c -o toolchain\%%A\zan_embed_api.o || exit /b 1
    "%NDKBIN%\clang.exe" --sysroot="%ANDROID_NDK%\toolchains\llvm\prebuilt\windows-x86_64\sysroot" -target %%B-linux-android28 -g0 -std=c11 -fPIC -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -I %RT% -I src\common_c -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_inflate.c -o toolchain\%%A\zan_inflate.o || exit /b 1
    for %%L in (libc++abi.a libunwind.a) do (
      call :copy_android_archive %%B-linux-android28 %%L "toolchain\%%A" || exit /b 1
    )
    echo built toolchain\%%A
  )
)

rem OpenHarmony (OHOS): set OHOS_NDK to the SDK root containing native\.
rem Clang uses the OHOS triple and the musl sysroot under native\.
rem The __OHOS__ shim inside rt_sync.c backs shared tables with files under
rem $ZAN_SHM_DIR (default /data/local/tmp).
rem The bundled crt1.o, crti.o, crtn.o and libc.a come from the target's
rem sysroot\usr\lib directory. The compiler-rt objects and builtins archive
rem come from Clang's resource directory, and libunwind.a from llvm\lib.
rem This recipe also copies the target's libc++abi.a from llvm\lib and the
rem sysroot's empty libdl.a and libpthread.a. The latter satisfy the ELF
rem dependent library names in libunwind.a and libc++abi.a. OHOS libc.a
rem supplies the symbols. The bundled copies use Native SDK 26.0.0.105.
rem The NDK's libEGL.so, libGLESv3.so and libfreetype.so also enable the
rem separate HAP GUI link.
rem NDK-free fallback (automated below): without OHOS_NDK the build delegates
rem to scripts\build_ohos_rt_zig.sh, which rebuilds the same objects with zig
rem (its bundled musl supplies the headers; -D__OHOS__ re-adds the OS
rem define, arm64 timer uses -mcpu=generic+sha2). Objects link clean against
rem the committed OHOS musl libc.a subset -- proven 2026-10-02, see TASKS.md
rem B-ID44/B-ID53. Swap back to NDK clang when the SDK is available.
if "%OHOS_NDK%"=="" set OHOS_NDK=%ZAN_OHOS_SDK%
if exist "%OHOS_NDK%\native\llvm\bin\clang.exe" goto :ohos_ndk
echo OHOS NDK not found - falling back to scripts\build_ohos_rt_zig.sh
rem zig's bundled musl supplies the headers; -D__OHOS__ re-adds the OS
rem define (file-backed shm shim in rt_sync.c); arm64 timer uses
rem -mcpu=generic+sha2. Objects link clean against the committed OHOS musl
rem libc.a subset -- proven 2026-10-02, see TASKS.md B-ID44/B-ID53. Swap
rem back to NDK clang when the SDK is available.
rem ZIGFWD must be set OUTSIDE a parenthesized block: %-expansion inside a
rem block reads the parse-time value (empty here), a classic cmd trap.
set ZIGFWD=%ZIG:\=/%
bash scripts/build_ohos_rt_zig.sh "%ZIGFWD%" || exit /b 1
goto :ohos_done
:ohos_ndk
set OHOSBIN=%OHOS_NDK%\native\llvm\bin
set OHOSSYS=%OHOS_NDK%\native\sysroot
for %%P in (ohos-x64:x86_64-linux-ohos ohos-arm64:aarch64-linux-ohos) do (
  for /f "tokens=1,2 delims=:" %%A in ("%%P") do (
    if not exist toolchain\%%A mkdir toolchain\%%A
    copy /y "%OHOSBIN%\..\lib\%%B\libc++abi.a" "toolchain\%%A\libc++abi.a" >nul || exit /b 1
    for %%L in (libdl.a libpthread.a) do (
      copy /y "%OHOSSYS%\usr\lib\%%B\%%L" "toolchain\%%A\%%L" >nul || exit /b 1
    )
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -DZAN_IO_STACKLESS_ONLY -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_io.c    -o toolchain\%%A\zanrt_io.o    || exit /b 1
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_sync.c  -o toolchain\%%A\zanrt_sync.o  || exit /b 1
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_file.c  -o toolchain\%%A\zanrt_file.o  || exit /b 1
    rem arm64: OHOS clang 15's arm_neon.h declares the FEAT_SHA2 intrinsics
    rem (rt_hw_accel.c's SHA-256 kernel) only under a TU-level feature macro
    rem -- the target("sha2") attribute enables codegen but not the header
    rem guard -- so the timer object needs -march. Handled after the loop;
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_timer.c -o toolchain\%%A\zanrt_timer.o || if "%%A"=="ohos-x64" exit /b 1
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -O2 -ffunction-sections -fdata-sections -c %RT%\rt_crash.c -o toolchain\%%A\zanrt_crash.o || if "%%A"=="ohos-x64" exit /b 1
    rem One archive member per feature. OHOS clang 15 needs its ARM crypto
    rem header macro only for the hash implementation, never for CPU dispatch.
    if exist toolchain\%%A\libzancrypto.a del /q toolchain\%%A\libzancrypto.a
    for %%C in ("%ACCEL%\hw\rt_hw_*.c") do (
      if "%%A/%%~nC"=="ohos-arm64/rt_hw_hash" (
        "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -march=armv8-a+crypto -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      ) else (
        "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -I %ACCEL% -O2 -ffunction-sections -fdata-sections -c "%%~fC" -o toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      )
      "%OHOSBIN%\llvm-ar.exe" rcs toolchain\%%A\libzancrypto.a toolchain\%%A\zan_crypto_%%~nC.o || exit /b 1
      del /q toolchain\%%A\zan_crypto_%%~nC.o
    )
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -I %RT% -I %EMBED% -I src\common_c -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_embed_api.c -o toolchain\%%A\zan_embed_api.o || exit /b 1
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -DMINIZ_NO_ARCHIVE_APIS -DMINIZ_NO_ZIP_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -I %RT% -I src\common_c -O2 -ffunction-sections -fdata-sections -c %EMBED%\zan_inflate.c -o toolchain\%%A\zan_inflate.o || exit /b 1
    rem zap_main.o is the HAP XComponent shell adapter zanc puts at the head
    rem of every ohos -shared link; the source is arch-independent and lives
    rem next to the x64 subset (the first arch that shipped it).
    "%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target %%B -g0 -std=c11 -fPIC -O2 -ffunction-sections -fdata-sections -c toolchain\ohos-x64\zap_main.c -o toolchain\%%A\zap_main.o || exit /b 1
    rem The OHOS GUI driver is a prebuilt archive that calls EGL/GLES and
    rem FreeType directly, so the link needs the NDK's own libraries. Copy
    rem them out of the sysroot -- the device supplies the real ones at run
    rem time, the link only needs them to satisfy the symbols. The old
    rem "empty stub" .so files (scripts\ohos_stub.c) exported nothing and
    rem could not satisfy a single one of them (TASKS.md A503).
    for %%L in (libEGL.so libGLESv3.so libfreetype.so) do (
      if exist "%OHOSSYS%\usr\lib\%%B\%%L" (
        copy /y "%OHOSSYS%\usr\lib\%%B\%%L" toolchain\%%A\%%L >nul || exit /b 1
      ) else (
        echo note: %OHOSSYS%\usr\lib\%%B\%%L not in the OHOS NDK -- the OHOS GUI
        echo       cross link will refuse to run without it (scripts\ohos_stub.c
        echo       is gone; see TASKS.md A503)
      )
    )
    echo built toolchain\%%A
  )
)
rem The arm64 timer rebuild promised in the loop: -march turns on the TU-level
rem crypto feature macro so arm_neon.h declares the SHA-2 intrinsics. Runtime
rem dispatch is unaffected -- the HWCAP_SHA2 gate plus KAT still decide per CPU.
"%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target aarch64-unknown-linux-ohos -g0 -std=c11 -fPIC -march=armv8-a+crypto -I %RT% -O2 -c %RT%\rt_timer.c -o toolchain\ohos-arm64\zanrt_timer.o || exit /b 1
"%OHOSBIN%\clang.exe" --sysroot="%OHOSSYS%" -target aarch64-unknown-linux-ohos -g0 -std=c11 -fPIC -march=armv8-a+crypto -I %RT% -O2 -c %RT%\rt_crash.c -o toolchain\ohos-arm64\zanrt_crash.o || exit /b 1
echo built toolchain\ohos-arm64\zanrt_timer.o +crypto

:ohos_done
exit /b 0

:copy_android_archive
for /f "delims=" %%F in ('"%NDKBIN%\clang.exe" -target %~1 --print-file-name %~2') do (
  if not "%%F"=="%~2" if exist "%%F" (
    copy /y "%%~fF" "%~3\%~2" >nul || exit /b 1
    exit /b 0
  )
)
echo error: %~1 NDK archive %~2 not found 1>&2
exit /b 1
