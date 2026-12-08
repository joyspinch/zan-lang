---
name: zan-compiler-internals
description: Zan 编译器内部（纯 Zan 主干 src/compiler/、src/runtime/、冻结 Stage0 src/compiler_c/ 与 parser/checker/mir/codegen/ABI）设计契约与底层不变量规范。修改 src/compiler/*、src/runtime/*、交叉目标、模块裁剪或 conformance 测试时使用。
---

# Zan 编译器内部设计契约与底层不变量

定位：纯 Zan 正式编译器主干（`src/compiler/` → `zanc2` / `zanc2_stage2`）、纯 Zan 运行时（`src/runtime/`）与冻结 Stage0 C 归档（`src/compiler_c/`，仅自举维护）开发和维护的架构规范与底层契约总索引。按改动子系统按需加载对应参考文档：

## 一、专题参考索引

| 改动领域 | 主契约参考 | 深度细则参考 |
|---|---|---|
| Parser / Binder / Checker 前端 | [frontend-contracts.md](references/frontend-contracts.md) | [frontend-binder.md](references/frontend-binder.md) |
| LLVM IRGen / 泛型 / 向量 / 优化 | [irgen-contracts.md](references/irgen-contracts.md) | [irgen-llvm.md](references/irgen-llvm.md) |
| Runtime / ARC / 发布与交叉链接 | [runtime-packaging.md](references/runtime-packaging.md) | [runtime-abi.md](references/runtime-abi.md) |
| 内建成员表 / await / 协程调度 | [builtins-async.md](references/builtins-async.md) | — |
| 旧自举链（`src/selfhost/`，2026-12 已退役）总索引与历史门禁 | [selfhost-closure.md](references/selfhost-closure.md) | [selfhost-string.md](references/selfhost-string.md)、[selfhost-classid.md](references/selfhost-classid.md) |
| 自举专题（一）：闭包 / 异步 / 帧头（§12–§39） | [selfhost-closures-async.md](references/selfhost-closures-async.md) | — |
| 自举专题（二）：值类型 / 重载 / 单态化（§40–§75） | [selfhost-types-overloads.md](references/selfhost-types-overloads.md) | — |
| 自举专题（三）：泛型特化 / 委托 / 插值（§76–§114） | [selfhost-generics-lowering.md](references/selfhost-generics-lowering.md) | — |
| 自举专题（四）：宽度 / 所有权 / 容器（§115–§148） | [selfhost-ownership-containers.md](references/selfhost-ownership-containers.md) | — |
| 自举专题（五）：能力对齐复核轮次（§149–§164+） | [selfhost-parity-rounds.md](references/selfhost-parity-rounds.md) | — |

> **旧链说明**：上表 `selfhost-*.md` 各篇是**已退役链**（`src/selfhost/`，2026-12 删除；其门禁
> `selfhost_fixed_point` / `selfhost_diff` / `selfhost_repo` 等同时退役）的历史设计记录，
> 其中的文件路径引用仅供追溯，**不是当前契约**。活契约以本表其它行与 `src/compiler/` 现状
> 为准；新链的门禁是 `zanc2_stage2` 自举 `--check-only`、`scripts/zanc2_diff_gate.py` 差分门
> 与字节级固定点（建设中）。

## 二、六大子系统铁律速览

0. **纯 Zan 主干与双阶自举边界（2026-12 起）**：正式编译器实现在纯 Zan `src/compiler/`（CMake 目标 `zanc2`、`zanc2_stage2`），运行时在 `src/runtime/`；`src/*_c` 为冻结 Stage0 C 归档（pre-commit 默认硬锁，正常功能与缺陷修复只改纯 Zan 主干）。验证须同时跑 `zanc2_stage2` 自举、`scripts/zanc2_diff_gate.py` 差分门与受影响 ctest；**例外：`build/zanc`（Stage0）仍是游戏 build.sh 与 tools/release 实际调用的编译器，影响产物正确性的代码生成/ABI 缺陷只修 zanc2 不够**——2026-12 x86_64 结构 C ABI 只落 zanc2，`--target macos-x64` 的 GUI 程序 NSRect 参数进了 xmm0-3、窗口全白；此类修复两边同落并给 Stage0 注册孪生用例（`case_abi_struct_sysv_gen0{,_x64}`）；`scripts/clean_build.ps1` 的 `$keepExe` 保留 `zanc2.exe` 与 `zanc2_stage2.exe`。
1. **前端（ModuleLoader / Lexer / Parser / Binder / Checker）**：Rule 18 精确命名空间加载（`ModuleLoader`）必须按 `TargetSpec` + `--define` 评估 `#if`/`#elif`/`#else`/`#endif`/`#ifdef`/`#ifndef`/`#define`/`#undef` 后再收集活跃分支的 `using` 与 `namespace`，严禁级联加载子命名空间或拉入非目标 OS 的 `[DllImport]` 文件；类型位节点（`AST_TYPE_REF`）与表达式标识符严格隔离；限定名必须按命名空间祖先边界解析，禁止退化猜同名类；抽象方法须在检查器与虚表记账全路径拦截；可空守卫穿透 `lock` 等复合控制流。详情见 [frontend-contracts.md](references/frontend-contracts.md) 与 [frontend-binder.md](references/frontend-binder.md)。
2. **代码生成（IRGen / LLVM）**：调用发射严格区分静态/实例接收者槽位；结构体/值类型严守指针与边界拷贝契约；泛型方法与类按具体实参闭合实例化，禁止回退擦除桩；优化与 EH helper 防止 `-O2` 组合爆炸。详情见 [irgen-contracts.md](references/irgen-contracts.md) 与 [irgen-llvm.md](references/irgen-llvm.md)。
3. **运行时与 ARC（Runtime / ABI）**：所有权（owned vs borrowed）在赋值、`as`/`is`、属性 setter、集合查找、接口调用与 EH unwind 路径同源判定，零泄漏且禁止 double-free；`Dict` 移除严格保插入序并清零尾部槽位；Windows TLS 重定位与栈对象同步析构不可破坏。详情见 [runtime-packaging.md](references/runtime-packaging.md) 与 [runtime-abi.md](references/runtime-abi.md)。
4. **发布与交叉链接（Packaging & Cross-Linking）**：Windows 原生链接必须使用 bundled LLD；静态/发布模式剥离符号前须保留反射、HTML 事件处理器与入口根；驱动束产物须同步到对应包 `drivers/` 目录。详情见 [runtime-packaging.md](references/runtime-packaging.md)。
5. **内建成员表一致性**：内建类型（字符串、集合、数值、硬件/向量）在检查器成员表、IRGen 降级表与反射/LSP 元数据间必须单源一致，防止“能编译但运行期静默错值/崩溃”。详情见 [builtins-async.md](references/builtins-async.md)。
6. **await / 协程调度与自举闭环**：`await` 跨挂起存活值必须落帧并在 resume 块重算；自举编译器（`src/selfhost/`）遇到未实现能力一律 fail-closed，固定点仅证明自洽，行为对齐必须以差分门与 conformance 金标为准。详情见 [builtins-async.md](references/builtins-async.md) 与 [selfhost-closure.md](references/selfhost-closure.md)。

## 三、MIR 层静态诊断契约（编译期报出可证明的缺陷）

MIR 层诊断在编译期报出**可证明**的缺陷，是运行期守卫之外的唯一早期信号：越界的运行期软守卫默认是 no-op（严格模式才启用），越界在运行期可能**完全静默**——值变 0/null，程序继续跑。

1. **常量事实必须按目标类型宽度校验**：常量只沿"值不变"的转换传播——`cast` 的目标类型必须能**无截断**容纳该值（窄化转型在运行期改值，`(byte)300` 是 44），`nint`/`nuint` 按目标指针宽度定界（32 位目标是 4 字节）。沿用转换前的常量，等于让编译器推理一个程序从不使用的数，既误报也漏报。
2. **诊断 pass 的位置要选在"事实可见且访问未被删掉"的那一侧**：静态诊断放在常量折叠与 DCE **之前**，并**自带常量求值器**，不依赖后续优化把表达式折成单条常量。理由有二——DCE 会删掉"结果未被使用"的元素访问（元素取址 `&a[i]` 这类恰恰**没有任何运行期守卫**，越界即静默 UB）；折叠前的负字面量还不是常量指令。跳过优化器的路径（如只做前端的检查模式）必须与常规编译报出**相同**结论，否则同一编译器两套口径。
3. **零误报护栏按"信息缺失即沉默"设计**：被诊断的数组 local 必须单定义、不得取地址、不得作为任何调用实参（MIR 实参只是 local id，分不出 by-value 与 `ref`/`out`，故宁可全排除）；下标常量必须能被下标 local 的**声明整数类型**无截断容纳；多维数组跳过（其分配只记第一维，flat 索引语义不同）。宁可漏报不可误报——误报会让合法程序在严格模式下编不过。
4. **诊断码一码一档**：同一语义在两种严重性下用**两个编号**（告警号 + 严格模式错误号），不靠"升级严重性"复用一号，使编号登记表 `IsWarningCode`/`IsErrorCode` 与实际发出的严重性恒等，工具按编号分流时不必知道当前模式。纯 Zan 侧不套用 C 宿主 `-Werror` 那套"字母取升级前原始级别"的惯例。
5. **覆盖面必须与实现一致**：台账与文档里写的覆盖范围（常量下标？计算长度？多维？取址？）要逐条对得上实现；新增或收窄覆盖都要同步改台账，不能让事实源比实现宽。

