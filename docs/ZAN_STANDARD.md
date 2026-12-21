# Zan 生产级语言标准：AI 写、机器验

状态：**主干已落地**（P1、P2、P3、P5 及 P4 核心项已落地；1.0 发行与三端验收红线归 `TASKS.md` `B-ID238`/`B-ID242`/`B-ID247`）。本文件是 Zan 的**总纲与 S1–S33 验收索引**（不另建第二份总纲，遵循 `docs/WORKSPACE_CONVENTIONS.md` 附录「不新增第八份规范」）。具体细则以各唯一权威文档为准，本文件不重复正文：
- 语言语义：`docs/SPEC.md`、`docs/SPEC.zh-CN.md`
- 工程、目录、代码机检与依赖纪律：`docs/WORKSPACE_CONVENTIONS.md`（尤见 §17/§18）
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
- **S8 可空引用流分析（主干已落地，持续渐进标注）**：由 `TypeChecker` 与 `src/compiler/Sema/NullFlowChecker.zan` 实现。支持 `T?`、`?.`、`??`、后缀 `!` 及空检查收窄；`--publish`/`--release` 默认 `--strict-null`（`--no-strict-null` 显式降级）。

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
| S14 | 结构化崩溃报告 | 已落地：`stdlib/System/Diagnostics/CrashReporter.zan`、`src/runtime/Core/CoreEh.zan`、`src/runtime/crash/rt_crash_posix.zan` 与 `rt_crash_win_{io,guard}.zan` 支持 `ZAN_CRASH_JSON=<路径>`（零堆分配输出 `zan-crash-v1` JSON，含 `sched_seed` 与 `recent_input_frames`） |
| S15 | 资源未释放告警 | 已落地：`DisposableLeakPass`（`W2203` + fix-it）检测未入 `using`/未释放且未转移所有权的局部 `IDisposable` |

## 4. 高并发（S16–S19）

- **S16 跨线程共享推导（主干已落地）**：`src/compiler/Sema/SendableChecker.zan`（默认 `W2210`，`--strict-sendable`/`--publish`/`--release` 为 `E3107`，`--no-strict-sendable` 降级）。要求传入 `Thread.Start`、`Task.Run`/`Task.Spawn`、并发集合/通道的对象为值类型、深度不可变或标注 `[ThreadSafe]`；支持 `Locked<T>`（`stdlib/System/Threading/Locked.zan`）且禁止将 `[UiThreadOnly]` 作为 `[ThreadSafe]` 泛型实参。附带收益：`EscapeAnalysisPass` 对不逃逸堆对象标 `ObjTwNonAtomic = 0x10000000U`，`MirCodegen.ArcFast` 与 `CoreArc` 走内联非原子 RC 分支。
  *剩余缺口*：委托值、类型参数及 `async` 方法跨 `await` 换线程暂不在静态检查范围内。
- **S17 结构化并发（已落地）**：`stdlib/System/Threading/TaskGroup.zan` 与 `TaskTree.zan` 绑定父子任务生命周期与取消；`src/compiler/Sema/ParseRiskChecker.zan` 检测丢弃未 `await`/未保存的 `Task`（默认 `W2214`，发布档报错，`--no-strict-tasks` 降级）。
- **S18 确定性测试调度器（主干已落地）**：`AsyncRuntime` 单线程确定性驱动、虚拟时钟与调度种子（联动 S14）已落地。*剩余缺口*：DAP 时间回溯调试尚未实现。
- **S19 UI 线程归属推导（已落地）**：`Control` 及派生类标注 `[UiThreadOnly]`，`SendableChecker.zan` 拦截后台线程直接访问（默认 `W2211`，发布档 `E3109`）。

## 5. GUI 可验证（S20–S24）

编译期 AOT 通道 `[HtmlView]` + `zan-gui-aot` + `.rodata` ZCSS 预索引已落地（见 `docs/UI_AOT_DESIGN.md`），存量模板持续向 AOT 迁移。

