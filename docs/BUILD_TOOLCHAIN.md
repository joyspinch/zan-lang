# 构建工具链（每个平台一份固定配置）

CMake 缓存错误的工具链会导致自举链接失败。共享编译器可能仍是上次成功构建的版本，
验证前应检查构建退出码。各平台请使用下列配置。

## Windows x64（唯一受支持的配置）

- 编译器：**clang / clang++**（Visual Studio 2022 自带的 LLVM，19.x）
- LLVM 开发包：`C:\Users\<用户名>\.mozbuild\clang\lib\cmake\llvm`（MSVC ABI 构建，
  内含 `LLVMConfig.cmake`；VS 自带的那份没有它）
- 生成器：Ninja

```powershell
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release `
    -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ `
    "-DLLVM_DIR=C:\Users\<用户名>\.mozbuild\clang\lib\cmake\llvm"
cmake --build build
```

不要用的东西：

- **TDM-GCC（`C:\TDM-GCC-64`）**。它在 PATH 上，`cmake -B build` 不显式指定编译器时
  会被选中，然后两处必然失败：`src/compiler/` 的 C 代码按 C17 编译（gcc 10 拒绝
  C23 写法），以及链接 MSVC ABI 构建的 LLVM 静态库（`undefined reference to
  ?...@@Z` 一大片 MSVC 名字修饰）。注意它只影响**编译 zanc 本身**；组装
  `mingw/` 链接包时 TDM-GCC 与 MSYS2/MinGW 一样是合法候选。
- `LibXml2 not found` 是可选依赖的提示，不影响本项目。

换编译器必须重配：CMake 不允许在既有缓存里改 `CMAKE_C_COMPILER`。

```powershell
Remove-Item build\CMakeCache.txt -Force
Remove-Item build\CMakeFiles -Recurse -Force
```

## 纯 Zan 预编译运行时

发布工作流构建的 SDK 随附 `runtime/` 和 `accel/` 源码，以及 `toolchain/runtime-bundles/<目标>/` 下的纯 Zan 预编译包。普通链接按目标自动选包。仓库中的开发编译器默认按需编译并缓存，避免使用上次生成的过期对象。可用以下命令一次构建 Windows、Linux、Linux musl、macOS、Android、OHOS 各 x64 与 ARM64，加上 iOS ARM64 和 WASI 共 14 个目标。单个目标可用 `pure_zan_runtime_android-arm64` 等同名后缀单独构建。

```powershell
pwsh -File scripts/build.ps1 -Target pure_zan_runtime
python -B tests/driver_platform/runtime_bundle.py --zanc build/zanc.exe --matrix build/pure-zan-rt --work _scratch/rt-check
```

本地需要按目标自动选包时，在当前 PowerShell 会话设置 `$env:ZAN_RUNTIME_BUNDLE_ROOT = (Resolve-Path build/pure-zan-rt).Path`。修改编译器或内核后先重建预编译包。开发时可用 `Remove-Item Env:ZAN_RUNTIME_BUNDLE_ROOT` 恢复默认行为。

发布流程在采集构建输入后生成预编译包，封存 14 份清单和 179 个链接文件。Windows 通过 `package_windows_sdk.ps1 -Action Plan -IncludeRuntimeBundles` 纳入打包计划。Linux 和 macOS 在封存时传入 `runtime-bundles --output` 生成的产物清单，验证后以 `ZAN_SDK_RUNTIME_BUNDLES=1` 运行 `package_bundle.sh`。这两条路径同时收录 Android 两种架构的系统库与 APK 宿主资源。SDK 解包测试会以宿主、Android ARM64 和 WASI 为目标编译小程序，检查自动选包日志并执行宿主程序。仓库的普通本地打包仍可只带源码。

macOS/Linux 可用 `cmake --build build --target pure_zan_runtime` 或 `scripts/build_pure_zan_rt.sh all`。`build/pure-zan-rt/<目标>/zan-runtime.sha256` 记录目标信息和应用所需的对象与归档。只分发清单及其中列出的文件。归档成员的中间对象无需分发。`--runtime-dir` 只校验清单和产物的一致性，不验证发行方签名。切换编译器或修改运行时后应重建。详见 [CLI](ZANC_CLI.md)。

