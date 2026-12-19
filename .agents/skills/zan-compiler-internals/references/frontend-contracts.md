# 前端解析、绑定与语义检查核心契约（Parser / Binder / Checker）

## 一、前端解析、绑定与语义检查（Parser / Binder / Checker）

1. **扩展方法接收者兼容性双向同步**：
   - 动作：扩展方法的接收者兼容性判定必须同时作用于候选筛选与重载评分。
   - 理由：非泛型接口扩展在具体实现类与派生接口变量上应均可调用；精确类型匹配优于接口兼容，接口兼容优于裸类型参数。
   - 边界：涉及泛型接口实参匹配时，必须保留完整的泛型类型实例化匹配路径，禁止单纯通过 implements 符号遍历放行。
2. **声明、表达式与类型分开解析**。先查 `src/compiler/Frontend/AstKind.zan`、`TokenKind.zan` 和 `Parser*.zan`。测试 `int.MaxValue` 与 `(int)-8`，以及可空声明和三元表达式。新增原语前沿解析、定型、MIR、LLVM 检查缺失环节，避免重复注册。
3. **调用目标只有一个**。按绑定结果区分静态、实例和扩展方法的接收者。抽象方法应在虚表占槽，检查非抽象派生类型是否完整实现，并拒绝直接实例化抽象类。
4. **控制流可空守卫**。覆盖 `lock` 内外、提前返回、短路与重新赋值。仅在支配使用点且值未被改写时沿用已判非空的事实。
5. **限定名与导入**。以文件声明和可见作用域解析，保留限定类型的身份。只加载当前条件分支中的精确命名空间。用同名类型、缺失导入和歧义负例验证，避免其他源文件碰巧导入就通过。
6. **重载与泛型**。候选筛选、评分、委托目标推导与最终调用共用绑定结果。分别验证 null 匹配、接口与派生接口、数组、可空值、泛型元数、方法组和含参 lambda。实例候选不适用时继续判断合法的扩展方法。细节见 [绑定与布局](frontend-binder.md)。
7. **诊断与显示名**。类型身份保留命名空间和实参，显示层才缩短名字。不存在的成员在语义阶段报告，检查诊断位置和错误恢复后续语句。改通用措辞时核对 `tests/diag/` 的消费方。
8. **先排除输入差异**。`--auto-stdlib` 失败时先检查实际编译器、标准库发现路径、项目源清单和包安装状态。用现有工具链、主树源码与独立输出验证。

9. **类型参数保留根 fallback，声明作用域必须遮蔽同名普通类型**：
   - 动作：保留 `register_type_param_list` 的根作用域 fallback 与按名字的类型
     参数等价判定；binder 绑定方法签名、checker 检查类/方法时用
     `zan_binder_push_type_params` 叠加显式声明的类型参数，结束恢复原作用域。
     方法类型参数遮蔽同名类参数，不能先按接收者实参替换掉方法自己的 `T`。
   - 理由（2026-11-12 实证）：`ffi_nint_handle` 的普通 `class T` 曾让 checker
     将只读集合构造器的 `List<T>` 形参重解成 `List<普通类T>`，字段却仍是
     `List<类型参数T>`，报同名类型不可转换。两者 kind 不同，不能靠放宽泛型
     不变性或按名字忽略 kind 来放行。
   - 边界：签名复用 binder 的声明绑定；显式类型参数作用域中解析的方法体类型
     也保留词法绑定（`rt_type` 非空且 `rt_scope == NULL`），交给 IR 现有的
     方法/类实例替换；普通缓存仍按作用域校验。根 fallback 不删除，闭合泛型
     不变性不放宽。判定器：`case_ffi_nint_handle`、`case_type_param_same_name`
     （含普通 T/U 碰撞、构造器/局部/返回值、方法参数遮蔽）及泛型不变性负例。

10. **泛型三元表达式要验证两种分支顺序的对象所有权。**
    `T` 能接收 `null`，但 `null` 字面量类型不能作为 `T` 的赋值目标。
    如果 `empty ? null : Make()` 在 `Make()` 返回 `T` 时被推断为 `null`，
    MIR 合流临时值会漏掉保留，分支清理会提前释放对象。用 `case_generic_return_null`
    对照两个分支顺序，检查弱引用在使用期间有效、离开作用域后失效，并用 `--arc-guard` 复核。

