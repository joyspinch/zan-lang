# 工具链：纯 Zan 自举编译、诊断、移动打包与发布

核实日期：**2026-12-09**。Zan 工具链主干（`zanc`、`zan-lsp`、`zan-dap`、`zan-pm`、`zan-mcp`）已全面切换至纯 Zan 自举实现。本文以 Windows SDK 布局为例，独立发行包请先运行 `zanc --version` 与 `zanc --help` 核对本机版本。

第一次运行程序请从[快速开始](quickstart.md)进入。

## 一体化工具家族

| 工具 | 职责 | SDK 常见位置 |
| --- | --- | --- |
| `zanc` | 解析、类型/ARC/零分配检查、MIR 优化、LLVM 原生代码生成、链接、离线 API 查询与移动打包（APK/IPA/HAP） | `toolchain/zanc.exe` |
| `zan-lsp` | 增量同步、补全、悬停、签名、定义/引用、改名、格式化、内联提示与语义标记 | `toolchain/zan-lsp.exe` |
| `zan-dap` | 原生调试协议适配器（断点、条件/日志断点、步进、调用栈、变量与求值） | `toolchain/zan-dap.exe` |
| `zan-mcp` | 面向 AI 编程工具的本地 MCP 服务端（项目定位、API/源码查询、编译与 GUI 快照） | `tools/zan-mcp.exe` |

## 一条命令完成编译、裁剪与链接

`zanc` 将源码编译、按 `using` 精确拉入标准库/包、以及活跃原生驱动链接收拢到同一条命令里，支持传入单个 `.zan` 文件、多文件列表、源码目录或 `@响应文件`：

```powershell
# 单文件
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan -o .\build\app.exe

# 多文件项目：直接把目录交给编译器（递归按路径排序展开 *.zan，自动跳过 build/dist/node_modules 等）
& "D:\Zan\toolchain\zanc.exe" .\src -o .\build\app.exe

# 响应文件（大规模工程推荐）
& "D:\Zan\toolchain\zanc.exe" '@build/sources.rsp' -o .\build\app.exe
```

`--auto-stdlib` 默认开启，负责发现标准库和扩展包命名空间；它**不会**替单入口文件自动拉取同目录的兄弟业务文件，因此多文件工程请传入目录（如 `.\src`）或完整源文件列表。Windows 上带窗口的 GUI 程序会自动推断 `windows` 子系统，不弹出多余黑框终端。

## 两套开箱即用的构建档位

`zanc` 的参数面围绕**调试档**与**发布档**收敛（细粒度覆写选项收归 `zanc --help-internal`）：

| 模式 | 优化与产物 | 内存与运行时诊断 |
| --- | --- | --- |
| 日常默认 | `-O2` | 运行时守卫开启 |
| 调试档（`-g` / `--debug`） | 强制 `-O0` + DWARF 调试信息 | 默认开启 `--check-leaks`（含孤儿环路径报表）与 `--arc-guard` 悬垂检疫 |
| 严格守卫（`--strict-runtime`） | 独立开关，可与任意档组合 | 任何运行时守卫违规立即以退出码 `70` 终止 |
| 发布档（`--publish`） | `-Os` 分级 `minsize` + `unnamed_addr`/ICF + 闭世界裁剪 + strip（追求极限吞吐可显式加 `-O2`/`-O3`） | 保留轻量 over-release 防护网与运行时守卫，并按需装运活跃原生驱动 |

不建议同时组合 `-g --publish`（`-g` 强制关闭优化，而 `--publish` 会剥离符号）。

## 常用 CLI 选项速查

| 选项 | 作用与边界 |
| --- | --- |
| `--api <symbol>` | 查询离线符号索引（签名与源码位置），无需编译 |
| `--target <name>` / `--list-targets` | 指定或列出当前编译器支持的交叉目标 |
| `--emit-apk <file>` | Android 一键编译打包；纯 Zan 主干内置 ECDSA P-256 APK v2 调试签名（无需强制装 JDK），正式签名可配 `ZAN_ANDROID_KEYSTORE` |
| `--emit-ipa <file>` | iOS ARM64 IPA 封装（配合 `--ipa-bundle-id` / `--ipa-name`） |
| `--emit-hap <file>` | 鸿蒙 OpenHarmony 纯 Zan 一键 HAP 打包（`libentry.so` NAPI 自注册 + HAP 壳，`ld.lld` 原生链接） |
| `--emit-lib` | 生成共享库（`.dll`/`.so`/`.dylib`）或静态库 |
| `--embed <path[=alias]>` | 将 HTML、皮肤、配置等文件/目录加密压缩嵌入产物，运行时零临时文件内存读取 |
| `--cpu-profile baseline\|avx2` | 显式控制 x86-64 指令集基线（默认桌面 AVX2，兼容老旧 CPU 可选 `baseline`） |
| `--link-mode shared\|static` | 控制原生驱动采用共享装运还是静态归档并入 |
| `--emit-ir` / `--dump-ast` / `--time` | 导出自述目标特性的 LLVM IR、语法树或各阶段编译耗时 |
| `--deny-warnings` | 将编译警告升级为错误 |