- **S20 标记参与编译（主干已落地）**：对派生自 `Gui.Form`/`Gui.ChildWindow` 的用户类配对同名 `.html`，编译期校验处理器名（`E2112`）、`bind`/`:属性` 路径（`E2113`）、`z-mount` 字段（`E2114`）及非法非点分绑定（`E2115`），钉 `markup_check_compile`。*剩余缺口*：未生成类型化元素 `id` 字段，未知标签/属性检查需编译期组件注册表，尚未实现。
- **S21 语义树导出（已落地，入口为环境变量）**：启用 `UiDriver` 的程序在 `ZAN_UI_DUMP=<文件>` 下首帧后导出语义树（role/name/state/bounds/enabled），见 `docs/ZANC_CLI.md` 环境变量表。*剩余缺口*：`zan run` 子命令尚不存在，暂以环境变量代替。
- **S22 布局不变量检查（已落地）**：`Gui.Testing.UiCheck` 与 `zan-check` `ui` 步无头检查 `offscreen`/`collapsed`/`truncated`/`small_target`/`overlap` 及 WCAG 2.1 AA `low_contrast`（钉 `conformance_gui_uicheck_contrast`、full 档 `template_ui_check`）。
- **S23 / S24 脱窗 UI 测试（已落地）**：`Gui.Testing.UiTest` 支持 `UiTest.Open(vm)` 脱窗建树绑定与断言（钉 `conformance_gui_uitest_login`）。因 S20 不生成类型化字段，现行 API 按控件名操作并在运行期对照真实控件树校验（拼写错误给 `"did you mean"`），用法见 `Zan.Gui` README。

## 6. 游戏可验证（S25–S29）

- **S25 确定性模式（已落地）**：`[Deterministic]` 效果检查（`S0132`）禁止墙钟、未加种随机、平台 `libm` 超越函数、FMA（禁用 `--fp-contract`）、IO/线程/`Gui` 及跨边界未标注调用，配合纯 Zan 确定性数学库 `System.DetMath`。
- **S26 回放即测试（已落地）**：`IReplaySim` / `ReplayLog` / `Replay.Record·Verify·Fuzz` 与 `zan-check` `replay` 步已落地（钉 `case_game_replay`、`zan_check_report`、full 档 `template_game_replay`；跨平台逐字节一致归 S33）。
- **S27 规则即不变量（回放/模糊已落地）**：`[Invariant]` 的 `public` 无参 `bool` 方法由 `Invariants.Check` 在回放校验与机器人模糊（`Replay.Fuzz`）中每帧调用。*剩余缺口*：普通 debug 运行的游戏循环尚未接入每帧不变量检查。
- **S28 设计结构可证（已落地）**：枚举/ADT/布尔穷尽 `switch` 检查 `W2205`（`src/compiler/Sema/TypeChecker.Patterns.zan`）与 `Zan.Game.Data` 跨表外键校验（`TableSchema.ValidateCrossRefs`）已落地。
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
| **P2 GUI（S20–S24）** | 主干落地 | 存量模板持续向 `[HtmlView]` AOT 迁移；S20 类型化 `id`/标签检查、S21 `zan run` 未做 |
| **P3 游戏（S25–S29）** | 主干落地 | 仅剩 S27 普通 debug 游戏循环每帧不变量检查未接入 |
| **P4 安全与并发（S6–S9, S14–S19）** | 主干落地 | 仅剩 S8 其余 `stdlib`/`packages` 可空标注、S16 委托/类型参数/跨 `await` 换线程、S18 DAP 时间回溯 |
| **P5 规范（S30–S33）** | 已落地 | 规范、锚点机检、泛型双路径差分与跨平台一致性矩阵全部收口 |

## 9. 架构与全栈高能效封装总纲

