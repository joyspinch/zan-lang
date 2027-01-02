# Zan 生产级语言标准：AI 写、机器验

状态：**主干已落地**（P1、P2、P3、P5 及 P4 核心项已落地；1.0 发行与三端验收红线归 `TASKS.md` `B-ID238`/`B-ID242`/`B-ID247`）。本文件聚焦 **Zan 语言与编译器 S1–S33 验收索引**；全生态工程研发红线、目录骨架、包内分层封装、数据库与前后端契约以唯一工程总纲为准，本文件不重复正文：
- 全生态工程总纲（SSOT）：`docs/standards/CONSTITUTION.md`、`docs/standards/FRONTEND_CONSTITUTION.md`
- 语言语义：`docs/SPEC.md`、`docs/SPEC.zh-CN.md`
- 本仓协作、构建锁与代码机检脚本：`docs/WORKSPACE_CONVENTIONS.md`（尤见 §17/§18）
- ABI 与二进制布局：`docs/OBJECT_LAYOUT.md`
- 命令行、构建、标准库与诊断码：`docs/ZANC_CLI.md`、`docs/BUILD_TOOLCHAIN.md`、`docs/STDLIB.md`、`docs/DIAGNOSTIC_CODES.md`

一句话定位：**像 C# 一样好写，像 Rust 一样可靠，全栈原生、跨平台、确定性 ARC、无 GC 停顿，且让 AI 写的 GUI 与游戏可被机器证明正确。**

## 0. 原则与边界

1. **模块内默认推导，跨模块边界契约固化**：`.zmod` 内置 `CONTRACTS` 契约段（`SurfaceSummaryEmitter.ExportZmodContractsJson`）。函数体与私有模块内部默认自动推导；跨越 `public` / `interface` / 委托 / `.zmod` 独立编译边界时，能力、确定性、线程安全与分配效应必须显式标注或固化（未标注的虚方法、接口成员与委托一律保守处理），不做破坏独立编译的全程序隐式穿透推导。
2. **只用 C# 开发者已认识的形式**：特性 `[...]`、接口、`where`、插值字符串、`switch`，**不新增关键字**（`weak` 已有）。
3. **严格度分档**（`zan.proj` 支持 `strictness = Learn | Standard | Production`，CLI `--strictness=` 覆盖）：

| 档位 | 适用 | 行为 |
|---|---|---|
| `Learn` | 教学、脚本 | 只报错误，本标准新增检查（`S0134`/`S0136`/`S0202`–`S0204`/`W2111`/`W2201`–`W2205`/`W2209`–`W2216`）全部静默 |
| `Standard` | 模板默认 | 安全/并发/泄漏问题报警告并附 fix-it |
| `Production` | `--publish` 强制 | 上述问题一律报错（含 `W2111`/`W2201`–`W2205`/`W2209` 升级为错误）；包能力必须显式声明 |

**明确不做**：新增关键字、生命周期标注、强制效果注解、语言层 LLM 关键字（放独立包如 `Zan.Ai`）、线上停顿型循环回收器（破坏 ARC 尾延迟；静态具体类型环由 S11/S12 拦截，动态环由 S13 debug 试删诊断与所有权规范兜底）。

## 1. AI 接口层（S1–S5，已全部落地）

AI 工作循环已收敛为：**改代码 → `zan-check` → 应用 fix-it**；`zanc --emit-symbols` / `--gen-meta` 可输出类型索引与编译单元元数据 JSON。

| 编号 | 能力 | 现行契约与入口 |
|---|---|---|
| S1 | `zanc --diag=json` | 已落地，见 `docs/ZANC_CLI.md` §1.8（JSON Lines、位置/结束位置、`spec` 与 `conformance` 链接；fix-it 覆盖 `E0032`/`E2084`/`E2085`/`E1005`/`E2073`/`E2116`/`W2111`；`zan-lsp` 经 `data.fix` 与 codeAction 下发；钉 `diag_json_fixit`、`diag_json_class_cycle`、`diag_fixits_apply`） |
| S2 | `zanc --query` | 已落地，见 `docs/ZANC_CLI.md` §1.7a（catch 扣除、override/接口实现展开、方法组；委托目标运行期才定，不展开） |
| S3 | `scripts/affected.py` + `--emit-deps` | 已落地，见 `docs/ZANC_CLI.md` §5（按真实依赖与 ctest 注册推导最小命中面） |
| S4 | `zanc --summary` | 已落地，见 `docs/ZANC_CLI.md` §1.7（公开签名 + 契约列 + 效果列 + 文档；钉 `summary_surface`、`summary_contracts`） |
| S5 | `zan-check` | 已落地，见 `docs/ZANC_CLI.md` §1.8（编译诊断 + 泄漏门禁 + `ui` 布局检查 + `replay` 回放校验合为单份 JSON） |

