# Zan 生产级语言标准：AI 写、机器验（设计提案）

状态：**主干已落地**（P1、P2、P3、P5 及 P4 核心项已落地；1.0 发行与三端验收红线归 `TASKS.md` `B-ID238`/`B-ID242`/`B-ID247`）。全文除标注「已落地」或「当前实现」的段落外，
**在对应能力落地前均不为真**。设计提案的收缩与退出规则见 `WORKSPACE_CONVENTIONS.md`
附录 §7：能力项落地时，同一次提交把语义写进对应规范，并把本文该条目改为一行"已落地，见 X"。

一句话定位：**像 C# 一样好写，像 Rust 一样可靠，第一门让 AI 写的 GUI 与游戏可以
被机器证明正确的原生语言。**

## 0. 问题与原则

### 0.1 为什么要升级标准

AI 时代写代码的边际成本趋近于零，瓶颈转移到两处：

1. **验证**：一段代码对不对，机器能多快、多确定地回答。
2. **理解**：AI 能否在有限上下文里准确掌握现有代码与语言语义。

本仓库自身就是证据：`AGENTS.md` 的 18 条硬规则、`.agents/skills/` 下的
`language-facts.md`、ctest 定向命中面机检，本质都是**用流程补语言/编译器没提供的
能力**。本标准把这些能力收回到语言与编译器里。

### 0.2 三条铁律（不增加上手成本）

1. **模块内默认推导，跨模块边界契约固化**（已落地：`.zmod` 二进制产物内置 `CONTRACTS` 契约段，由 `SurfaceSummaryEmitter.ExportZmodContractsJson` 固化公开签名契约）。函数体与私有模块内部，新手什么都不写，编译器自动推导并在 IDE 悬停/文档里展示；显式写出来即成为不可退化的锁。但跨越 `public` / `interface` / 委托 / `.zmod` 独立编译边界时，能力/确定性/线程安全/分配效应必须以显式特性或 `.zmod` 固化契约摘要表达（未标注的虚方法、接口成员与委托一律保守视为可能分配、非确定性、可能跨线程并具默认副作用），**绝不以牺牲 `.zmod` 独立编译或制造 SemVer 传染性破坏为代价做全程序隐式穿透推导**。
2. **只用 C# 开发者已认识的形式**：特性 `[...]`、接口、`where`、插值字符串、
   `switch`。**不新增关键字**（`weak` 已有）。
3. **严格度分档**（已落地：`zan.proj` 支持 `strictness = Learn | Standard | Production`，CLI `--strictness=` 覆盖，参照 C# `<Nullable>enable</Nullable>`）：

| 档位 | 适用 | 行为 |
|---|---|---|
| `Learn` | 教学、脚本 | 只报错误，本标准新增检查（`S0134`/`S0136`/`S0202`–`S0204`/`W2111`/`W2201`–`W2205`/`W2209`–`W2216`）全部静默 |
| `Standard` | 模板默认 | 安全/并发/泄漏问题报警告，并附 fix-it |
| `Production` | `--publish` 强制 | 上述问题一律报错（含 `W2111`/`W2201`–`W2205`/`W2209` 升级为错误）；包能力必须显式声明 |

新手体验与现在完全一致；严格只在发布门槛生效。

### 0.3 明确不做

- 新增关键字、生命周期标注、强制效果注解。
- 自然语言编程、语言内嵌 prompt（不可验证，与本标准方向相反）。
- 语言层 LLM 关键字：Schema 派生、tool-calling 绑定等做成独立包
  （如 `Zan.Ai`），不进语法。
- 线上停顿型循环回收器（cycle collector）：会破坏 ARC 的确定性尾延迟卖点；静态具体类型环由 §3 的 S11 检查与 S12 事件弱捕获拦截，经 `interface`/`object`/泛型容器/任意闭包形成的动态环在理论上不可静态判定，由 debug 试删环诊断（S13）与清晰的所有权/弱引用规范兜底（不夸大 S11 对动态环的覆盖率）。

---

## 1. AI 接口层：编译器是 AI 的一等接口

