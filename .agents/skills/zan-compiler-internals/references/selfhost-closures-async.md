# 自举闭环专题（一）：闭包、异步帧、内建家族与诊断基线（§12–§39）

返回总索引：[selfhost-closure.md](selfhost-closure.md)

## 12. 闭包值必须带标签：生产侧与消费侧必须同一套约定

- 动作：闭包值 = **闭包记录地址 | 1**（bit0 = 1），与 C 宿主同约定
  （`src/compiler/irgen_arc.c:51` 的 `emit_closure_is_tagged`）。
  自举里**建**闭包的地方（`GenLambda` 的堆记录、方法组的 `{fn,null}` 全局、
  extern 返回裸函数指针后的再包装）一律打标签；**用**闭包的地方
  （`EmitDelegateCall` 取 `{fn,env}`、extern 传参取代码指针）一律先
  `and i64 %iv, -2` 脱标签再取字段。
- 理由（2026-10-20 差分门实测）：自举原来**生产侧不打标签、消费侧按标签判别**
  ——闭包记录地址被当成裸函数指针直接 `call`，于是 pc 落在数据地址上，
  表现为 0xC0000005（ASAN: "UNKNOWN memory access"，pc=数据地址）。
  判别位是必需的：`(Delegate)nint`（`stdlib/System/Interop/Interop.zan` 的
  `(GetEnvironmentVariableWFn)fn`）产生的是**没有标签的裸原生函数指针**，
  调用侧要靠标签区分"堆闭包"与"裸函数指针"，后者按声明形参直接调、不带 env。
- 连带：extern 形参是 delegate 时要的是**代码地址**，必须先脱标签再取
  `rec[0]`，否则会把 `rec|1` 当指针解引用。
- wasm32 例外（2026-12-05 浏览器实测）：wasm 的函数指针是**函数表索引**，奇偶都有，
  bit0 判别失效——奇数索引的静态方法组 / `(Delegate)NativeMemory.FunctionPointer(..)`
  被当成闭包，表现为 arc-guard "retain on freed object" 后 `null function or function
  signature mismatch`。wasm32 改用 **bit31** 标记闭包（链接 `--max-memory=512 MiB`，地址与
  表索引都远小于 2^31）：编译器侧 `MirCodegen.DelegateClosureTag()`，运行时侧
  `rt_sync_wasm.zan` 与 `rt_timer_abi.zan` 的 `CLOSURE_TAG` 必须同步；回归
  `case_zanc2_wasm32_delegate_fnptr`。
- 边界：C 宿主的记录布局是 `{fn, dtor, target, cap0..capN, [this]}`
  （`irgen_expr.c:12150`），自举现在是 `{fn, env}`——同一程序内自洽即可，
  但两边**不是二进制兼容**的；真要对齐见 §13。

## 13. 捕获语义：被闭包捕获的局部变量必须装箱（按引用捕获）

- 动作：局部变量**被本函数内的闭包捕获**时，必须装箱成堆上的 cell，闭包记录里
  存 **cell 指针**，读写都穿过 cell（C# 语义：闭包看到捕获之后的写入，闭包里的
  写外面也看得见）。自举的实现形态：
  - 函数体生成前先跑一遍**预扫描** `CollectCapturedNames`：把本函数里所有
    lambda 体内出现过的标识符名字收进 `capNames`（**故意过近似**：名字撞上的
    局部变量也会装箱，多一次分配而已，语义不变）；
  - 声明局部变量时，名字在 `capNames` 里就装箱（`irgen.zan` 的 `BoxLocal`）：
    局部变量的寄存器换成 **cell 里 payload 的指针**，于是 `GenIdent` 的 load 和
    `StoreTo` 的 store 一行都不用改，读写自动穿 cell；
  - 建闭包时，捕获项存 cell 指针；闭包体入口由 cell 指针算出 payload 指针当
    自己的局部变量 → 闭包内外看到的是同一份数据；
  - `for`/`foreach` 的变量是**每次迭代独立快照**（`locIter`）：建闭包时把当前值
    复制进**新** cell，所以 `for` 里捕获仍是 0,1,2 而不是 0,3,3。
- 理由（2026-10-20 差分门实测，用例 `tests/conformance/closure_capture_by_ref.zan`）：
  自举原来在建闭包时把捕获变量的**当前值**快照进 env 数组，全程没有 cell →
  捕获之后再写局部变量，闭包看不见（C 宿主输出 2，自举输出 1）。
  C 宿主是同一套模型：`local_is_lambda_captured` + `body_writes_ident_memo`
  决定装箱（`irgen_expr.c:11812`），per-iteration 标记在 `irgen_stmt.c:1826`，
  取值时复制新 cell 在 `irgen_expr.c:11509`。
- 连带：装箱是**按变量名**判定的，参数、方法体变量、lambda 形参都要走同一条路
  （`ShouldBox`）；`locBox`/`locIter`/`locCell` 三张表必须与
  `locName`/`locType`/`locReg` **同步增删**——`AddLocal`、`TrimLocals`、
  `StartFn` 和那两处直接 `locName.Add` 的地方都要一起改，漏一处就串位。
- 边界：**async 方法还没做**（async 的局部变量住在协程帧里，不是栈 alloca，
  装箱路径要按"帧槽存 cell 指针"重做，见 TASKS A387）。async 之外的同步路径
  已经和 C 宿主一致。

## 14. 发 `call` 时函数类型要整体带上返回值类型

- 动作：自举发间接调用时，函数类型统一由 `LamFnType` 生成、去掉结尾的 `*`
  （`void (i8*)*` → `void (i8*)`），返回值类型写在类型里，**不要**再单独拼
  `"call void "` 前缀，也不要按固定偏移切字符串。
- 理由（2026-10-20 实测）：调用返回 `void` 的委托（`Action`）时，代码走的是
  另一条手写分支，用 `fnt.Substring(6)` 切函数类型 → 切出 `i8*)*` 这种碎片，
  生成的 IR 是 `call void i8*) %f(...)`，clang 直接报 "expected value token"。
  同一段代码的非 void 分支是对的（先 `Substring(0, len-1)` 再 `call <type>`），
  两条分支各切一次就必然分叉。
- 边界：clang 报 `.ll` 语法错时，先看那一行是**谁**拼的——多半是某个分支自己
  手拼了类型片段，而不是 LLVM 类型规则本身有问题。

## 15. 容器内建方法：要么真降级，要么 fail-closed

- 动作：自举 IR 后端的容器内建方法（`List<T>` / `Dict<K,V>` / 字符串方法）
  **必须要么真的降级、要么报诊断拒绝编译**，不能"落到兜底分支返回 0 或返回
  接收者"。新增内建时，元素比较要走**带类型的相等**：`operator==`（类/结构体
  自定义）→ 结构体逐字段比较 → 字符串按内容 → 类按同一性（指针）→ 其余按槽值。
