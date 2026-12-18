# Zan 语言概览

当前实现说明，按仓库源码与测试核实于 **2026-12-09**。已安装 SDK 可能早于或不同于本文对应的仓库状态；遇到差异，应先确认编译器版本、标准库和包的来源。

Zan 是一门**语法简洁明了、上手简单、LLVM 原生 AOT 编译、ARC 自动内存管理**的现代系统与应用编程语言。编译器、核心微运行时、原生驱动、LSP 与 DAP 均已全量切换至**纯 Zan 自举主干**（旧 Stage0 C 归档冻结在 `src/*_c/`）。

## 为什么需要 Zan：直击现代开发的四个核心痛点

选择一门语言时，工程团队常常被迫在“开发效率”“运行性能”“分发体积”和“跨端能力”之间做痛苦妥协。Zan 的设计目标是把这几条线合拢到同一套工具链里：

1. **终结“写得爽”与“跑得快 / 发布轻”的撕裂**：传统托管或脚本语言开发顺手，但背负几十上百 MB 运行时与 GC 停顿；C++ / Rust 直达原生，但要付出头文件/UB 或满屏生命周期标注的高昂心智税。Zan 采用简洁直观的现代静态语法（无晦涩符号、轻松上手），配合 **LLVM AOT + ARC + MIR 逃逸与内联优化**，无 GC STW 停顿，也无需手写生命周期标注。
2. **终结桌面与跨端 GUI 的“Electron 臃肿 vs 原生难写”**：用声明式 HTML / CSS（支持 `@layer`、`light-dark()`、`env()`、`<include>`、`Nav` 路由与 `GuiDevTools` 审查）和编译器级双向 `Binding<T>` 写界面，直接落到 **138 个原生控件** 与 **D3D12 / OpenGL / Vulkan / Metal** 硬件加速管线——不打包 Chromium，一套写法覆盖桌面与移动端。
3. **终结依赖黑洞、编译膨胀与 AI 幻觉**：标准库与 **88 个第一方包** 全量以 `.zan` 源码交付，并遵循 **按 `using` 命名空间精确裁剪（绝不级联吞并子命名空间）**。配合离线 `--api` 索引、`zan-lsp` / `zan-dap` 与 `zan-mcp`，人类开发者和 AI 都能直接读到真实签名与实现源码，并由编译器给出结构化诊断闭环。
4. **终结新语言“只有编译器没有实用生态”**：开箱覆盖原生 2D/3D 图形与光追、无头零 GUI Office 套件（Xlsx 公式引擎 / Docx / Pptx / 多维表 / 多人实时协同）、全栈网络协议（HTTP/2 / WebSocket / MQTT / SIP / Modbus）、嵌入式 `ZanDb` 与多数据库 ORM、硬件音视频解码、DAG 工作流、游戏玩法套件及国内主流商业 SDK。

## 与主流技术栈的定位对照

| 维度 | Zan | C# / .NET | Rust / C++ | Go | Electron / Web 壳 |
| --- | --- | --- | --- | --- | --- |
| 语法与上手成本 | 简洁明了、零晦涩符号，静态类型 + 泛型 + ADT + `Binding<T>` + `async/await`，轻松上手 | 语法熟悉，生态庞大 | 借用/生命周期或模板/头文件心智成本高 | 简洁，但泛型与抽象表达受限 | JS/TS 上手快，大型项目类型与运行时割裂 |
| 编译与分发 | LLVM 原生 AOT，闭世界裁剪，无 VM/CLR | 默认依赖 .NET 运行时（NativeAOT 限制较多） | 原生机器码，但构建链接链路复杂 | 单二进制静态部署友好 | 捆绑整套 Chromium + Node，体积与内存高 |
| 内存管理 | ARC + 编译器优化 + `--check-leaks` 孤儿环路径追踪 | 分代追踪式 GC（存在 STW 与内存水位） | 手动 / RAII / 借用检查（无运行时开销） | 并发追踪式 GC | V8 GC + 多进程渲染内存开销大 |
| 跨端原生 GUI | 138 原生控件 + HTML/CSS + `Binding<T>` + GPU 2D/3D | 桌面方案分裂（WinForms/WPF/MAUI/Avalonia） | 依赖第三方 C/C++ GUI 绑定 | 原生 GUI 生态薄弱 | Web 技术栈成熟，但非原生渲染 |
| 源码透明与 AI 协作 | 全源码 stdlib/包 + 精确裁剪 + 内置 MCP/API 索引 | 依赖编译后 NuGet DLL，难以直查实现 | 宏展开与复杂泛型增加 AI 出错率 | 标准库清晰，但缺少原生 UI/全栈包 | `node_modules` 庞大且版本碎片化 |

> 语法与 C# 相似是为了降低阅读与迁移门槛，**Zan 不是 .NET 实现**，不运行在 CLR 上，也不能直接引用 NuGet 程序集。