- **工程与代码纪律**：依赖严格无环（`stdlib/` 不引用 `packages/`）、按导入精确加载无级联、一文件一类型与 `Type.Role.zan` 命名、单层目录职责分层（建议 `≤ 15` 独立文件）、增量规模熔断及分层棘轮，唯一正文见 `docs/WORKSPACE_CONVENTIONS.md` §17–§18，本文件不重复。
- **规范不硬编码具体 API 清单**：文档与技能只锁死**架构不变式、同构法则与判定边界**；具体方法签名、路由表、实体列映射与控件属性一律以源码及编译器/MCP 语义索引（`zanc --summary`、`zanc --query`、`zan_api_search`、`zan_route_lookup`、`zan_orm_lookup`、`zan_gui_snapshot`）实时派生为准。平台演进后被推翻的旧写法与过时文档应改尽改、应删尽删，不叠兼容补丁层。
- **全栈高能效封装六大母定律（吸收一线实战极简架构精髓，经原生 AOT + ARC + 静态编译全面升华）**：
  一句话总纲：**同构直达，单源派生；基座兜底，非二不抽；边界直通，状态归位。**
  封装的唯一判据是**能效比**（用最少的概念、最低的跳转层数与最小的运行期开销，根除整类缺陷），绝不是堆砌学院派设计模式。
  1. **拓扑同构，一跳直达（禁寻址迷宫与平行映射表）**：外部入口、物理目录、`namespace`、核心类型文件与底层状态/存储真源保持 $O(1)$ 直觉同构——看到任何入口（URL、界面窗口、游戏系统、CLI 命令、SDK 业务域）无需查路由注册表或 IoC 装配配置即可一跳推知文件与数据真源；禁止建 `Common/Utils/Misc/Helpers` 杂物间。
  2. **单源声明，编译派生（禁人工同步双份契约）**：同一事实（数据结构、标记布局、接口契约、配表 schema、仿真不变量）只写一次；校验、绑定、序列化、样式预索引、权限门禁、接口文档与结构同步一律由 `zanc` 编译期静态降级（AOT / MIR 织入）或声明式引擎自动派生，从源头消灭双份代码漂移。
  3. **横切下沉，基座兜底（禁散落样板与手工布防）**：高频且一旦遗漏即成事故的横切纪律——ARC 与 `IDisposable` 确定性释放（S10–S15）、UI 线程隔离（S19）、帧热路径零分配（S29）、上下文插值防注入（S6）、可空流收窄（S8）、惰性资源租约、默认拒绝鉴权、异常脱敏与耗时记账——全部焊死在编译器与各域基座中，确保业务层只写纯粹的规则差异。
  4. **非二不抽，扁平门面（禁学院派空壳套娃）**：无**第二个真实生产实现**（测试桩除外）严禁预抽 `IXxx` 接口、`*Provider`、`*Adapter`、`*Strategy`；无复杂分阶段状态校验严禁为单类造 `*Builder`/`*Factory`（直用构造函数或初始化器）；严禁无逻辑增量的空壳透传层与打断 `zanc --query` 静态调用链的进程内消息总线；类库、建模器与外部 SDK 按领域暴露扁平门面，少量标量直接作形参，禁生成器重复词缀长名与 1–2 字段一次性请求/响应碎片包装类。
  5. **边界直通，紧凑布局（禁 DTO/Mapper 多层搬运链）**：契合原生编译与 ARC 引用计数特性，I/O 边界坚持只读零 DOM 扁平游标/磁带直读、输出单遍流式直写、连续缓冲与 SIMD 批处理，**严禁** `Entity → BO → DTO → VO` 多层同构拷贝与运行期反射 `Mapper`；主记录、布局盒、游戏实体与 3D 网格坚持 4/8 字节定长扁平结构优先，变长大载荷按键拆分、边缘键控批量缝合。
  6. **状态归位，自愈并发（禁瞬时态出进程与后台轮询协程）**：按“丢了出不出事”三级归位——高频瞬时态留驻进程内存定长槽位或原子变量，共享热数据走同步受控缓存（多唯一键用窄指针收敛回单一主键真源），不可丢事实落持久层；防抖、冷却、租约锁与缓存失效优先用“单调钟 + 绝对到期戳惰性自愈”或“代际版本号比对” $O(1)$ 同步完成，禁起后台定时器协程轮询，禁跨 `await` 持 OS 互斥锁（S16）。