11. **新增语义检查器要验证正式自举的源码清单。**
    `zanc src/compiler --auto-stdlib --check-only` 能发现目录下的新文件，正式自举、SDK
    和固定点检查使用 `scripts/compiler_sources.txt`。新增文件须按序登记无扩展名路径，
    否则目录检查通过，正式构建仍会报 S0101。检查解析异常时按绑定后的异常类型区分
    格式错误与整数溢出，保留无变量 `catch` 的类型信息。用 `diag_parse_risk_*` 校验调用方
    捕获、重新抛出和延迟回调，注册点的 `try` 不能算作回调执行时的保护。

12. **异常诊断要对照发布检查、正常编译和运行时分发。**
    `throw "文本"` 不匹配 `catch (Exception)`。在调用图中单独跟踪字符串，保留 `catch (string)`、
    无类型捕获、过滤和重新抛出的差异。用 `diag_string_throw_risk` 和 `case_string_throw_dispatch` 交叉验证。
    算术诊断放在异步降级、常量折叠和死代码删除前，复用保值整数求值，排除取址或多次赋值的局部变量。
    用 `diag_arithmetic_risk_*` 对照 `--check-only` 和完整编译，分别覆盖 `checked`、显式回绕、
    浮点除法、`ref` 改写和 `long.MinValue / -1`。检查器自身不能执行可能溢出的表达式。
    用 `ExceptionHandlers` 区分除零和溢出，在降级时按当前栈记录有效的 `catch`。仅看 `TryEnter` 深度会把 `lock`、`using` 和 `finally` 的清理当作处理器。
    `diag_arithmetic_handlers_*` 核对过滤、重抛和外层捕获。乘除和取余参与常量推断前先验证宿主运算安全，再检查结果能否按目标宽度保值。
    `compiler_static_bounds` 和 `case_arithmetic_handler_recovery` 分别检查计算下标与捕获后继续处理下一次请求。
    `when` 也适用于 `object` 和无类型捕获。过滤期间单独持有原异常，嵌套抛出可能覆盖线程当前异常。具名绑定仅在命中时交给处理器，拒绝或过滤抛错时释放。用 `case_catch_filter_lifetime` 配合 ARC 和泄漏检查验证。

13. **保存任务要在等待处检查异常，协程内等待不能排空调度器。**
    `ParseRiskChecker` 按局部符号连接等待点与任务来源，沿 `Task.Run`、固定参数 `Task.WhenAll`
    和局部别名传播捕获范围。同步实参在创建处求值，重赋值或 `ref`、`out` 会使原关联失效。
    仅查询 `IsCompleted` 不能观察失败。用 `diag_discarded_task`、`diag_parse_risk_*` 和
    `diag_string_throw_risk*` 同时核对漏报与误报。异步方法内 `Wait()`、`Result`、`Result()`
    经 `EmitTaskWait` 复用 `await` 的挂起及临时任务所有权转移，普通锁内必须报 `S0131`。
    回归用 `diag_await_in_lock` 和 `case_await_stored_task_handle`，覆盖延迟失败后继续处理正常输入。

14. **跨方法传递任务要分开检查调用和等待，并逐次绑定实参。**
    同步方法返回 `Task` 时，方法体立即执行，返回任务的异常在等待时传播。`ParseRiskChecker`
    分别跟踪方法体、返回任务、延迟执行三类路径。按形参汇总捕获范围后，回到各自的调用点连接实参。
    直接把全部实参接到同一形参会让一次未捕获的调用误伤另一次有保护的调用。用 `diag_task_forward_*`
    对照命名参数换序、递归转交、改写、仅捕获一种异常和不同调用点，再用 `case_task_forward_recovery`
    验证创建时失败、挂起后失败及下一次正常处理。

15. **`Task.WhenAll` 的集合成员按调用点记录，异常按等待点判断。**
    `ParseRiskChecker` 为局部 `Task[]`、`List<Task>` 的每次写入分配任务节点。`WhenAll` 只连接当时
    可确定的成员，后续追加不应继承之前的等待，清空或覆盖也不能抹去未观察的失败。遇到别名、
    未知修改或混合动态下标写入时保留告警。元素的同步实参按创建处检查，普通 `long` 值
    不应当作任务。用 `diag_task_batch_*` 检查诊断位置和捕获类型，用 `case_task_batch_recovery`
    确认一批失败后仍能处理下一批。