## 2. 高安全（S6–S9）

- **S6 上下文感知插值字符串（已落地）**：见 `stdlib/System/SqlInterpolation.zan`、`stdlib/System/HtmlInterpolation.zan`、`stdlib/System/ArgvInterpolation.zan`、`stdlib/System/Diagnostics/Process.zan` 与诊断 `S0134`（默认告警）/ `S0135`（`--publish` 报错）。直接传 `$"..."` 自动匹配参数化/转义/拆分重载；先拼普通 `string` 再传触发告警或报错。
- **S7 包能力清单（已落地）**：见 `docs/ZANC_CLI.md`（`--check-capabilities` / `--publish`）与 `S0133`。从调用图推导 `Net`/`File`/`Process`/`Registry`/`Clipboard`/`Native`；入口工程必须声明 `capabilities`，未声明依赖包的能力并入入口工程校验。
- **S8 可空引用流分析（主干已落地，持续渐进标注）**：由 `TypeChecker` 与 `src/compiler/Sema/Checks/NullFlowChecker.zan` 实现。支持 `T?`、`?.`、`??`、后缀 `!` 及空检查收窄；`--publish`/`--release` 默认 `--strict-null`（`--no-strict-null` 显式降级）。

| 场景 | 默认档 | `--strict-null`（仅用户代码） |
|---|---|---|
| 对未收窄的 `T?` 解引用 | `S0202` 告警 | `E3108` 错误 |
| `T?` 值流入非空目标（局部/字段/属性/参数/返回） | `S0203` 告警 | `E3108` 错误 |
| 字面 `null` 流入未标注引用类型 | 不报（oblivious） | `E3108` 错误 |
| 构造结束时未赋值的非空实例字段/自动属性 | 不报 | `E3108` 错误 |
| 解引用可能返回 `null` 的方法结果 | `E2083` 错误 | `E2083` 错误 |

  *现行边界与缺口*：泛型参数 `T`、`ref`/`out` 实参、`params` 数组及数组元素默认 `null` 暂不检查；`stdlib` 与 `packages` 内未标注参数/字段仍按 oblivious 处理。核心可空返回接口已标注 `T?`（`StreamReader.ReadLine`/`ReadLineAsync`/`TryTakeBufferedLine`、`Guid.Parse`/`NewV4`/`Normalize`、`TimeZoneInfo.FromPosixString`/`FromTzData`/`GetBuiltinPosixRule`、`PosixRule.Parse`、`PosixTransitionRule.Parse`、`DateTime.ParseDate`、`RandomNumberGenerator.GetBytes`、`TaskJoin.AttachCancellation`、`TaskCompletionSource.AttachCancellationToken`、`AttributeReader`、`ProcessSpawn.Spawn*`、`ProfileSession.GetMetric`、`ServiceProvider.GetService`、`Convert.FromBase64String`、`ExclusiveFileWriter.CreateNew`、`AnonymousFileStage.TryWrite`、`WindowsFileStage.TryWrite`、`Buffer.*Hardware`、`NativeMemory.Sha*/Sm3*/Base64Encode`、`Marshal.PtrToString*`；钉 `diag_null_flow_stdlib_default`、`diag_null_flow_stdlib_strict`、`stdlib_s8_nullability`），其余 `stdlib`/`packages` 签名仍待渐进标注。
- **S9 无未定义行为（已落地）**：`unsafe`/`DllImport` 外边界检查常开；`-g` 默认启用 `CheckedArith`；未初始化局部读取由语义期 `E2098` 拒绝，并由 MIR 层 `FlowSafetyPass`（`W2201`/`W2202`）做 CFG 级兜底与确定性空解引用检测。

