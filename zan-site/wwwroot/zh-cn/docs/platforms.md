# 平台支持

核对日期：2026-12-09。下列内容按编译、运行、图形界面与交付四个维度说明各目标平台的原生支持情况。

在本机执行 `zanc --list-targets` 可查看当前工具链支持的全部目标架构。

## Windows

**主力桌面与开发平台** · x64 / ARM64

桌面原生应用、游戏、工具链与自举开发的主力平台，提供 D3D12 原生 2D/3D 硬件加速与开箱即用 SDK。

- 编译：原生编译与纯 Zan 自举完整支持，内置 LLD 与 MinGW CRT，无需单独安装 LLVM/Clang。
- 运行：原生 PE 可执行文件直接运行，支持多线程与多 worker 协程调度（IOCP）。
- GUI：Win32 窗口、原生 D3D12 2D 后端（双源 ClearType / 脏矩形）与 OpenGL/D3D12 3D，配套 WebView2 / CEF / Firefox 浏览器包与异步原生文件对话框。
- 交付：直接产出 Windows .exe；--publish 自动闭世界裁剪并按需装运活跃原生驱动，GUI 应用自动识别 windows 子系统。
- 说明：仅面向 64 位目标（无 32 位 x86 目标）。

## Linux

**服务端静态 ELF 与桌面图形支持** · x64 / ARM64（glibc & musl）

面向高性能原生服务端、容器镜像、CLI 工具与桌面应用，支持交叉编译零 libc 依赖的静态 musl ELF。

- 编译：支持 x64 / ARM64 交叉编译与链接，--target linux-musl 可直接产出静态 musl ELF。
- 运行：多 worker 协程调度原生对接 epoll，适合高并发 HTTP/2、WebSocket、MQTT 与后台服务。
- GUI：X11 / XWayland 原生窗口与 OpenGL / Vulkan 渲染路径，配套 WebKitGTK 网页组件与原生文件对话框。
- 交付：单个静态或动态 ELF 可执行文件，易于直接打包进轻量容器或边缘节点。
- 说明：GUI 应用需要运行环境提供 X11 或 XWayland 显示服务与图形驱动。

## macOS

**原生 Cocoa 与 Metal 3 后端** · x64 / Apple Silicon（ARM64）· macOS 11+

Mach-O 原生交叉链接、Cocoa 原生窗口、Metal 3 图形管线与 WKWebView，面向 Mac 的原生交付路径。

- 编译：支持 x64 与 Apple Silicon ARM64 Mach-O 编译链接与 ad-hoc 签名。
- 运行：多 worker 协程调度原生对接 kqueue，完整对齐 SysV x86_64 与 AAPCS64 C ABI。
- GUI：原生 Cocoa / NSWindow、Metal 3 图形后端、WKWebView 与异步原生文件对话框。
- 交付：Mach-O 可执行文件与 .app 应用目录封装。
- 说明：App Store 或对外分发需配合 Apple Developer ID 签名与公证流程。

## Android

**单命令原生 APK 打包** · x64 / ARM64 · API 28+

一条命令将 Zan 源码直接编译并封装为原生 APK，内置纯 Zan APK v2 签名，大幅简化移动端构建链路。

- 编译：支持 CLI ELF、GUI libmain.so 与 zanc --target android-arm64 --emit-apk 一键编包。
- 运行：原生 NativeActivity 运行，支持触控、系统输入法、中文排版与 MediaCodec 硬件解码。
- GUI：NativeActivity / EGL / OpenGL ES / FreeType 原生渲染后端，配套 Android WebView。
- 交付：直接输出可安装 .apk，纯 Zan 编译器内置 ECDSA P-256 APK v2 调试签名；正式发布可通过 ZAN_ANDROID_KEYSTORE 接入正式签名密钥。
- 说明：上架应用商店需配置正式签名证书与所需 Android 权限声明。

## iOS

**原生 UIKit 后端与 IPA 封装** · ARM64 · iOS 14+

面向 iPhone 与 iPad 的 ARM64 原生交叉编译、UIKit 界面后端、CoreText 文本排版与 --emit-ipa 封装。

- 编译：支持 ARM64 Mach-O 编译与 --emit-ipa / -o app.ipa 一键封装（支持指定 bundle ID 与应用名）。
- 运行：原生 ARM64 机器码运行，支持安全区适配、触控事件与 AVFoundation/VideoToolbox 媒体解码。
- GUI：原生 UIWindow / UIViewController、CoreText 排版与 Metal 图形后端。
- 交付：直接输出 .ipa 应用包与元数据目录。
- 说明：真机分发与 App Store 上架需使用 Apple 证书与描述文件签名。

## OpenHarmony

**纯 Zan --emit-hap 一键打包** · x64 / ARM64

面向鸿蒙生态的原生开发路径，支持 CLI 静态 ELF、XComponent 原生 GUI 以及纯 Zan --emit-hap 打包。

- 编译：支持 CLI ELF、GUI 共享库（--emit-lib）与纯 Zan --emit-hap / -o app.hap（libentry.so NAPI 自注册 + HAP 壳，ld.lld 链接）。
- 运行：原生机器码接入鸿蒙运行时，支持 XComponent 渲染循环与触控交互。
- GUI：XComponent / NativeWindow / EGL 原生渲染后端。
- 交付：可直接生成 .hap 包，或以共享库形式无缝集成到现有 ArkTS 工程。
- 说明：正式上架分发需配合鸿蒙应用签名证书流程。

## WebAssembly

**WASI 与浏览器宿主支持** · wasm32 / WASI

将 Zan 计算逻辑、业务内核与界面编译为轻量 .wasm 模块，在浏览器、Node WASI 或小程序宿主中运行。

- 编译：wasm32 目标支持核心计算、文件、异常与 async yield 协作挂起。
- 运行：支持 Node WASI、现代浏览器与小程序 WebAssembly 宿主环境。
- GUI：通过 zan_env JavaScript 宿主桥驱动画布渲染与字体加载。
- 交付：产出 .wasm 模块，直接融入前端或小程序工程。
- 说明：当前为单线程模型，原生套接字能力受宿主沙箱约束。

## RISC-V 与嵌入式目标

`linux-riscv64`（别名 `riscv64`）支持 Linux 静态 musl 链接；`riscv32`（别名 `esp32c3`）面向裸机嵌入式，输出 ELF32 对象文件供外部启动代码与链接器集成。

当前源码配置的目标名称：`win-x64`、`win-arm64`、`linux-x64`、`linux-musl`、`linux-arm64`、`macos-x64`、`macos-arm64`、`wasm32`、`linux-riscv64`、`riscv64`、`riscv32`、`esp32c3`、`android-x64`、`android-arm64`、`ohos-x64`、`ohos-arm64`、`ios-arm64`

命令和发布选项见[工具链与发布](tooling.md)，跨平台原生接口见[原生互操作](interop.md)。

## 核实来源

`src/compiler/Base/TargetSpec.zan`、`src/compiler/Packaging/`、`docs/ZANC_CLI.md`、各平台 `src/drivers/` 实现；站点平台信息统一维护于 `zan-site/src/capabilities.js`。