## SDK 的 Web 发布验收

用户发布网页的步骤见[计数器指南](../examples/web_counter/README.md)。维护 SDK 时，改动 `toolchain/wasm32/web/` 后运行 `pwsh -File scripts/build.ps1 -Sdk -Target cross_sysroots`，在 Linux 或 macOS 可用 `cmake --build build --target cross_sysroots`。Windows 暂存前会检查 WASI 库及 `Form.zan`、`zan-dom.js`、`zan-dom.css`、`WebCanvas.zan`、`zan-canvas.js`、`zan-sw.js` 和默认 PNG 图标，旧宿主会被拒绝。单独验证 `--target wasm32` 无法覆盖 DOM 事件。

`.github/workflows/release.yml` 在上传前用 `sdk_windows_archive.py consume` 或 `sdk_stage_manifest.py consume-archive` 加 `--web` 验收最终压缩包。验收机需安装 Node.js 20 或更高版本。检查结果保存在 `build/test-out/release-sdk-consumption/web.json`，成功时 `sdk-consumption.json` 记录日志与 WASM 摘要。Node 只用于测试。

Windows 修改模板、示例或 `tools/mcp_server/gallery.json` 后，先用 `Prepare` 重新生成 `build/knowledge/gallery.json` 和 MCP 工具。`StageCandidate` 直接读取已有索引，跳过准备步骤可能造成包内有模板却查不到主题。以下操作写入共享构建产物，按仓库约定串行执行，输出目录须为新路径。

```powershell
& ./scripts/build_gate.ps1 -Script {
    & ./scripts/package_windows_sdk.ps1 -Action Prepare
    & ./scripts/package_windows_sdk.ps1 -Action StageCandidate -SelfhostBuild build -OutDir _scratch/web-sdk
}
node tests/wasm32/web_sdk.mjs _scratch/web-sdk _scratch/web-sdk-check
```

本地已有解压目录时，可从仓库根目录运行以下命令。第二个参数须是尚不存在的独立目录。

```sh
node tests/wasm32/web_sdk.mjs <SDK根目录> _scratch/web-sdk-check
```

该测试从包内编译 `examples/web_counter`，检查依赖清单没有引用包外文件，按实际文件的 SHA-256 核对 CSS、JS、WASM 与图片的版本参数，再用模拟 DOM 执行生成的 JS 和 WASM，验证点击、中文输入和禁用状态。Windows 还会从独立项目通过 MCP 读取示例。
`web_sdk.mjs` 还从包内发布[今日阅读](../examples/web_canvas/README.md)，核对 `--web-canvas` 专用宿主、依赖和 `zan_present` 导出。`web_browsers.cjs` 验证进度环像素、高分屏缩放、隐藏恢复、离线重开及 Canvas 不可用时的 DOM 交互。

[阅读手账](../examples/web_components/README.md) 先用 `--web-component` 编译组件，再用 `--web-module` 发布父页面。SDK 验收检查 `zan-component.js`、组件依赖、模块资源和 `web-components` 示例。`web_browsers.cjs` 调用 `web_components.cjs` 验证首屏零模块请求、损坏重试、实例隔离、卸载重挂和按需离线缓存。
同时从包内用 `--target web --publish --pwa` 发布 `templates/web/web-orders`，检查离线宿主、安装清单、图标、依赖和四个 gzip 副本。Windows 执行 `zan_example` 的 `web-orders` 主题并核对模板内容。浏览器矩阵覆盖 gzip 响应、流式实例化、缺少流式 API、错误 MIME、子目录深链接、刷新、前进后退及订单操作。`web_browsers.cjs` 还会调用 `web_pwa.cjs` 检查离线启动、损坏更新、版本激活、同源隔离与注销，Chrome 和 Edge 通过临时普通用户配置检查安装条件。

验收还会提取包内示例指南中的 HTML 和 Zan 代码块，生成临时页面，用 SDK 编译并执行异步 GET 和列表更新。仓库内的 `case_zanc2_web_dom` 另验增量读取次数、输入法、列表节点复用、请求乱序完成和失败分支。正式上线前仍应通过 HTTP(S) 在目标浏览器验证加载和布局，检查 CDN 转发并区分完整的查询串。