## 3. 高可用：ARC 默认不泄漏（S10–S15，已全部落地）

| 编号 | 能力 | 现行契约与入口 |
|---|---|---|
| S10 | 泄漏门禁 | 已落地，见 `docs/ZANC_CLI.md`「泄漏门禁（S10）」：`run_case` 默认 `--check-leaks`，`tests/leak_baseline.txt` 已清零 |
| S11 | 类型图强环检查 | 已落地，见 `docs/SPEC.md` §6.4：`W2111`/`W2209` 拦截用户具体类强引用环（含集合/数组）并附 `weak` fix-it；动态环（委托/接口/`object`）留给 S12/S13 |
| S12 | 事件订阅弱捕获 | 已落地，见 `docs/SPEC.md` §6.4：`+=` 目标以 `this` 为根时 lambda 弱捕获 `this` |
| S13 | debug 环诊断 | 已落地，见 `docs/ZANC_CLI.md` §1.5：`--check-leaks` 试探删除残留对象并打印孤儿环路径；`Environment.Exit` 仅计孤儿环 |
| S14 | 结构化崩溃报告 | 已落地：`stdlib/System/Diagnostics/CrashReporter.zan`、`src/runtime/Core/CoreEh.zan`、`src/runtime/crash/CrashRt.Posix.zan` 与 `CrashRt.Win{Io,Guard}.zan` 支持 `ZAN_CRASH_JSON=<路径>`（零堆分配输出 `zan-crash-v1` JSON，含 ASLR `image_base`、`sched_seed` 与 `recent_input_frames`），配套 `scripts/zan_symbolicate.py` 离线反解剥离产物调用栈 |
| S15 | 资源未释放告警 | 已落地：`DisposableLeakPass`（`W2203` + fix-it）检测未入 `using`/未释放且未转移所有权的局部 `IDisposable` |

## 4. 高并发（S16–S19）

- **S16 跨线程共享推导（主干已落地）**：`src/compiler/Sema/Checks/SendableChecker.zan`（默认 `W2210`，`--strict-sendable`/`--publish`/`--release` 为 `E3107`，`--no-strict-sendable` 降级）。要求传入 `Thread.Start`、`Task.Run`/`Task.Spawn`、并发集合/通道的对象为值类型、深度不可变或标注 `[ThreadSafe]`；支持 `Locked<T>`（`stdlib/System/Threading/Locked.zan`）且禁止将 `[UiThreadOnly]` 作为 `[ThreadSafe]` 泛型实参。附带收益：`EscapeAnalysisPass` 对不逃逸堆对象标 `ObjTwNonAtomic = 0x10000000U`，`MirCodegen.ArcFast` 与 `CoreArc` 走内联非原子 RC 分支。
  *剩余缺口*：委托值、类型参数及 `async` 方法跨 `await` 换线程暂不在静态检查范围内。
- **S17 结构化并发（已落地）**：`stdlib/System/Threading/TaskGroup.zan` 与 `TaskTree.zan` 绑定父子任务生命周期与取消；`src/compiler/Sema/Checks/ParseRiskChecker.zan` 检测丢弃未 `await`/未保存的 `Task`（默认 `W2214`，发布档报错，`--no-strict-tasks` 降级）。
- **S18 确定性测试调度器（主干已落地）**：`AsyncRuntime` 单线程确定性驱动、虚拟时钟与调度种子（联动 S14）已落地。*剩余缺口*：DAP 时间回溯调试尚未实现。
- **S19 UI 线程归属推导（已落地）**：`Control` 及派生类标注 `[UiThreadOnly]`，`SendableChecker.zan` 拦截后台线程直接访问（默认 `W2211`，发布档 `E3109`）。

## 5. GUI 可验证（S20–S24）

S20–S24 中的 `Gui.Form`、`[HtmlView]` 和 `zan-gui-aot` 属于对应编译器通道的验收记录，见 [设计契约](UI_AOT_DESIGN.md)。独立包 Zan.Gui 2.x 采用 `Window` 与 `zan-gui-gen`，见 [现行架构](GUI_REFACTOR.md)。旧通道的验收不覆盖新包的组件和皮肤。