### 1.1 当前实现

- S1–S5 已全部落地（见下表及 `docs/ZANC_CLI.md`），AI 工作循环已收敛为**改代码 → `zan-check` → 应用 fix-it**；`zanc --emit-symbols` / `--gen-meta` 可输出类型索引与编译单元元数据 JSON。

### 1.2 目标设计

| 编号 | 能力 | 说明 |
|---|---|---|
| S1 | `zanc --diag=json` | **已落地，见 `docs/ZANC_CLI.md` §1.8**（JSON Lines、编号、位置、结束位置 `end`、`spec` 规范锚点与 `conformance` 用例链接；fix-it：E0032 缺 `;`、E2084/E2085/E1005 拼写建议、E2073 `=`→`==`、E2116 补 `await `、W2111 补 `weak`；zan-lsp 经 `data.fix` 下发补丁、codeAction 给 quickfix；钉 `diag_json_fixit`、`diag_json_class_cycle`、`diag_fixits_apply`） |
| S2 | `zanc query <符号>` | 已落地为 `zanc --query`，见 docs/ZANC_CLI.md §1.7a（catch 扣除、override/接口实现展开、方法组）；经委托变量的调用目标运行期才定，不展开 |
| S3 | `zanc --affected <diff>` | 已落地为 `scripts/affected.py`（映射要读 ctest 注册信息，不归编译器）+ `zanc --emit-deps` 记真实依赖，见 docs/ZANC_CLI.md §5 |
| S4 | `zanc --summary <包>` | **已落地**，见 `docs/ZANC_CLI.md` §1.7：公开签名 + 契约列（`ThreadSafe`/`UiThreadOnly`/`UiDispatch`/`Deterministic`/`FrameHot`/`NoAlloc`/`~Copyable`）+ 效果列（S2 的 throws/能力）+ 一行文档（钉 `summary_surface`、`summary_contracts`） |
| S5 | `zan check` | 已落地为随工具链发布的原生 `zan-check`（Zan 写成），见 docs/ZANC_CLI.md §1.8：编译诊断 + 泄漏门禁合成单份 JSON；ui/replay 步骤随 P2/P3 接入 |

AI 工作循环收敛为：**改代码 → `zan check` → 应用 fix-it**。

### 1.3 规范化写法

- 格式化器 + 分析器把惯用写法收敛到唯一规范形式，降低 AI 输出方差。
- 每条诊断都能追溯到 SPEC 条款；SPEC 每条规则都锚定一个 conformance 用例（§7）。

---

## 2. 高安全：换语义，不换语法

### 2.1 S6 上下文感知的插值字符串（已落地）

**已落地**：见 `stdlib/System/SqlInterpolation.zan`、`stdlib/System/HtmlInterpolation.zan`、`stdlib/System/ArgvInterpolation.zan`、`stdlib/System/Diagnostics/Process.zan`、独立包 `Zan.Data`（`DbExecutorInterpolationExtensions`）、独立包 `Zan.Web`（`HttpContext.Response`）及诊断 `S0134`（默认告警）/ `S0135`（`--publish` 报错）。直接传入 `$"..."` 时自动优先匹配上下文安全处理器重载（SQL 参数化、HTML 自动转义、Argv 拆分不经 shell）；拼接成普通 `string` 再传入时发 `S0134`/`S0135`。

### 2.2 S7 包能力清单（已落地）

**已落地**：见 `docs/ZANC_CLI.md`（`--check-capabilities` / `--publish`）与诊断 `S0133`。编译器从调用图推导 `Net`、`File`、`Process`、`Registry`、`Clipboard`、`Native` 能力。**入口工程清单必须声明 `capabilities`**（缺失直接报 `S0133`）。已声明该字段的包/工程按自身清单做「推导 ⊆ 声明」校验；未声明的依赖包没有独立额度，入口工程可达路径上推导到的能力并入入口工程声明校验，不允许靠漏写字段绕过。

### 2.3 S8 可空引用流分析