## 内存泄漏、孤儿环与服务端性能诊断

1. **孤儿引用环完整路径报表**：使用 `-g` 或 `--check-leaks` 运行程序，退出时会对残留 ARC 对象做试探删除，精确指出无法回收的孤儿环路，例如：
   `cycle: Node@a.zan:5:35 .Next -> List<Node>@a.zan:3:57 [0] -> Node@a.zan:5:35`（支持 `.字段`、`[下标]`、Dict `(key)/(value)` 与 `closure@… .this` 捕获盒）。
2. **ARC 逐事件追踪**：在 `--check-leaks` 产物上设置 `ZAN_ARC_TRACE=1`，可按时间序打印每笔 `alloc/retain/release` 事件。
3. **Web 请求阶段级剖析（`RequestProfiler`）**：`Zan.Web` 服务可通过 `ZAN_REQUEST_PROFILE_CAPACITY` 或 `app.UseRequestProfiler(...)` 开启零侵入请求历史环，按阶段追踪接收、路由、业务动作、SQL、发送，以及可选的线程 CPU 周期、分配字节与挂起 `await` 耗时，并配套 `scripts/analyze_request_profile.ps1` 做离线归因分析。
4. **Windows 进程级采样**：仓库提供 `scripts/profile_process.ps1`，支持对运行中服务做进程计数与 ETW CPU 栈采集。

## 离线查询 API 与排查编译错误

```powershell
& "D:\Zan\toolchain\zanc.exe" --api File.ReadAllText
& "D:\Zan\toolchain\zanc.exe" --api WriteLine
```

编译诊断附带文件、行、列及标准编号（如 `[E1234]` / `[W1234]`），可直接对照 `docs/DIAGNOSTIC_CODES.md` 排查：

1. 总是从首条错误修起，后续报错常为连锁反应。
2. 找不到工程内自建类时，先检查是否把完整 `src/` 目录或全部 `.zan` 传入编译器。
3. 找不到扩展包类型时，核对实际源码 `namespace` 声明（`using X;` 不会级联拉入 `X.Y`）。
4. 每次修改后重新编译并实际运行，不要把旧产物残留输出当新结果。

## LSP、DAP 与 MCP 编辑器生态

- **`zan-lsp`**：基于 stdio LSP 协议，支持增量同步、补全、悬停、签名帮助、跳转定义/引用、重命名、折叠、格式化、导入整理、内联提示与语义标记。
- **`zan-dap`**：基于 stdio DAP 协议，由随包或系统 `gdb`（支持 `ZAN_GDB` 覆盖）驱动原生断点、条件/日志断点、步进、调用栈与表达式求值。
- **`zan-mcp`**：为 ZCode、Cursor、Claude Code、VS Code 等 AI 编辑器提供项目定位、真实 API 查询、源码窗口读取、编译诊断与 GUI 快照工具，详见[AI 协作开发](ai.md)。

## 核实来源

- `docs/ZANC_CLI.md`、`src/compiler/Driver/CompileOptions.zan`、`src/compiler/Driver/CompilerPipeline.zan`：纯 Zan 编译器 CLI、双档策略、移动打包与 `RequestProfiler`。
- `src/compiler/Packaging/`（`ApkBuilder.zan`、`ApkSigner.zan`、`IpaBuilder.zan`、`HapBuilder.zan`）：纯 Zan APK v2 / IPA / HAP 打包实现。
- `docs/DIAGNOSTIC_CODES.md`、`src/lsp/`、`src/dap/`、`tools/mcp_server/McpServer.zan`：诊断编号、LSP/DAP 与 MCP 工具。
- `src/runtime/`、`stdlib/System/Threading/AsyncRuntime.zan`：协程 worker 配置与运行时守卫。
