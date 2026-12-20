export const differences = [
  {
    "label": "MARKUP → 138 NATIVE CONTROLS",
    "title": "Native controls from HTML and CSS",
    "description": "Zan.Gui.Markup maps HTML/CSS to 138 retained controls accelerated by D3D12, OpenGL, Vulkan or Metal. It supports @layer, light-dark(), env(), includes, navigation and GuiDevTools.",
    "detail": "Add a system WebView, CEF or Firefox only if you need arbitrary pages or JavaScript.",
    "source": "packages/Zan.Gui.Markup/src/Gui/Markup/Html/Html.zan",
    "linkLabel": "Inspect GUI loading"
  },
  {
    "label": "COMPILER-LEVEL BINDING & ADT",
    "title": "Two-way bindings and generic ADTs",
    "description": "The compiler supports Binding<T> assignment, payload types like Option<T> and Result<T, E>, and exhaustive switch matching.",
    "detail": "Bindings and branches are checked statically, without notification boilerplate or reflection proxies.",
    "source": "tests/conformance/binding_sugar.zan",
    "linkLabel": "Inspect the binding tests"
  },
  {
    "label": "ARC WITHOUT LIFETIME TAX",
    "title": "ARC without tracing GC pauses",
    "description": "Objects are freed at zero references. MIR uses selective inlining, escape analysis and 8-byte object pages.",
    "detail": "Debug builds enable --check-leaks and --arc-guard. At exit, follow orphan cycles through fields, collections and captured values.",
    "source": "src/compiler/Mir/ArcOptPass.zan",
    "linkLabel": "Explore ARC diagnostics"
  },
  {
    "label": "EXACT NAMESPACE PRUNING",
    "title": "Exact namespace imports",
    "description": "The standard library and packages ship as source. Using X loads files that declare X, not X.Y.",
    "detail": "Release builds prune code, fold identical functions and collect active drivers.",
    "source": "src/compiler/Sema/NamespaceIndex.zan",
    "linkLabel": "Explore pruning and publishing"
  },
  {
    "label": "SELF-HOSTED FULL-STACK TOOLCHAIN",
    "title": "A self-hosted toolchain",
    "description": "The compiler, runtime, native drivers, LSP and DAP are implemented in Zan. Build static musl ELF or package mobile apps with --emit-apk, --emit-ipa and --emit-hap.",
    "detail": "Windows GUI apps select the windowed subsystem. Android debug packages use built-in ECDSA P-256 v2 signing.",
    "source": "src/compiler/Driver/CompilerPipeline.zan",
    "linkLabel": "Explore the build pipeline"
  },
  {
    "label": "EVIDENCE-FIRST AI WORKFLOW",
    "title": "AI tools backed by source",
    "description": "Use the offline --api index, zan-mcp and structured diagnostics to check generated code against real implementations.",
    "detail": "Find signatures with zan_start_here and zan_api_search. Compile and run, then check zan_gui_snapshot and diagnostic codes.",
    "source": "tools/mcp_server/McpServer.zan",
    "linkLabel": "Explore MCP tools"
  }
];
export const platforms = [
  {
    "id": "windows",
    "title": "Windows",
    "status": "Primary desktop and development target",
    "arch": "x64 / ARM64",
    "description": "Native desktop apps, games and compiler development with a bundled SDK and D3D12 acceleration.",
    "compile": "Native and self-hosted builds with bundled LLD and MinGW CRT. No separate LLVM or Clang setup.",
    "run": "Run PE binaries with threads and IOCP coroutine workers.",
    "gui": "Win32, D3D12 2D with ClearType and dirty rectangles, OpenGL or D3D12 3D, WebView2, CEF, Firefox and async file dialogs.",
    "ship": "Ship an .exe. Publishing prunes code and collects active drivers. GUI apps use the Windows subsystem.",
    "limit": "64-bit only; no x86-32 target."
  },
  {
    "id": "linux",
    "title": "Linux",
    "status": "Static servers and desktop graphics",
    "arch": "x64 / ARM64 (glibc and musl)",
    "description": "Build servers, containers, CLI tools and desktop apps. Cross-compile a static musl ELF without a system libc dependency.",
    "compile": "Cross-compile and link for x64 or ARM64. Use --target linux-musl for a static ELF.",
    "run": "Multiple workers use epoll for HTTP/2, WebSocket, MQTT and background services.",
    "gui": "X11 or XWayland with OpenGL or Vulkan, WebKitGTK and native file dialogs.",
    "ship": "Ship a static or dynamic ELF in a container or on an edge node.",
    "limit": "GUI apps need an X11 or XWayland display and graphics drivers."
  },
  {
    "id": "macos",
    "title": "macOS",
    "status": "Cocoa and Metal 3",
    "arch": "x64 / Apple Silicon (ARM64) · macOS 11+",
    "description": "Cross-link Mach-O programs with Cocoa windows, Metal 3 and WKWebView.",
    "compile": "Build, link and ad hoc sign for x64 or Apple Silicon.",
    "run": "kqueue workers support the SysV x86_64 and AAPCS64 C ABIs.",
    "gui": "NSWindow, Metal 3, WKWebView and asynchronous native file dialogs.",
    "ship": "Mach-O executable or .app bundle.",
    "limit": "Follow Apple signing and notarization requirements for distribution."
  },
  {
    "id": "android",
    "title": "Android",
    "status": "Native APK packaging",
    "arch": "x64 / ARM64 · API 28+",
    "description": "Compile and package an Android app with APK v2 signing implemented in Zan.",
    "compile": "Build a CLI ELF, GUI libmain.so or use zanc --target android-arm64 --emit-apk.",
    "run": "NativeActivity with touch, IME, Chinese text layout and MediaCodec decoding.",
    "gui": "NativeActivity, EGL, OpenGL ES, FreeType and Android WebView.",
    "ship": "Installable .apk with ECDSA P-256 debug signing. Configure ZAN_ANDROID_KEYSTORE for release signing.",
    "limit": "Store distribution requires production credentials and Android permission declarations."
  },
  {
    "id": "ios",
    "title": "iOS",
    "status": "UIKit and IPA packaging",
    "arch": "ARM64 · iOS 14+",
    "description": "Cross-compile for iPhone and iPad with UIKit, CoreText and --emit-ipa.",
    "compile": "Build ARM64 Mach-O and package with --emit-ipa or -o app.ipa. Set a bundle ID and app name.",
    "run": "Native ARM64 code with safe areas, touch and AVFoundation or VideoToolbox decoding.",
    "gui": "UIWindow, UIViewController, CoreText and Metal.",
    "ship": "Generate an .ipa and metadata directory.",
    "limit": "Device distribution and the App Store require Apple signing and provisioning profiles."
  },
  {
    "id": "openharmony",
    "title": "OpenHarmony",
    "status": "HAP packaging in Zan",
    "arch": "x64 / ARM64",
    "description": "Build a static CLI ELF, an XComponent GUI or a HAP with --emit-hap.",
    "compile": "Use --emit-lib for a shared library, or --emit-hap / -o app.hap for NAPI registration, libentry.so and a HAP shell linked by ld.lld.",
    "run": "Native code integrates with the XComponent render loop and touch events.",
    "gui": "XComponent, NativeWindow and EGL.",
    "ship": "Ship a .hap or integrate a shared library in an ArkTS project.",
    "limit": "Public releases require application signing."
  },
  {
    "id": "wasi",
    "title": "WebAssembly",
    "status": "WASI and browser hosts",
    "arch": "wasm32 / WASI",
    "description": "Compile computation, application logic and UI to .wasm for browsers, Node WASI and mini apps.",
    "compile": "The wasm32 target supports computation, files, exceptions and cooperative async yield.",
    "run": "Use Node WASI, modern browsers or a WebAssembly mini app host.",
    "gui": "The zan_env JavaScript bridge handles canvas rendering and fonts.",
    "ship": "Include a .wasm module in your frontend or mini app.",
    "limit": "Single-threaded. Native sockets depend on the host sandbox."
  }
];