`Standard` 档开启引用类型可空流分析（C# 开发者已熟悉的 `string?` 语义），消灭大部分
运行时空引用崩溃。

**落地状态**：`T?` 已可用于引用类型，空检查（`!= null`、`is not null`、提前 return、
`&&`/三元）之后，被检查的值按非空处理。`?.`、`??` 和后缀 `!` 可用。

| 场景 | 默认档 | `--strict-null`（只作用于用户代码） |
|---|---|---|
| 对未收窄的 `T?` 解引用 | S0202 告警 | E3108 错误 |
| `T?` 值流入非空目标：局部初始化、赋值、字段/属性及其初始化器、参数、返回值 | S0203 告警 | E3108 错误 |
| 字面 `null` 流入未标注的引用类型 | 不报（视为 oblivious，兼容旧代码） | E3108 错误（未标注即非空） |
| 构造函数结束时未赋值的非空实例字段/自动属性（C# CS8618 等价物） | 不报 | E3108 错误 |
| 解引用「可能返回 null 的方法」的结果 | E2083 错误 | E2083 错误 |

`--publish` / `--release` 默认按 `--strict-null` 处理；`--no-strict-null` 是显式降级口。

上表的检查由 `TypeChecker` 与 `src/compiler/Sema/NullFlowChecker.zan` 实现。

以下情况不检查：
- 泛型参数 `T`；
- `ref`/`out` 实参和 `params` 数组；
- 数组元素的默认 null；
- `stdlib` 与 `packages` 内部的未标注参数/字段仍按 oblivious 处理；`stdlib` 核心可能返回 null 的公开接口已标注 `T?`（`StreamReader.ReadLine`/`ReadLineAsync`、`Guid.Parse`/`NewV4`、`TimeZoneInfo.FromPosixString`/`FromTzData`、`PosixRule.Parse`、`PosixTransitionRule.Parse`、`DateTime.ParseDate`、`ProcessSpawn.Spawn*`、`ProfileSession.GetMetric`、`ServiceProvider.GetService`、`Convert.FromBase64String`、`ExclusiveFileWriter.CreateNew`、`AnonymousFileStage.TryWrite`、`WindowsFileStage.TryWrite`、`Buffer.*Hardware`、`NativeMemory.Sha*/Sm3*/Base64Encode`、`Marshal.PtrToString*`，钉 `diag_null_flow_stdlib_default`/`diag_null_flow_stdlib_strict`），Round 56–58 已补齐 `RandomNumberGenerator.GetBytes`、`TaskJoin.AttachCancellation`、`TaskCompletionSource.AttachCancellationToken`、`TimeZoneInfo.GetBuiltinPosixRule`、`StreamReader.TryTakeBufferedLine`、`Guid.Normalize` 及 `AttributeReader` 的 `T?` 注解（钉 `tests/conformance/stdlib_s8_nullability.{zan,out}`），其余签名持续渐进标注。

### 2.4 S9 无未定义行为（已落地）

`unsafe` / `DllImport` 之外不存在未定义行为：边界检查常开（`StaticBoundsPass` + 运行期边界检查）；整数溢出在 `-g` debug 构建下默认启用 `CheckedArith`（`StaticArithmeticPass` + 运行期溢出检查）；未初始化局部变量读取由语义阶段 `E2098` 直接编译期拒绝，并由 MIR 层 `FlowSafetyPass`（`W2201`/`W2202`）做 CFG 级兜底与确定性空解引用检测（覆盖常规指令、调用参数池、`Return`/`Branch`/`Switch`/`Invoke` 终结符及条件分支 `InitMaybe`，`Standard` 档告警、`Production` / `--publish` 档对用户代码升级为编译错误，`Learn` 档静默）。

---

## 3. 高可用：ARC 默认不泄漏

### 3.1 当前实现

- S10–S15 已全部落地（`--check-leaks` 退出泄漏门禁基线清零、W2111/W2209 强引用环检查与 `weak` fix-it、事件 `+=` 弱捕获 `this`、debug 孤儿环试探删除诊断、S14 三端结构化 `zan-crash-v1` JSON 崩溃报告、S15 `W2203` 资源未释放静态检查）。