`case_zanc2_web_async` 使用本地模拟响应验证协程恢复、并发、取消、超时、JSON、存储配额和 IndexedDB 事务回滚。浏览器矩阵还验证三种存储的中文与空值读写、刷新恢复、跨标签页隔离、交班清除和存储禁用时的提示。启用 SDK 模式的构建树用 `pwsh -File scripts/build.ps1 -Sdk -Target cross_sysroots` 更新宿主并保留 SDK 测试注册。Windows 发布任务还用暂存 SDK 跑真实浏览器验收。在已安装 Chrome 和 Edge 的 Windows 开发机上可执行以下命令。

```powershell
npm install --prefix _scratch/web-pw --ignore-scripts --no-audit --no-fund playwright@1.62.1
$env:NODE_PATH = (Resolve-Path _scratch/web-pw/node_modules).Path
node "$env:NODE_PATH/playwright/cli.js" install firefox webkit
node tests/wasm32/web_browsers.cjs build/zanc.exe _scratch/web-pages
```

默认依次测试 Chrome、Edge、Firefox 和 Playwright WebKit，可在最后追加 `firefox webkit` 等名称选择子集。测试服务只绑定回环地址，覆盖延迟加载、375px 布局、HTTP POST、超时与取消、主键重排和条件渲染。WebKit 测试不能覆盖 Safari 应用界面、iOS 键盘和系统策略，上线前仍需在目标设备验证。

## Linux 静态交叉运行时

`linux-x64` 与 `linux-musl` 使用 `toolchain/linux-musl/`，ARM64 使用 `linux-arm64/`。保留 `linux-riscv64/` 系统库，现有编译器没有 Linux RISC-V 64 目标。`llvm-ar` 依次在 zanc 同目录、clang 同目录、`$ZAN_LLVM_ROOT/bin`、PATH 查找。缺少所需归档工具时构建失败。
目录里只剩 sysroot 部分（libc、启动对象、libc++ 等）仍是提交的二进制；原先刷新它的
`build_linux_rt.sh` 与 C 运行时一起删除，需要换 Zig/musl 版本时用
`scripts/stage_linux_sysroot.py`（需自备 `zig-env.json`），下面描述的是它的取材规则。

脚本用同一 Zig musl 目标实际链接 C++ 异常探针，从该次链接参数提取 libc、启动对象、
libc++、libc++abi、libunwind 和 compiler-rt；不按缓存修改时间挑选，也不混入宿主
GNU libc 的异常库。目标链接必须带 `--eh-frame-hdr`，以供静态异常展开器查找帧。
构建日志与输入清单保存在 `build/test-out/linux-runtime/<目标>/`。

刷新后运行 `scripts/build.ps1 -Configure -Target zanc`，将完整目标对象和异常库暂存到
编译器旁边；首次加入产物必须重新 configure。交叉编译成功只证明链接，目标程序仍须
在 Linux 上运行验证。

## win-x64 交叉链接包

`toolchain/win-x64/mingw/lib` 必须是**同一快照**的 GCC 运行时 + winpthreads +
mingw-w64 CRT/导入库（当前为 MSYS2 MINGW64：GCC 16.2.0、crt-git 13.0.0.r380）。
曾经把 TDM-GCC 的 `libsupc++.a` 混进旧 CRT（B-ID71），它依赖 TDM 的
`__eh_shmem3_gcc_tdm_*` 与 winpthreads，导致非 Windows 宿主的 win-x64 交叉链接
连 hello 都失败。posix 线程模型的 libsupc++ 需要 `libwinpthread.a`：
交叉链接器在包里有该归档时追加 `-l:libwinpthread.a`。MSYS2 winpthreads 以
dllimport 调 `_set_errno`，而 msvcrt 版 CRT 只静态实现它，所以 `libwinpthread.a`
额外带一个 `__imp__set_errno` 成员（源码 `toolchain/win-x64/mingw/zan_set_errno_imp.c`）。
IO 模块引用的崩溃报告器由 Zan 运行时构建为 `libzancrash.a`，不在 MinGW 目录维护。

在 macOS 上可通过校验后的 MSYS2 快照更新该包并重新暂存 `toolchain/`。
（GUI 已是纯 Zan，原先一并刷新的 linux-x64 `libzan_gui.a` 与旧刷新脚本已删除。）