- **S20 标记参与编译（主干已落地）**：对派生自 `Gui.Form`/`Gui.ChildWindow` 的用户类配对同名 `.html`，编译期校验处理器名（`E2112`）、`bind`/`:属性` 路径（`E2113`）、`z-mount` 字段（`E2114`）及非法非点分绑定（`E2115`），钉 `markup_check_compile`。*剩余缺口*：未生成类型化元素 `id` 字段，未知标签/属性检查需编译期组件注册表，尚未实现。
- **S21 语义树导出（已落地）**：启用 `UiDriver` 的程序在 `ZAN_UI_DUMP=<文件>` 下首帧后导出语义树（role/name/state/bounds/enabled），见 `docs/ZANC_CLI.md` 环境变量表；统一 `zan` CLI 门面（`src/cli/ZanCli.zan`，含 `zan run`/`build`/`test`/`pkg`/`symbolicate` 等）已落地。
- **S22 布局不变量检查（已落地）**：`Gui.Testing.UiCheck` 与 `zan-check` `ui` 步无头检查 `offscreen`/`collapsed`/`truncated`/`small_target`/`overlap` 及 WCAG 2.1 AA `low_contrast`（钉 `conformance_gui_uicheck_contrast`、full 档 `template_ui_check`）。
- **S23 / S24 脱窗 UI 测试（已落地）**：`Gui.Testing.UiTest` 支持 `UiTest.Open(vm)` 脱窗建树绑定与断言（钉 `conformance_gui_uitest_login`）。因 S20 不生成类型化字段，现行 API 按控件名操作并在运行期对照真实控件树校验（拼写错误给 `"did you mean"`），用法见 `Zan.Gui` README。

## 6. 游戏可验证（S25–S29）

- **S25 确定性模式（已落地）**：`[Deterministic]` 效果检查（`S0132`）禁止墙钟、未加种随机、平台 `libm` 超越函数、FMA（禁用 `--fp-contract`）、IO/线程/`Gui` 及跨边界未标注调用，配合纯 Zan 确定性数学库 `System.DetMath`。
- **S26 回放即测试（已落地）**：`IReplaySim` / `ReplayLog` / `Replay.Record·Verify·Fuzz` 与 `zan-check` `replay` 步已落地（钉 `case_game_replay`、`zan_check_report`、full 档 `template_game_replay`；跨平台逐字节一致归 S33）。
- **S27 规则即不变量（回放/模糊已落地）**：`[Invariant]` 的 `public` 无参 `bool` 方法由 `Invariants.Check` 在回放校验与机器人模糊（`Replay.Fuzz`）中每帧调用。*剩余缺口*：普通 debug 运行的游戏循环尚未接入每帧不变量检查。
- **S28 设计结构可证（已落地）**：枚举/ADT/布尔穷尽 `switch` 检查 `W2205`（`src/compiler/Sema/TypeCheck/TypeChecker.Patterns.zan`）与 `Zan.Game.Data` 跨表外键校验（`TableSchema.ValidateCrossRefs`）已落地。
- **S29 帧预算静态检查（已落地）**：`FrameHotPass`（`W2204`）检查 `[FrameHot]`/`[ZeroAlloc]` 热路径上的残留分配、传递分配、未标注间接调用与循环内 ARC 流量。

## 7. 规范与测试互锚（S30–S33，已全部落地）

| 编号 | 能力 | 现行契约与入口 |
|---|---|---|
| S30 | 语义规范补全 | `docs/SPEC.md` 与 `docs/SPEC.zh-CN.md` 同步涵盖 `SPEC-ARC-01..07`、`SPEC-ASYNC-01..04`、`SPEC-GEN-01..04` |
| S31 | 规则锚定机检 | `scripts/check_spec_anchors.py` + `tests/test_spec_anchors.py` 机检存在性、期望文件、诊断一致性与中英零漂移 |
| S32 | 泛型双路径差分 | `tests/conformance/generic_dual_path_matrix.{zan,out}` 对照单态化与 `$__Canon`+`__gctx` 路径 |
| S33 | 跨平台一致性矩阵 | `tests/cross_platform_matrix.txt` + `scripts/run_cross_platform_matrix.py` + `tests/test_cross_platform_matrix.py`，CI 比对三端 SHA-256 |