- 理由（2026-10-20 差分门实测）：`List<T>.AddRange / Insert / IndexOf / Contains`
  在自举的 IR 后端里**根本没有降级**——`EmitListMethod` 的兜底分支直接
  `return 0`，调用被静默丢弃：`copy.AddRange(more)` 什么都没做，列表仍是空的，
  紧接着的 `copy[0]` 越界读 → 0xC0000005（差分门 `list_wide_struct_elements`）。
  同一批里自举自己的 `attrgen.zan` 的 `OptNames.Contains(nm)` 一直在静默返回
  false（选项重名从来没被发现）——静默错答案比崩溃更难查。
- 连带：容器搬移元素时保持**每个槽位一份引用**。插入是"元素整体后移一格"，
  不是"丢弃被顶掉的那个"——所以插入路径**不能**再 release 被顶掉的槽位，
  否则同一个元素被释放两次 → 双重释放 → 堆损坏（0xC0000374，ASAN 反而查不出
  来的那一类）。
- 边界：差分门只能覆盖"用例集里有的"那部分内建；新增内建方法时，
  顺手把同族方法（`LastIndexOf` / `Sort` / `Remove` …）也补上或明确 fail-closed，
  别留"兜底返回 0"的洞。

## 16. 自举的 string 是「带长度头的托管串」——不是裸 C 字符串

- 动作：自举 IR 后端的 `string` 值指向一个托管块的 payload，块前面是
  `[i64 rc][i64 cid=0][i64 len][i64 magic]`，payload 仍以 NUL 结尾（与 C 运行时的 ABI 不变），
  长度取**精确字节数**而不是 `strlen`。新造字符串只有三条路：`zstr_new(len)`、
  `zstr_of(裸C串)`、字面量（常量区直接排好头）。数组 → string 的隐式转换
  必须在**每个 string 位置**做（声明 / 赋值 / 字段 / 实参 / return）。
- 理由（2026-10-20 差分门实测）：原来自举的 string 是裸 C 字符串，
  `Length` 走 `strlen`，于是 `string view = byteArray;` 的长度是**垃圾**
  （实测 1 / 6），`"AB\0CD"` 的长度被截成 2，嵌入 NUL 的内容整个丢——
  差分门 `string_view_length` 7 条断言全红。改带长度头后该用例 8 行逐字
  与 C 宿主一致。
- 连带：头必须写在 malloc 块**内**（写块前会越界 → 堆损坏）；`zstr_len`
  读到不认识的 magic 直接 `abort()`，让"漏掉的 string 来源"当场炸出来，
  而不是静默给一个错长度。
- 细节（布局、来源清单、LLVM 层面的坑）见
  [`selfhost-string.md`](selfhost-string.md)。

## 17. async 方法里的捕获：cell 指针存在 spill 槽里

- 动作：async 方法的**局部变量**若被闭包捕获，也要装箱成堆 cell；但 async 的
  resume 函数每次挂起恢复都是**一次全新的函数调用**（新的栈帧），所以栈上的
  alloca 槽活不过挂起点——装箱变量的槽必须是 `alloca i8*`（存 **cell 指针**），
  spill 槽（`asyncSlotReg` / `asyncSlotTy` / `asyncSlotIdx`）也按 cell 指针
  保存与恢复。变量的读与写都要绕一层 cell（`GenIdent` / `StoreTo` /
  `GenVarDecl` 的 async 分支）。
- 理由（2026-10-20 差分门实测）：async 方法的闭包原本拿到的是**值快照**
  （`f=1`，C 宿主 `f=2`）——async 路径从来没做过装箱，`GenAsyncMethod` 也没有
  收集闭包捕获的名字。改成装箱后，捕获后的写入、闭包内的写入、跨 `await`
  的写入都可见（用例 `closure_capture_async` 4 条断言与 C 宿主一致）。
- 连带：`CollectCapturedNames` 必须放在 **resume 函数的 `StartFn()` 之后**——
  `StartFn` 会把 `capNames` 清空，放在方法开头会被 ramp 的 `StartFn` 冲掉
  （症状：装箱没发生，变量槽还是 `alloca i64`）。
- 边界：**async 方法的参数与 foreach 元素变量按 C 宿主实测就是"按值"，别按 C# 猜**
  （2026-10-20 实测，探针 `_scratch/sd/p_capparam.zan`）：
  - **同步**方法：参数被闭包捕获是**按引用**（写参数，闭包可见，`s1=4`）；
  - **async** 方法：参数被闭包捕获是**捕获时刻的值快照**（`f=4`）——C 宿主本身
    就是按值，**不是** C# 的"参数只读 + 按引用捕获"；把 async 参数也装箱成 cell
    反而会与 C 宿主**相反**（`f=101`）。
  - async 的 **foreach 元素变量**被闭包捕获：C 宿主是**每次迭代独立**（`v=1,2,3`），
    自举已一致，**跨 `await` 也一致**（用例 `tests/conformance/async_foreach_capture.zan`）。
  - 推论：async 路径**不需要**为参数做 cell 装箱；`asyncCaps` 那套收集逻辑是多余的。

## 18. 装箱 cell 的释放：释放的是 cell 里的值，不是 cell 指针

- 动作：任何按 `locBox` 标记装箱的局部，其**释放路径**（`ReleaseLocalsFrom` 与
  async 的 `$cleanup`）必须先把 **cell 指针**读出来、再从 cell 里读出**值**、
  最后释放那个**值**；绝不能把 cell 指针本身当对象去 `zrelease`。
- 理由（2026-10-20 实测，用例 `tests/conformance/async_boxed_local_release.zan`）：
  装箱后局部变量的寄存器里存的是 **cell 指针**（8 字节的 malloc 块），
  而原来的释放代码直接 `load lt, lt* locReg[i]` 再 `zrelease` —— 把一个堆块
  当成对象去读引用计数（偏移 -16）并 free，**0xC0000005 访问违规**。
  C 宿主输出 `v=7 / done`，修复前的自举直接崩。
- 连带：判断"这个局部是不是装箱的"要用**装箱标记**（`locBox` / async 路径新增的
  `asyncBoxIdx`），不要用"名字是否出现在捕获集合里"——后者在 async 路径上会
  把没装箱的局部也当成装箱的。
- 边界：cell 本身（malloc 块）没有释放，是**泄漏**不是**破坏**；泄漏可接受，
  错释放不可接受。

## 19. 固定点门红灯：先排除"门在跑，源码被改"的竞态

- 动作：自举固定点门（`g2.ll == g3.ll`）报"不等"时，**先看被编译源文件的
  mtime** 是否落在门的运行窗口内；命中就当作假红灯，**重跑一次**再下结论。
- 理由（2026-10-20 实测）：门跑动的 2 分钟里我改了 `irgen.zan` / `irgen_async.zan`，
  于是 gen1 用的是**旧**源码、gen2 用的是**新**源码，两代产物当然不等——红字是
  竞态不是缺陷。差点把"gen1 丢了代码"当成根因，追查了两小时。