## 外部工具链怎么被找到

CMake 侧统一走 [`cmake/ZanToolchain.cmake`](../cmake/ZanToolchain.cmake)，
PowerShell 侧统一走 [`scripts/toolchain_paths.ps1`](../scripts/toolchain_paths.ps1)；
其他脚本（`.cmd` / `.sh` / `.py` / `.mjs`）各自只保留与自身平台相关的一小段探测。
优先级一致：**显式覆盖 → PATH → 环境给出的标准安装根**（由
`SystemDrive` / `ProgramFiles` / `ProgramW6432` / `LOCALAPPDATA` / `USERPROFILE`
组合，不写死盘符）。找不到时打印试过的位置和应该设置的变量。

| 用途 | 环境变量 / cache 覆盖 | 自动探测 |
|---|---|---|
| 组装 `mingw/` 链接包（`bundle_toolchain.cmake`、`CMakeLists.txt`） | `ZAN_MINGW_ROOT`（CMake cache 或环境；空 = 自动）、`MINGW_ROOT`、`MINGW_HOME` | PATH 上的 `x86_64-w64-mingw32-gcc` / `gcc`，再枚举 MSYS2 `mingw64/ucrt64/clang64`、TDM-GCC、`mingw64`、scoop、用户目录 |
| 原生驱动编译用的 clang | `ZAN_CLANG`、`ZAN_LLVM_LIB`（推导同级 `../bin/clang`）、`ZAN_LLVM_ROOT`、`LLVM_ROOT`、`LLVM_HOME` | PATH，再枚举 `LLVM_DIR` 推导根、`$HOME/.homebrew/opt/llvm/bin`、`~/.mozbuild/clang`、vswhere 报告的每个 VS 的 `VC\Tools\Llvm\x64`、`Program Files\LLVM` |
| 打包 gdb | `ZAN_GDB_DIR`、`ZAN_GDB`、`MINGW_ROOT`、`MINGW_HOME` | PATH，再枚举 MinGW 根（同上） |
| zan-dap 运行时找 gdb（`src/dap/Backends/MiDebugBackend.zan`） | `ZAN_GDB` / `ZAN_GDB_EXE`、`ZAN_GDB_DIR`、`MINGW_ROOT`、`MINGW_HOME` | zan-dap 同目录，再 PATH，再枚举标准 MinGW 根 |
| FreeType 源码（wasm32 / OHOS 驱动） | `ZAN_FREETYPE_ROOT`、`FREETYPE_SRC`、`FREETYPE_INC` | `%USERPROFILE%\firefox\modules\freetype2` 等用户级 checkout |
| HarmonyOS DevEco Studio（`package_mobile.ps1`） | `ZAN_DEVECO_HOME`、`DEVECO_ROOT`、`DEVECO_SDK_HOME` | Windows Huawei 安装目录、用户目录和 macOS `/Applications/DevEco-Studio.app/Contents` 等，要求 `sdk/default/openharmony/native` |
| release.yml 的 diaguids.lib | `ZAN_DIAGUIDS` | 解压后的 LLVM 目录递归查找，再经 `vswhere` 遍历所有 VS 安装 |

release.yml 的 LLVM 版本不再写在 workflow 里，而是从 `deps/checksums.txt` 中
`# LLVM <version>` 那一行推导，版本与校验和始终同步一处。

## 自举与交叉链接

- 自举闭环由 CMake 默认目标 `zanc2` / `zanc2_stage2` 与 ctest `selfhost_fixed_point` 驱动。
  **纯 Zan 链归一化后字节级固定点已成立**（`zanc2_stage2 == gen3 == gen4` 逐字节一致，仅原始 PE 构建戳不同）；
  Stage0 C 编译器与全部 `src/*_c/` 冻结 C 归档已于 2026-12-10 删除（`B-ID238` 收口），自举链只剩纯 Zan。
  旧链 `scripts\bootstrap.*` 已随旧自举参考链退役一并删除。
- 自举各代按 `scripts/compiler_sources.txt` 的顺序编译，使用 `--auto-stdlib --stdlib-path <仓库>/stdlib --no-packages`。
  种子需支持这些选项。编译器构建和自检跟踪标准库源码，测试用的 `stdlib.stamp` 还跟踪 `packages/`。
  修改已有包源码会使相关测试缓存失效，无需重编译编译器。增删包文件仍会触发 CMake 重新配置。