### 3.2 目标设计

| 编号 | 能力 | 说明 |
|---|---|---|
| S10 | 泄漏门禁 | 已落地，见 docs/ZANC_CLI.md「泄漏门禁（S10）」：run_case 默认 `--check-leaks`，基线 `tests/leak_baseline.txt` 已清零（上线 12 例：7 例 Exit 误报由 S13 剔除、5 例修掉），此后泄漏一律要修 |
| S11 | 类型图强环检查 | 已落地，见 docs/SPEC.md §6.4：`W2111`/`W2209` 报用户具体类之间的强引用环（含经集合/数组），fix-it 给回指针加 `weak`（`Standard` 档告警、`Production`/`--publish` 档对用户代码升级为错误、`Learn` 档静默）；范围限定在可静态判定的具体类型图，委托/接口/`object` 动态环留给 S12/S13，避免不可判定图引发高误报 |
| S12 | 事件订阅绑定订阅者生命周期 | 已落地，见 docs/SPEC.md §6.4：`+=` 目标以 this 为根时 lambda 弱捕获 this，订阅者释放即失效；其余目标保持强捕获 |
| S13 | debug 环诊断 | 已落地，见 docs/ZANC_CLI.md §1.5：`--check-leaks` 退出报告试探删除残留对象，逐条打印孤儿环路径；`Environment.Exit` 只计孤儿环 |
| S14 | 结构化崩溃报告 | **已落地**：`stdlib/System/Diagnostics/CrashReporter.zan`、`src/runtime/Core/CoreEh.zan`、`src/runtime/crash/rt_crash_posix.zan` 与 `rt_crash_win_{io,guard}.zan` 支持 `ZAN_CRASH_JSON=<路径>`（及 POSIX `ZAN_CRASH_FORMAT=json`），零堆分配输出 `zan-crash-v1` JSON（含信号/异常码、故障地址、调用栈、`sched_seed`、`recent_input_frames`） |
| S15 | 资源未释放告警 | 已落地：`DisposableLeakPass`（`W2203` + fix-it）检测未入 `using`/未释放且未转移所有权的局部 `IDisposable`（`Standard` 档告警、`Production`/`--publish` 档对用户代码升级为错误、`Learn` 档静默） |

S11 + S12 预计覆盖 GUI 场景绝大部分泄漏来源（父子节点、事件回调）。

---

## 4. 高并发：线程安全靠推导

### 4.1 S16 跨线程共享推导（零标注 Sendable）

对象被传入 `Task.Run`、`Channel<T>`、其他线程时，编译器要求它满足其一：

- 值类型；
- 深度不可变（所有字段 `readonly` 且类型递归不可变，编译器推导）；
- 标注 `[ThreadSafe]`（作者承诺内部同步）。

否则报错，fix-it 给出「克隆」或「包一层锁」两种修法。

**落地状态**：`src/compiler/Sema/SendableChecker.zan` 已实现（诊断 `W2210`，
`--strict-sendable` 下为错误 `E3107`）。检查的交接点包括：
`Thread.Start`、`Task.Run`/`Task.Spawn` 的 lambda 捕获（含隐式 `this`）、实例方法组的接收者，
以及 `Channel`/`BlockingQueue`/`ConcurrentQueue`/`ConcurrentDictionary`（`TryAdd`/`GetOrAdd`/索引写入）的写入载荷（若写入 `[UiThreadOnly]` 控件亦直接报 `W2211`/`E3109`）。
被捕获后又在线程体内或交接之后被写的局部变量按数据竞争报告，跨迭代共享的 `for` 头变量也算在内。
`System.Threading` 与 `System.Collections.Concurrent` 的同步类型已标 `[ThreadSafe]`；类型级锁保护容器 `Locked<T>`（`stdlib/System/Threading/Locked.zan`，类似 Rust `Mutex<T>`）已落地，fix-it 提示用 `Locked<T>` 包装共享可变状态，且禁止将 `[UiThreadOnly]` 类型作为 `[ThreadSafe]` 泛型实参（报 `E3107`）。
非发布构建默认告警，`--publish`/`--release` 默认按错误处理（`--no-strict-sendable` 为显式降级）。
委托值、类型参数与 `async` 方法跨 `await` 换线程不在检查范围内。

