# Zan 驱动跨平台核查

2026-12-17，Windows x64 工作区，`build/zanc.exe` 报告 `zanc2 0.1.0`，LLVM 20。核查期间工作区有并行修改，包括 GUI GL 批处理和运行时 IO。以下是本机工具链与工作区的结果，其他系统原生构建仍需当地复核。

## 修复后复查

下面记录增量复测，后面的“初查”保留修复前的证据。交叉链接、检查压缩包和在设备执行分别记录。

### 纯 Zan 运行时预编译复查

移除了工具链里的 139 个旧运行时对象和归档，以及 Android ARM64 的 5 组旧驱动和清单，共 20 个文件。GUI 和游戏直接编译相应的 Zan 包，未保留 `zan_gui`、`zan_game` 的旧私有二进制接口。系统启动文件、Android Activity 入口和 NDK glue、OHOS 宿主入口、WASI 异常标签与第三方库仍由平台提供。Linux RISC-V 64 只保留系统库，当前编译器没有该 Linux 目标。

| 复查项目 | 结果与边界 |
|---|---|
| [运行时矩阵](../tests/driver_platform/runtime_bundle.py) | Windows、Linux、Linux musl、macOS、Android、OHOS 各 x64 和 ARM64，加上 iOS ARM64、WASI 共 14 个目标。逐个校验 179 个文件的 SHA-256 并链接同一消费者。错架构、错 CPU、归档损坏和清单缺失均被拒绝 |
| [运行时用例](../tests/codegen/runtime_from_source.zan) | Windows x64、WSL Linux x64、QEMU Linux ARM64（两个 Linux 架构均含 musl）、Node WASI、Android API 35 模拟器 x64 和 ARM64 动态 PIE 均输出预期结果。Wasm 的原子指针访问已按 32 位生成，闭包释放后输出 `released true` |
| 独立驱动 | Windows、Linux、macOS、Android、OHOS 各两个架构，四个驱动共 80 份动静态库通过符号检查，20 次消费者链接通过。Linux 和 OHOS 的独立消费者最终均使用静态归档。Windows x64、WSL Linux x64、QEMU Linux ARM64 和 Android 模拟器均运行了消费者。Android ARM64 的动态驱动通过 APK 验证 |

Android ARM64 使用 x64 模拟器的系统翻译。无驱动的静态命令行程序在翻译器中触发 `SIGSEGV`，同一文件在 `qemu-aarch64` 下通过。可对 `tests/codegen/runtime_from_source.zan` 使用 `--auto-stdlib --no-packages --target android-arm64` 复现，默认源码模式和追加 `--runtime-dir build/pure-zan-rt/android-arm64` 均可复现。追加 `--link-lib android` 生成动态 PIE 后，模拟器通过。独立动态驱动在翻译器命令行下仍找不到随附 `.so`，通过 APK 安装后显示 `OK aaudio android-arm64`。未在 ARM64 真机上复测。

构建和校验命令见[工具链说明](BUILD_TOOLCHAIN.md)。复测下方独立驱动时，在 `build_pure_zan_drivers.ps1` 命令中追加 `-RuntimeDir "build/pure-zan-rt/$rid"`，在消费程序的 `zanc` 命令中追加 `--runtime-dir "build/pure-zan-rt/$rid"`。共享驱动链接预编译包，静态驱动从 Zan 源码编入私有运行时。

### 独立驱动、Android 设备服务与加密数据库