- `selfhost_fixed_point` 在构建后续各代时关闭编译对象缓存，固定 Core，指定仓库内的 `src/runtime`
  和 `src/accel`，每代单独生成配套运行时单元。首条比较记录的 `input_snapshot` 保存输入文件数和摘要。
  构建前后核对源码清单及所列源码、标准库与运行时和加速库的 Zan 源码、传入的编译器和 Core、
  `ZAN_RUNTIME_EXTRA_OBJS` 已存在的文件，以及 Windows 图标和 Core 旁已有的 `ld.lld.exe`、`llvm-ar.exe`。
  摘要含绝对路径，适用于同一工作区。两次检查之间改动后又还原的内容、系统库及外部 LLVM 工具未完全覆盖。
- `build/test-out/zanc2_fixedpoint/report.json` 只在比较完成后原子发布。退出码 0 表示 `chain` 各对归一化后相同，
  1 表示真实差异，2 表示输入不稳定、参数、构建或读写错误。先核对退出码，再读报告。`stage-0-gap` 仅记录
  种子生成的第一代与第二代的差异。报告保留前 64 个差异位置，总数将长度不等计为一项，位置用 `-1` 表示。
- `scripts/zanc2_diff_gate.py` 为两个编译进程分别设置 `ZAN_RUNTIME_CACHE_DIR`，使用工作目录下的
  `runtime-z0` 和 `runtime-z2`。同次运行中各用例复用对应缓存。首次用到运行时单元时会产生编译开销，
  汇总耗时包含这部分开销。`--keep-artifacts` 会一并保留这两个目录。
- **每次配置都必须给种子**：`-DZAN_BOOTSTRAP_SEED=<纯 Zan 编译器绝对路径>`，或设环境变量
  `ZAN_BOOTSTRAP_SEED`；没有种子时 CMake 直接报错。种子先从当前源码生成 Core，再编译 `zanc2`。
  Windows 构建 `zanc2_stage2`，Linux/macOS 构建 `zanc2_stage2_bin`。常规构建中 CMake 会将自举验证通过的
  `zanc2_stage2` 直接提升为 `build/zanc`。
  - 种子来源：GitHub 预发布 `bootstrap-seed`（`gh release download bootstrap-seed -p 'zanc-<os>-<arch>*'`，
    os 取 `linux`/`macos`/`windows`，arch 取 `x64`/`arm64`），CI 经 `.github/actions/zan-seed` 自动下载；
    也可以从已解压的完整 SDK 选择 `toolchain/zanc`（Windows 为 `toolchain/zanc.exe`）。
    指定 `v*` 版本标签时，CI 下载对应平台的完整 SDK，按 `SHA256SUMS.txt` 校验后仅提取自举所需的编译器。
    面向用户的版本发布只附带五个平台的完整 SDK 和校验清单，独立编译器由 `bootstrap-seed` 单独维护。
    也可将上一次构建的 `build/zanc` 复制到构建目录之外再用。
  - 种子应位于本次构建的编译器输出之外，并配有该宿主所需的 LLVM 和链接工具。
  - 语言演进到已发布种子编不动时，手动运行 `bootstrap-seed` 工作流（`from=release` 用旧种子刷新；
    种子全部失效时 `from=stage0` 检出 Stage0 仍可用的最后提交 `fd835f1ca8` 重新起链）。
- 验证源码运行时时，将 `ZAN_RUNTIME_SRC` 指向 SDK 提供的有效运行时源码目录，将 `ZAN_RUNTIME_CACHE_DIR` 指向独立空目录，再从该环境启动候选编译器。Core 和有源码的配套单元从指定源树编译，后续构建复用缓存。显式 `--runtime-obj` 可为固定点各代指定同一个 Core。平台工具链和原生库仍按目标提供。
- zanc 自己的链接 ABI 是 `x86_64-w64-windows-gnu`（自带 mingw 工具链包），
  所以给原生运行时交叉编译时也用 `clang --target=x86_64-w64-windows-gnu`，
  这跟上面构建 zanc 用的 MSVC ABI 是两条独立的链，不要混用。