**附带性能收益（已落地）**：`EscapeAnalysisPass` 证明不逃逸但无法栈提升的堆对象自动标记 `MirInstFlags.ThreadConfined()`（`ObjTwNonAtomic = 0x10000000U`），`MirCodegen.ArcFast` 对 `ObjTwMark | ObjTwNonAtomic` 发射内联非原子 RC 加减与普通 32 位存储（绕过原子 RMW 与运行期慢路径），`CoreArc` 同步在 `ArcRetain`/`ArcRelease`/`WeakCreate`/`WeakUpgrade`/`ArcMarkShared` 走非原子分支，严禁跨线程并发清零 `ObjTwNonAtomic`。

### 4.2 S17 结构化并发（已落地）

- **结构化任务树**：`stdlib/System/Threading/TaskGroup.zan` 与 `TaskTree.zan` 实现父子生命周期绑定、兄弟联动取消、超时取消与 `Dispose` 自动清理，消除孤儿任务。
- **未观察异步任务告警**：`src/compiler/Sema/ParseRiskChecker.zan` 检测丢弃未 `await` / 未保存的 `Task` / `Task<T>` 表达式，默认发 `W2214`，`--publish` / `--release` 默认报错（`--no-strict-tasks` 为显式降级口）。

### 4.3 S18 确定性测试调度器（已落地主干）

`AsyncRuntime` 单线程确定性驱动与虚拟时钟 API 已落地（见 `stdlib/System/Threading/`）；并发调度种子记录与崩溃报告联动已落地（见 S14），DAP 时间回溯调试作为后续扩展。

### 4.4 S19 UI 线程归属推导（已落地）

`Control` 及其派生类已标注 `[UiThreadOnly]`；`src/compiler/Sema/SendableChecker.zan` 静态拦截从后台线程（`Thread.Start` / `Task.Run`）直接访问 UI 线程归属类型，默认发 `W2211`，`--strict-sendable` / `--publish` / `--release` 下报错 `E3109`。

---

## 5. GUI 可验证：让 AI「看得见」窗口

### 5.1 当前实现

- 编译期 AOT 通道 `[HtmlView]` + `zan-gui-aot` + `.rodata` ZCSS 预索引已落地（见 `docs/UI_AOT_DESIGN.md`），存量模板持续向 AOT 通道迁移中。
- S20–S24 均已落地（编译期 HTML 绑定/处理器检查、语义树导出 `ZAN_UI_DUMP`、`Gui.Testing.UiCheck` 布局不变量与 `zan-check` ui 步、`Gui.Testing.UiTest` 脱窗测试）。

### 5.2 目标设计

**S20 标记参与编译。**（已落地为编译期检查、不生成代码：派生自 `Gui.Form` /
`Gui.ChildWindow` 的用户类配对同目录或 `--embed` 的同名 `.html`，处理器名 E2112、
`bind`/`:属性` 路径 E2113（逐段下钻用户类）、`z-mount` 字段 E2114、绑定值不是点分路径（表达式/字面量）E2115 报在 `.html` 的属性值上并
给补丁，口径与运行期 DocWire 对账相同；钉 `markup_check_compile`。元素 id → 类型化字段与
未知标签/属性检查未做——后者需要编译期可见的组件注册表。）原设计：HTML 窗体在编译期生成强类型分部类：

- 元素 id → 类型化字段；未知控件名/属性名 → 编译错误。
- `{Binding Name}` 在编译期对照模型类型检查。
- 用户写的 HTML 与现在一致；**AI 得到的是编译错误，而不是一个空白窗口**。
- 与 GUI_REFACTOR 保留的「元数据驱动按名路径」兼容：HTML 标记仍可按名操作，但编译期
  已验证名字存在。