## 先了解哪些内容

初次使用可先读[快速开始](quickstart.md)，再阅读[语法与程序结构](language.md)。查某个具体类型或关键字时，可直接使用以下入口。

| 主题 | 需要回答的问题 | 页面 |
| --- | --- | --- |
| 程序结构 | 入口、精确命名空间裁剪、语句和异常怎么写 | [语言基础](language.md) |
| 类型 | 值与引用、带载荷 ADT、泛型、`Binding<T>`、委托与元组 | [类型系统](types.md) |
| 生命周期 | ARC 优化、孤儿环诊断、弱引用、资源关闭与 UTF-8 | [内存与资源](memory.md) |
| 并发 | `async/await` 状态机、`Task`、调度器、Channel 与取消 | [异步与并发](async.md) |
| 原生接口 | 怎样声明 C 函数、检查布局、零拷贝视图和管理原生地址 | [原生互操作](interop.md) |
| 工程 | 纯 Zan 自举编译器、调试/发布双档、移动打包与诊断 | [工具链](tooling.md) |
| 能力查找 | 138 控件 GUI、3D、无头 Office、网络、数据、AI 与 88 包 | [标准库与包](libraries.md) |
| 目标环境 | 7 大平台与 RISC-V 的编译、运行、GUI 与打包状态 | [平台支持](platforms.md) |
| AI 协作 | 怎样让模型基于真实签名、源码与编译证据闭环开发 | [AI 开发指南](ai.md) |

## 纯 Zan 自举架构：编译器、运行时与库的分工

Zan 已完成主干全量自举，编译器、运行时、驱动和开发工具均由纯 Zan 维护；早期 C11 引导版本冻结归档在 `src/*_c/` 目录，仅作自举参考与兜底。

| 层次 | 负责的内容 | 仓库中的主要位置 |
| --- | --- | --- |
| 纯 Zan 编译器 | 前端解析、宏展开、类型与 ARC 环/无分配检查、MIR 优化（ARC 内联/逃逸/边界消除）、LLVM IR 生成与移动端打包（APK/IPA/HAP） | `src/compiler/`（冻结 C 归档：`src/compiler_c/`） |
| 核心微运行时 | ARC、8 字节对象页、12 字节短串页、原生异常、多 worker 协程调度与平台 I/O | `src/runtime/`（冻结 C 归档：`src/runtime_c/`） |
| 平台原生驱动 | Win32 / D3D12 / OpenGL / Vulkan / Metal 3 / Cocoa / X11 / Android / iOS / OpenHarmony 平台实现 | `src/drivers/`（冻结 C 归档：`src/drivers_c/`） |
| 标准库 | 源码形式的基础类型、集合、IO、编码、并发、SIMD 向量与互操作 | `stdlib/` |
| 扩展包生态 | 88 个按子域拆分的第一方源码包（GUI、3D、Office、网络、数据、AI、游戏、商业 SDK） | `packages/` |
| 开发工具 | `zan-lsp`、`zan-dap`、`zan-pm`、`zan-fmt`、`zan-doc`、`zan-check` 与 `zan-mcp` | `src/lsp/`、`src/dap/`、`src/pm/`、`tools/mcp_server/` |

部分核心类型与方法由编译器直接内建（如 `string`、`List<T>`、`Dictionary<K,V>`、`Console`、`Task`、`Span<T>`），定义分布在 `src/compiler/Sema/TypeChecker.Builtins.zan` 与 `src/compiler/Driver/BuiltinPrelude*.zan`。查 API 时应使用 `zanc --api` 或 MCP 符号索引，不能仅凭搜索 `stdlib/` 断定接口不存在。

## 程序如何运行与精确裁剪

普通控制台程序以类型中的静态 `Main` 方法作为入口，可返回 `void` 或退出码 `int`，并可接收 `string[] args`。桌面 GUI 应用在 Windows 上会自动识别为 `windows` 子系统（无黑框终端）。

编译管线依次执行：**词法/语法解析 → 命名空间索引与按需拉入 → 语义与类型检查 → MIR 中间表示与多轮优化 → LLVM 分片代码生成 → 本地/交叉原生链接（及可选 APK/IPA/HAP 封装）**。

- **按导入精确裁剪**：`using X;` 只加载声明精确 `namespace X;` 的源文件，**绝不级联拉入 `X.Y` 后代命名空间或兄弟包**。大型 SDK（如包含 213 个 API 与 5326 个模型的微信 SDK）拆分为精细子域后，按需引用可消除超过 99% 的无关模型编译负担。
- **多文件输入**：`--auto-stdlib`（默认开启）负责按需发现标准库和扩展包，不替代应用自身源码枚举；多文件项目直接把源码目录（如 `zanc ./src -o app.exe`）或显式 `.zan` 列表交给编译器即可。
- **静态初始化**：静态字段初始化器与静态构造器在进入 `Main` 之前执行，区别于 C# 的首次访问惰性初始化。