## 8. 阶段总览与剩余缺口

| 阶段 | 状态 | 说明 |
|---|---|---|
| **P1 地基（S1–S5, S10–S13）** | 已落地 | AI 接口、泄漏门禁、强环检查、事件弱捕获与环诊断全部收口 |
| **P2 GUI（S20–S24）** | 主干落地 | 存量模板持续向 `[HtmlView]` AOT 迁移；统一 `zan` CLI 已落地，仅剩 S20 类型化 `id`/标签检查 |
| **P3 游戏（S25–S29）** | 主干落地 | 仅剩 S27 普通 debug 游戏循环每帧不变量检查未接入 |
| **P4 安全与并发（S6–S9, S14–S19）** | 主干落地 | 仅剩 S8 其余 `stdlib`/`packages` 可空标注、S16 委托/类型参数/跨 `await` 换线程、S18 DAP 时间回溯 |
| **P5 规范（S30–S33）** | 已落地 | 规范、锚点机检、泛型双路径差分与跨平台一致性矩阵全部收口 |

## 9. 架构与工程总纲索引（已收敛至唯一总纲）

- **唯一工程总纲（SSOT）**：四大北极星、全栈封装口诀（**同构直达，单源派生；基座兜底，非二不抽；边界直通，状态归位**）、包内分层解耦与调用图可裁剪五条硬规则、目录骨架与容量阈值（`≤ 15`）、数据库与前后端统一契约、唯一 `build/` + `build/_probe/` 路径与机检门禁，统一收敛于 [`docs/standards/CONSTITUTION.md`](standards/CONSTITUTION.md) 及配套 [`docs/standards/FRONTEND_CONSTITUTION.md`](standards/FRONTEND_CONSTITUTION.md)，本文件不重复正文。
- **规范不硬编码具体 API 清单**：文档与技能只锁死架构不变式与判定边界；具体方法签名、路由表、实体列映射与控件属性一律以源码及编译器/MCP 语义索引（`zanc --summary`、`zanc --query`、`zan_api_search`、`zan_route_lookup`、`zan_orm_lookup`、`zan_gui_snapshot`）实时派生为准。
- **本仓机检脚本与无级联契约**：见 `docs/WORKSPACE_CONVENTIONS.md` §17–§18。

## 10. 对外差异化验证与下一阶段路线图

- **对外基准对比（脚本已落地，待三端归档，对应 `TASKS.md` `B-ID247` / `B-ID238`）**：`scripts/bench_1_0_compare.py` 与 `tests/run_size_budget.cmake` 已落地（同题对比 Go / Rust / C# NativeAOT 的体积、冷启动、RSS、HTTP QPS/P99 与 GUI 帧抖动），待随三端 Release 验收归档。
- **已落地基础与剩余演进目标**（详见 [`docs/ROADMAP_1_0.md`](ROADMAP_1_0.md)）：
  - 生态与稳定契约：1.0 兼容性契约（`docs/COMPATIBILITY_1_0.md`）、105+ 独立包仓、`src/pm/`（`zan.lock`、SHA-256 缓存、HTTPS 私有 Registry 与 P-256 签名校验）已落地；剩余 Core 20 切固定 `v1.0.0` Tag 与编译器版本约束声明。
  - 跨平台与渲染：Retained Layer、统一 2D/3D RHI 与持久图集已落地；剩余 Win/macOS/Linux 三端干净 CI 全绿与 Linux Wayland 第二期补齐（`WindowsGdiPresenter` 已不在 `zan-gui/src/` 中）。
  - 可观测诊断工具：在线 ARC 堆与孤儿环快照（`CoreArc.zan` `zan_arc_dump_snapshot` / `ArcDiagnostics.zan`）与离线符号反解（`scripts/zan_symbolicate.py`）已落地；剩余原生 Profiler（`perf`/Instruments/ETW）火焰图适配与 DAP 时间回溯。