| 领域 | 同构与单源派生投影 | 基座兜底与零搬运热路径 | 严禁的学院派反模式 |
|---|---|---|---|
| **编译器 / 标准库** | 源码目录 = 模块边界；`.zmod` 契约段与调用图单源推导能力（S7）与诊断 fix-it（S1） | ARC 非逃逸非原子快路径、S6/S8/S9/S15 静态闸门、SIMD 切片与 `NativeMemory` 直通 | `stdlib` 反向依赖扩展包、运行期反射兜底静态类型错误、逐字符分配循环 |
| **桌面 / GUI** | 窗口视觉区块 ↔ 同名 `.html`/`.css` ↔ 同名窗口/组件类 ↔ 强类型视图状态；`[HtmlView]` AOT 绑定（S20） | `[UiThreadOnly]` 主线程专职输入与绘制（≤2ms），异步作业封送回填，标准控件 + 主题令牌组合 | 自绘常规控件、UI 线程阻塞 IO/SQL、为单窗口套多层空壳 `Presenter/ViewModel/Command` |
| **游戏 / 3D 建模** | 玩法系统/资产部件 ↔ `Type.Facet.zan` ↔ 配表/参数化生成函数；碰撞、交互与渲染同源推导尺寸 | 固定逻辑步长与高刷呈现解耦、`[FrameHot]` 零分配（S29）、单调钟自愈冷却、网格初始化缓存 | 帧循环内动态字典/闭包/字符串分配、单模型配 `*Builder/*Factory` 套娃、默认桌面皮裸交付 |
| **服务端 / Web** | HTTP 路径 ↔ 业务域目录/命名空间 ↔ 控制器动作 ↔ 实体与物理表；一次取参即校验即接口文档 | 特性编译织入派发/事务/互斥蹦床、请求级惰性连接租约、定长槽位到期戳自愈锁、代际同步鉴权 | 冗余硬编码路由表、空壳 `Service/DAO`、`DTO/VO/AutoMapper` 搬运链、进程内 `MediatR` 总线 |
| **数据 / 存储** | 物理表/存档段 ↔ 窄定长强类型实体；元数据封口预计算槽位，编译期静态降级字段选择器 | 持久层只做索引定位（主键覆盖计数、深页反向、延迟关联），跨集关联在内存键控批量缝合 | 跨大表慢 `JOIN`、深层惰性导航对象图、把瞬时计数塞进持久层自造热点行 |
| **基础包 / 外部 SDK** | `namespace_layout = "directory"` 按 `using` 精确裁剪（零隐式全量注册表） | 作用域连接/HTTP 池化复用、标量形参直传、流式编解码直读直写 | 单实现 `IXxx/*Provider`、生成器 `*ApisApi*` 重复词缀长名、1–2 字段 `*Request/*Response` 空壳 |

## 10. 对外差异化验证与下一阶段路线图

- **对外基准对比（当前目标，对应 `TASKS.md` `B-ID247` / `B-ID238`）**：同一程序（JSON 服务 + GUI 小应用 + 模板游戏）与 C# NativeAOT 对比启动时间、常驻内存、HTTP QPS/P99、产物体积与帧时间抖动，依托 `tests/run_size_budget.cmake` 与性能基准套件随三端 Release 验收归档。
- **下一阶段演进目标（目标设计，落地前不为真）**：
  - 生态与稳定契约：SemVer/ABI/LTS 契约、独立包仓与中心/私有 Registry（含 lockfile 与包签名）。
  - 跨平台与渲染：macOS/Windows/Linux 真机 CI 矩阵；Retained Layer、CPU 2D 分条并行、统一 2D/3D RHI 与持久 LRU 图集。
  - 可观测诊断工具：profiler、ARC 泄漏追踪与协程栈转储。