## 核心语言特性一览

- **现代类型与代数数据类型（ADT）**：同时支持值语义 `struct`、引用语义 `class`（单继承 + 多接口 + 默认接口方法）、`record` 与 `with` 表达式、**带载荷泛型 `enum`（如 `Option<T>`、`Result<T, E>`）与穷尽 `switch` 模式匹配 + `when` 守卫**、泛型与约束、委托/闭包/事件、元组与解构、运算符重载、扩展方法，以及编译器级双向数据绑定 **`Binding<T>`**。
- **文本与数值**：源文件与 `string` 均为不可变 UTF-8（`Length` 与下标按字节计数，如 `"中文".Length == 6`）；`char` 为 Unicode 码点；数值明确区分 32/64 位整数、浮点与独立 128 位 `decimal`，并提供跨平台 `Vector128` / `Vector256` SIMD 封装。
- **ARC 内存模型与确定性清理**：编译器自动插入引用计数并通过 MIR 优化消除冗余计数、对分配密集热点去税；`weak` 打破引用环；调试模式默认开启 `--check-leaks` 与 `--arc-guard`，退出时可打印完整**孤儿引用环路径**（含字段、容器下标与闭包捕获盒）。外部句柄使用 `IDisposable` + `using` 或显式 `Close()`，不支持用户析构器 `~Type()`。
- **真正的多核协程异步**：`async` 编译为无栈状态机，原生 64 位目标默认接入多 worker 协程调度器与平台原生 I/O（Windows IOCP / Linux epoll / macOS kqueue），配套 `Task.Run`、`Task.Spawn`、`Channel<T>`、`TaskCompletionSource<T>` 与协作式取消。
- **零门槛 C ABI 互操作**：通过 `[DllImport]`、`[StructLayout(LayoutKind.Explicit)]`、`NativeMemory` 与 `Span<T>` 直连操作系统与原生 C 库，Windows x64 / System V AMD64 / AAPCS64 结构体 ABI 完整对齐。

## 与熟悉的 C# 写法对照

| 主题 | Zan 当前行为 |
| --- | --- |
| 运行环境 | LLVM 原生 AOT + 纯 Zan 微运行时，不依赖 CLR 或 JVM |
| 枚举与 ADT | 同时支持传统整数枚举与**带载荷泛型代数数据类型（ADT）**及穷尽 `switch` 匹配 |
| 字符串索引 | UTF-8 字节索引，不是 UTF-16 码元索引 |
| 成员可见性 | 未标修饰符的成员默认公开 |
| 命名空间导入 | `using X;` 精确匹配 `namespace X;`，不级联吞并 `X.Y` |
| 静态初始化 | 进入 `Main` 之前执行 |
| 语句 `switch` | 非空分支末尾隐式退出，仅连续空标签共享分支 |
| 对象清理 | ARC + `weak` + 显式 `Dispose`/`using`，不支持用户析构器 `~Type()` |
| 集合赋值 | `List<T>` / `Dictionary<K,V>` / 数组共享引用存储，无隐式写时复制 |
| 数据绑定 | 编译器原生支持 `Binding<T>` 赋值语法糖，直接桥接控件与模型 |

## 许可与应用分发

仓库根 `LICENSE` 使用 **Zan Community Source License 1.0，附 Runtime & Output Exception**。它允许个人、教学、研究、企业内部和商业生产免费使用，也允许内部修改。

条款限制公开分发修改后的工具链以及将工具链改牌、重新包装成独立产品；原样再分发须保留许可与版权声明。它不是 MIT 许可。

**产物完全自由**：开发者自己的源码及编译输出不因此成为工具链的衍生作品。运行时与输出例外允许开发者自由许可、商业化、闭源售卖和分发自己的应用（包括包含或链接 Zan 运行时、标准库与驱动的可执行文件与库）。各扩展包的独立许可见包内 `zan.pkg` 与 `LICENSE`。具体权利义务以仓库根 `LICENSE` 全文为准。

## 核实来源

- `AGENTS.md`、`docs/ZANC_CLI.md`、`docs/SPEC.md`：纯 Zan 主干目录结构、精准裁剪规则与编译链路。
- `src/compiler/`（`Sema/`、`Mir/`、`Codegen/`、`Packaging/`、`Driver/`）：纯 Zan 自举编译器核心模块。
- `tests/conformance/adt_tagged_union_exhaustive.zan`、`binding_sugar.zan`：泛型 ADT 穷尽匹配与双向绑定语法糖。
- `tests/conformance/main_args.zan`、`cs_list_aliasing.zan`：入口参数与集合别名语义。
- `LICENSE`：ZCSL 1.0 与 Runtime & Output Exception。