- 判据：门的时间戳是"生成 g2.ll 的时刻"，源码 mtime 落在**门启动 ~ g2.ll 落盘**
  这段窗口里，就可疑；重跑时**不要碰源码**。
- 边界：真正的固定点破坏通常表现为"两代产物大小差几千字节且内容稳定可复现"；
  一次性的、随跑随变的大小差，先怀疑环境（竞态、并发 tier 重编 `zanc`）。

## 20. async 方法的调用点：帧必须挂上调度器，否则方法体根本不执行

- 动作：async 方法的 ramp **只分配帧并返回**（方法体从 `$resume` 跑）。调用点
  在**语句位置**（fire-and-forget）必须把帧交给协作调度器：
  `zan_co_ready(frame, resume)`。resume 入口从**帧的槽 5** 读（ramp 写在那儿），
  不要按名字找 `<callee>$resume`（间接派发时根本找不到）。
- 理由（2026-10-20 实测，用例 `tests/conformance/async_void_call.zan`）：自举原来
  只 `call` 拿帧指针就丢掉 → 被调 async 方法**整个方法体不执行**
  （C 宿主输出 `work` / `done`，自举只输出 `done`）。C 宿主在调用点做同一件事
  （`irgen_call.c` 的 `emit_detach_async_call`）。
- 连带：只有**真正的 async 调用**才能 detach——用 `ExprVal.asyncCall` 标记区分，
  **别用「类型是 `__task`」**：降级路径（await 的操作数、还不认识的类型）也会带
  `__task` 类型但值是常量 `0`，detach 它会生成 `bitcast i8* 0 to i64*`，
  读地址 0 的槽 → clang 报 `integer constant must have integer type`。
- 边界：`await` 路径自己管调度（`EmitAwait` 里已经 `zan_co_ready`），不要再
  detach 一次；同步 `Main` 里调用 async 方法没有调度器在跑 → 方法体不执行
  （与 C 宿主一致，别去"修"成会执行）。

## 21. 闭包写在实例方法里就必须捕获接收者 `this`

- 动作：实例方法里的闭包若提到**本类的字段或实例方法**（或显式 `this`），就必须
  捕获接收者。判据照抄 C 宿主的 `checker.c` 的 `expr_captures_this`：**不是局部变量**
  且是本类的实例字段/实例方法 → 需要 `this`；名字被闭包自己声明的局部变量遮住时
  不需要。自举的实现形态（`irgen_expr.zan` 的 `CapturesThis` / `LambdaNeedsThis` /
  `ThisReceiver`）：
  - env 数组**多一个槽**，存接收者指针（`ptrtoint`/`inttoptr` 打包成 i64）；
  - 闭包体入口把该槽还原成 `%this`（`inttoptr`），并登记一个名为 `this` 的**局部**
    ——嵌套闭包才能继续捕获它（`ReceiverAvailable()` 判的就是它）；
  - 闭包体里 `curHasThis = true` / `curClass = 外层类`，字段与实例方法就走
    `LoadField("%this", …)` 这条既有路径。
- 理由（2026-10-20 实测，用例 `tests/conformance/closure_captures_this.zan`）：自举
  原来在闭包体里 `curHasThis = false`、`curClass = ""`，于是**实例字段一律读成 0**
  （C 宿主 `n=3 / len=3`，自举 `n=0 / len=0`）。C 宿主与 ngen 后端都捕获 `this`
  （`ngen_delegate.zan` 的 `DelegateCaptureNameNg("this", …)`），只有自举 IR 后端漏了。
- 连带：判"要不要捕获"必须在**外层作用域**做完（`CapturesThis` 要**递归进嵌套
  闭包**），否则外层不捕获、内层要用 `this` → 内层 env 里出现未定义的 `%this`
  → 非法 IR。
- 边界：接收者按**借用**语义处理（闭包体入口 retain、出口 release，净值为 0），
  与自举既有的"捕获局部变量靠外层帧持有引用"一致；闭包在方法返回后才被调用时，
  接收者可能已经没了（C 宿主靠闭包持有强引用保活，见 TASKS 的闭包生命周期条目）。

## 22. 委托调用的实参必须在分支之前求值

- 动作：`EmitDelegateCall` 里**先把实参求值完**（存成临时值），再按标签位分支走
  "堆闭包"还是"裸函数指针"两条路；两条路复用同一批临时值。
- 理由（2026-10-20 实测，用例 `tests/conformance/closure_nested_call.zan`）：实参
  在分支**臂里**求值时，一个"实参本身是委托调用"的表达式会把内层调用的
  **分支+phi 塞进外层分支的臂里**；这个 IR 形状（phi 的前驱块里还有 phi）会让
  **clang 的 X86 指令选择器崩溃**（0xC0000005，`Running pass 'X86 DAG->DAG
  Instruction Selection'`），LLVM 19 与 20 都复现，IR 本身**通过验证器**。
  把实参提到分支之前，形状变成"先合并、再分支"，就不再触发。
- 连带：顺带修掉了"实参被求值两次"（原来两条臂各生成一份，实参副作用会重复出现
  在 IR 里）。
- 排查法：clang 在 ISel 崩时，先把出问题的函数**单独抠出来**（`define` 到下一个
  `define` 之间）编译，再逐块删指令二分——IR 文本手工改比改自举快得多。

## 23. 闭包的 fn 槽是 `i8*`：调用前必须 bitcast 成函数指针

- 动作：闭包记录是 `{i8* fn, i8* env}`，取出的 `fn` 是 **`i8*`**；调用前必须
  `bitcast i8* %fn to <函数类型>*` 再 `call`，不能拿 `i8*` 直接当函数指针调。
- 理由（2026-10-20 实测）：`call i64 (i8*, i64) %fn(...)` 而 `%fn` 是 `i8*`，
  是**非法 IR**（被调值类型与函数指针类型不符）。clang 对 `.ll` 输入默认
  `-disable-llvm-verifier`（见 §6），非法 IR 被静默送进后端。
- 边界：同一份文件里**所有**间接调用都要检查——虚方法槽（`EmitInstanceCall` 的
  vtable 路径）已经是"先 bitcast 再调"，委托调用之前是漏的；两处要一起看。

## 24. `foreach` 的可枚举协议要按 C 宿主的口径降级

- 动作：`foreach` 除了 `List<T>` / `T[]` / `string`，还要支持**鸭子类型的可枚举
  协议**：`coll.GetEnumerator()` → 枚举器 → `enumerator.MoveNext()` → bool →
  `enumerator.Current` → 元素。`Current` 的形态要与 C 宿主 irgen 的口径一致：
  **方法** `Current()` 或**属性** `get_Current`（C 宿主的 `irgen_stmt.c` 只认这两
  种；`Current` 写成**字段**是 C 宿主自己的缺口——它的检查器收下了、irgen 不读，
  循环会静默不执行）。
- 理由（2026-10-20 差分门实测）：自举原来对非 List 集合一律报诊断拒绝编译，
  LINQ 的迭代器（`ValueWhereIterator` 等）整个用不了，差分门里
  `value_enumerable` / `linq_query` 长期挂着。