| 检查 | 复查结果 | 范围 |
|---|---|---|
| 独立驱动 ABI | `zan_image`、`zan_audio`、`zan_video`、`zan_hw_accel` 的共享库分别导出 28、47、27、106 个函数。脚本逐名比对 `[Export]`，静态归档检查这些符号均存在 | Windows、Linux、macOS、Android、OHOS 各 x64 和 ARM64。硬件加速库由脚本输出，不安装到包目录 |
| 实际调用 | [NativeAbiAudit](../tests/driver_platform/NativeAbiAudit.zan) 检查 5 个像素的红蓝通道交换、图片缓存、Y4M 打开和宽度、480 帧 PCM 混音。Android 另开关设备并要求后端名为 `aaudio` | Windows x64、Android API 35 模拟器。ARM64 使用系统翻译。没有检查扬声器声音、硬件视频解码或吞吐量 |
| Android GUI | 两个 ABI 的 `DeviceAudit` 首次点击完成中文剪贴板双向读写，系统报告窗口亮度 `0.375`，标准按钮显示 `IME 883 - close`。再次点击后高度归零，显示对应的 `OK android-…`，x64 的亮度覆盖恢复为 `NaN` | 1080×2400，允许硬件键盘连接时显示软键盘。已调用系统触觉接口，未验证物理振动，API 28–29 的旧版 Insets 分支未实测 |
| 加密 SQLite | Windows x64、Android x64 命令行跑过 `sqlite_cipher.zan` 的 SQLCipher 路径，覆盖明文迁移、拒绝错误密码、换密、备份、连接池和损坏页。Android 两种 ABI 的独立 APK 均显示 `OK 4.5.2 community`，验证新建、错误密码、重开读回 | 使用 SQLitePCLRaw 2.1.11 提供的 SQLCipher，仅供本次隔离测试。默认包仍带普通 SQLite，传密码时明确拒绝。其他平台的加密 SQLite 未实测 |

动态库按目标使用 `.def`、ELF version script 或 Apple 导出清单。没有 `Main` 的库通过加载时构造函数初始化静态字段。需要独立运行时的静态驱动使用 `--emit-lib --runtime-from-source --no-fast-alloc`，每个模块保留自己的 ARC 析构表和线程委托处理函数。静态归档的导出名存在不能证明其依赖可解析，复查时还需要链接消费者。Linux 和 OHOS 内置交叉工具链的独立可执行文件使用静态归档，Android 解析到 `.so` 路径时使用动态 PIE。音频桥复用 `Zan.Desktop.Media.AudioEngine`，Android 走 AAudio，OHOS 走 OHAudio。