16. **先区分句柄汇合与数组轮询，再判断失败能否传播。**
    `WhenAny(Task[])` 只轮询，`Task` 和 `TaskJoin` 的 `WhenAny(List<long>)`、`WhenAll(List<long>)`
    可以转发异常。沿 `Task.Spawn`、任务转换和未改写的局部句柄追踪，`IsDone`、`Release`、`Cancel`
    都不能代替等待。用 `diag_task_handle_*` 对照错误的捕获类型、同步解析和只是查询完成状态的路径。
    `rt_timer_co.zan` 登记时，已完成的句柄不进入待处理列表，必须单独记住它已满足 `WhenAny`。
    `WhenAny` 触发后，不能再取走其他任务的异常，后续等待仍需接收它们。
    `WhenAll` 登记中途的剩余数为零可能只是暂时状态。等待时应在汇合锁内检查异常登记后的完成状态，
    直接读任务的完成位可能早于异常登记。用 `case_task_handle_recovery` 的 `Gate` 固定登记顺序。

17. **数值句柄的存活期与异常引用分开验证。**
    `long h = Task.Spawn(Read(s))` 的结果已是数字，`MirLowerer` 需要保留 `Spawn` 的任务实参，
    否则任务完成后首次登记就可能丢失失败。`List<long>.Add` 直接接收临时任务时用 `W2214` 提醒。
    汇合时每个等待者各持一份异常引用。移走帧内的异常会使再次等待漏报、直接 `await` 丢失异常类型。
    取消未完成登记时在锁外释放尚未交付的引用。用 `case_task_handle_recovery` 验证重复等待、并行等待和弱引用回收。

18. **源码模式下，内核运行时的算术默认值应与预编译运行时一致。**
    把应用的 `--checked` 传给嵌入的内核，可能让只有 `await Task.Yield()` 的程序在 `--strict-runtime` 下退出 70。
    用驱动登记的运行时文件 ID 区分，保留应用算术检查、显式 `checked` 和其他运行时守卫。

19. **父任务完成和协程帧回收是两个时刻。**
    保留局部句柄后，等到帧回收才取消子树会让本应取消的子任务跑完。父任务完成时就要结束结构化作用域。
    兄弟链中的地址指向协程帧，修改前驱链接必须按帧与世代重新查找登记表项，否则会写坏帧内容。
    `case_task_tree_structured_cancel` 覆盖重复登记、摘除中间节点、子任务先结束、父任务先结束和显式取消。

20. **按实际异常类型和执行位置检查 `throw`。**
    `ParseRiskChecker` 用类型继承和接口实现匹配 `catch`，隐式转换不参与。`throw e` 重抛捕获变量时保留原类型，嵌套的保护范围也要生效。
    任务参数的调用体、返回任务和未知观察者各占一段位域。扩大异常集合时同步调整段宽、可达位和迭代步长，超出单批容量的类型分批独立传播。
    局部委托直接调用和 `JoinWaitOwned` 的保护范围分别取调用点和等待点。登记回调、`JoinBind` 和取消均不能替代异常处理。
    `diag_object_throw_risk_publish` 覆盖跨批次类型和重抛，`case_object_throw_recovery` 用后续有效输入验证请求与回调仍可执行。

21. **按调用点追踪同步委托，保留异步委托的任务返回值。**
    `ParseRiskChecker` 为每次传入用户方法或构造器的同步委托分别建图，再把回调实际执行处的异常传播到调用方。异步方法的调用方在等待处观察失败。比较 `null` 不执行回调，仅登记或改写时按未知观察者处理。
    `int.Parse` 等方法组绑定时不执行解析，直接调用时可用字面量缩小异常范围，实参求值仍用调用点的完整保护范围。`new Guid(string)` 的字面量校验复用 `Guid.TryParse`，运行时解析失败须清空输出。
    表达式 lambda 推断需保留 `Task` 或 `Task<T>`，由委托签名兼容性检查拒绝转为同步 `void` 委托，避免丢失任务所有权和异常。用 `diag_callback_parse_*`、`diag_task_void_delegate` 和 `case_callback_input_recovery` 验证。

22. **任务按实际创建点检查，后台回调要有异常观察者。**
    `ParseRiskChecker` 按声明块内的顺序赋值拆分任务，先解析右侧再更新当前绑定。局部别名、`Run(existingTask)`、`Spawn(existingTask)` 和 `HandleToTask(localHandle)` 指向同一个任务，用逆序传播把等待归到创建点。`Run(Action)` 会启动独立任务。
    轮询、取消或释放不处理异常。`diag_discarded_task*` 校验 W2214 与发布档 E3114 的精确位置，`case_task_callback_recovery` 校验赋值前后的异常传播。
    独立协程由 `TaskScheduler.StartBackground(Func<Task>)` 在后台创建并等待，工厂和等待阶段都要捕获。新增后台入口须同步检查 `SendableChecker` 的共享对象和 UI 线程规则。`case_task_background_recovery` 验证处理器自身失败后仍能上报并执行后续请求。