**S21 语义树为唯一事实来源。**（已落地：启用了 UiDriver 的程序——模板默认启用——在
`ZAN_UI_DUMP=<文件>` 下首帧后导出，字段见 docs/ZANC_CLI.md 环境变量表；`zan run` 子命令
尚不存在，以环境变量代替。）每个控件暴露 role / name / state / bounds / enabled：

```bash
zan run app.zan --ui-dump json   # 输出当前窗口语义树快照
```

无障碍、UI 测试、AI agent 共用同一棵树。**AI 读文本即可理解界面，无需截图。**

**S22 `zan ui check` 布局不变量。**（已落地：`Gui.Testing.UiCheck` + `zan-check` 的 ui 步，
见 [CLI 检查报告](ZANC_CLI.md#18-一条命令的检查报告zan-checks5)；含 `offscreen` / `collapsed` / `truncated` / `small_target` / `overlap` 与 `low_contrast` WCAG 2.1 AA 对比度检查——常规文本 4.5:1、大号文本 ≥24px 或加粗 ≥19px 为 3.0:1，禁用控件与 `free-layout` 豁免，钉 `conformance_gui_uicheck_contrast`；full 档 `template_ui_check` 从 `templates/gui` 生成示例工程并运行布局检查）无头运行，自动遍历项目所有窗体：

- 文字截断、可交互控件重叠、超出窗口、点击区域过小、对比度不足；
- 100% / 150% / 200% DPI 各跑一遍；
- 伪本地化：全部文本拉长 40% 再检查。

复用现有预算类测试的基础设施。

**S23 强类型 UI 测试 API**（已落地为 `Gui.Testing.UiTest`，与 S24 同一套：S20 定为只做
编译期检查、不生成类型化字段，所以按名操作、在用到时对照真实控件树校验，写错给
"did you mean"；用法见独立包 `Zan.Gui` 的 README「脱窗 UI 测试」）（由 S20 生成的类型驱动，替代字符串脚本）：

```csharp
var f = ui.Open<LoginForm>();
f.UserName.Type("admin");
f.Login.Click();
ui.Expect(f.Error).Hidden();
ui.Snapshot("login_ok");   // 语义树快照为主（文本、可 diff），像素比对为辅
```

**S24 模型可脱窗测试。**（已落地：声明式窗体 `new X()` 不建 App；`UiTest.Open(vm)`
脱窗建树绑定，处理器、双向绑定、可见性与启用态都能断言，钉 `conformance_gui_uitest_login`） 绑定的 ViewModel 不依赖 `App` 即可实例化与断言，
窗体逻辑的大部分测试不需要起窗口。

---

## 6. 游戏可验证：仿真确定、设计可证

### 6.1 当前实现

- `Zan.Game.Foundation`（独立包 `Zan.Game`）提供固定步长时钟与确定性随机
  （`FixedStepClock`、`DeterministicRandom`）。
- `Netcode`（独立包 `Zan.Game.Net`）提供回滚会话、快照与校验和
  （`RollbackSession`、`Snapshot`、`Checksum`）。
- 游戏模块约定平台中立，窗口/输入/渲染在 `Zan.Gui`（见独立包 `Zan.Game` README）。

问题：确定性与逻辑/表现分离目前是**库的约定**，违反时不会被发现。

### 6.2 目标设计

**S25 确定性模式（一个特性开启）：**

```csharp
[Deterministic] namespace MyGame.Sim;
```

借助效果推导（跨接口/虚方法/委托/`.zmod` 边界须显式标注 `[Deterministic]`，未标注委托与虚/接口调用均保守报 `S0132`），在该命名空间内禁止：`DateTime.Now`、未注入种子的随机数、`Guid.NewV4`/`NewGuid`、线程/并发集合（`System.Collections.Concurrent.*`/`Locked<T>`）与 IO/`ProcessSpawn`、引用 `Gui`/渲染模块（已核实 `Dict<K, V>` 与 `HashSet<T>` 基于按插入序稠密键表遍历，迭代序不受 SipHash-1-3 随机盐影响）。浮点切换到严格模式（禁止 FMA 收缩等），**且禁止直调平台 `libm` 超越函数**（`Sin`/`Cos`/`Tan`/`Pow`/`Exp`/`Log` 等在 Windows UCRT / glibc / Apple libSystem 间存在 1–2 ULP 差异，会破坏 S33 跨平台回放校验和一致）；确定性仿真仅允许 IEEE-754 精确舍入运算（`+ - * / sqrt`）及纯 Zan 确定性软实现数学库（`DetMath`）。
**逻辑/表现分离与跨平台逐字节可重放从约定变成编译保证。**

**S26 回放即测试。**（已落地：`Zan.Game.Foundation` 的 `IReplaySim` / `ReplayLog` / `Replay.Record·Verify·Fuzz`，`zan-check` replay 步按 `replays/*.replay` 重放；全部 `templates/game` 带 `<名字>Sim` 与 `replays/bot.replay`，钉 `case_game_replay`、`zan_check_report` 与 full 档 `template_game_replay`；跨平台逐字节一致归 S33） 每次试玩记录种子 + 输入流；bug 报告即回放文件；CI 重放并逐帧
比对 `Checksum`；回放文件自动成为回归用例。复用 `RollbackSession` / `Snapshot`。

**S27 规则即不变量：**（已落地为运行期反射：`[Invariant]` 的 public 无参 bool 方法由 `Invariants.Check` 每帧调用——回放校验与机器人模糊都查；机器人是仿真类的 `static int Bot(DeterministicRandom, int)`，`Replay.Fuzz` 报规则违反/崩溃/卡死并产出可提交的回放。普通 debug 运行里的每帧检查未接入游戏循环）

```csharp
[Invariant] bool GoldConserved() => TotalGold() == initialGold + minted - spent;
[Invariant] bool HpValid()       => players.All(p => p.Hp >= 0 && p.Hp <= p.MaxHp);
```

debug 下每帧检查。配合**机器人模糊测试**：无头仿真以千倍速运行随机/AI 输入，
自动发现崩溃、卡死（softlock）、经济溢出。

**S28 设计结构可证（已落地）：**

- 任务、AI、技能状态机以 `enum` + `switch` 表达；枚举/ADT/布尔穷尽 `switch` 检查 `W2205`（含缺失分支 fix-it，`Standard` 档告警、`Production`/`--publish` 档对用户代码升级为错误、`Learn` 档静默）与确定性返回推导已落地（见 `src/compiler/Sema/TypeChecker.Patterns.zan`）。
- 配置表（`Zan.Game.Data`）类型校验与表间引用校验已落地：`TableSchema` 支持 `col:ref:target` / `col:ref?:target` 声明并通过 `TableSchema.ValidateCrossRefs` 校验物品/技能等跨表外键引用。

**S29 帧预算静态检查（已落地）。** `FrameHotPass`（`W2204`）检测 `[FrameHot]` 热路径上逃逸分析后仍残留的堆对象/数组/字符串拼接/闭包分配、传递分配调用、未标注 `[NoAlloc]`/`[FrameHot]` 的虚/接口与委托间接调用及循环内 ARC 流量（`Standard` 档告警、`Production`/`--publish` 档对用户代码升级为错误、`Learn` 档静默）。

---

## 7. 规范与测试互锚

| 编号 | 能力 | 说明 |
|---|---|---|
| S30 | 语义规范补全（已落地） | `docs/SPEC.md` 与 `docs/SPEC.zh-CN.md` 同步补齐形式化规则：ARC（`SPEC-ARC-01..07`：参数借用/持有、返回值/临时量、闭包/弱 `this` 捕获、RC 原子性与 `ZAN_RC_IMMORTAL`、`weak` 先置空再按声明序释放与禁用 `~X()`、异常展开与 `using`、W2111 环检与 `--check-leaks`）、async（`SPEC-ASYNC-01..04`：协程帧/ANF、`await` 前后持有、跨 `await` 异常与 `finally`、原子取消与 `CancellationToken`）、泛型（`SPEC-GEN-01..04`：单态化与 `$__Canon`+`__gctx` 双路径保证） |
| S31 | 规则锚定用例（已落地） | 规范每条 `[rule:SPEC-*]` 规则链接 conformance / reject 用例及对应诊断码（`E1016`/`W2111`），由 `scripts/check_spec_anchors.py` + `tests/test_spec_anchors.py` 机检存在性、期望文件、诊断一致性与中英零漂移（`--json` 导出规则与诊断反查表） |
| S32 | 泛型双路径差分（已落地） | `tests/conformance/generic_dual_path_matrix.{zan,out}` 以同一泛型容器/函数同时覆盖单态化（`int`/`double`/`bool`/`struct`/`string`/重载 `==` 类）与 `$__Canon`+`__gctx`（普通引用类、接口），比对 `typeof(T)`、静态字段隔离、默认零值、相等性、`is`/`as` 与反射结果（已入 `tests/conformance/generic_dual_path_matrix.zan` 用例族） |
| S33 | 跨平台一致性矩阵（已落地） | `tests/cross_platform_matrix.txt`（覆盖全部独立 SPEC 锚定用例与数值/LINQ 不变量）由 `scripts/run_cross_platform_matrix.py` + `tests/test_cross_platform_matrix.py` 执行并产出平台 SHA-256 清单，CI `cross-platform-parity` 汇合比对 Windows / Linux / macOS 逐字节一致；同时探针机检缺失原生 `[DllImport]` 能力时于链接期报错，不静默降级 |

---

## 8. 路线图

按依赖与收益排序；每阶段落地即按 WC 附录 §7 把对应小节改写为当前实现。

- **P3 游戏已落地**：S25 `[Deterministic]` 命名空间/类型/方法效果检查（`S0132`，禁墙钟/未加种随机/平台 `libm`/FMA/IO/线程/`Gui`/跨边界未标注调用 + 代码生成禁用 `--fp-contract`）与纯 Zan 确定性软实现数学库 `System.DetMath` 已落地；S26–S27 已落地；S28 枚举/ADT/布尔穷尽 `switch` 检查 `W2205` 与 `Zan.Game.Data` 配置表跨表外键校验（`TableSchema.ValidateCrossRefs`）已落地；S29 `[FrameHot]`/`[ZeroAlloc]` 已落地。

| 阶段 | 状态与台账映射 | 内容 |
|---|---|---|
| **P1 地基** | ✅ 已落地 | S1–S5 AI 接口；S10 泄漏门禁；S11 环检查；S12 事件自动解绑；S13 环诊断 |
| **P2 GUI** | ✅ 主干落地（存量持续向 AOT 迁移） | S20 标记编译 + `[HtmlView]` AOT；S21 语义树；S22 ui check（含对比度）；S23/S24 脱窗 UI 测试 |
| **P3 游戏** | ✅ 已落地 | S25 确定性模式 + `DetMath`；S26 回放回归；S27 不变量 + 机器人；S28 穷尽 switch + 配置表跨表校验；S29 帧预算检查 |
| **P4 安全与并发** | ✅ 主干落地（`stdlib` 核心可空返回已标注，其余渐进演进） | S6 安全插值；S7 能力清单；S8 可空流分析（含 `stdlib` 核心 `T?` 返回标注）；S9 零 UB；S14 三端 JSON 崩溃报告；S15–S19 并发与内联非原子 RC 闭环 |
| **P5 规范** | ✅ 已落地 | S30–S33 语义规范补全、规则互锚、泛型双路径差分与跨平台一致性矩阵 |

## 9. 对外差异化验证

用数据回答「为什么不直接用 C# NativeAOT」：同一程序（JSON 服务 + GUI 小应用 +
一个模板游戏）对比启动时间、常驻内存、P99 延迟、产物体积、帧时间抖动。
预期优势在**产物体积**与**尾延迟**（ARC 无 GC 暂停），基于现有
`tests/run_size_budget.cmake` 及性能基准套件扩展为对比基准。