- 连带：自举的泛型是**完全擦除**的（只生成一个符号，没有特化体），所以
  `Foo<T>.GetEnumerator()` **不需要**泛型特化机制——直接走既有的实例调用路径
  （`EmitInstanceCall`）即可，别去补特化。
- 边界：协议不认得就**报诊断**（fail-closed），不要"安静地不迭代"；async 上下文
  暂时不支持（枚举器没有帧槽），要显式拒绝。

## 25. 泛型数组 `T[]` 的槽类型：数组先于擦除判定

- 动作：`MapType` 的判定顺序必须是**数组先于擦除**（`t.ival >= 1` → `i64*`），
  且 `IsErasedType` 对数组返回 false。擦除的是**元素类型**，不是数组本身。
- 理由（2026-10-20 实测）：`T[]` 的元素类型是类型参数 → 整个数组被降成 i64 槽，
  **存端**按 i64 打包、**读端**按 `i64*` 读，两端对不上 → 数组指针丢失
  （`buf.Length` 读成 0）。
- 边界：这条只管**类型映射**；`List<T>` 的槽位本来就是 i64（元素擦除、列表本身
  是 `i8*`），别把两套模型混起来。

## 26. `await` 的操作数必须是协程帧；「必须拒绝」的程序要有门

- 动作：自举的 await 降级读的是**协程帧的槽 5**（resume 入口），所以被 await
  的操作数**必须是协程帧**。用 `ExprVal.asyncCall` 标记判断（async 方法的调用
  才带这个标记），不是帧就报诊断，**不要**发 `bitcast i8* 0 to i64*`。
  另外：async 方法里 **lambda 内部的 await** 要拒绝（lambda 不是协程，在协程里
  跑同步 await 会重入调度器）。
- 理由（2026-10-20 实测，探针 `_scratch/sd/p_await_sync.zan`）：
  `await Task.Delay(80)` 在同步方法里 → `Task.Delay` 是 C 宿主的**内建**
  （`builtin_api.c`），自举不认识 → 调用**静默降级成常量 0** → await 读 0 号地址
  → clang 报 `integer constant must have integer type`（非法 IR）。
- ⚠ **别把规则写成「同步方法里的 await 一律拒绝」**：同步方法里 await 一个
  **async 方法**是合法的（C 宿主也接受）：自举的 `tests/selfhost/prog1.zan` 靠
  `int av = await P.AsTwice(21);` 跑出 42——同步上下文会把被 await 的协程跑完
  再取结果。判据是**操作数是不是帧**，不是**方法是不是 async**。
- **await 落在哪儿也要管**：async 方法里、await 写在 **lambda 体内** → 拒绝
  （lambda 不是协程，没有自己的帧可挂；硬降级会把它挂到**外层协程**的块上，
  发出跨函数的 br，LLVM 校验直接失败：`Referring to a basic block in another
  function`）。两个后端**同一句措辞**：`'await' inside a lambda is not
  supported: a lambda is not a coroutine`。边界：**同步方法**里的同样写法合法
  （外面没有协程，根驱动等得到）——判据是"外层有没有协程帧"，不是"外面是不是
  lambda"。