Windows ARM64 的 `dllcrt2.o` 取自 [llvm-mingw 20240619 UCRT x86_64](https://github.com/mstorsjo/llvm-mingw/releases/tag/20240619) 的 `aarch64-w64-mingw32/lib`，SHA-256 为 `ea13096cc514d7d0f21b9c99ad9fe182a3efae8279dbecc5d30b2a4dd12c74bb`。同包的 `crt2.o`、`crtbegin.o`、`crtend.o`、`libmingw32.a` 与仓库现有文件字节一致。

10 个目标共 80 份库通过符号检查，`--link-mode shared` 和 `static` 共 20 次消费者链接成功。Linux 和 OHOS 的两次链接都使用静态驱动。Windows x64 实跑动态和静态消费者。Android 两个 ABI 的静态消费者在 `ZAN_RT_HARD=1` 下通过，动态库随 APK 安装后分别显示 `OK aaudio android-x64` 和 `OK aaudio android-arm64`。ARM64 独立命令行的动态加载器未找到随附库，动态执行结果来自 APK。音频后台线程释放闭包时曾导致 APK 退出，修复后两个 APK 均在关闭音频后持续显示结果。

本轮定向 CTest 共 18 项。首轮 17 项通过，Windows DLL 消费者误用了公共目录里陈旧的 `.dll.a`。分开各用例的输出目录并增加捕获变量的线程回调后，Windows DLL、紧凑反射 DLL 和静态库 3 项复查通过。两个自举阶段在字节交换、音频流和 SQLite 加密契约三个用例上的结果一致。

以下命令在独立目录构建。将 `$env:SQLCIPHER_ANDROID` 指向本地 `SQLitePCLRaw.lib.e_sqlcipher.android` 的 `.nupkg` 或 `.aar`。脚本只对 `Cipher` 探针使用该库。它用 `libsqlite3.so` 链接，并按 SONAME `libe_sqlcipher.so` 随 APK 发布。运行命令行集成测试时设 `ZAN_TEST_REQUIRE_SQLCIPHER=1` 可以防止误走普通 SQLite 分支。

```powershell
$rid = 'android-x64'
$dir = "_scratch/driver-check/$rid"
pwsh -File scripts/build_pure_zan_drivers.ps1 -Target $rid -OutDir $dir
build/zanc.exe tests/driver_platform/NativeAbiAudit.zan --auto-stdlib --target $rid --driver-dir $dir --link-mode static -o "$dir/abi-static"
build/zanc.exe tests/driver_platform/NativeAbiAudit.zan --auto-stdlib --target $rid --driver-dir $dir -D ABI_APK --emit-apk "$dir/abi.apk" --apk-package dev.zan.driveraudit.abi -o "$dir/app.so"
python -B tests/driver_platform/audit.py --targets android-x64 android-arm64 --probes Cipher --sqlcipher $env:SQLCIPHER_ANDROID
```

### 前一轮应用和包复查

| 范围 | 复查结果 | 限制 |
|---|---|---|
| Android WebView | API 35 模拟器的 x86_64 和 arm64-v8a 都显示红色 HTML 和标准按钮。首次点击得到 `JS [42] Page`，再次点击得到 `Async [56] OK`，覆盖 Java 回调、异步求值、页面发来的中文消息与测试 Cookie。两种 ABI 三个阶段的截图裁剪区域逐一相同 | arm64-v8a 使用翻译执行。系统 WebView 共享进程存储，指定非空 `profileId` 返回 0。缩放使用 Android 文字缩放，调试开关作用于进程。未实测多视图遮挡和进程重建 |
| Android 平台标识和剪贴板 | x64 命令行输出 `android Android android-x64`。`DeviceAudit` 在两种 ABI 显示各自的 `OK android-x64`、`OK android-arm64`，双向验证 `NativeClipboard` 和 `Platform.Input()` 的中文读写 | OHOS 两种架构的命令行产物含对应 `ohos-` RID，未上机 |
| GUI 设备服务 | iOS 和 OHOS 的 `NativeClipboard` 复用各自的输入后端，Wayland 启用时绕开 X11。Android 有宿主时返回 JNI 写入结果。`MobileBase` 无宿主回执的通知、分享、权限和网络初值统一返回 -1，显式注入的状态仍可读 | `DeviceAudit` 在 iOS、Linux x64、Wasm 链接通过。两个 OHOS HAP 仍缺 `ets/modules.abc` 和签名。Wayland 暂限进程内剪贴板，权限请求和分享界面仍需各平台实现 |
| Windows | x64 和 ARM64 的 GUI、媒体、SQLite、Lua、WebView 共 10 个组合构建通过，分别核对加载器和运行库。x64 独立 Lua 普通和发布构建均输出 `true`，混合发布程序写入 SQLite 一行并执行 Lua 得到 `42`。只有 `using` 的程序没有附带多余 DLL | 未在 Windows ARM64 上运行 |
| SQLite | Linux x64、ARM64 及两种 musl 目标改用静态归档，两个 macOS 目标也通过链接。iOS ARM64 使用系统 SQLite，IPA 中的可执行文件引用 `/usr/lib/libsqlite3.dylib` | 本表只验证普通 SQLite。macOS 已有动态库最低系统版本分别为 x64 的 15 和 ARM64 的 14，高于编译目标 11。OHOS 两个架构和 Wasm 仍缺 SQLite 链接支持 |
| Lua | Windows、Linux、macOS 的 8 个桌面目标均附带库。Android 两种 ABI 的 APK 分别包含对应的 `liblua5.4.so`，均执行 `6*7` 得到 `42`。`lua_tolstring` 返回的字节在弹栈前按长度复制，测试覆盖内嵌 NUL 和关闭虚拟机后读取列表 | Linux 交叉工具链默认静态链接，随附 `.so` 不代表可以动态加载。未在 Linux、macOS、iOS、OHOS、Wasm 运行 Lua |

[AndroidWebView](https://github.com/joyspinch/zan-gui-webview/blob/main/src/Zan/Gui/WebView/AndroidWebView.zan) 通过 JNI 注册 [ZanWeb](../toolchain/apk-shell/java/org/zan/app/ZanWeb.java) 回调。`NativeActivity` 把窗口表面交给 EGL，普通内容子视图有布局却无法显示。本轮在系统应用面板放置 WebView，不依赖旧 `libzan_gui.so`。更新 Java 后用 `scripts/build_apk_shell_dex.sh` 重建 `classes.dex`，同步到编译器旁的 `apk-shell`。重建 Android Lua 使用 `ANDROID_NDK_HOME` 指向 NDK，分别执行 `scripts/stage_lua.sh android-x64` 和 `scripts/stage_lua.sh android-arm64`。本次使用 NDK 27.2.12479018 和 Lua 5.4.6，发行时保留 [Lua 许可](https://github.com/joyspinch/zan-scripting/blob/main/src/Zan/Scripting/drivers/LUA-LICENSE.txt)。

本轮定向 CTest 共 10 项，首轮 9 项通过，`case_lua_embed_smoke` 在驱动真正随包加载后触发 ARC 检查。修复字符串所有权并增加回归断言后，单项复跑通过。编译器两个自举阶段对环境标识、Lua 和 SQLite 参数三个用例的差分结果一致。未跑全量测试。

## 初查发现（修复前）

| 优先级 | 影响 | 证据和验收方式 |
|---|---|---|
| 高 | Android WebView 返回可用，实际没有网页 | 两次安装不同包名的离线探针，均得到 `Handle 1 bridge`，红色 HTML 页面没有出现，点击后显示 `JS []` 且没有标题。接通后应显示页面，执行 `6*7` 应得到 `42`，标题为 `Page` |
| 高 | Windows x64 独立 WebView 应用缺加载器 | `WebAudit.exe` 已生成，旁边没有 `WebView2Loader.dll`。[WebView2](https://github.com/joyspinch/zan-gui-webview/blob/main/src/Zan/Gui/WebView/WebView2.zan) 需要动态加载它。未验证全局已有该 DLL 的机器 |
| 高 | Android 和 OHOS 可能按 Linux 选择驱动 | Android x64 上 `OperatingSystem.Platform`、`RuntimeInformation.OSDescription`、`RuntimeInformation.RuntimeIdentifier` 依次输出 `android`、`Linux`、`linux-x64`。OHOS 同样会先命中 `LINUX`，仅做了源码核对 |
| 高 | Windows ARM64 GUI、视频链接失败 | `lld` 找不到 `-lbcrypt`。独立 `VideoDecoder.Open` 可复现，单独编译 `File.Exists`、`ImageCodec.Width`、`AudioStream.Create`、`SpriteSheet.Create` 均成功。需同时复核工具链导入库与运行时附加库选择 |
| 高 | 默认 OpenHarmony HAP 无法启动 | 两个架构的 GUI、媒体、Lua 共 6 个包都有 `libentry.so`，全部缺 `ets/modules.abc` 且未签名。补齐本地 ArkTS 壳和签名后还需设备启动验证 |
| 高 | SQLite 在 10 个交叉目标上未能链接 | 见下表。Linux 与 macOS 的驱动目录有文件，切换 `--link-mode static` 后仍缺 C++ 运行库。此次只测普通 SQLite |
| 中 | 桌面 Lua 有库文件但未随程序发布，Android APK 也没有 Lua | Windows x64 普通构建和 `--publish` 后的独立目录均无 `lua54.dll`，直接运行均返回 `false`。Android x64 模拟器同样返回 `false` |
| 中 | GUI 设备接口有的只维护本地状态，部分接口会报告成功 | 见下方设备服务表。需要区分宿主是否注册、系统是否实际执行、调用是否成功 |

## 初查的 14 个应用目标构建结果（修复前）

四个独立探针共 56 个组合，44 个生成产物，12 个链接失败。表中“生成”只表示得到可执行文件、Wasm 或包。媒体探针同时引用图片解码、精灵图、音频流和视频解码入口。Lua 探针调用动态加载器，链接成功无法证明运行库可用。

| 目标 | GUI 标准按钮 | 媒体 | SQLite 内存库 | Lua |
|---|---|---|---|---|
| `win-x64` | 生成 | 生成 | 生成并带 DLL | 生成，缺随附库 |
| `win-arm64` | 缺 bcrypt | 缺 bcrypt | 生成并带 DLL | 生成，缺随附库 |
| `linux-x64`、`linux-arm64`、各自 `-musl` | 生成 | 生成 | 静态链接误取 `.so`，且缺 `-lstdc++` | 生成，缺随附库 |
| `macos-x64`、`macos-arm64` | 生成 | 生成 | 缺 `-lc++`，另有系统最低版本警告 | 生成，缺随附库 |
| `android-x64`、`android-arm64` | APK，模拟器点击通过 | APK | APK 含对应 ABI 的 `libsqlite3.so` | APK 缺随附库 |
| `ios-arm64` | IPA | IPA | 缺 `-lsqlite3` 和 `-lc++` | IPA，未运行 |
| `ohos-x64`、`ohos-arm64` | HAP 缺入口 | HAP 缺入口 | 缺 `-lsqlite3` | HAP 缺入口 |
| `wasm32` | 生成 | 生成 | `sqlite3_open` 等符号未定义 | 生成，未验证加载 |

额外检查了 `linux-riscv64`。仓库有 SQLite 归档，但当前编译器拒绝该目标名并报告 `D0005`。`riscv32` 是裸机对象输出，未计入应用目标。WASI 别名没有重复计数。

### Android GUI 的实测范围

- API 35、1080×2400、无窗口只读 AVD、SwiftShader。x86_64 原生和 arm64-v8a 翻译执行的按钮截图在点击前后分别一致。x64 上 `Tap me → Clicks 1 → Home → 恢复后 Clicks 1 → Clicks 2`，进程号保持不变。未覆盖进程被回收后重建或 ARM 真机。
- 三次强制停止再启动，`am start -W` 报告 107 至 178 ms，从启动到截图首次采到蓝色按钮分别约 5.42、5.34、4.72 秒。中间有黑屏。采样包含截图开销，不能据此判定真机帧耗时或根因。
- 两个 GUI APK 只包含对应架构的 `libmain.so`，均可见全局 `main`、`android_main`、`ANativeActivity_onCreate`，动态依赖含 `libandroid`、EGL 和 GLESv2。`Platform/Common/Platform.zan` 选中 `AndroidPlatform`，[AndroidGlue](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Android/AndroidGlue.zan) 接管 NDK glue。[AndroidPlatform](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Android/AndroidPlatform.zan) 注册输入与生命周期回调。
- APK 的 `classes.dex` 含 [ZanWeb](../toolchain/apk-shell/java/org/zan/app/ZanWeb.java)。[AndroidWebView](https://github.com/joyspinch/zan-gui-webview/blob/main/src/Zan/Gui/WebView/AndroidWebView.zan) 的 `Create` 只分配字典句柄，`SetFrame` 为空，`LoadHtml` 只记录 URL 与序号，`Eval` 恒返回空串，`HasBridge` 恒为真，没有调用 Java 桥或注册事件接收器。Windows 走 WebView2，macOS 走 WKWebView，Linux、iOS、OHOS、Wasm 在此 [WebViewBackend](https://github.com/joyspinch/zan-gui-webview/blob/main/src/Zan/Gui/WebView/WebViewBackend.zan) 返回 0。其他浏览器包不在此结论内。
- x64 附加运行探针显示 `SQL 1 PCM 480 SVG 16 Lua no`。分别验证内存表插入一行、成功写入 480 帧静音、SVG 解码宽度 16 和 Lua 探测失败。没有验证扬声器发声、视频硬解或数据库加密。

### 宿主设备服务

以下按源码调用链核对。`Platform.Device()` 由各平台 Shell 提供。[MobileBase](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Common/MobileBase.zan) 同时被 Android、iOS、OHOS、Wasm 和原生 Wayland 继承。以下只列会影响具体功能的差异。

| 功能 | 当前行为 |
|---|---|
| 传感器、定位、生物识别、网络、权限 | 基类读写缓存或模拟值，网络初值 1，权限未登记时返回 0，请求只再查一次。上述平台未发现相应的原生查询或授权弹窗实现 |
| 通知和分享 | 基类 `NotificationSend`、`ShareText` 直接返回 0。Windows 的 `ShareText` 复制到剪贴板 |
| `Zan.Hardware` 宿主 | [HardwareHost](https://github.com/joyspinch/zan-hardware/blob/main/src/Zan/Hardware/HardwareHost.zan) 需要外部注册。仓库中仅找到 `hardware_headless` 的测试注册。无宿主时权限返回 `Unknown`，分享返回 `false`，通知返回 `-1`。直接适配 GUI 时要注意 `PermissionStatus.Granted` 为 0，不能把基类默认值当系统授权 |
| 触觉、亮度、键盘 | iOS 有触觉和亮度实现。Android 上触觉为空、亮度只写字段，已接入 IME 和安全区，但 `KeyboardHeight()` 仍读取初值 0。iOS 和 OHOS 有键盘高度更新路径 |
| 文件选择 | `MobileBase.PickFile` 返回空串。独立的 [FileDialog](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Dialogs/FileDialog.zan) 有各平台分支，Android 经 `ZanFiles` 和 JNI 走系统文件选择器。未实测选取和保存 |
| 剪贴板 | [EnginePal](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Common/EnginePal.zan) 给 iOS 和 OHOS 的 `NativeClipboard` 选择空实现，`Clipboard` 经 `Platform.Input()` 却有系统实现。Android 设置文本会忽略 JNI 返回值。Wayland 使用进程内文本槽，且静态初始化先选 `LinuxClipboard`，后续按 `IsActive` 选择的逻辑受空值判断限制 |
| Linux Wayland 和无障碍 | [WaylandPlatform](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Wayland/WaylandPlatform.zan) 明列 text-input-v3、拖放、指针锁定、分数缩放和多窗口等缺口。[PlatformAccessibility](https://github.com/joyspinch/zan-gui/blob/main/src/Zan/Gui/Platform/Common/PlatformAccessibility.zan) 仅注册 Windows 和 macOS 桥 |

### 原生库与包内实现的区别

- [TargetSpec](../src/compiler/Base/TargetSpec.zan) 为 Android 和 OHOS 同时定义 `LINUX`。标准库 [RuntimeInformation](../stdlib/System/RuntimeInformation.zan) 两处先判断 `LINUX`，且 Android RID 分支写死 ARM64，缺 OHOS 分支。`OperatingSystem.Platform` 与 GUI 平台选择已有专门判断。
- [AudioDevice](https://github.com/joyspinch/zan-desktop/blob/main/src/Zan/Desktop/Media/AudioEngine/AudioDevice.zan) 区分 Windows、Apple、AAudio、OHAudio、ALSA 和 WebAudio。[旧 AudioDevice](../src/drivers/Audio/AudioDevice.zan) 只分 Windows、Apple 和 Linux，Android 与 OHOS 会落到 ALSA。图片走 `ImageCacheEngine`。[VideoPlayer](https://github.com/joyspinch/zan-media/blob/main/src/Zan/Media/Engine/VideoPlayer.zan) 有内置 Y4M、Windows MF、Apple AVFoundation/VideoToolbox、Android MediaCodec、OHOS RTSP、Linux GStreamer 和 FFmpeg 路径。`VideoNative.IsAvailable()` 仅表示 FFmpeg 探测结果。
- 仓库保留 GUI、音频、图片、游戏、视频五组仅 Android ARM64 的 `libzan_*.so`。生产 Zan 源码未找到对这五个名字的直接 `DllImport` 或 `Interop.Load` 调用。[CMakeLists](../CMakeLists.txt) 也说明常规构建不生成这五个独立库。缺少 x64 旧库不能单独作为判定依据。
- [独立驱动脚本](../scripts/build_pure_zan_drivers.ps1) 覆盖图片、音频、视频、硬件加速，安装目录仍用 `src/System/...`。不安装试构建 `zan_image`，Android ARM64 缺 `build/cross/android-arm64/libzantimer.a`，Windows x64 链接缺 `zan_arr_new`、`zan_str_release` 等。其余三个独立库未逐个构建，硬件指令路径未跑性能或正确性测试。
- [NativeDriverLinker](../src/compiler/Driver/NativeDriverLinker.zan) 对 Wasm 直接返回。`BundleSharedDrivers` 在 `SharedDriverNames.Count == 0` 时提前退出，跳过下方运行时动态加载组件的条件清单扫描。WebView 已声明 `WebView2Loader if WebView`。Lua 通过 `Interop.Load` 查库，[清单](https://github.com/joyspinch/zan-scripting/blob/main/src/Zan/Scripting/drivers/driver.manifest) 只有 `lua`，还缺动态加载条件。修复时需分别验证独立应用、与 SQLite 共用的应用及未引用时的裁剪。
- Windows ARM64 的 I/O 依赖另见 [RuntimeLocator](../src/compiler/Driver/RuntimeLocator.zan) 和 [NativeLinker](../src/compiler/Driver/NativeLinker.zan)。前者会附加 `bcrypt`，后者的 MinGW 搜索目录里缺 `libbcrypt.a`。

## 复查方法

仓库根目录运行，使用现有编译器。默认四个探针，`Web` 和 `Device` 单独选择。每次在 `_scratch/driver-audit-*` 新建独立输出目录，每个组合保留 `build.log` 供定位。脚本不安装应用。`BUILT` 表示构建和所列包结构检查通过，`GAP` 表示缺少检查项，`FAIL` 表示编译器失败。后两者都会使脚本返回 1。

```powershell
python -B tests/driver_platform/audit.py
python -B tests/driver_platform/audit.py --targets android-x64 android-arm64 --probes Gui Web Device Lua
python -B tests/driver_platform/audit.py --targets win-arm64 ohos-arm64 --probes Media Sql
```

在测试设备安装对应 APK。启动应用并等待首帧。GUI 看计数和恢复，Web 看红色页面并连续点击两次按钮核对同步和异步结果，Lua 看 `Lua 42`。`Device` 点击后会覆盖系统剪贴板，仅在一次性测试设备执行。脚本只检查文件与部分构建诊断，不判定安装、签名有效性、页面渲染或硬件行为。

初查的 16 个不同的定向 CTest 用例最终通过。首轮 15 个中 4 个 Wasm 测试在 Windows 上因 Node 把 `D:` 当 URL 协议而失败。改用相对模块导入和基于 `import.meta.url` 的 Worker 地址后，同一批 Wasm 产物直接运行通过，随后这 4 个及 `case_wasm32_gui_record_cap` 均经 CTest 通过。WebGL 使用模拟上下文。`case_zanc2_emit_hap` 使用测试字节码，`lua_embed_smoke` 在没有运行库时也会通过，`video_pipeline` 在没有 FFmpeg 时跳过后半段。未覆盖真实浏览器像素、Android 真机、Apple 或 OHOS 设备、Linux 桌面和 Windows ARM64 运行验证。
