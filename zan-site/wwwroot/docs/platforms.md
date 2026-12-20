# Platform support

Reviewed on 2026-12-09. Compilation, execution, graphics and distribution are separate capabilities. Check each one for your target.

Run `zanc --list-targets` to see what your installed toolchain supports.

## Windows

**Primary desktop and development target** · x64 / ARM64

Native desktop apps, games and compiler development with a bundled SDK and D3D12 acceleration.

- Compile: Native and self-hosted builds with bundled LLD and MinGW CRT. No separate LLVM or Clang setup.
- Run: Run PE binaries with threads and IOCP coroutine workers.
- GUI: Win32, D3D12 2D with ClearType and dirty rectangles, OpenGL or D3D12 3D, WebView2, CEF, Firefox and async file dialogs.
- Ship: Ship an .exe. Publishing prunes code and collects active drivers. GUI apps use the Windows subsystem.
- Notes: 64-bit only; no x86-32 target.

## Linux

**Static servers and desktop graphics** · x64 / ARM64 (glibc and musl)

Build servers, containers, CLI tools and desktop apps. Cross-compile a static musl ELF without a system libc dependency.

- Compile: Cross-compile and link for x64 or ARM64. Use --target linux-musl for a static ELF.
- Run: Multiple workers use epoll for HTTP/2, WebSocket, MQTT and background services.
- GUI: X11 or XWayland with OpenGL or Vulkan, WebKitGTK and native file dialogs.
- Ship: Ship a static or dynamic ELF in a container or on an edge node.
- Notes: GUI apps need an X11 or XWayland display and graphics drivers.

## macOS

**Cocoa and Metal 3** · x64 / Apple Silicon (ARM64) · macOS 11+

Cross-link Mach-O programs with Cocoa windows, Metal 3 and WKWebView.

- Compile: Build, link and ad hoc sign for x64 or Apple Silicon.
- Run: kqueue workers support the SysV x86_64 and AAPCS64 C ABIs.
- GUI: NSWindow, Metal 3, WKWebView and asynchronous native file dialogs.
- Ship: Mach-O executable or .app bundle.
- Notes: Follow Apple signing and notarization requirements for distribution.

## Android

**Native APK packaging** · x64 / ARM64 · API 28+

Compile and package an Android app with APK v2 signing implemented in Zan.

- Compile: Build a CLI ELF, GUI libmain.so or use zanc --target android-arm64 --emit-apk.
- Run: NativeActivity with touch, IME, Chinese text layout and MediaCodec decoding.
- GUI: NativeActivity, EGL, OpenGL ES, FreeType and Android WebView.
- Ship: Installable .apk with ECDSA P-256 debug signing. Configure ZAN_ANDROID_KEYSTORE for release signing.
- Notes: Store distribution requires production credentials and Android permission declarations.

## iOS

**UIKit and IPA packaging** · ARM64 · iOS 14+

Cross-compile for iPhone and iPad with UIKit, CoreText and --emit-ipa.

- Compile: Build ARM64 Mach-O and package with --emit-ipa or -o app.ipa. Set a bundle ID and app name.
- Run: Native ARM64 code with safe areas, touch and AVFoundation or VideoToolbox decoding.
- GUI: UIWindow, UIViewController, CoreText and Metal.
- Ship: Generate an .ipa and metadata directory.
- Notes: Device distribution and the App Store require Apple signing and provisioning profiles.

## OpenHarmony

**HAP packaging in Zan** · x64 / ARM64

Build a static CLI ELF, an XComponent GUI or a HAP with --emit-hap.

- Compile: Use --emit-lib for a shared library, or --emit-hap / -o app.hap for NAPI registration, libentry.so and a HAP shell linked by ld.lld.
- Run: Native code integrates with the XComponent render loop and touch events.
- GUI: XComponent, NativeWindow and EGL.
- Ship: Ship a .hap or integrate a shared library in an ArkTS project.
- Notes: Public releases require application signing.

## WebAssembly

**WASI and browser hosts** · wasm32 / WASI

Compile computation, application logic and UI to .wasm for browsers, Node WASI and mini apps.

- Compile: The wasm32 target supports computation, files, exceptions and cooperative async yield.
- Run: Use Node WASI, modern browsers or a WebAssembly mini app host.
- GUI: The zan_env JavaScript bridge handles canvas rendering and fonts.
- Ship: Include a .wasm module in your frontend or mini app.
- Notes: Single-threaded. Native sockets depend on the host sandbox.

## RISC-V and embedded targets

`linux-riscv64` (alias `riscv64`) supports static musl linking on Linux. The bare-metal target `riscv32` (alias `esp32c3`) produces ELF32 objects for external startup code and linking.

Target names: `win-x64`, `win-arm64`, `linux-x64`, `linux-musl`, `linux-arm64`, `macos-x64`, `macos-arm64`, `wasm32`, `linux-riscv64`, `riscv64`, `riscv32`, `esp32c3`, `android-x64`, `android-arm64`, `ohos-x64`, `ohos-arm64`, `ios-arm64`

See [Toolchain and delivery](tooling.md) for commands and [Native interop](interop.md) for platform APIs.

## Sources

`src/compiler/Base/TargetSpec.zan`, `src/compiler/Packaging/`, `docs/ZANC_CLI.md`, `src/drivers/` and `zan-site/src/capabilities.js`.