- Windows 开发/发布工具链同时分发 `ld.lld.exe`、`ld.exe` 和 `mingw/`。
  Windows 原生 EXE 必须使用随编译器分发的 LLVM MinGW/PE 链接器 `ld.lld.exe`，
  包含 allocator `--wrap` 时同样如此；缺失或路径为目录时明确失败。
  clang 备用链接路径也用 `--ld-path` 指定同一 LLD。
  GNU ld 2.36.1 曾给原生 TLS 的 `SECREL` 偏移错误添加 `HIGHLOW` 基址重定位，ASLR 后在 ARC release 读线程局部深度时崩溃；不要关闭 TLS/ASLR 掩盖。Windows allocator 内部四个 CRT 分配/释放入口统一从 `msvcrt.dll` 解析，避免 LLD 把 `__real_malloc` 导入 thunk 再绕回包装器。
  GNU ld 对包含数万独立 COFF 节的发布对象可能同时报 `IMAGE_REL_AMD64_REL32`
  溢出和对象内已定义符号的 `undefined reference`。升级编译器时需连同链接器
  一起更新，只有新的 zanc.exe 而沿用旧工具链并不能修复这类链接失败。

GUI/图像/音频/视频/游戏驱动均为纯 Zan、随程序一起编译，不再有 C 驱动库要构建或
打包（原 `build_gui_driver.ps1`、SDK 暂存的本地驱动分支与发布身份的
`--sdk-native-outputs` 均已移除）。

## Linux / macOS

系统 clang 或 gcc + **LLVM 15 或更新**的开发包，`find_package(LLVM)` 能自动找到：

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

LLVM 15 是硬性下限：irgen 按不透明指针（opaque pointers）生成 IR，用 LLVM 14
及更早的类型化指针会在几乎每处泛型/闭包/字段存取上被 verifier 拒绝
（`Stored value type does not match pointer operand type`），不是个别用例的问题。
Ubuntu 22.04 自带的 `llvm-14-dev` 因此不可用，装 `llvm-15-dev clang-15` 并显式指定：

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DLLVM_DIR=/usr/lib/llvm-15/cmake \
  -DCMAKE_C_COMPILER=clang-15 -DCMAKE_CXX_COMPILER=clang++-15
```

## 测试分层

见 `AGENTS.md` 第 8、8a 条及 `docs/WORKSPACE_CONVENTIONS.md` §8：默认在一轮收口时
运行探针和锚定匹配的受影响单用例，例如 `ctest -R "^case_<name>$"`；编辑循环不跑
ctest。smoke/standard/full 整档仅在用户明确要求或约定的发布门槛运行。
普通编译和 `--check-only` 直接调用已有 `zanc`，独立输出可以并行，无需 `build_gate`。
写入同一 CMake 构建树和共享测试通过 `scripts/build.ps1` / `scripts/test.ps1` 共用串行闸。

## Windows 自举发布

自举先链接候选文件。检测到 Python 时，由 `scripts/publish_compiler.py` 切换公共路径。
同一目标的写入由构建闸串行化。发布器先把普通可写候选移到同卷的
`.<目标文件名>.retired/` 随机文件名下，避免切换后若进程中断，下一次写 `.next` 会改到已发布的文件。
支持 `FileLinkInformationEx` 的系统使用硬链接原子替换公共名称。切换时发布器无需持有
候选文件的 `DELETE` 权限，未指定 `FILE_SHARE_DELETE` 的读者也能打开新文件。
不支持时依次尝试 POSIX 重命名和普通替换。直接安装只读文件或重解析点时使用普通替换。
这些兼容路径仍可能出现瞬时读取拒绝。

若运行中映像只剩最后一个文件名，NTFS 可能拒绝替换。发布器会尝试在上述目录中给旧映像
增加一个硬链接。旧进程继续使用原映像，新进程打开新版。遇到读句柄短暂占用时，发布端
先密集重试，再逐步延长等待间隔。约 30 秒仍不能切换时保留原目标、尝试恢复候选并报错。
切换成功后核对文件身份并回收临时链接。若新旧映像仍被占用，下次向同一目标安装或检查晋升时
再次回收，即使候选内容相同也会清理。