- 坑（2026-10-21 修 A471 时改掉）：这条诊断**曾经做不进检查器**——检查器
  **不遍历 lambda 的函数体**（`AST_LAMBDA` 分支把体丢给 `check_expr`，而体是
  语句块，`check_expr` 没有语句分支 → 体根本没被走）。现在检查器**下钻 lambda
  体**了（见下一条），但这条 await 规则**仍留在 irgen**：判据是"外层有没有
  协程帧"，这个上下文只有发码时才知道（发射 lambda 时按 `saved_async_frame !=
  NULL` 判；检查器那边根本没有"当前方法是不是 async"的概念——`async Task<T>` 的
  返回类型是解析器改写掉的）。自举侧相反：它的 AST 有通用子节点表，**检查器**里
  就能查（`FindAwaitInLambda`）。
- 做法（A471，2026-10-21）：`checker.c` 的 `AST_LAMBDA` 分支按**体的形态**分派
  （`AST_BLOCK` → `zan_checker_check_stmt`，否则 → `zan_checker_check_expr`），
  并且三件事必须配套：
  - **作用域是嵌套的**：`c->locals` 链头存起来，lambda 的**形参**加在链头
    （闭包要捕获外层的局部与形参，它们必须**可见**），出 lambda 还原链头；把
    `c->locals` 置空会误报"未定义"。
  - **`c->current_return_type = NULL`**：lambda 的返回类型在检查器这里**不知道**
    （委托类型是从使用现场推出来的），拿外层方法的返回类型去判 lambda 的
    `return` 会误报（自举侧同口径：`curRet = null`，见 §36）。
  - **`c->current_body` 换成 lambda 的体**：可空接收者规则的空值守卫分析
    （`node_guards_null`）要在 **lambda 自己的体**里找守卫，不该翻外层方法体。
- ⚠ **别把自举当成同款受害者**：自举的检查器**本来就下钻 lambda 体**
  （`src/selfhost/frontend/checker.zan` 的 `AK.Lambda` 分支在 **`CheckExpr`** 里——不是
  `CheckStmt`：`ScopeMark` → 形参入作用域 → `curRet = null` → `CheckExpr(n.a)`
  （表达式体）+ `CheckStmt(n.d)`（块体）→ 还原）。实测自举会报 lambda 体里的
  "undefined identifier"。A471 的洞**只在宿主**这边。
  顺带：自举的检查器是**部分实现**——它没有宿主那种通用隐式转换检查
  （`int y = "hello";` 在自举的**方法体**里也不报），所以"lambda 里的类型错误
  静默通过"这个症状在自举侧压根不成立。
- 坑（连带，2026-10-21 实测）：检查器不下钻 lambda 体，**不止 await 这一条规则**——
  lambda 体里的**类型错误也全部漏检**：`Func<int> f = () => { int x = "hello";
  return x; };` 编译通过、运行时 `f()` 返回 `-1065074624`（把字符串指针当 int
  读出来），而同一段代码放进方法体正常报 `cannot convert 'string' to 'int'`。
  根因同上（`AST_LAMBDA` 把语句块丢给没有语句分支的 `check_expr`）。A471 修完
  后这类漏检归零，但**代价是全仓所有 lambda 体一次性进入类型检查**——被新规则
  抓出来的多是**真 null-deref**（`WxNet.DataOf(x).Str(...)`：应答里没有 `data`
  节点时 `DataOf` 返回 null），修法是"先存局部量再判空"，不是放宽规则。
- 门：差分门除了"能编且输出逐字一致"的用例，还多了一份 **reject 列表**
  （`tests/selfhost/reject_cases.txt` + `tests/selfhost/reject/<name>.zan`）：
  这些程序自举**必须拒绝**——非零退出**且不落 IR**。fail-closed 的边界要有门
  守着，否则下一次重构就会把它悄悄放回去。

## 27. 自举的调用路径必须 fail-closed：认不出的调用不能静默返回 0

- 动作：自举的调用路径里，凡是"认不出的调用"都要**报诊断**，不能返回常量 0：
  - 接收者的类型不认识（不是类 / List / Dictionary / StringBuilder）→ 诊断；
  - 接收者的名字**根本解析不出来**（不是变量、不是类型、不是命名空间）→ 诊断，
    措辞照 C 宿主：`unresolved call 'X.Y': 'X' is not a known variable, type, or
    namespace`；
  - 字符串 / 字典 / StringBuilder 的**未知方法** → 诊断（跟 `List` 早先的做法
    一致：`List method 'X' is not supported by the self-hosted compiler yet`）；
  - 被调用者既不是成员访问也不是名字（`filters[f](item)` 这种）→ 只有**委托类型
    的表达式**能降级（`EmitDelegateCallVal`），其余报诊断。
- 理由（2026-10-20 差分门实测）：自举不认识 C 宿主的内建（`Task.Delay`、
  `Math.Max`…），调用**静默降级成常量 0**——程序拿到了错的值却没有一个字提示。
  更糟的是**标准库自己就在用**这些调用（`String.CompareOrdinal`、
  `string.ToBytes()`、`byte[].ToStr()`），它们在自举里全是错的，只是没人跑到。
- 连带：fail-closed 之前必须把标准库用到的**编译器内建**补齐——它们是 C 宿主
  后端里的内建，**不是标准库方法**，标准库只是调用方：
  - `String.CompareOrdinal(a,b)` → `strcmp`（C 宿主 `irgen_call.c`）；
  - `string.ToBytes()` → `byte[]`（`irgen_expr.c` 的 `emit_bytes_call`）；
  - `byte[].ToStr(off,len)` → `string`（同一个原语；窗口要按 C 宿主的口径
    **钳制**：off 夹到 `[0, len]`，长度夹到 `[0, len-off]`）。
  自举的数组是**每元素一个 8 字节槽**，所以字节要逐个打包/拆开，不能整块 memcpy。
- 边界：诊断要发在**降级点**（irgen），不要放在检查器里猜——只有降级点知道
  "这个调用自举到底会不会降级"。检查器对"接收者类型未知"一律放过（`cls == null`
  时不报），所以这类调用会一路走到 irgen。
- 门：这两条边界各有 reject 用例钉住
  （`tests/selfhost/reject/unsupported_builtin_call.zan`、
  `tests/selfhost/reject/unresolved_call.zan`）。

## 28. 标识符/成员/静态属性：兜底要报诊断，静态属性要降级成静态 getter 调用

- 动作：
  - `GenIdent` / `GenMember` 的兜底（"解析不出来"）也改成**报诊断**——这是
    "检查器与后端不一致"时的背靠背安全网。常见情形**检查器早就拦住了**
    （`undefined identifier 'X'` / `type 'X' has no member 'Y'`，与 C 宿主同款
    拒绝），所以这条兜底平时不触发；固定点门（自举编自己的 62 个文件）与差分门
    （27 个用例 + 标准库）是它的证据。
  - **静态属性**（`Cls.Prop`，`public static T Prop { get { ... } }`）要降级成
    **静态 getter 调用**：解析器把属性拆成 `get_<name>` 方法，所以静态分支要
    多找一条 `FindMethodUp(tc, "get_" + name)` + `HasMod(Static)`。
- 理由（2026-10-20 差分门实测）：标准库 `stdlib/System/Text/Encoding.zan`
  里的 `Encoding.UTF8` 就是静态属性——自举以前**静默返回 0**（编码整个是错的，
  没人跑到），把兜底改成诊断之后才暴露出来。
- 边界：`FindMethodUp` / `FindStaticField` / `CollectFields` 都会走**基类链**，
  所以继承来的字段、静态字段、静态属性都能找到；别在自举里另写一套查找。

## 29. 内建表的能力要**量**出来；double 的文本格式要用运行时的最短往返

- 动作：
  - 宿主把一批 API 声明成**内建**（`src/compiler/builtin_api.c` 的
    `builtin_types[]` / `members_*[]`），自举后端要么自己降级、要么报诊断。
    "哪些能降级"必须**测量**：`scripts/selfhost_builtin_sweep.ps1` 按内建表
    自动生成探针（参数类型从签名取，只编译不运行），矩阵由该脚本的
    `-Out` 报告给出。新增内建不用改脚本。
  - double→文本要用运行时的 `zan_rt_dbl_str`（**最短往返**格式，
    `src/runtime/rt_timer.c`），**不要**用 `printf("%g")`——那是六位有效数字，
    与宿主不一致。
- 理由（2026-10-20 实测）：`Convert.ToString(Math.Acos(0.0))` 宿主给
  `1.5707963267948966`，自举给 `1.5708`——凡是打印 double 的程序，输出都不同。
  而"自举到底缺哪些内建"在 A401 之前**没人知道**，只能撞。
- 边界：能力矩阵只测"能不能编译"；**行为**是否一致由差分门断言（同一程序
  两边 stdout 逐字相同）。新降级的内建都要配 conformance 用例并进
  `tests/selfhost/diff_cases.txt`。
- 连带：`SeedExternBuiltins`（`irgen.zan`）要跟模块头部的 `declare` 列表
  **同步**——头里声明了 `memmove`/`memset`/`memcmp` 而种子表里没有时，
  后面再声明一次就是 "invalid redefinition of function"。




## 30. 内建家族要**逐个成员**降级；"能编译"不等于"行为对"

- 动作：`Console` 家族的每个成员都要按 C 宿主 `irgen_call.c` 的口径**单独**降级，
  不要留一条"取第一个实参、把它打印出来"的 blanket catch：
  - `Write` / `WriteLine` / `PrintLine`：按**实参的静态类型**分流——string → `%s`；
    double → 运行时 `zan_rt_dbl_str` 的最短往返；bool → `true`/`false`；
    char → 它的 UTF-8 文本；ulong → `%llu`；其余 → `%lld`；
  - `Clear` → `ESC[2J ESC[H`；`ResetColor` → `ESC[0m`；
  - `ReadLine` → `fgets` + 把**精确长度**回写托管串的头（换行留在值里，宿主不 trim）；
  - `Read` → `getchar`；`ReadKey` → Windows `_getch`、其它平台 `getchar`
    （可选的 `intercept` 参数按宿主口径**忽略**）。
- 理由（2026-10-20 差分门实测）：自举原来对 `Console.*` 只有一条兜底分支，
  于是每个成员都被当成"打印第一个实参"：`Clear()` 打印 `0`、`ReadLine()` 打印
  `0` 并返回垃圾（取 `.Length` 直接访问冲突崩，exit -1073741819）、
  `WriteLine(true)` 打印 `1`、`WriteLine('x')` 打印 `120`——**一个字诊断都没有**。
- 连带：能力矩阵里的"ok"只代表**能编译**。Console 家族在矩阵里全是 ok，行为却
  全错——矩阵是**入口**，差分门才是判据。
- 边界：`ReadLine` / `Read` / `ReadKey` 要 stdin，**进不了 golden**（差分门不喂
  stdin）——只能用探针断言，别塞进 conformance 用例。

## 31. C 宿主自己也会不自洽：差分门撞到不一致时，先问"谁对"

- 动作：差分门报出不一致时，**先分清是自举错还是宿主错**——用 C 宿主自己跑
  探针，看它**自不自洽**：
  - `char` 字面量：宿主 `lexer.c` 的 `lexer_escape_char` 取 `zan_utf8_encode`
    结果的**第一个字节**（`'\u4e2d'` 存成 0xE4，不是码点 0x4E2D），而宿主的
    codegen `emit_char_to_cstr` 按**码点**做完整 UTF-8 编码 → 词法与代码生成
    两半不自洽；`docs/SPEC.md` 的字符字面量一节明确 char 是 Unicode scalar。→ 修**宿主**
    （新增 `lexer_escape_char_cp` 返回码点），自举本来就对。
  - bool 的渲染：宿主渲染 bool 靠 `expr_is_bool`（**静态类型**），而 irgen 的
    `infer_expr_type` 对**内建类型的实例调用**（`list.Contains(x)`）和**原始
    类型名上的静态内建调用**（`string.IsNullOrEmpty(x)`）推不出返回值 → 同一个
    程序里 `Console.WriteLine(true)` 打印 "true"、
    `Console.WriteLine(list.Contains(x))` 打印 "1"。→ 修**宿主**的推断：
    内建类型没有 binder symbol，符号表答不了"这个成员返回什么"，**内建表
    `builtin_api.c` 才是权威**（`string` 的静态成员在静态类 `String` 下，
    别名要一并映射）。
- 理由：差分门的标准是"与 C 宿主一致"，但宿主自己两半不自洽时，**一致地错
  仍然是错**。先修自相矛盾的那一半，再让两边对上。
- 连带：改了宿主的**类型推断**后 golden 会变（bool 从 "1" 变 "true"）——这些
  golden 要**重生成并逐行看**，确认变的是"该变的那几行"。
- 边界：宿主改的是**核心推断函数**时，影响面比看上去大——至少把整个
  conformance 集跑一遍，别只看自己碰过的那两个用例。
## 32. 内建的**属性**也要降级：读＝读模块级槽，写＝发转义序列

- 动作：`Console.ForegroundColor` / `Console.BackgroundColor` 这类内建**属性**
  不是"调用"，是**读/写一个模块级槽**（C 宿主 `irgen_expr.c` 的
  `console_color_slot` / `emit_console_color`）：
  - 读＝load 槽（缺省前景 7 / 背景 0）；
  - 写＝存 `color & 15`，并发 `ESC[<code>m`；码表是
    `(idx<8?30:90) + 4*b0 + 2*b1 + b2`（b0..b2 是 idx 的低三位），
    背景再 +10。
  - `Console.Title` **只可写**：`ESC]0;<title> BEL`；宿主没有 getter——
    读它在宿主那边就是编译错误（`cannot resolve member 'Title'`），
    自举也别给它编一个 getter。
- 理由（2026-10-20 差分门实测）：属性在内建表里是 `'P'`，能力矩阵把它归到
  "内建属性"一栏（自举不降级）。矩阵**看不出**属性该是"读槽"还是"发转义"——
  得先用 C 宿主跑探针，把字节（`ESC[36m`、`ESC]0;…BEL`）量出来再写。
- 边界：属性赋值走的是 `StoreTo`（不是 `GenAssign`），读取走的是 `GenMember`
  ——两处都要挂，别只改一处（只改一处会变成"写进去了、读不出来"）。
## 33. 任务句柄：先镜像**形状**（类型模型），再谈能不能降级

- 动作：C 宿主把 `Task` / `Task<T>` 当**内建类型**（`binder.c` 的
  `zan_binder_make_task_type`，`TYPE_TASK`），不是标准库里的类。自举的检查器
  必须照抄这个类型模型，否则任何 Task 形状的声明都被报成
  `unknown type 'Task'`——一个**关于语言的假陈述**（语言里明明有 Task）。
- 形状由**实参形态**决定，不是由被调者名字决定（C 宿主
  `checker.c` 的 `task_run_result_type`）：
  - `Task.Spawn(...)` → `Task`（脱钩帧，无结果）
  - `Task.Run(lambda/Action)` → `Task`（action 帧，无结果）
  - `Task.Run(<无结果调用>)` → `Task`
  - `Task.Run(<带类型的调用>)` → `Task<T>`（keep_result 帧）
- 无结果句柄流进 `Task<T>` 的槽位要在**编译期**被拒，诊断与宿主**逐字一致**
  （`cannot convert 'Task' to 'Task<int>' in initializer: a task started from a
  lambda/Action carries no result; declare 'Task' (not 'Task<T>') and wait with
  .Wait()`）。理由是运行期 double free：action 帧由完成路径释放一次，读者再
  释放一次 → abort。
- 理由（2026-10-20 对账）：宿主与自举在"任务句柄定型"上分叉，是**并行的两
  条编译线**之间的语义漂移；差分门一旦收录相关用例就会红。
- 坑：宿主在**解析期**就把 async 方法的返回类型改写掉
  （`parser.c` 的 `desugar_async_task_method`：`async Task<int>` → `int`、
  `async Task` → `void`，无方法体的接口声明还补上 `async` 标记），所以
  检查器看到的永远是**结果类型**，`ValueTask` 这个名字也从来不需要进 binder。
  自举的 parser 没有这一步 → 检查器若只"认识 Task"而不按元素类型判
  "not all code paths return a value"，就会在 stdlib 的 `async Task
  SleepAsync` 上报**假阳性**。自举侧先在检查器里补一半（async + Task 形状
  → 用元素类型当方法体的返回类型），parser 侧的改写要连带 ngen 后端
  （它靠**类型名**认 Task 形状）一起动，不能盲改。
- 边界：**认识形状 ≠ 能降级**。自举还没有 `Task.Run` / `t.Wait()` /
  `t.Result` / `t.IsCompleted` 的实现——它们一律报"not supported by the
  self-hosted compiler yet"（fail-closed），差分门里对应用例记在
  `tests/selfhost/diff_known_gaps.txt`（**已知缺口**），不要为了"全绿"把它
  悄悄放过，也不要假装通过。
- 补充（同一批实测）：`async Task<T>` 这个**返回类型**的形状也要拆包——await
  出来的值是**元素类型**（T），不是句柄。宿主在解析期改写（parser 的
  `desugar_async_task_method`），自举拆晚了：检查器那一半漏了时，double 结果
  落到 double 槽里成了指针（clang 拒 IR：`'%t8' defined with type 'ptr' but
  expected 'double'`），而整数/字符串靠 inttoptr/ptrtoint 的**位往返碰巧**对
  ——这类"碰巧对"最危险：差分门不收这个形状就没人知道。教训：**类型形状要按
  元素拆，不按名字认**。

## 34. 照抄宿主的调用前，先确认这个符号在自举产物里解析到**哪一份实现**

- 坑（2026-10-20 实测）：宿主在程序入口调 `zan_co_sched_init`
  （`src/compiler/irgen_emit.c:132`），自举的程序入口没有这一句。照抄过来就
  以为"对齐了"——但自举产物里的 `zan_co_sched_init` 是**自举自己发的弱符号**
  （`irgen_async.zan` 的 `EmitAsyncPumpReady`），而自举运行时对象
  （`build/zanrt_shd_rt_io.obj` 等）**根本没有 `zan_co_*` 强符号**
  （`llvm-nm --defined-only` 查过），于是这句调用今天只重置自举自己的调度器
  状态：**结构对齐，行为没变**。等 A385（帧布局对齐 `zan_co_fhdr`）后链接
  完整运行时，强符号胜出，这句才真的装上 timer ready hook
  （`src/runtime/rt_io.c:4242`），把延迟帧重新入队而不是在定时器线程上直接
  恢复协程（`src/runtime/rt_timer.c:729`）。
- 做法：往自举产物里加一个**外部符号**之前，先问三件事——
  1. 自举侧自己发的是什么（弱回退？强定义？）；
  2. 链接进去的运行时对象里有没有同名**强符号**（`llvm-nm --defined-only
     <obj> | Select-String <name>`）；
  3. 弱/强谁胜出，胜出后行为是不是你要的那一份。
  没查清就写"修好了"，等于把**空转**记成修复。
- 推论：差分门通过 ≠ 这条路径真的被走过。判"修好"要看**行为差分**，不是看
  门绿；同一个探针在有/无这行时输出**逐字相同**，就说明这行当前是空转。

## 35. 降级到**自己**的布局：行为对齐即可，字节不必对齐

- 动作：自举实现任务句柄族（`Task.Run` / `Task.Spawn` / `t.Wait()` /
  `t.Result` / `t.IsCompleted` / `Task.IsDone`）时，**没有**去对齐宿主的
  `zan_co_fhdr` 帧头（A385），而是降级到自举**自己**的扁平 i64 帧上：句柄
  = 帧指针，done 标志 = 槽 1，结果 = 槽 4。宿主是同一套协议、另一套字节
  （`irgen_expr_core.c` 的 `emit_task_member`：test/pump 循环 → 读结果 →
  回收）。差分门比的是 **stdout 逐字**，不是帧布局——所以"布局没对齐"从来不
  是"降级做不了"的理由，只有**行为**对齐才是。
- 坑一：**完成即释放 = 句柄读的是已释放内存**。句柄在任务完成后还要能读
  done 标志（`t.IsCompleted`），所以 action 帧不能在完成路径里释放。宿主靠
  运行时的**活跃帧登记表**（`zan_co_live_add/has`）回收，自举没有 → 只能
  不释放（每个 action 帧泄漏 72 字节；不是 ARC 对象，泄漏检查看不见）。
  要根治就得在自举侧也做一份活跃帧登记表。
- 坑二：**自举没有工作线程池**。宿主的 `Task.Run` 把任务丢给工作线程，主
  线程只等；自举的调度器是**单线程协作式**的，任务只在泵调度器时前进。
  于是 `while (Task.IsDone(h) == 0) {}` 这种忙等在自举侧推不动——除非查询
  顺手泵一次。`Task.IsDone` 因此有**两条按执行上下文分流的规则**
  （2026-11-15 定，B-ID213；`irgen_task.zan` 的 `EmitTaskIsDone`）：
  ① **协程执行栈上**（`@__zan_co_depth > 0`）：纯查询，与宿主一致。泵这里
     会重入调度器——WhenAny 竞速时慢任务被查询提前跑完，先完成者与取消时机
     全被改写（`async_when_all` 的 slowRanYet 由 0 变 1）。
  ② **同步上下文**（depth == 0）：泵一次再读。调用方没有别的办法让出，泵是
     这一侧唯一的推进手段；不泵则忙等挂死（`task_run_action_handle` 超时）。
  - 深度计数只在**调度器执行 step 的那一处**维护（save/load/restore 包住
    `call void %stfn`），不要散到每个 `$resume` 里去加减——resume 有多个
    出口（异常 unwind、await 返回），漏一个就把标志永久卡在 >0，规则②随之失效。
  - 这是自举相对宿主**唯一保留**的语义偏差，且是收窄过的：无条件泵 → 仅同步
    上下文泵。判据：`tests/conformance/task_isdone_pure_query.zan`（协程内查询
    必须纯净：旧实现 `q=1 ranAfter=1`，宿主与新实现 `q=0 ranAfter=0`）+
    `diff_cases.txt` 的 `async_when_all`（协程内）与 `task_run_action_handle`
    （同步忙等）两条分别钉住 ① 和 ②。
- 坑三：**属性形态与调用形态是两条路**。`t.Wait()` 是调用，`t.Result` /
  `t.IsCompleted` 是**不带括号的成员访问**——只挂调用路径会漏掉一半，症状是
  "member 'Result' of type 'Task' is not supported"。挂的时候两处都要挂
  （`GenCall` 与 `GenMember`）。
- 顺带：显式函数类型里**不能带形参名**。`call void (i8* %env) %fp(...)` 是
  非法 IR（clang: "argument name invalid in function type"），要写
  `call void (i8*) %fp(i8* %env)`——类型里只留类型，名字只留在实参上。

## 36. lambda 返回的是**自己**的值：返回类型未知时不要查 `return`

- 坑（2026-10-20 实测）：自举的检查器把 **lambda 的函数体**按**外层方法**的
  返回类型查 `return`——于是在 void 方法里写
  `Func<int> f = delegate () { return 5; };` 被报成
  "cannot return a value from a void method"，而 C 宿主**编译并运行**这个程序
  （输出 5）。这是**假阳性**：lambda 返回的是它自己的值，跟外层方法无关。
- 做法：lambda 的返回类型在自举侧**不知道**（检查器不从上下文给 lambda 定
  型），所以函数体里的 `return` **不查**（既不查"void 方法不能返回值"，也不
  查"必须返回值"）。实现上给检查器加一个 `curRetKnown` 标志：方法体为
  true，lambda 体为 false。
- 宿主侧同口径的等价做法（A471，2026-10-21）：`checker.c` 下钻 lambda 体时把
  `c->current_return_type` 置空（不是"设成 void"，是**置空**——置成 void 会把
  "void 方法不能返回值"那条误报又请回来）。
- 为什么值得单独记：这条假阳性会**挡掉**别的诊断对齐——`Task.Run(delegate ()
  { return 5; })` 在宿主侧报的是 Task.Run 专属的那条（"Task.Run delegate
  must be a parameterless void body (an Action); pass an async call for
  results"），自举侧却先被这条泛化诊断拦下，措辞对不上。**上游的检查器
  假阳性会掩盖下游的诊断对齐**，差分门看到的"措辞不同"往往根子在更早的
  一层。
- 教训：**"措辞不同"先查更早的层**。同一个程序，宿主报专属诊断、自举报泛化
  诊断时，先确认自举是不是在更早的检查里就拒了它。

## 37. 诊断对齐要连**位置**和**条数**一起对齐；类型解析照抄宿主的三步

- 坑（2026-10-20 实测）：自举的类型诊断只对齐了**一部分**——未定义类型报
  "unknown type 'X'"（宿主是 "undefined type 'X'"），而且**位置停在 0:0**：
  类型节点根本没记自己的行列，诊断指不到类型名头上。泛型实参个数更是各说
  各话：宿主是 "using the generic type 'List' requires 1 type arguments
  (got 2)"，自举是自造的 "Task takes at most one type argument"。
- 做法一：**类型节点要带自己的位置**。解析类型时把类型名 token 的行列记进
  类型节点（基类名另记一份），诊断才有地方指。合成类型节点（`new` 表达式
  的类型、`out T x` 的类型）也要补位置，否则报出来还是 0:0。
- 做法二：**照抄宿主 binder 的三步**：找基类型 → 查类型实参个数 → 逐个解析
  实参。基类型解析不出来就**到此为止**（不再去看实参）——这一步决定了错误
  的条数。
- 做法三：**实参个数有三档口径**，写错档就会误报：
  - 内建泛型：List/Span/ReadOnlySpan/Task 收 1 个，Dict/Dictionary 收 2 个；
  - 用户泛型类/结构/接口：按**声明的类型参数个数**，**可以是 0**（此时措辞
    是 "requires 0 type arguments"，不是 "the non-generic type"）；
  - 枚举与**具名委托**："the non-generic type 'X' cannot be used with type
    arguments"。
- 坑：**Func/Action 不查个数**。宿主在作用域查找**之前**就把 Func/Action 当
  内建委托类型，标准库那句 `delegate TResult Func<TResult>();` 的声明被
  遮住。自举照抄时踩过：标准库的 Func 委托带着 1 个类型参数，一度把
  `Func<int,int>` 判成 "requires 1 type arguments (got 2)"，差分门里两个
  闭包用例当场炸掉。**先问宿主"这个类型名走的是内建分支还是作用域分支"。**
- 坑：**签名类型在宿主被解析两遍**（binder 一遍，checker 在方法自己的作用域
  里再来一遍），所以一个坏的参数类型会报**两条**诊断；自举照抄这个行为。
  实现上把"解析类型"拆成"只收集诊断"（`TypeDiags`）+ 调用方决定报几遍，
  而不是让解析函数直接报错。
- 做法四：**门禁能钉措辞**。差分门的 reject 用例加第三段
  `name|||自举子串|||宿主子串`：两侧必须用**同一句**诊断拒绝同一个程序，
  光"都拒绝"不算对齐。
- 探针法：先把同一批程序在**宿主**上跑一遍，拿到"措辞 + 行列 + 条数"三样
  基准真值，再照着改自举——只盯着措辞改会漏掉位置和条数，**这三条一起
  才叫逐字一致**。

## 38. async 形状在**解析期**就定形：ValueTask 与"没方法体的 Task 返回类型"

- 坑（2026-10-20 实测）：自举的 parser 不做宿主那步定形，于是两个形状对不上：
  1. `async ValueTask<int>`：宿主在 `desugar_async_task_method` 里把它改写掉，
     `ValueTask` 这个名字**从来不需要进 binder**（宿主的 binder 只认 `Task`）；
     自举不认这个名字 → 报 "undefined type 'ValueTask'"。
  2. **接口上的 `Task<int> GetAsync();`**（没有方法体）：宿主也把它当 async
     方法（`body == NULL` 也算，补 async 标记），于是经接口调用拿到的是协程
     帧；自举没补 → 调用点不认为这是协程调用 → await 报 "this operand is not
     lowered as a coroutine frame"。
- 做法（自举的取舍：**不改写返回类型**，只做两件事）：
  - `ValueTask` → `Task`（仅限 async 或无方法体的方法；普通方法照旧报
    "undefined type 'ValueTask'"，与宿主逐字一致）；
  - 给"无方法体 + Task 形状返回类型"的方法补 `MOD.Async()` 标记。
  保留 `Task<T>` 这个声明类型（不像宿主那样改写成元素类型），因为自举的检查器
  与后端已经按"声明类型是 Task 形状"取元素类型（`TaskElemTy` / `AsyncElemTyOf`），
  改写反而要把**调用点**的类型也一起改（宿主为此专门有 `is_task_return` 标记）。
  **保留类型名还顺带保住了 ngen**：`IsTaskShapedRetNg` 靠类型名认形状，不必
  换成看标记。
- 坑：**虚调用（接口/虚方法）也可能是协程调用**。自举的 `EmitVirtualCall`
  原来只按普通调用发射，返回值不标 `asyncCall` → await 拒收。非虚的 async
  调用走 `EmitInstanceCall`，那里有 `AsyncFrame(...)` 标帧指针；虚调用要补
  同样的标记（帧指针 + `__task` 伪类型）。
- 探针法：这类形状**必须**两侧都跑同一个程序对拍——"宿主能编译运行、自举
  报错"这种分歧只看编译日志容易漏。

## 39. 镜像一条规则时，把它**周围的规则**一起列出来

- 坑（2026-10-20 实测）：自举已经实现了宿主 Task 相关的**一条**赋值规则
  （"无结果句柄塞进 `Task<T>`" → "carries no result"），于是自举以为 Task 的
  赋值规则做完了。实际宿主还有一条更基本的：**Task 形状的槽位只收任务句柄**
  ——`Task<double> t = Half(5.0);` 宿主报 "cannot convert 'double' to 'Task'
  in initializer: no implicit conversion"，自举**接受**（把一个 double 当句柄
  写进槽位）。
- 教训：镜像一条规则时，把它**周围的规则**列一遍再动手。做法：拿一批探针
  （每条是规则的一个角）在**宿主**上跑一遍，拿到"接受/拒绝 + 措辞 + 位置"的
  矩阵，再照着改自举——只补自己想到的那一条，缺口往往就在旁边。
- 细节：**措辞里的类型名不一定带类型实参**。宿主这条把目标拼成 'Task'（不带
  `<T>`），而"无结果句柄"那条把目标拼成 'Task<int>'——两条规则出自同一次
  可赋值检查，拼法却不同，照抄时要**逐条**取基准。
- 细节：**位置**要一起对齐。变量的转换失败宿主指**类型名**（不是变量名，也
  不是 0:0）——自举的变量声明节点本来不记位置，得用类型节点自己的行列。
- 细节：**null 放行**。`Task<int> t = null;` 宿主接受——null 句柄还是句柄，
  规则只在"值的类型不是 Task"时才触发。
- 细节：这条规则**不覆盖实参**。`Take(5)`（Task 形参收裸值）宿主接受，自举
  也接受——别顺手把实参也管起来。
