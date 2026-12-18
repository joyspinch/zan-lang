---
name: zan-compiler-internals
description: Zan 编译器内部（纯 Zan 主干 src/compiler/、src/runtime/与 parser/checker/mir/codegen/ABI）设计契约与底层不变量规范。修改 src/compiler/*、src/runtime/*、交叉目标、模块裁剪或 conformance 测试时使用。
---

# Zan 编译器内部设计契约与底层不变量

定位：纯 Zan 正式编译器主干（`src/compiler/` → `zanc2` / `zanc2_stage2`）、纯 Zan 运行时（`src/runtime/`）开发和维护（Stage0 C 归档已删除，自举只走纯 Zan 种子 `ZAN_BOOTSTRAP_SEED`）的架构规范与底层契约总索引。按改动子系统按需加载对应参考文档：

## 一、专题参考索引

| 改动领域 | 主契约参考 | 深度细则参考 |
|---|---|---|
| Parser / Binder / Checker 前端 | [frontend-contracts.md](references/frontend-contracts.md) | [frontend-binder.md](references/frontend-binder.md) |
| LLVM IRGen / 泛型 / 向量 / 优化 | [irgen-contracts.md](references/irgen-contracts.md) | [irgen-llvm.md](references/irgen-llvm.md) |
| Runtime / ARC / 发布与交叉链接 | [runtime-packaging.md](references/runtime-packaging.md) | [runtime-abi.md](references/runtime-abi.md) |
| 内建成员表 / await / 协程调度 | [builtins-async.md](references/builtins-async.md) | — |

> **主干与门禁**：正式编译器主干在 `src/compiler/`（`zanc2` / `zanc2_stage2`），门禁为 `zanc2_stage2` 自举 `--check-only`、`scripts/zanc2_diff_gate.py` 差分门与 `ZAN_CTEST_STAGE2_CONFORMANCE=ON` 全套 conformance（旧自举参考链已于 2026-12 退役移除）。

## 二、六大子系统铁律速览

0. **纯 Zan 主干与双阶自举边界（2026-12 起）**：正式编译器实现在纯 Zan `src/compiler/`（CMake 目标 `zanc2`、`zanc2_stage2`），运行时在 `src/runtime/`；`src/*_c` 为冻结 Stage0 C 归档（pre-commit 默认硬锁，正常功能与缺陷修复只改纯 Zan 主干）。验证须同时跑 `zanc2_stage2` 自举、`scripts/zanc2_diff_gate.py` 差分门与受影响 ctest；**例外：在 `B-ID238` 切齐官方发行包前，`build/zanc`（Stage0）仍用于自举起点与部分打包脚本，影响产物正确性的代码生成/ABI 缺陷须视情况评估是否双端同步并给 Stage0 留孪生用例（`case_abi_struct_sysv_gen0{,_x64}`）**；`scripts/clean_build.ps1` 的 `$keepExe` 保留 `zanc2.exe` 与 `zanc2_stage2.exe`。
1. **前端（ModuleLoader / Lexer / Parser / Binder / Checker）**：Rule 18 精确命名空间加载（`ModuleLoader`）必须按 `TargetSpec` + `--define` 评估 `#if`/`#elif`/`#else`/`#endif`/`#ifdef`/`#ifndef`/`#define`/`#undef` 后再收集活跃分支的 `using` 与 `namespace`，严禁级联加载子命名空间或拉入非目标 OS 的 `[DllImport]` 文件；类型位节点（`AST_TYPE_REF`）与表达式标识符严格隔离；限定名必须按命名空间祖先边界解析，禁止退化猜同名类；抽象方法须在检查器与虚表记账全路径拦截；可空守卫穿透 `lock` 等复合控制流。详情见 [frontend-contracts.md](references/frontend-contracts.md) 与 [frontend-binder.md](references/frontend-binder.md)。
2. **代码生成（IRGen / LLVM）**：调用发射严格区分静态/实例接收者槽位；结构体/值类型严守指针与边界拷贝契约；泛型方法与类按具体实参闭合实例化，禁止回退擦除桩；优化与 EH helper 防止 `-O2` 组合爆炸。详情见 [irgen-contracts.md](references/irgen-contracts.md) 与 [irgen-llvm.md](references/irgen-llvm.md)。
3. **运行时与 ARC（Runtime / ABI）**：所有权（owned vs borrowed）在赋值、`as`/`is`、属性 setter、集合查找、接口调用与 EH unwind 路径同源判定，零泄漏且禁止 double-free；`Dict` 移除严格保插入序并清零尾部槽位；Windows TLS 重定位与栈对象同步析构不可破坏。详情见 [runtime-packaging.md](references/runtime-packaging.md) 与 [runtime-abi.md](references/runtime-abi.md)。
4. **发布与交叉链接（Packaging & Cross-Linking）**：Windows 原生链接必须使用 bundled LLD；静态/发布模式剥离符号前须保留反射、HTML 事件处理器与入口根；驱动束产物须同步到对应包 `drivers/` 目录。详情见 [runtime-packaging.md](references/runtime-packaging.md)。
5. **内建成员表一致性**：内建类型（字符串、集合、数值、硬件/向量）在检查器成员表、IRGen 降级表与反射/LSP 元数据间必须单源一致，防止“能编译但运行期静默错值/崩溃”。详情见 [builtins-async.md](references/builtins-async.md)。
6. **await / 协程调度与自举闭环**：`await` 跨挂起存活值必须落帧并在 resume 块重算；自举编译器（`src/compiler/`）遇到未实现能力一律 fail-closed，固定点仅证明自洽，行为对齐必须以差分门与 conformance 金标为准。详情见 [builtins-async.md](references/builtins-async.md)。
7. **返回任务的委托分两处检查异常**。`ParseRiskChecker` 为委托调用及其返回的任务分别建节点。同步工厂在交出任务前抛错时看调用处的 `catch`，异步方法失败时看 `await`、`Wait` 或 `Result` 处的 `catch`。别名和形参转发要保留这两个节点，并按每个调用点分别传播。用 `async_callback_risk.zan` 同时核对已处理、未处理以及登记后去向未知的路径。
8. **区分委托副本、闭包捕获和异步等待**。同一块内对委托重新赋值时，先读右侧，再更新绑定。副本和已创建任务保留旧实现，捕获可变委托的闭包可能读到新值，单独为捕获建节点以免覆盖副本的诊断。异步 lambda 首次挂起前的异常也在等待处传播。扩展调用要对齐接收者与首个形参，显式静态调用保持原下标。用 `callback_rebind.zan` 与 `callback_rebind_recovery.zan` 核对错误位置和后续回调。
9. **先确定接收者，再传播异常**。对可追踪的局部实例，接口实现按完整函数签名匹配，虚方法按 Binder 分配的槽位匹配，调用和方法组走同一解析路径。保留副本与绑定委托创建时的实现，跨分支改写、`ref/out` 和可变闭包捕获不能沿用旧类型。用 `dispatch_risk.zan` 与 `dispatch_recovery.zan` 同时核对重载、基类误报、任务等待和后续请求。
10. **按形参和所调成员分开追踪异常**。跨方法传递接口或基类实例时，按每次调用绑定实参及其捕获范围。同步调用和任务完成分别传播，递归转发复用同一形参和成员的分析结果。具体实现是调用目标，不能将调用方的异常掩码写入实现自身的形参摘要。用 `dispatch_argument.zan` 和 `dispatch_argument_recovery.zan` 验证不同实现、不同形参和不同调用点之间的隔离。
11. **构造注入按实例绑定**。私有或只读字段要核对所有写入。仅在声明处直接初始化、或构造函数中直接赋值且没有额外写入时追踪。按选中的构造函数和形参下标保存依赖，实例方法和具体类参数分别持有字段的分析节点。复制对象引用、保存委托和创建任务都要保留原实例。用 `dispatch_field.zan` 和 `dispatch_field_recovery.zan` 检查构造重载、同类型字段、服务转发和后续请求。
12. **工厂返回值按调用点展开，属性读写分别建图**。工厂只缓存返回表达式，解析形参和 `this` 时回到调用方。构造参数共享展开预算，递归或动态返回无法确定时停止推断。简单赋值只连接 setter，复合赋值连接两个访问器。读取 `Task` 属性时区分 getter 同步异常和任务等待异常。用 `dispatch_factory`、`dispatch_property` 的诊断与恢复用例验证不同实例、已捕获异常和后续请求。

13. **索引器依据语义绑定连接异常路径**。`this[]` 的读写共用下标形参，需分别记录实际接收者。setter 隐含的 `value` 在形参表之外，只把简单赋值的右侧直接绑定给它。`op_index_set` 绑定在赋值节点上，左侧的 `op_index` 仅供定型。静态运算符的第一个实参是被索引对象。用 `dispatch_indexer` 和 `dispatch_indexer_recovery` 验证重载、捕获、任务等待及后续请求。普通数组取值不产生新任务。

## 三、MIR 层静态诊断契约（编译期报出可证明的缺陷）

MIR 层诊断在编译期报出**可证明**的缺陷，是运行期守卫之外的唯一早期信号：越界的运行期软守卫默认是 no-op（严格模式才启用），越界在运行期可能**完全静默**——值变 0/null，程序继续跑。

1. **常量事实必须按目标类型宽度校验**：常量只沿"值不变"的转换传播——`cast` 的目标类型必须能**无截断**容纳该值（窄化转型在运行期改值，`(byte)300` 是 44），`nint`/`nuint` 按目标指针宽度定界（32 位目标是 4 字节）。沿用转换前的常量，等于让编译器推理一个程序从不使用的数，既误报也漏报。
2. **诊断 pass 的位置要选在"事实可见且访问未被删掉"的那一侧**：静态诊断放在常量折叠与 DCE **之前**，并**自带常量求值器**，不依赖后续优化把表达式折成单条常量。理由有二——DCE 会删掉"结果未被使用"的元素访问（元素取址 `&a[i]` 这类恰恰**没有任何运行期守卫**，越界即静默 UB）；折叠前的负字面量还不是常量指令。跳过优化器的路径（如只做前端的检查模式）必须与常规编译报出**相同**结论，否则同一编译器两套口径。
3. **零误报护栏按"信息缺失即沉默"设计**：被诊断的数组 local 必须单定义、不得取地址、不得作为任何调用实参（MIR 实参只是 local id，分不出 by-value 与 `ref`/`out`，故宁可全排除）；下标常量必须能被下标 local 的**声明整数类型**无截断容纳；多维数组跳过（其分配只记第一维，flat 索引语义不同）。宁可漏报不可误报——误报会让合法程序在严格模式下编不过。
4. **诊断码一码一档**：同一语义在两种严重性下用**两个编号**（告警号 + 严格模式错误号），不靠"升级严重性"复用一号，使编号登记表 `IsWarningCode`/`IsErrorCode` 与实际发出的严重性恒等，工具按编号分流时不必知道当前模式。纯 Zan 侧不套用 C 宿主 `-Werror` 那套"字母取升级前原始级别"的惯例。
5. **覆盖面必须与实现一致**：台账与文档里写的覆盖范围（常量下标？计算长度？多维？取址？）要逐条对得上实现；新增或收窄覆盖都要同步改台账，不能让事实源比实现宽。
6. **资源诊断跟踪每个分配点**。`W2203` 的别名和判空事实随 MIR 路径传播。重写局部变量只清除该变量的旧事实，不能用新对象的 `Dispose` 抵消旧对象的责任，也不能遗漏重写前保存的别名。相同基本块入口可能有不同的别名集合。回归同时验证覆盖、清空、条件替换和备用引用释放，检查模式和优化构建均要覆盖。
