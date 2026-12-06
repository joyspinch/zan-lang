# 自举闭环专题（五）：能力对齐复核与调度/EH 专题（§149–§164 及后续轮次）

返回总索引：[selfhost-closure.md](selfhost-closure.md)

## 149. 自举审计按调用契约与当前证据归因

入口 wrapper 必须按实际 `Main` 声明区分 void/int 返回值和有无 `string[]` 形参，生成相同签名的调用并传递参数；不能给带参声明发无参 call。字面量 Format 的占位索引在十进制累加和 `idx + 1` 前都须验证范围；`2147483648` 会越过 int32，溢出后的负索引不能只靠上界比较拦截。根因已确定也须把“正在修复”与“已完成回归”分开记录。

自举 GC 的缺失导出先核对对象头、分配器、活对象注册表和链接闭包；`zan_gc_detect_cycles` / `zan_gc_write_heap_snapshot` 缺失不能靠盲链宿主 `rt_mem` 补齐，自举 ARC registry 与它不兼容。链接成功只证明符号齐全，不证明检测或快照能读取当前对象布局。

`Task.IsDone` 在**协程执行栈上**必须纯查询，在**同步上下文**才泵调度器（自举没有工作线程池，同步侧不泵则忙等挂死）。该缺陷已于 2026-11-15 修复：无条件泵改为按 `@__zan_co_depth` 分流，深度只在调度器执行 step 的那一处维护；回归由 conformance `task_isdone_pure_query`（协程内 `q=0 ranAfter=0`，旧实现 `q=1 ranAfter=1`）与 diff_cases 的 `async_when_all` / `task_run_action_handle` 两条分别钉住两个分支。修复后仍要独立的崩溃栈与 ABI 证据，才能把 `async_when_all` 的访问冲突归因到过度 pump 或运行时强弱符号混搭——目前没有，不得写成已证根因。

审计旧 corpus 先以当前宿主和 gen1 对同一输入、参数及运行时闭包重新取证，区分编译、链接、运行、输出与超时；历史行数和分类计数是语料快照，不能直接当当前缺陷数。宿主对照通过只排除该输入的宿主故障，gen1 根因及修复仍须独立验证。

## 150. 普通方法组共享目标签名契约与闭合泛型虚表桥接（B-ID207）

- 契约只保留一套：checker 与 IR 共用 `Binder.ResolveMethodGroup(receiver, name, form, target)`，返回 `MethodGroupBinding(method, ownerType, score)`；复用既有 delegate 参数/返回类型与类型替换能力。AST 独立 `methodGroupTarget` 只存期望 delegate 类型，不把某个泛型实例的候选方法写入共享声明。外层调用/构造的候选探测不得修改目标信息，胜出后才提交；克隆时同步替换该目标类型。
- 候选规则必须一致：参数个数、async 状态一致，方法自有类型参数与方法/目标 delegate 的 ref/out 均拒绝。参数按“delegate 实参 → 方法形参”、返回按“方法结果 → delegate 返回”检查；只允许精确匹配与支持的引用转换，不引入数值拓宽或装箱。基础分 +4，精确参数 +4、引用兼容 +1；同深度最高分歧义拒绝，等分更远基类不替换近层候选。
- 接收者与遮蔽先于方法候选：bare/this/value/type 共用静态性规则，静态上下文的 bare 名不能捕获实例方法。局部/参数即使类型未知也遮蔽同名方法；字段、属性和 getter 继续作为普通 delegate 值。嵌套字段接收者经 owner 替换后保留闭合泛型类型，不能退回声明中的裸类型参数。
- 目标传播覆盖字段初始化、对象初始化、条件表达式两臂、调用及构造参数；条件本身不继承 delegate 目标。字段初始化检查必须隔离并恢复当前方法、static 状态、返回类型、作用域和 lambda 深度，避免上一个方法的局部状态污染绑定。
- 实例方法组只求值接收者一次，复用 `OwnedEnvironment` / `OwnedClosure` 及既有临时值释放路径；闭合 owner 走现有具体 ABI/泛型符号路由。静态方法组保持原生函数指针，delegate 字段/局部保持普通借用值；不能为实现方法组另造一套 ARC 或泛型规则。
- 虚表槽身份按祖先实参替换后的签名匹配，槽 ABI 仍保留引入声明的形式。`Base<T>.Echo(T)` 与 `Child.Echo(double)` 不能因原始参数标签不同而裂成两个槽；`CollectVSlotNodes`、`VSlotIndexM`、`EmitVtable` 共用 `VSlotMatches`，实际实现与继承槽的 value ABI 不同时由 `EmitVSlotAdapter` 桥接擦除参数/返回值。方法组 thunk 仍从对象虚表取实现，不能直调具体符号代替动态 override。
- adapter 边界：未找到实现先做 null 守卫；同 ABI 的 ref/out 参数按指针原样透传，不能送入值参数 `CallArg` 转换；需要改变 ref/out 存储 ABI 时明确诊断并 fail-closed。async 返回保留 coroutine frame 的 `i8*` ABI。**这些 ref/out 与 async 分支本轮仅完成静态守卫，未分别通过运行用例验证，不能记为已验证支持。**
- 数组形状是签名的一部分：类型参数替换为数组时组合内外层 rank，类型显示保留完整维度。除精确匹配和转 object 等明确规则外，不能把数组当元素类沿基类链判断引用兼容。不同命名 delegate 可按结构比较；同名递归 delegate 先按普通类型形状处理，结构展开需有身份短路及深度上限，避免无限递归。
- 本轮证据（2026-11-15，主代理执行）：gen1 build rc=0、`CHANGED_INPUTS=0`；三个 positive（含 contexts）均 emit/llvm-as/link/run rc=0 且 golden 一致，三个 negative 分别准确拒绝 3/4/2 条。contexts 覆盖闭合泛型 virtual direct call 与 method-group call 命中真实 override，并包含同名递归 delegate。此结果不等于 host 全门通过；随后 host 侧递归 delegate 栈溢出已由 `irgen_type_map.c` 将委托值映射改为 opaque pointer 修复，contexts 双端复验通过（证据见 build/test-out/selfhost-method-group/RESULTS.md）。
- 未修边界必须保留：`generic_virtual_dispatch` 的历史 wrongstdout、类型判定/泛型多实例表 known gap 未在本轮解决；泛型接口继承转换也未扩展。不得删除失败断言、绕写自然语法，或以本轮 contexts 通过宣称泛型虚分派已全面覆盖；新增 adapter 模式仍需独立取证。

## 151. W2072 返回逃逸警告对齐与 Func/Action 内建合成遮蔽（B-ID208）

- W2072 谓词是**窄开关**（宿主 `checker_util.c` 的 `has_closure_capturing_this`）：剥 cast → 方法组绑 this → lambda 体 → 赋值右值 → 条件两臂 → 调用实参 → new 实参与初始化项，到此为止。`this.field[0]` 这类读取既有委托值的形状不构成新捕获，宿主不警告；自举旧谓词的 a/b/c/d/kids 泛递归会把读形状也扫成警告，已对齐（`checker_expr.zan` 的 `HasClosureCapturingThis`）。W2009 回挂环与 W2072 返回逃逸两个入口都只在类里触发（struct 不发；interface 以 ClassDecl+MOD.Iface 编码，同样排除）。
- 裸 `Action` 由内建按使用点 arity 合成，stdlib 只声明 `Action<T>`（arity 1）。`DelegateParams`/`DelegateRet` 对 Func/Action 名字必须跳过 `FindDelegate` 声明路径，否则裸 `Action` 会借到未替换的 `T`，0 参方法组被误判 E2098 "signature is not compatible"（`checker_type.zan` 的 arity 注释记录同一宿主契约：内建名先于任何作用域声明解析）。
- 自举驱动诊断默认模式会重复打印：checker 与 irgen 阶段各 `Report(src, 0)` 把 checker 的警告打两遍；第二遍必须从 checker 阶段结束的条目数起打（`driver/main.zan` 的 `reported` 标记）。自举诊断走 stdout、宿主走 stderr，跨端比对必须合并双流，单流 grep 会把"零警告"误读成奇偶。
- `--deny-warnings` 行为差异：宿主把警告升级为 E 前缀并按错误计数；自举保留 warning 行、以 "warnings denied by --deny-warnings" 拒绝编译——拒绝语义一致，严重级显示不同。
- 证据（2026-11-15）：11/11 定向 ctest，含新增 `selfhost_method_group_this_return`（gen1 `--deny-warnings` 孪生，锚定 `[W2072] returned closure captures`）与复验的六案差分门；三案双端奇偶探针：return fixture 2/2 条、clean fixture 0/0、边角形态 3/3（调用实参/cast/条件臂触发，索引读取/局部遮蔽/struct 静默）。interface 方法组返回无专门运行用例，仅静态路径覆盖。

## 152. 自举 GC 探测/快照运行时的发射模式与 IR 文本调试法（B-ID211）

- gen1 缺 `zan_gc_detect_cycles` / `zan_gc_write_heap_snapshot` 导出（宿主每模块发 weak no-op stub 压过，自举链无 rt_mem）→ 发射**自包含探测运行时**镜像宿主 rt_mem 算法，不盲链宿主对象（自举 ARC registry 与宿主不兼容）。接线三板斧：`irgen.zan` SeedExtern 后对 AST 预扫描 `GC.DetectCycles/WriteHeapSnapshot` 调用定开关（不触 GC 的程序零发射、零行为变化，prog1 IR `zan_gc` 零命中可证）；`externDecls.Add` 预加两符号抑制 DllImport declare（finalize 发射的 define 是唯一定义）；`@zalloc/@zrelease/@zstr_new/@zstr_release` 四处 `if (gcProbeUsed)` 条件钩子。per-class 字段 walk 函数复用 dtor 发射的 CollectFields/FieldBase/ArcManaged 惯用法，cid 表 `%zan.gc.ty {i8* cid, i8* walkfn, i8* name}`。
- 两个 IR 裁判级 bug 模式（clang `-disable-llvm-verifier` 下表现为随机崩溃/控制流损坏，`opt -passes=verify` 是唯一正道）：①多前驱块的 **phi 前驱表不全**——给循环尾块加 phi 后，后加的中间块（名字解析链）汇入同一尾块时必须同步补进 phi 前驱列表，否则 SSA 支配违规；②**struct 布局存读不一致**——写侧 `{count@+0, name@+1, bytes@+2}`、读侧把 +0 当 name 拿去 `inttoptr` 后 `fprintf %s` 打小整数地址即 AV。哨兵定位法：LLVM IR 是文本，手插 `%sf = call i8* @__acrt_iob_func(i32 2)` + `fprintf(%sf, "X\0A")` 哨兵（stderr 无缓冲、崩溃不丢；哨兵不能插在 terminator 之后），复刻 gen1 LinkExe 的 clang 命令编译即得崩点字母。MSVC 目标 CRT 无 stderr 数据导出，一律走 `__acrt_iob_func(2)`。
- 孤儿明细行的**预算语义**：宿主列前 min(oc,20) 个孤儿（按槽序、活/死槽不耗预算），孤儿槽散布在活对象之后——若拿 min(oc,20) 当槽位上界则一行都打不出（早期 3 行 stderr vs 宿主 9 行即此）。快照零计数行必须跳过：name==0 的行 `%-40s` 是 UB。
- 先读被测程序再怀疑编译器：探针"m1 无限重复/类分配即段错误"追了半天 IR，根因是**调试程序自己把标记块误贴进递归构造函数**（每次 new Node 打一行 m1 = 无限递归栈溢出），与探测运行时无关。二分定位之前先 `awk '/define .*被疑函数/,/^}/' 生成IR` 读一遍程序侧调用点。
- 金标对探全绿（2026-11-15）：gc_cycle_detector 双端 compileExit=0 runExit=0 stdout EXACT（12 行）、stderr 孤儿报告同形（1/2/3 环、摘要+明细、rc/internal_rc/size 字段一致；size 48 vs 40 源自 gen1 对象头多 cid 槽、site=0 是 v1 契约边界）；t3 最小快照案（对象数/头/行格式/自删）绿；毕业 diff_cases.txt + 单案 BLESS `tests/selfhost/ir_golden/gc_cycle_detector.hashes`（cmake -P 带 SKIP_GEN1_BUILD=1 + 单案清单可只 bless 一案，不动其他 244 份金标）；corpus_gaps.txt illegal-ir 14→13 出账。定向 ctest `case_gc_cycle_detector` + `selfhost_gen1` 绿。v1 边界（与宿主对齐或降级显示，非遗漏）：数组负载不追踪、探测程序分配付 O(live) 线性 dict 扫描、表外 cid 退 `"?"` 行。

## 153. 运行时内部函数绕过公开守卫的裸调缺陷与台账批量复核法（B-ID212）

- 自举 `async_when_all` 的 0xC0000005 根因在 **C 运行时**而非 gen1：`zan_join_bind`（rt_timer_co.c）裸调内部 `live_has_nolock`，而公开入口 `zan_co_live_has` 带 `!g_colive_cap return 0` 守卫。cap==0 时 `mask = cap-1 = SIZE_MAX`、`g_colive_slots==NULL`，`slots[hash & SIZE_MAX]` 用全宽哈希解引用空表 → AV。gen1 程序从不走 `zan_co_live_add`（那是宿主 io_co_sched 调度器启动流程的一部分），宿主程序 cap>0 故不崩——**"宿主过、自举崩"的案子根因可能在两端共享的运行时里，且只在其中一端的调用剖面触发**。修法一行：`if (g_colive_cap != 0 && live_has_nolock(frame))`；新增/复用内部函数时必须审计全部调用点的前置条件（本文件同类调用 :140/:281 都有调用方守卫，:389 是唯一漏网）。
- 取证路径照抄 §152 的 IR 哨兵法：runtime call 后各插一个 stderr 字母（register=A join_new=B acquire=C bind=D unpin=M resume=J/K），B、C 打了而 D、M 没打 ⇒ 崩在 `zan_join_bind` 内部未返回，再读 C 源锁行。修一类根因后**批量复核同台账类**：对 crash 类全部 async 案跑同一探针（gen1 编译 → 运行 → 归一化 diff 金标），13 案过绿批量毕业（diff_cases.txt 追加 + run_selfhost_ir_golden.cmake 带 SKIP_GEN1_BUILD=1 与多案清单一次 BLESS 13 份哈希）、转类案如实改台账（reject/wrong-stdout 各附原因与日期），不顺手硬修语义差。
- 归一化口径：`run_diff_parallel.py` 的 normalize 剥 `\r\n`→`\n`，且**金标自身行尾 CRLF/LF 混合**（宿主产出时带入）——本地探针判 DIFF 先 `tr -d '\r'` 复核再下结论。`run_case.cmake` 的 up-to-date stamp 只含 SRC/ZANC/STDLIB_STAMP，**不含 runtime obj**——改 C 运行时后验证宿主侧必须先删 `build/cases/*.exe` 强制重链，否则 case 复用旧二进制测不到修复。
- 本轮证据（2026-11-15）：gen1 侧 async_when_all 金标 EXACT（runExit=0）；13 案批量复核过绿毕业；宿主定向 `case_(async_when_all|async_mt_sched|async_delay_max|task_isdone_pure_query|gc_trim_memory)` 5/5 绿（新 obj 重链）；`selfhost_gen1` 绿。转类余量：`async_catch_ownership_route`（gen1 拒 Task.Spawn 静态方法组）、`async_preempt_hotloop`（brokeEarly 取消时机晚一轮——协作单 worker 泵与宿主多 worker 抢占的语义差，留 wrong-stdout 段）。zanc.exe 重链因他会话占用运行中 exe 而 pending，修复不改编译器代码，不阻塞。

## 154. 向量 Load/Store 的对齐无关契约与 crash 类批量复核 round1（B-ID199）

- 坑（2026-11-15 实测）：gen1 的 `Vector128/256.Load/Store`（irgen_simd.zan
  四处发射点）发出**无 align 属性的向量 load/store**，LLVM 按类型的 ABI
  对齐（16B）选 `movaps/movaps store`；而该 API 的契约是**对齐无关**
  （.NET 语义，C 宿主 expr_simd256.c 四处显式 `LLVMSetAlignment(…, 1)`）。
  stdlib 大量以内点指针驱动这些 API（`StringView.ptr+7`、
  `NativeMemory.SequenceEqual/IndexOf`），非对齐地址 → #GP → 0xC0000005。
  修法：四个发射点统一补 `, align 1`；**凡契约是"任意地址可访问"的内建
  API，gen1 发射访存必须落 align 1，与宿主 SetAlignment 一一同形**。
  钉子：新 conformance `simd_unaligned_load`（+3/+5/+7 三个非对齐内点
  驱动 128/256 位 load→store→读回，双端金标）。
- crash 类批量复核 round1（台账 crash 104 案，复用 `run_diff_parallel.py
  --cases 子集清单`，不带 --gaps 即无豁免直判）：19 案毕业（3×3 稳定率
  复核后再入 diff_cases——kafka_wire_protocol 两代二进制都掷硬币，v1
  批跑单样本 PASS 是假绿，**单次过绿不算毕业**）；61 案同一根转 reject
  （packages 内 `Task.Spawn/Run` 未支持：gen1 的诊断走 **stdout** 而非
  stderr，rc=1，采证脚本别只读 stderr）；7 转 wrong-stdout、1 转
  illegal-ir（orm_pool i64/ptr 混型），余 16 crash（12 AV + 4 堆损坏）。
- 定位手法（本案 round 的增量）：① gen1 程序的 VEH 崩溃日志在
  `%LOCALAPPDATA%\Zan\logs\zan_crash.log`（不随 exe 走）——但 **longjmp
  到垃圾 RIP 时 VEH 自身无法运行**（first-chance=0 即此症状），仍需 IR
  哨兵；② IR 哨兵线性行号二分**不等于执行序**：分支会跳过锚点行，
  "后面行号的哨兵打了而前面没打"属正常，要按控制流收窄；③ 栈溢出假设
  用 `-Wl,/STACK:33554432` 重链一次即可证伪（零成本）；④ 文本级实验
  先于源码重编：对产物 .ll 直接 sed 补 align 1 重链跑一次，金标 EXACT
  即坐实假设，再落源码修。
- 台账卫生：corpus_gaps 段头计数与段内实数存在**既有漂移**
  （wrong-stdout 头 49 实 47），本次按实数纠正并在段头注明；毕业名单
  进 gaps 注记块 + diff_cases.txt + ir_golden BLESS（清单必须用**纯案
  名**，传路径会把 `CASE_DIR/<路径>.zan` 拼成不存在的源）。
- 本轮证据：string_view_test 新 gen1 自然写法 rc=0 金标 EXACT；
  simd_unaligned_load 双端 MATCH；19 案 BLESS（19 rewritten, 0 errors）；
  定向 ctest case_memory_extensions_slice_indexof Passed（余两个在
  10 分钟窗外补跑取显式结论）。

## 155. 内建遮蔽守卫对齐与"症状轮盘"复核 round2（B-ID199）

- 坑（2026-11-15 实测）：gen1 的 GenCall 对 `Environment/File/Directory`
  内建**按裸类名+方法名劫持**（irgen_expr_call.zan），而宿主 24 处内建全部
  带 `!zan_type_defines(g, cn, mn)` 遮蔽守卫（expr_pred.c:159：binder 查得到
  类型且该类型定义了此方法就让路——**stdlib 定义同样生效**，宿主对
  stdlib-only 程序走 stdlib 体，探针二进制含 `zan_embed_has` 即铁证）。
  后果两族：① 用户类 `Environment` 的方法被劫持到真 argv 内建（判别
  实验：传真参后 builtin_shadowing 跑通但输出被替换成真 argv 值）；
  ② `Environment.ArgAt` 无边界检查裸读 `@__zan_argv[i+1]`——宿主契约
  `idx>=0 && idx+1<argc` 越界回空串，差分门裸跑（无 RUN_ARGS）必段错误。
  修法：七站点补 `e.resolvedSym == null || e.isIntrinsic`（**Task 分支
  既有判据**，与宿主 zan_type_defines 同义），ArgAt 补边界+phi+空串回退；
  `Cpu.CpuFeature` 宿主亦无守卫（expr_hw.c 名字直断），保持同形不动。
- **裸跑环境不公平案**：金标带 RUN_ARGS 的案（environment_unicode_args、
  main_args）在差分门裸跑协议下对**两个编译器都不满足**（宿主裸跑同样
  "0/空/空"）——按台账纪律逐案区分环境不公平与真实缺口：gen1 带参 =
  金标 EXACT（3×3）即不属 crash；真实缺口（main_args 的入口
  `string[] args` 装配）另记注记。裸跑契约钉子用**自足案**入 diff_cases
  （argat_oob_returns_empty 不带参数即可双端复现越界回空串契约）。
- **回归三分法**（改 irgen 后必做）：① `comm -12` 算改动面的
  diff_cases 交集（本轮为空 → 零自动回归面）；② ir_golden 既有指纹是
  否覆盖被改发射路径（277 份无内建使用案 → 不波及）；③ 批跑出现
  "已入门案"变红时**先二分再认账**——`git show HEAD:<file>` 写进
  `_scratch` 下的 src/selfhost 副本树，`zanc <副本清单> --auto-stdlib`
  独立编 pre-fix gen1（stdlib 解析按 CWD 找仓根，不依赖树位置），跑同
  一批：本轮 7 个 zandb/config_providers 案两代同挂 ⇒ 在飞 packages 域
  既有簇，与本报无关；不认领、如实留账。
- **症状轮盘**：堆损坏（0xC0000374）族的同案跨代换脸（AV / exit-1 软
  错误 / 静默 exit-0 / heap）——同一 exe 三连跑都可能不同；分类转移前
  必须做确定性验证（同 exe 3×、两代 gen1 对照），zandb_backup 首跑
  "unsupported or unfinished search index" 是轮盘面不是分类转移。
- 台账手术第二次教训：插入条目后除验成员外**必须验位置与计数**——
  round1 的 7 条 wrong-stdout 出账插进了文件头注释段中间且在 crash 段
  后滞留一份重复（awk 段计数 23/47 vs 头 16/54 立刻露馅），round2 布局
  修正并在段头注明。批跑 `--cases` 清单喂 **ugrep 输出的反斜杠路径**会
  拼出 `CASE_DIR\tests/conformance\x.zan`——sed 剥前缀用 `.*[/\]`。
- 本轮证据：builtin_shadowing 3×3 金标 EXACT + 官方 PASS；
  argat_oob_returns_empty 双端 EXACT + case_ ctest Passed；
  selfhost_gen1 绿；111 案批跑 45 过（stdlib File 体路由候选留后续轮
  3×3，单次过绿不毕业）；zanc 重链由他会话经闸代收。

## 156. gen1 EH 面三根因与守卫不对称性复核 round3（B-ID199）

- 坑（2026-11-15 实测）：gen1 的 EH 与守卫有三处**与宿主不对称**，同一
  批 crash 案三副面孔：(1) 实例字段**读**无 null 接收者守卫——A507 只补
  了方法调用路径（irgen_expr_call.zan:978-1000），`LoadField`
  （irgen_expr.zan:235）裸 GEP+load；宿主 access_member.c:534-546 对
  TYPE_CLASS 接收者是「icmp 查空 → emit_runtime_check → 软基址」三件套。
  **字段写两端都不设防**（探针实证宿主 `t.Value=5` 空引用也段错误）——
  补守卫只补读路径，写路径跟着宿主崩才是契约。(2) catch 子句遍历的
  「null tid（字符串/legacy throw）命中首子句」特判把裸字符串绑进
  typed 变量，读成员 = 野指针；宿主语义是 miss 上抛（金标 A/B 行）。
  判别探针：单机制全过（除零/越界/空方法调用/字符串 catch-all/连续
  try/简单 finally/typed 类抛接）→ 组合形态才崩（p_nullf/sA/sB）——
  **最小化必须按组合维度二分**，不能只按机制维度。(3) 静态 `[64]` EH
  帧栈四数组（__exc_bufs/__exc_stack/zpending_marks/zexc_marks）无界写：
  65 层过但静默写穿邻接全局、100 层输出全对后**析构段崩**、300 层中途
  崩——输出正确不等于没病，边界探测（64/65/100/200/300）才能定位。
- 设计坑：动态化帧栈时 main 根处理器往 `@__exc_stack[rsp]` 存的是
  **alloca 地址**（irgen_method.zan:405-409），朴素 realloc+fixup 会
  覆写成 &bufs[i]，uncaught throw 会 longjmp 到无人 setjmp 过的地址。
  候选：逐帧 malloc（条目为帧指针，增长免 fixup，unwind/landing 帧释放
  纪律要重排）或段链。
- ir_golden 全档门在在飞期不可用（预检红=diff_cases 在飞加案缺金标，
  B-ID214 账）；改按**存量金标清单**（ls ir_golden/*.hashes）手动
  emit+fnhash 量化漂移，再用 scratch HEAD 基线（git show HEAD 版两个
  改动文件）归因「我的漂移」vs「在飞漂移」——comm 差集才是本报表。
- 本轮证据：探针 12/12；runtime_error_catch / string_throw_dispatch
  3×3 EXACT + 官方 PASS；钉子 null_receiver_field_catch /
  string_throw_typed_miss 双端 3×3（带正控防过度修正）；锚定 ctest
  3/3（selfhost_gen1 重编+冒烟）；EH 已入门 4 案官方 4/4 PASS。

## 157. 动态 EH 帧栈 stack 退役法与 UCRT 对齐坑 round4（B-ID199）

- 设计法（找不变量的唯一破坏者）：`stack[i] ≡ &bufs[i]` 是 EH 帧栈的
  核心不变量，逐站点排查后发现**唯一**破坏者是 main 根处理器的 alloca
  （irgen_method.zan:405-409）。把它统一成 push 形态后，`@__exc_stack`
  全模块只剩 unwind 一处读点且可由 depth 重推导 → **整个数组退役**，
  帧地址永远从 `@__exc_sp` 推导（EmitFrameBuf），没有任何指针跨 grow
  存活 → 朴素 realloc+fixup 的安全顾虑直接消失，不需要 fixup 循环。
  先证「唯一破坏者」再设计，比给所有站点打 fixup 补丁便宜一个量级。
- UCRT 坑：`aligned_alloc` 无导出（LNK2019）。便携方案：
  `malloc(newcap*256+32)` + ptrtoint/add 31/and -32/inttoptr 手工对齐，
  **原始指针另存 `@__exc_bufs_raw` 供 free**（对齐后指针不能还给 free）。
  jmp_buf 是纯字节数据，随 memcpy 整体搬迁安全（longjmp 只消费缓冲内容，
  不依赖缓冲自身地址）。
- 改动面纪律：round4 触碰全部 push 站点（method 根/unwind/async
  prologue+rearm/task arm），含 try 的每个函数 IR 都变 → ir_golden
  **所有含 try 案全漂是预期**（25/25 same=0），不是回归信号；同树基线
  （金标=round3 签名、仅差本轮 6 文件）归因仍严格，全量 BLESS 重签。
  改完必须全量 grep 残留形态（round3 教训重演：unwind 的 marks GEP
  漏改两处，复查抓回）。
- 验证矩阵：边界探针 64/65/100/200/300（round3 的 65/100/300 三种病态
  全消，fin 逐层正确）；自然案 9/9 官方 PASS + 3×3 EXACT + 锚定 ctest
  9/9（round1-3 钉子零回归）。firebird_wire 驱动首跑单发 AV、裸跑与
  复跑全绿——非确定性轮盘**如实记录单发事实**，无因果证据不武断归因，
  留观。crash 段 12→11。

## 158. 同名类型参数遮蔽失败与「守卫即静默丢弃」反模式 round5（B-ID199/B-ID216）

- 反模式（守卫即静默丢弃）：`BindTypeArgs` 用 `IndexOfStr(names, T) < 0`
  才绑——这个守卫在**空列表**上是幂等去重，在**预填了另一个作用域绑定**
  （类级 T→string）的列表上就变成「显式 `<int>` 被静默吞掉」。同一守卫
  两种语义，取决于列表谁先写。同名遮蔽的正确形态：**各作用域先绑进自己
  的全新列表，最后按名合并（hit>=0 覆写否则追加）**——下游（tag/clone/
  ABI）全走合并表，零改名零波及。本例代码注释自己写着不变量（"the two
  must not be looked up in the same list"）但代码没执行——**注释声明
  的不变量要抽查代码是否真的在守**。
- 判别实验要变**实参类型**维度：引用实参（List）让 inttoptr bug 完全
  隐形（指针还是指针），值实参（int 7）才崩。只按「构造形态」二分会
  误判成 OpenList/Dual 无辜——它们的形状对了，实参类型不对。
- 在飞共享树的归因法（round3 HEAD 基线的修正版）：sources 清单引用在飞
  新文件时 HEAD 基线树建不齐 → 改用 **nofix gen1 = 在飞树减自己 2 文件**
  （scratch 拷树 + git show HEAD 还原那几个文件），全量 404 案 comm 对比
  fix/nofix 红集，净差再**多轮驱动复跑**验轮盘（本轮净差 2 案双方摇摆
  PASS/FAIL、prometheus_text 双端恒红子测轮换——单轮样本会把轮盘案误判
  成自己的副作用）。
- 宿主金标也可能是 bug（B-ID216）：对齐前先查**宿主自身一致性**——
  HolderB<int> at0=41/at1=0（写 ptr 步 8 字节槽 / 读 i32 步 4 字节，
  槽 0 侥幸对齐）是宿主 access_index.c 自我矛盾；把 gen1 修成 41 =
  复刻人家的步长错配。判据：具体化数组双端全对 + 宿主写/读 GEP 元素
  类型不同 → 金标锁的是宿主 bug，立账翻金标，不修 gen1。
- 本轮证据：7 探针全绿；type_param 不再崩（10/11 行合）；test_runner
  毕业（官方 PASS 双代 gen1 + 3×3 EXACT + 锚定 ctest Passed）；404 案
  全量归因零确定性副作用；金标 25/25 SAME + 258 存量陈旧归 B-ID214。

## 159. 擦除域的描述符按开放类型参数构建 round6（B-ID216 收口）

- 病根形态（「共享助手 × 实例化相关常量」）：字段初始化器住在
  **按类共享**的 `__zan_finits_*` 助手（隐式无参 ctor 的替身），而它
  `new T[n]` 里建的数组描述符（accept 谓词/ARC kind/形状键）是**编译期
  常量**——按开放 T 生成：谓词不命中任何分支 → accept 恒 false →
  任何引用型元素存储被 `zarr_store_compatible` 拒掉（鸣叫 + 槽保持
  null）；kind=0 还让 ARC 全程不 retain。int 案「过」纯属侥幸
  （kind 0 走裸 i64 槽路径，从不查描述符）——**侥幸路径会掩盖病根，
  修之前先分清「真对」与「恰好对」**。
- 修法（镜像既有机制，不发明新轮子）：spec finits——入队时
  `CloneSubst(cls, tps, args)` 把类节点连字段初始化器一起替后成具体
  类型，排放循环里带 curInstCls/curInstArgs 发射特化助手（命名
  `__zan_finits_<cls>__SPI_<tags>`，与 SpecCtorSym 同构）。存/读两端
  （LoadField 的 SubstRecvTy）本来就替后——**只有漏掉的那一端要补，
  先证三端各自动向再动手**（本轮 alloc/读/写三端逐一侦察后才发现
  gen1 是 alloc 端、宿主是写端，同族病不同端）。
- 有显式 ctor 的泛型类不走这条账（GenCtor:177 内联 EmitFieldInits，
  spec ctor 克隆的 AST 在入队时已替后）；反射路径
  （EmitTypeInfoMethod.CreateInstance 运行期按名匹配）无静态实例化，
  保持共享助手——**修法的适用边界要跟机制走，不是所有 new 站点都换**。
- `CloneSubst` 须和 `arrDepth` 一并保留 `arrRanks`，使特化体中的多维数组
  保留每层秩。回归由 `selfhost_generic_array_rank` 覆盖（32e7fe7d4）。
  链式泛型基类的字段初始化器
  在 spec finit 里仍按开放基类参数擦除（本轮案无此形）。宿主侧镜像
  修法一行：`concretize(g, fsym->type)` 仅在 `g->cur_inst` 活跃时套，
  具体类型透传——**替换必须保非泛型路径逐位等价**（cur_inst==NULL
  早退），这是金标不漂的先决条件。
- 本轮证据：p_tp2v 修后宿主 41/42、金标 83 双端一致；strs 探针 gen1
  aa/bb（修前鸣叫+null）；全案 gen1 EXACT 金标；锚定 ctest
  case_type_param_same_name Passed；corpus 波及面 = 仅本案（开放 T[]
  元素写全库只此一形）。

## 160. crash 段四根因与「共享树验证」纪律 round7（B-ID199）

- byte[]→string 形参的 ABI 契约是「裸指针直传」：宿主
  coerce_args_to_params 只 bitcast 指针类型、从不拷贝（TASKS A390），
  out/buffer 形参（AesGcm tagOut、decrypt pt）靠写穿透回调用方数组。
  gen1 托管路径自作主张打包一次性拷贝 → 写落拷贝、调用方数组恒零、
  认证必败。**跨 ABI 的参数传递以宿主契约为单一事实源，托管与 extern
  两条路径必须同形**；共享缓冲可行的前提是字符串运行时双布局（zstr
  /byte[] 头部不同，zstr_len/ARC retain-release/GC 分派全按 -8 magic
  词识别）——先审运行时容忍面，再动 ABI。
- 对数组做 `arr[-1]` 头部窥视的发射点必须先 null 守卫：null 数组读
  地址 -8 直接 AV。惯例 = null→""（与字符串路径同形），phi 汇合。
- async 帧槽位复用必须 consume-and-clear：socket intrinsic 把完成值
  （裸字节数）借用结果槽 6 存放，resume 读出后不清槽 → 返回路径的
  release-old 把标量当托管指针 free（zrelease(4)）。**槽位双职时，
  「读」不等于「消费」——所有权交接要在读点显式清槽**。
- 结构体永不走 vtable 路径：`override` 让 IsPolyClass 对结构体也真，
  EmitVirtualCall 会把打包 {x,y} 值载荷当 vtable 指针
  （call [0x400000003]）。分派门按 `cls.kind != AK.StructDecl()` 排除
  ——结构体运行时类型静态可知，接收者自身类型之下的 override 就是
  唯一实现。**「多态」判据必须含值/引用之别，不只看有没有 override**。
- EmitInterfaceCall 单候选 devirt 的健全性前提 = 接收者运行时类静态
  可知：interface 型接收者可持内建容器（List/Dict 无 ClassDecl，
  binder.types 扫描看不见）→ 对唯一可见候选直调是类型混淆。守卫把
  AV 变成受控 abort——**把内存错误变成诚实的受控失败本身就是修复的
  一部分**（语义缺口另立特性账，不混在崩溃账里）。
- 归因纪律（本轮 generic_virtual_dispatch 教训）：接口族回归疑似自己
  引入时，用「反演自己 hunks 的基线 gen1」（v1/v2）单跑对照——两代
  同红即存量，一跑定案不猜；IR 取证（擦除体恒 ret 0 vs 继承克隆发
  tid 比较）直接定位机制差异。该案本就在 wrong-stdout 台账裸列，
  **组回归名单前先对台账，裸列案不是新猎物**。
- 共享树验证纪律：ir_golden 全档门 270/279 红遇他会话 src/compiler
  在飞重构（zanc 重建 vs 金标铸造日）——发射面系统性漂移时**不
  BLESS**（同 B-ID214 先例：不把他人在飞工作洗进金标基线），改用
  行为差分（官方驱动，同 zanc 双侧自洽）+ 3×3 + 锚定 ctest 做本轮
  验证基；全批失败的归因用「行为态基线 gen1 复跑失败集」二分：
  双侧同红 = 存量/漂移，单侧红 = 嫌疑，再三连跑辨轮盘。

## 161. crash 段复核归因法与探针自伤坑 round8（B-ID199）

- 每轮开工先对 crash 段余案做**当前 gen1 复核**：累计修复会顺带治愈
  （test_runner、tdengine_pool 两个先例）——治愈案直接走毕业三件套
  （官方驱动 3×3 + 锚定 ctest + diff_cases 追加），不要按旧签名继续
  猎。
- 归因「近期才坏」的簇用**三代 gen1 对照**：现行树、行为态基线
  （回退本轮 hunks 重编）、**HEAD worktree gen1 + 当前 zanc**——三代
  同签名即与 selfhost 改动无关，根在 zanc（他会话在飞重建）或更下游。
  HEAD worktree（`git worktree add _scratch/<名> HEAD`，B-ID186 先例）
  是唯一干净的「零 selfhost 改动」基线；注意 gen1 运行时 objs 按 exe
  目录解析，worktree 产的 gen1 要放进 build/ 旁边跑。
- 已毕业案在批跑里翻红≠回归：先查他是否在「三代同签名」组里——
  zandb 全族（含毕业的 docs/kernel）随 zanc 重建整体翻红，B-ID186 的
  bzip2/decimal 漂移同面。**在飞域不修不绕**（WC §11），台账留归因
  注记 + 复归因触发条件（对方收口）。
- 探针自伤坑：bash heredoc 会吃反斜杠（`\s` 进文件变 `\s`），
  由此把「Insert 堆损坏」误入「转义丢失」歧途浪费一轮。**含反斜杠
  字面量的探针源一律用 python `io.open(...).write(r'''...''')` 写入**，
  写完 `cat -A` 验字节。副产品：该误探针暴露 gen1 词法对非法转义
  （宿主 E0017）静默吞——reject-parity 缺口立 B-ID219。
- 分层打点法（崩溃在包内时）：不改包源，探针案里用
  `File.AppendAllText("trace.txt", ...)` 在**怀疑链路的调用边界**打点
  （open→GetCollection→Insert），trace 停在哪一级，崩点就在下一级
  调用内；stdout 缓冲在崩溃即丢，trace 文件是唯一可靠信使（round7
  File 标记法的多级形态）。

## 162. lambda 重载评分的候选绑定与 checker 注解残留 round9（B-ID199）

- **AST 上有 checker 的注解残留**：无类型 lambda 参数可以带着类级类型
  参数 T（checker 语义检查时写入）。irgen 侧判定「待绑定」时只看
  `p.type == null || "var"` 会被骗过——**类型参数不是具体类型，一律
  `binder.IsTypeParam(p.type.sval)` 也算待绑定**，由候选提供真绑定。
- **lambda 实参的重载评分需要候选形参绑定**：`q.OrderBy(a => a.name)`
  的体类型推断离不开候选（Func<T,string> vs Func<T,int>）给出的参数
  类型；泛型类候选的 Func 类型实参是声明形态（Func<T,int>），必须用
  **调用点 receiver 实例化类型** `binder.SubstOwner(pt, recvTy)` 替换
  后再取（`binder.DelegateParams` 现成：Func 取 kids[:-1]、命名
  delegate 自带替换，勿手写）。receiver 实例化类型在 irgen 的唯一
  持有点是 EmitInstanceCallAs 的 `recv.ty`（FindType(clsName) 只是
  声明形态）——解析链 ResolveMethodUp/ResolveMethod/ScoreCand 要把
  它传下去；静态/探测/ctor 旁路传 null 是安全的（SubstOwner 零参
  owner 守卫 + DelegateParams 既有行为兜底）。
- **分层打点法在编译器本体上的应用**（§161 的 trace 是案程序，这轮
  是 gen1 自身）：打点打编译器源码（`Console.ErrorWriteLine`，编译期
  stderr），重编 gen1 后**编译一个最小案**观察。三层就够：候选集
  （ResolveMethod fit 名单+ParamTags）→ 分支进入（ScoreCand lambda
  分支）→ 参数态（LambdaRetTypeForCand 的 p.type 实况 + subst 结果）。
  「候选完好但推断恒 null」的平局疑案，参数态打点一锤定音（这轮
  靠它发现 p0.type=T 而非 null）。打点是证据也是临时脚手架：毕业前
  全删、干净版复跑 3×3 + 锚定 ctest。
- **共享 build 产物被他会话占用**：`ld.lld permission denied` 且
  Get-Process 见 python/clang/gen1 成组在飞 = 他会话差分驱动在跑。
  **不杀进程、不空转等待**——闸内改编独立名产物（-o
  build/selfhost_diff_gen1_r9.exe）全程零干扰，收尾不恢复共享名
  （等对方窗口统一重编标准名）。
- **批量回归顺带翻绿的案不毕业**：回归批里 1/1 金标一致但与本轮
  改动无因果证据（案内零相关构造成分、红因注记对不上）的案，按
  「单次过绿不毕业」持留，条目注记复验条件（3× 复跑）；因果归因
  纪律对面就是收益归因纪律。

## 163. reject-parity 钉法与 lexer 期诊断的 Diags 后置 round10（B-ID219）

- **reject 案必须零 stdlib 依赖**：官方驱动的 gen1 reject 编译**不带
  `--auto-stdlib`**（run_focused_reject 双端命令不对称：host 带
  `--package-project`，gen1 裸跑 `[gen1, out.ll, src]`）。用 `string` 的
  案会先报 undefined type，被「refused for another reason」顶掉预期
  诊断——reject 案用 char/int 内建类型写。
- **诊断码前缀 = 消息内嵌**：gen1 的 `[E3043]` 是 checker 手拼进消息
  文本的，没有独立码通道。做 reject-parity 时直接在消息里带
  `[E00XX] ` 前缀，就能和宿主**全形态逐词一致**（四码双路径 8 探针
  含码比对 8/8）；reject_cases 的子串钉法对带码/不带码都兼容。
- **lexer 期诊断的 Diags 后置**：driver 的 `Diags` 在 lex 之后才构造，
  Lexer 没有 diags 可报——用三平行表（escMsgs/escMsgLine/escMsgCol）
  收集，main 在 `new Diags()` 后逐条 `d.Error(msg, line, col)`（loc
  用字面量起始行列，不丢）。语义挂唯一实现（§85 的 StrEsc）：
  字符串转义诊断在 DecodeBytesChecked 里发，**不在 lexer 对字符串
  重复校验**（lexer 只对 char 字面量报——它本来就在词法期解码），
  两处消息文本必须逐词同源。
- **驱动的 cwd 陷阱**：传了 `--workdir` 后案编译在 workdir 里跑，
  `--case-dir`/`--rtobjs` 的相对路径全部失效（WinError 267/2 两形态：
  找不到案文件 / clang 找不到 obj）——**凡调 run_diff_parallel.py
  带非默认 workdir，一律绝对路径**。
- **reject 整表 63 案是活的回归面**：改 lexer/诊断输出后跑
  `--rejects tests/selfhost/reject_cases.txt`（--cases 传一个锚定
  正案补链接参数），63 存量钉 + 新钉一次收口——比逐案手动快且防
  「修一处漂三处」。

- 虚调用槽查询必须匹配所选重载的完整参数签名和引用传递方式。
  同名虚重载不能替代继承的普通方法重载。`inherited_overload_chain` 与
  `inherited_onclick_field_method_group` 分别覆盖普通和嵌套接收者的方法组，
  `generic_virtual_dispatch` 继续覆盖真正的虚分派。

## 164. 泛型类自有实例的 per-instantiation vtable round11（B-ID218）

**现象**：generic_virtual_dispatch 5 断言 wrong-answer，`direct.Accepts`
直调也红。**两个关键认知**：①`o is T` 的擦除不在 vtable 而在 GenIs——
T 非具体类 → tCls=false → 静态名比较恒假（.ll 里擦除体 `ret i64 0`）；
②「直调」对 vslot 方法同样走 EmitVirtualCall（从对象头 load vtable），
所以修一处分配点就修所有分发路径。

**修法（镜像 specFinits/SpecCtorSym，三处）**：
- `SpecVtableSym(cls, instTy)`：守卫（tps.Count、kids.Count 匹配、
  kids 具体、`VTableNeedsSpec`=任一 vslot impl 声明类为泛型且体提 T）
  → `Cls__SPI_<TypeTag>_vtable`，入 specVt 三队列；
- `EmitVtableAs` 在 Gen drain 循环新 vp 腿发射：体提 T 的槽经
  SpecQueueTy 排克隆（`MentionsTPDeep` 全树扫描定槽；与调用点克隆族
  同符号空间、specSyms 去重——直调先排的克隆直接被表引用）；绑定用
  TypeArgsForAncestor 支持继承链；**adapt 槽保持声明形态**（引用声明表
  发射的 `Cls_vslot_i` 适配器，行为与诊断零变化）；
- GenNew 存表指针一行。

**验证与归因**：3×3 驱动 + 锚定 ctest + .ll 铁证（`@Shape__SPI_Circle_
vtable` 槽 0 指真 tid 比较克隆、槽 1 Kind() 共享）。全批 419 案 61 红的
归因三板斧：①**触发面普查**（红案源码 grep 泛型类声明——仅 2 案且均为
接口实现零 vtable 槽）；②**零触碰路径静态证明**（runtime_type_test 的
`is List<string>` 走 ContainerTidName 单 tid 恒真路径，round11 零触碰
文件）；③**单钩子 nofix 对照**（禁 GenNew 钩子重编跑同案——超时三案
同挂=存量）。34 个 zan_hw_* LNK1120 是复现口径漏 hw_accel obj（补齐后
10 案转绿）——**全批回归先核对 rtobjs 与上轮一致再谈新增红**。

**工程坑**：①共享 build/ 的 diff gen1 exe 会被并行会话清理——gen1 放
`_scratch/<题>/` 隔离路径，驱动命令全绝对路径；②混轮次文件（
irgen_resolve.zan 同时承载 round9+round11 未提交改动）stash 不出干净
nofix——改用**功能级禁用**（注释单钩子）做 nofix 对照；③自举 gen1 的
`-o` 直连模式链的 rt 桩集在 build/ 清理后 LNK1120——复验一律走官方
驱动（显式 rtobjs），不走 gen1 裸 `-o`。

## 自举产物与宿主同链 M:N 调度器（B-ID199 round 6，2026-11-25）

**事实**：宿主在桌面目标上给每个程序链 `zanrt_io_mt`（`rt_io.c` 以
`-DZAN_IO_STACKLESS_ONLY -DZAN_CO_DRIVER` 编译的工作线程池调度器）。自举的
sh/shd 运行时束同样把 `rt_io.c` 按这一口味编译，强符号覆盖自举发射的弱 co
兜底——两侧调度语义一致。单线程兜底下"阻塞型 spawn 协程（accept、
Thread.Sleep）冻住整个程序"正是旧网络挂死簇的根因。

**协程代码在工作线程上必须守的三条**（违反即并发 UAF / 死锁，宿主早已守）：
1. **协程步内不泵调度器**：`zan_co_sched_run` 在 worker 上等全池空闲，而调用
   方自己这一步就算"在跑"——永不返回。`Task.IsDone` 是纯查询；协程内
   `await <已存句柄>` 用"测 done → 让出（Task.Yield 式重排）→ 复测"，同步
   上下文才保留泵循环（宿主 `construct_await.c` 的 stored-handle 分支同口径；
   这条分支此前因 `await_target_is_async` 对 Task 恒真而是死代码，句柄被当
   子帧读出垃圾结果）。
2. **完成序：先清自身，再发布 DONE**：DONE 一可见，等待者就可能在另一
   worker 上读结果并 `zexc_frame_free` 本帧（展开槽 18 所有者链）。所以写结
   果、`zan_timer_cancel_delay(self)`、读 awaiter 槽、展开自身所有者链、归还
   线程 owners 全在 DONE（release store）之前；之后只用 SSA 值唤醒。
3. **`await` 运算对象的"已存句柄"只认局部变量（或局部列表按局部/字面量下
   标）**：`tcs.Task` 之类属性读出的是可 await 的帧，走帧等待路径。

**诊断法**：gen1 IR 链 ASan 时 clang 不给 `.ll` 函数加 `sanitize_address`
属性，检查不插桩——先 `perl -pe 's/^(define [^{]*\))\s*\{\s*$/$1 sanitize_address {\n/'`
再 `-fsanitize=address` 链接，heap-use-after-free 的分配/释放线程一目了然。
测试里 `x = x + 1` / 共享 `List.Add` 在 M:N 下是真数据竞争（宿主同样偶发），
修测试加锁而不是让编译器背锅；判据是宿主多轮循环也能复现。

## 协程里的求值序与异常区（B-ID199 round 7，2026-11-25）

- **await 提升不能改求值序**：ANF 把嵌入 await 提到语句前的临时量时，
  ①`x OP await f()` 的左操作数（字段/成员/调用——局部与常量除外）先快照进
  临时量；②`&&`/`||`/`?:` 臂里的 await 只在该臂被取时执行（降为
  `bool t = a; if (t) { …; t = b; }` 与 if/else 赋临时量），无条件提升会让
  死臂的生产者也跑（async_await_string_operator）。
- **协程里的 `lock` 也是异常区**：体内抛出必须 `zan_monitor_exit`。异步方法
  按 async try 同样布防（EmitExcPush + 处理器计数 + asyncTryLbl 落点），并让
  `AsyncExceptionNesting` 把 LockStmt 计入嵌套层（帧上 owner-mark 槽按它分配）。
  漏了它锁永不释放，下一个加锁者（常在另一 worker）永久阻塞。
- 判定先看宿主：本轮扫描里 timezone_info、yaml_values、firefox_browser_model 等
  "红案"宿主同红——先在本机跑宿主再归因，别对着陈旧 golden 改编译器。

## 异常路径上的所有权（B-ID199 round 8，2026-11-25）

- **调用表达式临时量要上所有者链**：GenExpr 进 Call 时 EnterCallArm，
  AddTemp 立刻把新临时量落 entry 槽并 zlocal_arm；调用返回时内层清单并入
  同函数的外层调用，最外层 LeaveCallArm 统一 zlocal_retire（语句末释放照旧）。
  调用表达式内无函数出口，所以武装槽不会活过帧；清单按 entryAllocas 归属
  函数，内联生成的 lambda/绑定访问器绝不武装进外层函数的调用。
- **条件里的临时量判定完即释放**：if/while/for 条件的临时量在分支前释放；
  条件里声明的模式变量**持有**自己的引用（retain），到语句/本轮迭代结束释放
  （宿主同口径，且宿主不许在 if 之后使用该变量）。
- **字段初始化器是独立语句**：初始化表达式的临时量要释放，否则每个
  `public H State = new H();` 都多一个引用。
- 归因法：weak 字段观察释放点 + 宿主/旧 gen1 对照（gen1_rN）——每案先判
  "本轮引入 / 存量 / 宿主同红"再动手。

## zanc2 空接收者：try 内抛 NRE、try 外软失败（2026-12-04 macOS 验证）

- **契约与宿主、除零/越界同口径**（`null_receiver_store_soft`、
  `this_nonnull_and_op_call_null`、`local_guard_reuse_contract` 等 golden 是规范）：
  try 内（TryDepth > 0）抛 `System.NullReferenceException`（消息
  `null reference: receiver 'x' is null`，临时量沿唯一拷贝源找回变量名）；try 外
  对**每线程暂存对象**继续跑——模块内 thread_local `zan_soft_scratch`（64 KiB、
  零初始化、不朽、永不释放）：字段读/写/取址落在它上面（写入对之后经任何空接收者的读可见，
  `nullBox.Outer.Inner.Value = 31` 再读得 31），普通非抽象类接收者的调用以它为
  `this` 照常执行（头部写入静态类 site id，vptr 布局的类另写 vptr，虚派发可用），
  接口/泛型/抽象接收者的调用跳过、结果 0/null；接收者变量本身仍是 null。
  `ZAN_RT_HARD` 严格模式经 `zan_core_guard_oob(2)` 报告并 exit 70。守卫在
  `MirCodegen.NullGuard.zan`，字段偏移超出暂存区时退化为跳过。旧实现只在函数**恰好**已是
  can-throw 时才守字段读且无条件抛出，其余全是裸指针：读写 SIGSEGV、非虚调用拿
  null `this` 照跑方法、O2 下 UB 被优化成"读到 0 继续"。
- **先试过"总是抛"再退回**：一律抛出可以做块内消重、共享冷块，但违背上面的
  golden（十余个 conformance 用例按软失败写）。软失败继续执行，所以**守过一次
  不等于后面非空**，不能按块消重。仍可免检的只有：实例方法的 `this`（调用点已守，
  软失败时传入的是暂存对象，`this` 永不为 null）与所有定义都是 NewObj/NewArray/串常量/闭包或其拷贝的局部；
  被取址的局部（AddrOfLocal、ref 实参、间接调用实参）一律不免检。
- **性能形状（实测：编译器自编译 `--codegen-units 1`，无守卫 15.7 s / 3.71 MB）**：
  每个点只剩 `icmp null` + 带 `!prof 1:1048575` 的条件跳 + 冷侧**一次**调用模块内
  `zan_rt_null_recv_soft(msg, header, vt)`（try 内建 NRE 并返回 null → 跳 unwind；
  try 外报告、盖头、返回暂存对象）+ phi 合流，同块内同一未取址局部复用 phi。
  终版 18.9 s / 4.59 MB（约 +20%）。反例：冷侧内联盖头/取 TLS 地址 22 s / 4.98 MB；
  热路径上 select + TLS 地址（Mach-O 上 TLS 取址是一次 `__tlv_get_addr` 调用）
  21.8 s / 5.0 MB；总是抛约 17.2 s。剩余开销是软失败合流点本身
  （irgen-contracts #35），根治要像宿主那样做 guard-versioning 的 LLVM pass。
- **内建异常要交出分配引用**：`zan_eh_pending_set` 会 retain 进 CurrentExc，
  编译器生成的 DivideByZero/Overflow/InvalidCast/NRE 若只 set 不 release，每次被
  catch 都漏一个对象（`-g` 下泄漏报告可见，`case_null_receiver_guard` 以 `-g`
  构建守住）。用 `EmitSetPendingOwned` / `EmitThrowOwnedToActive`；用户 `throw`
  与 async 故障是借用，仍走 `EmitThrowToActive`。
- **有守卫点的函数必须进 can-throw**：`ComputeFuncCanThrow` 用与降级同一谓词
  （`FuncHasNullGuardSite`）标记，否则 try 内抛出后调用方没有调用后检查。
- **暂存对象跨类型复用**：不同类经空接收者写同一偏移会互相看到（与宿主同险），
  ARC 字段写会对上次写入的值做 release——只在 try 外的空访问路径上发生。
- **`index_addr`（`arr[i].X = v`、`ref arr[i]` 的结构元素取址）同口径**：降级在
  1-D 数组（含 List 的 items）取址上打 `SoftBoundsCheck`（ComputeFuncCanThrow
  已按该旗标标 can-throw，DCE 不删带旗标的取址）；codegen `TryEmitGuardedIndexAddr`
  热路径只有 null 测试 + 长度装载 + 一次无符号比较（两条冷边 `!prof` 标冷）+ GEP，
  冷侧一次调用模块内 `zan_rt_index_addr_soft(isNull)`（复用 `zan_rt_oob_check_throw`：
  try 内抛 NRE/IndexOutOfRange 返回 null → 跳 unwind；try 外报告并返回暂存对象
  payload，写落在暂存区）+ phi。元素大于 64 KiB 暂存区时退回硬陷阱。指针/内联数组/
  span 与内部取址（stackalloc、SIMD、cell）仍是裸 GEP。`case_index_addr_guard` 守住。
- **null string 接收者**：字符串方法没有接收者守卫，`this` 为 null 直接进运行时；
  宿主按 `""` 处理。`Contains` 已在未命中路径补 `this == null && value == ""` → true
  （wave15 的 `ns.Contains("")`）；其余字符串方法靠运行时对 null 返回 -1/false 碰巧同口径。
- **`?.` 短路整条链（C# 语义，SPEC §2.6"与 C# 一致"；宿主 Stage0 不短路，不以它为准）**：
  解析器把 `a?.B.C(x).D` 嵌成 `((a?.B).C(x)).D`，原先 `?.` 只包住紧邻一级，链上其余访问
  落到空接收者守卫——try 内直接抛 NRE，实参照样求值。现在 `MirLowerer.NullChain.zan`
  在 LowerExpr 入口识别**链根**（接收者脊柱上有 `?.` 的最外层 MemberAccess/Call/Index），
  链根持有结果临时量与出口块，脊柱上每个 `?.`（key）空时直跳出口；脊柱外的实参自成一链。
  类型是可空值类型的 key（`a?.Count`）截断脊柱——类型检查器逐节点定型，其后访问看到的
  是 `int?`。临时量：每个 key 进入非空块时 SaveStmtTemps，链根在非空路径上按逆序
  RestoreStmtTemps（这些临时量只在非空路径上定义）。`case_null_cond_chain` 守住。
- **内建异常对象没有载荷内 vptr**：类对象经 ARC 头 site id 找 vtable，仅
  `HasVptrAtZero` 的类在 0 号槽放 vptr（与 NewObj 同规则）。`AllocNamedBuiltinException`
  曾无条件把 vtable 写进 0 号槽、消息写进 8 号槽——盖掉 `Message`、写进
  `InnerException`，`catch (DivideByZeroException e)` 的 `e.Message` 是乱码。
  未处理异常报告同理：类对象的 `Message` 读载荷 0 号槽；RTTI 被裁掉的类对象也按
  类对象读；只有 `zan_eh_alloc_exception` 的旧记录（site == ExcSiteId）才读
  `ExcMsgOff`/code。

## zanc2 栈提升对象必须参与 RC（2026-12-04 macOS 验证）

- 逃逸分析把不逃逸的 `new T()` 放进入口块的栈缓冲（头 `ObjTwStack|Mark|site`，rc=1）。
  旧实现让 `zan_arc_retain/release` 对 `hdr < 0` 一律跳过、codegen 对 `StackPromoted`
  局部也不发 RC——对象本身不用 free 没错，但**它的 ARC 字段永远不释放**：
  `N b = new N(); b.Next = new M();` 每次漏一个 M（`-g` 泄漏报告可见，宿主无此泄漏；
  宿主做法是把最后一次 release 换成逐字段 release）。
- 现在栈对象与堆对象同口径计数（非原子：不逃逸即不跨线程），归零时 `InvokeDtor`
  （字段 release、用户析构）但不 free；`StrLitTag` 仍走同一个 `hdr < 0` 分支直接返回。
  循环里重新执行 NewObj 时上一轮对象已在平衡的 MIR 下归零，可直接覆盖缓冲。
- 判别回归时用"只回退本改动两个文件 → 重建 → 只重跑失败集"的基线法：72 个失败用例
  在基线上同样失败且退出码一致，才算无回归。`case_stack_obj_field_release`（-O2 -g）守住。

## 异步用例：zanc2 运行时是多线程窃取调度，"Spawn 后立刻查询"天然竞态（2026-12-04）

- `Task.Spawn` → `zan_co_ready` → `CoSubmitBatch` 把任务交给别的 worker 线程，
  工作项可能在 spawner 下一条语句前就在另一线程跑完。`task_isdone_pure_query` 曾因此
  随机 `q=1`（IsDone 本身是纯查表，并未泵调度器）。判别法：让工作项先空转很久——
  若 q 变 0，就是线程时序而非语义缺陷。
- 写这类用例要用闸门把"工作项完成"钉在观测之后（工作项 `while (gate == 0) await
  Task.Yield();`，观测后再开闸），不能依赖单线程协作运行时的执行顺序。

## "上千 conformance 编不过"多半是发现/链接环境，不是语义（2026-12-04 macOS）

- **stdlib 发现依赖 CWD**：stdlib 的 `Directory.Exists` 对相对路径还会按**可执行文件
  目录**再试一次（资源查找回退），`PackageDiscovery.FindStdlibDir` 先用它判
  `"../stdlib"` 存在，再用 `Path.GetFullPath`（按 CWD）规整——从 `tests/conformance`、
  `build/cases`、`/tmp` 运行 gen1 时得到一个不存在的目录，stdlib 整个静默丢失，
  报 `unknown type 'Mutex'/'ThreadLocal'/'CancellationToken'` 一大片。修法：先
  GetFullPath 再判存在（`PackageDiscovery.DirExists`；`PackageGeneratorRunner` 同理）。
  stage2 不受影响，只有 Stage0 运行时编出的 gen1 中招——而 ctest 与手写扫描都用 gen1。
- **被裁剪的 `[DllImport]` extern 不该贡献链接库**：`NativeDriverLinker.Resolve` 原先
  遍历全部 extern，`using` 了 Zan.Data 就链 `-lodbc`，本机没装 unixODBC 时 181 个用例
  链接失败。跳过 `fn.IsPruned`。
- 扫描结果：修复前 661 过（约 1040 个"编不过"），修复后 1335 过、25 编不过；剩下的
  17 个语义错误在宿主上同样失败（用例与库漂移：已删除的 GUI 组件、限定名退化等），
  其余是真实环境依赖（ODBC、dummy_ssl、C++ 辅助对象）。`case_package_discovery_cwd` 守住。
- 扫描脚本要点：用例名跨目录会重名（conformance/golden/diag），只扫带 `.out` 的
  `tests/conformance/*.zan`，输出按名字分文件；判"新失败"前先单跑复现（并行负载下
  `log_structured` 偶发 SIGBUS、`process_control_smoke` 偶发失败）。

## extern string 返回的裸 char* 与对齐（2026-12-04）

- **症状**：zanc2 编的 GUI 程序大面积 SIGBUS（rc=138）且 stderr 为空；崩溃报告
  （`~/Library/Logs/DiagnosticReports/*.ips`，lldb 附加失败时用它）栈顶是
  `zan_str_retain` ← `PosixLibraryLoader.GetSymbol`。
- **根因**：`[DllImport] extern string dlerror()` 返回 C 缓冲区指针，运行时按设计
  "容忍外来指针"（读 `p-8` 头字，标签不是 `ZANS` 就跳过），但读头用的是原子加载；
  外来指针不 8 对齐时这次加载跨 16 字节粒度，Apple ARM 直接 SIGBUS。Stage0 的 C 运行时
  非原子读，所以 Stage0 编同一程序不崩——"Stage0 过 zanc2 崩"先查运行时 ABI 假设。
- **修法**：`StrRetain/StrRelease` 对未 8 对齐指针直接返回（Zan 堆串与字面量恒 8 对齐），
  `CaptureExcStr` 未对齐则克隆。不在编译器侧复制返回值：原生驱动也用 `extern string`
  返回真正的 Zan 串，复制会泄漏。`case_extern_cstr_return` 守住（strchr 取偏移 1..15）。
- 顺带：同一 conformance 扫描里 90 个 SIGBUS 用例有 69 个因此转绿。

## GUI 用例跑法（易误判）

- `tests/gui/*` 官方用 **Stage0 zanc** + `--package-project <root> --subsystem console
  -g --check-leaks --arc-guard --strict-runtime --driver-dir build`。zanc2 只合成了
  `__ZanControlCatalog` 的签名、没有函数体，`ControlFactory.Create(kind)` 恒返回 null——
  用 zanc2 跑会报 "factory: null"，不是控件问题。
- 输入是保留式视觉树路由：立即模式 `RenderTree(app)` 不再让控件可被命中，注入事件的
  用例必须 `app.SetRootControl(ctrl)`（App 级 HitTest 为 null 即此因）。

## 可变参 libc extern 必须声明 Variadic（2026-12-04）

- **症状**：zanc2 扫描里 112 个网络/异步用例超时（rc=142），26 个 ZanDB 用例报
  "store is locked or its lock file cannot be opened"，锁文件权限是 `---------x` 之类的随机值。
- **根因**：`open/openat/fcntl/ioctl/shm_open/sem_open/prctl/syscall` 在 C 里是可变参。
  Apple arm64 的可变参走栈、固定参走寄存器；运行时把它们声明成固定 3 参 extern，
  `open` 读到栈上垃圾 mode（锁文件建成不可读，Unlock 后再 TryLock 失败），
  `fcntl(F_SETFL, O_NONBLOCK)` 读到垃圾 flags（socket 仍阻塞，回环收发卡死）。
  Linux/x86 上可变参与固定参 ABI 相同，所以只在 Mac 上炸。
- **修法**：`[DllImport("crt", EntryPoint = "open", Variadic = true)]`，签名只写固定参
  （open 2、openat 3、fcntl 2、ioctl 2、prctl/syscall 1），调用点照旧多传实参——
  检查器接受、codegen 把超出部分按可变参传。新增可变参 C 函数一律照此声明。
  修复后 112 个超时剩 4。`case_variadic_libc_extern` 守住。
- 修复前建坏的 `.lock` 会一直失败：清 `find . -name '*.lock' -not -perm -0600`。

## 顶层未处理异常打印乱码

- `EhPanicUnhandledVt` 认定类异常的 Message 在 `[+0]`，但多态类（Exception 都是）
  `[+0]` 是 vptr，Message 在 `[+8]`——打印出 vptr 字节。修法：`[+0] == vt` 时取 `[+8]`。
  乱码会掩盖所有 rc=1 用例的真实原因，分诊前先修它。`case_unhandled_exception_message`
  守住（`run_zanc2_case.cmake` 新增 `-DEXPECT_RC=<n>`：校验退出码并把 stderr 并入比对）。

## zanc2 没有迭代器（yield）

- 解析器认 `yield return/break`，但 Sema/MIR 没有任何处理：`IEnumerable<T>` 迭代器方法
  静默编成空序列（foreach 零次）。Stage0 有急切 List 改写与惰性状态机类合成
  （`parser_type_decl.c` `iter_desugar_method`）。仓内只有 3 个用例用到。

## 分诊第 3 轮：初始化器、改写参数所有权、类型形参重载、页首外来串（2026-12-04）

- **页首外来 char\***：`extern string` 返回的指针可能恰在页首、前一页不可读；`StrLen`/
  `StrRetain`/`StrRelease` 读 `[p-8]` 就 SIGSEGV。不能用"页对齐即外来"判定——16 对齐的小
  数组可以正好落在页首、头在前一页。照 Stage0 `zan_hdr_read_ok`：页内偏移 ≥16 走快路，
  否则问 `zan_rt_hdr_readable(p, 16)`（Core 经 `DllImport("zantimer")` 调，同 `zan_rt_dbl_str`），
  不可读则当外来串（strlen / 跳过 RC）。`case_zanc2_extern_string_page_start` 守住。
- **对象初始化器给 `Binding<T>` 字段赋值**：`new Card { title = "x" }` 走
  `LowerObjectAndCollectionInit` 的 Assign 分支，漏了普通赋值处的
  `ShouldSynthesizeBinding`/`LowerBindingValue`——存进去的是裸串，`Get()` 读空、后续崩。
  所有"按目标类型赋值"的入口（声明、赋值、实参、返回、初始化器）都要过同一合成。
- **集合初始化器**：Dict 平铺对 `{ k1, v1, k2, v2 }`（单参 Add 解析不到就与下一项配对）、
  成员集合初始化 `ages = { k, v }`（读出成员再递归 Add，不是赋值）、目标为类的 `[ ... ]`
  （先默认构造再逐项 Add）。漏掉时表现为 `get_this___prop` 递归/空指针。
- **被改写的借用参数**：参数默认借用；`t = p; p = q; q = t;` 会 `move` 出参数并在作用域末
  释放调用方对象（调用方看到字段变 2 之类的垃圾）。修法：函数体内被赋值/`ref` 的 ARC 参数
  入口 retain、挂进根作用域 ArcLocals（与结构体参数同机制，捕获成 cell 的除外）。
  扫描用 `MirCaptureAnalyzer.FindReassignedSyms`。
- **类型形参实参的重载排名**：`ScoreCallable` 给裸方法类型形参参数 +30（让 `List<T>` 胜过
  `T` 接真 List）。但实参本身是开放类型形参 `X` 时，`IsAssignable(List<X>, X)` 因宽松检查为真
  得 25，`Ins<T>(List<T>)` 反胜 `Ins<T>(T)`——ORM `this.db.Insert<T>(entity)` 把实体当 List
  读，崩在 `get_this[]`，`items` 读到实体的 `id`。修法：开放类型形参实参对具体参数类型记 50。
  症状线索：崩溃地址 = 小整数 − 16（把对象首字段当数组指针读计数）。
- 以上由 `case_init_ownership_overload_parity`（含 leakcheck/arc-guard）守住。

## 分诊第 4 轮：extern 串借用、typeof/Dict 别名、反射字段类型短名、闭合泛型强转（2026-12-04）

- **`[DllImport]` extern string 返回是借用（+0）**：Stage0 不释放丢弃的返回值、存入变量时
  retain。zanc2 当成 owned 释放，`posix_getcwd(byte[] buf)` 返回的正是调用方的 byte[]，
  于是 "over-release / double-free on array"（7 个 cwd/路径用例）。修法：`EmitCallOrInvoke`
  对 DllImport 的 string 结果紧跟一条 retain（外来 char\* 上是受守卫的空操作）。**例外**——
  返回新建 owned 串的三类不能 retain，否则泄漏：`[Intrinsic]` 类（`NativeMemory.GetString`）、
  `DllImport("zanrt_core")`（`ZanCoreRt.Str*`）、无 DllImport 的裸 `extern`（编译器内建，
  如 `ZanCoreRt.BytesToStr`，`byte[].ToStr` 走它）。运行时其余 string 导出（getenv、
  sqlite3_column_text、TLS/共享缓冲）都是借用，与契约一致。
- **`Dict<K,V>` 别名只在 Binder 主查找里有**：`typeof(...)` 的操作数 TypeChecker 解析了却不
  记录，降级时 `MirGenericBuilder.ResolveTypeAstNode` 重新解析且不认 `Dict` → `object`；
  显式泛型实参 `Serialize<Dict<string,int>>` 同样落成 `Serialize(object)`，Json 字典
  序列化成 `{}`。修法：TypeChecker 记录 typeof 操作数类型；`FindTypeSymByName` 末尾补
  Dict → Dictionary 兜底。新的"按名字解析类型"入口都要带这条别名。
- **反射字段类型名用短名**：`GetFieldType(i)` 返回全限定名
  `System.Collections.Generic.List<Row>`，Json 按 `List<` 前缀判列表，List 字段反序列化成
  null。改走与 `TypeInfo.Name` 相同的 `FormatShortTypeName`；该函数原先多类型实参时只留最后
  一个（`Dictionary<string, Conf.Row>` → `Dictionary<Row>`），已改为按顶层逗号逐个缩短。
- **闭合泛型类强转必须检查**：`(List<object>)listOfRow` 目标 spec 不存在时 `EmitIsInst`
  退回"非空即真"。没有 spec 的闭合泛型**类**不可能有活对象，直接判 false；泛型接口仍走
  宽松兜底。
- `case_extern_borrow_typeof_cast_parity`（leakcheck/arc-guard，Stage0 同输出）守住。
- 陷阱：别名到 byte[] 的 string 其 `.Length` 是数组容量（两个编译器一致），测试别比它。

## 分诊第 5 轮：C++ ABI 链接、Homebrew 库目录、原生异常互操作（2026-12-04）

- **C++ ABI 入口在 C++ 运行时里，不在 libc**：`[DllImport("crt", EntryPoint = "__cxa_throw")]`
  / `_ZSt19uncaught_exceptionsv` 走 `IsBuiltinOrRuntimeLib` 分支时什么都不链接，zanc2 链接失败。
  `NativeDriverLinker.CxxRuntimeLibFor`：入口是 `_Z`/`__cxa_`/`__gxx_` 时按需加 `c++`
  （Apple）/ `stdc++`；Windows/wasm 不加。
- **`-l` 兜底的第三方库在 macOS 上搜 Homebrew**：`-lodbc` 之类在 `$HOME/.homebrew/lib`、
  `/opt/homebrew/lib`、`/usr/local/lib`（存在才加、只限宿主 macOS 且无 sysroot）。
- **原生 C++ 异常必须在边界处转成 Zan 异常**：zanc2 的 EH 是错误返回通道
  （`PendingExc`），Zan 帧没有展开表。外来异常一旦从 extern 调用里抛出，要么跳过 finally，
  要么穿过无 try 的 Zan 帧时 `__cxa_throw` 找不到处理器 → terminate（崩在
  `demangling_terminate_handler`）。只在 try 区里改 invoke **不够**：`Raise()` 包一层就崩。
  正确做法（`MirNativeEh` + `MirCodegen.EmitNativeInvoke`）：**每个**原生 callee 调用都发
  `invoke`，landing pad = catch-all（null clause）→ `__cxa_begin_catch`/`__cxa_end_catch`
  （结束令牌，`uncaught_exceptions()` 归 0）→ `zan_eh_raise_foreign`（把不朽哨兵对象设为
  PendingExc）→ 当前活动 unwind 块或 eh.prop；含原生调用的函数在 `ComputeFuncCanThrow` 里
  记为可抛，调用者照常做 post-call 检查。语义与 Stage0 原生 landing pad 一致：finally 只跑
  一次、`catch (Exception)` 不匹配（哨兵 site id 0，`is_class` 为假）、裸 `catch {}` 匹配、
  未处理时 `EhPanicUnhandledVt` 认出哨兵打印 "Unhandled exception" 并 exit 1。
- **"原生 callee" 的判据**：真 `[DllImport]`；排除 `[Intrinsic]` 类、`zanrt_*`、以及 C 运行时
  库（crt/c/m/dl/pthread/rt/…）中非 C++ ABI 入口——否则 hello world 也要链 libc++、每个
  `write` 都多一个 landing pad。链接器用同一谓词 `ModuleUsesInterop(mir)` 决定是否加 C++
  运行时（链接计划在 codegen 之前、缓存命中时也跑，只能看 MIR）。
- `case_zanc2_eh_native_foreign_frames`（非 Windows；Stage0 同名 conformance 同输出）守住。
- 陷阱：新增编译器源文件后要 `cmake build` 重新配置（源清单来自
  `scripts/compiler_sources.txt`，构建期不重读）；改 `src/runtime/Core` 后要另建
  `zanc2_zanrt_core.o`，只建 `zanc2` 目标不会重建它（症状：`_zan_eh_raise_foreign` 未定义）。

## 分诊第 6 轮：调用异常出口清理、委托钉住、结构化委托推断、Binding 所有权、隐式构造实参（2026-12-04）

- **调用抛出时释放本作用域拥有的东西**：zanc2 原来只在 `throw` 语句（`LowerThrowStmt`）与
  catch 体退出时做清理；异常从被调函数冒出来时，codegen 的 post-call 检查直接跳 try unwind
  块/eh.prop，作用域 ARC 局部与语句临时全部泄漏（`try { F(new Foo()); }` 的 Foo、
  无 try 函数的局部）。现做法：`MirLowerer.Emit` 给每个 Call/CallVirtual/CallIndirect 记
  `MirInst.EhCleanup`（→ `MirFunc.EhCleanups`）：语句 owned 临时 + 最内层 try 帧之内各作用域
  的 ArcLocals/WeakLocals（无帧则全部作用域），排除调用自身 dst；codegen
  `GetCallUnwindLlvmBb` 为该调用建 `eh.cleanup` 块逐个 release 再跳原 unwind 目标（原生
  invoke landing pad 同走此路）。约束：
  - 局部在初始化完成后才 `RegisterArcLocal`，所以初始化器里的调用不会释放陈旧槽位。
  - 运行清理本身时（Dispose/defer/monitor exit）`ehCleanupSuppress` 关掉列表，防二次释放。
  - async 体不记（AsyncLowerPass 重排局部），async 变体仍是待办。
  - **ArcOpt 屏障**：规则 2/2b 把 `copy y=x; retain y; …; release x` 折成 move 后只剩一个引用；
    中间若有调用的清理表同时含 x 与 y，就会双释放——`CleanupHoldsBoth` 让折叠在此停下。
- **借用槽位里的委托调用期间要钉住**：`g = (x) => { g = …; … }` 运行中替换自身，闭包被
  释放后继续读 env → 崩。只有未捕获的普通局部/参数在调用期间不会变；cell 捕获、字段、
  静态、元素读出的委托一律 retain + 语句临时（`IsCallStableDelegateSlot`）。
- **结构化委托类型推断**：`Select<T,R>(List<T>, Selector<T,R>)` 传 `Conv<int,int>`，两套
  推断（Sema `SymbolTable.UnifyTypeParam` 与 MIR `MirGenericBuilder.UnifyTypeParam`）都只认
  同一委托符号，R 落成 object → 元素按指针存取崩溃。现按签名（`ExtractDelegateFuncSig`，
  泛型委托定义签名缺失时回落到符号类型）统一。**两处推断要同步改**。
- **委托实参重载排名**：lambda 对多个可赋值委托重载都记 25，按声明顺序选中
  `NumKeySelector`（double）而非 `KeySelector`（int），降序结果反了。`ScoreDelegateSignature`：
  签名完全一致 5、返回类型一致 8、仅可转换 25。
- **`Binding<T>.target` 是非持有借用槽**（Stage0 `field_is_binding_target`）：存入不 retain、
  覆盖不 release、析构/GC 追踪跳过（`IsBindingTargetField`/`IsBindingTargetFieldSym`）；
  双向绑定到自身字段（`self = value`）因此无环。合成 setter 的 value 参数要标 needsArc，否则
  ArcOpt 规则 1 把它的 retain 当"非 ARC 局部"删掉，string 字段被过度释放。
- **隐式构造实参**：整型/bool/char/enum 实参传给类类型形参且有匹配的单参构造 →
  `new T(arg)`（`FinalizeCallArgs` → `TryLowerImplicitCtorArg`，泛型类同）。Sema 早已接受，
  降级缺失时把裸值当指针传。
- `case_call_unwind_delegate_parity`（leakcheck/arc-guard，Stage0 同输出）守住。

## 第 7 轮：工厂调用初始化器、逐标签 switch 守卫、enum 数值语义、索引器重载

- **初始化器作用在工厂调用结果上**：`Box.Make() { Size = 3 }` 被当成 `new_obj` 再以新对象为
  `this` 调 `Make`。`LowerNewObj` 先看 `n.A` 的节点符号：是 Method 就照常 `LowerExpr` 调用，
  初始化器作用在返回值上。`new List<int> { … }` 解析到的是构造器，仍走 new_obj 路径——
  **判据只能是 SymbolKind.Method**，不能按"有调用节点"判。
- **`when` 守卫只属于它自己那个 case 标签**：`case null: case "x" when g: case "a":` 共用一个
  section，守卫原先套到全部标签上（null 也要过 g）。Parser 在 `AstNode.C` 记守卫所属标签下标
  （默认 -1 = 旧 AST 全部标签），`EmitSwitchBranchChain` 只在 `sc.C < 0 || sc.C == l` 时求值。
- **enum 在字符串上下文按数值格式化**（Stage0 契约）：WriteLine、`+`、插值、
  `Convert.ToString` 输出底层整数，只有 `.ToString()` 给名字。`EnsureStringLocal` 先 Cast 到
  `EnumUnderlyingType`（ElemTypeId，缺省 I32）。
- **enum 实参传整型形参**：`ScoreArgConversion` 底层类型精确 11、可拓宽 14、char 38；降级在
  `FinalizeCallArgs` 补 Cast 到形参类型。
- **索引器重载**：`this[int]`/`this[string]` 同名 `this[]`，Sema 用 `LookupMember` 取第一个。
  `ResolveIndexerOverload` 按索引实参类型给 `LookupMembers` 打分（精确 0、可赋值 1，泛型宿主先
  替换类型形参），首个声明作兜底。降级用节点记录的符号，不再按名查。
- 不改：`string_scan_fastpaths` 中 zanc2 抛 OverflowException/FormatException（prelude 正确语义），
  Stage0 抛裸 Exception——这是 Stage0 的偏差，不照抄。
- `case_selfhost_parity_r7`（leakcheck/arc-guard，Stage0 同输出）守住。

## 第 8 轮：object 方法族分派、泛型上下文、out 参数确定赋值、解构赋值、List 边界

- **`object.Equals/GetHashCode` 要走覆写**：vtable 头只有 `tostring_fn`(+32)，`object x;
  x.Equals(y)` 落到引用相等。现布局 `[+48] equals_fn` `[+56] hash_fn`，虚方法表移到 **+64**
  （`VMethodTableOffset`；运行时只读 +0..+40，CoreEh 读 +40 类型名）。`FindClassObjectOverride`
  沿基类链取最派生覆写，形状由 `MirGenericSpec.IsObjectOverrideShape` 判（Equals：1 个引用形参
  返回 bool；GetHashCode：无参返回 int）；泛型 spec 在 `EnsureGenericSpecVirtualImpls` 记
  `EqualsFuncId/HashFuncId`，MirPrunePass 保活。调用经内部助手 `zan_rt_object_equals/hash`：
  字符串按内容、槽非空调覆写、否则引用相等/指针混排；调用后要 `EmitPostCallEhCheck`。
  结构体箱槽位留空。
- **鸭子 foreach 的元素类型要过两次代换**：`foreach (var x in this)` 在 `Bag<T>` 里，
  `GetEnumerator()` 返回 `En<Bag.T>`，`Current` 声明为 `En.T`——不代换就落成未绑定类型形参，
  `x == item` 比错。`SubstOwnerTypeArgs`：先用可迭代对象的类型实参代换枚举器类型，再用
  枚举器的类型实参代换 Current。
- **生成在 new 点的字段初始化器要切到宿主泛型上下文**：`EmitInstanceFieldInitializersOnTarget`
  在调用者函数里 LowerExpr，`List<T> l = new List<T>()` 分配出模板 `List<Bag.T>`——该站点
  无析构表项，对象释放时内部数组泄漏。降级期间临时换 `curTpSyms/curTpArgs/curOwner*`。
- **out 参数确定赋值（S0130，Stage0 E2099）**：out 形参入口 `TrackLocal(pid,false)`，每个
  `return` 后、可达的体末尾检查；lambda 清空 `curOutParams`，局部函数用自己的。赋值标记要
  覆盖 Param（`IsFlowTrackedKind`）、解构目标（`MarkTupleTargetsAssigned`）。为不误报补了
  流合并：switch 有 default 时取各正常结束 section 的交；try 取 try 末与各正常结束 catch 的交，
  再并上 finally。
- **解构赋值到已有目标**：`(a, b) = rhs` 解析成 TupleExpr（`var (a,b)` 才是 NodeList），
  降级只认 NodeList，写入全部丢失（Stage0 直接报 E3007 不支持）。现两者都走
  `LowerTupleDeconAssign`，先建 rhs 元组再逐个 StoreToLValue，swap 正确。
  **已知缺口**：元组是无类型堆对象（`new_obj object` RawByteOffset），释放时不 release ARC
  元素——`var t = (s1, s2)` 就泄漏两个串，需要按元组形状建析构表——已修，见「元组 ARC 所有权」。
- **`Dict.TryGetValue` 未命中要把 out 置 default**（prelude 原来不写）。
- **`Console.WriteLine(string?)`**：可空引用与引用同表示，codegen 按元素类型走；原来落进
  整数分支打印指针值。
- **`o is int` 读箱子的分配站点标签**：原实现对任意非空对象返回 true。`zan_rt_is_box_prim`：
  非空、非字符串、头部 `(tw & 0xFFFFFF) == GetBoxPrimitiveSiteId(kind)`。
- **prelude `List` 按 Count 检查边界**：索引器只靠数组按容量检查（越过 Count 读到陈旧值），
  `RemoveAt/RemoveRange` 越界静默返回、`Insert` 越界写坏。现统一抛 IndexOutOfRangeException
  （Stage0 契约；C# 为 ArgumentOutOfRange）。
- `case_selfhost_parity_r8`（leakcheck/arc-guard）与 `diag_zanc2_unassigned_out_param` 守住。

## 元组 ARC 所有权

- **元组拥有 ARC 槽位**：元组仍是无类型堆对象（`new_obj object` + RawByteOffset，槽按 8B 对齐），
  构造时 retain 引用槽，`.ItemN`/解构读出再 retain。原来分配站点固定 BoxPrimOther、无析构表项，
  释放元组不 release 元素（`var t = (s1, s2)` 漏两个串）。现含 ARC 槽的元组按**形状**
  （总字节 + 各 ARC 槽偏移:类型）复用闭包 env 的布局：`MirModule.GetOrAddTupleShapeSite`
  建一条 `MirClosureInfo`（`WrapperFuncId = -1`，Capture* = ARC 槽），站点 id 落在
  0x002xxxxx 闭包段，记在 new_obj 的 `FieldIdx`（不用 `SymId`：PrunePass 会把 SymId 当类型
  标记实例化）。`zan_dtor_cls*` 释放这些槽，字段图表同时给环检测器描述它们。纯值元组仍是
  BoxPrimOther、无表项，零开销。只登记 `NeedsArcType` 的槽——与构造时 retain 的集合严格一致。
- **元组形状随初始化式传递**：Sema 按 AST 形状追元组元素类型。`var inn = nest.Item1`
  （初始化式不是元组字面量）原来丢形状，`inn.Item2`（int）被当 object 读并 retain → SIGBUS。
  `TryGetTupleAstNode` 对 VarDecl 递归初始化式；解构 `var (inner, n) = F()` 的目标按
  `TryGetTupleItemAstNode` 取签名里的子元组类型（`TupleShapeElemTypes`），嵌套目标
  `((s, k), z) = F()` 把子形状记到 NodeList 节点上，降级不再传 null。
- **已知缺口**：元组类型经泛型实参被擦成 object——`foreach (var it in List<(string,int)>)`
  的 `it.Item2` 是 object（S0116）。需要真正的元组类型（TypeKind.Tuple），另行处理。
- `case_tuple_arc_ownership`（leakcheck/arc-guard，仅 zanc2：Stage0 不支持解构赋值）守住。

## 异步异常路径所有权、finally 实例化、异步流与 Result `?`（2026-12-04）

- **async 体也记调用异常出口清理**：AsyncLowerPass 把原局部 1:1（+1）映射进
  `<fn>_async_resume_N`，所以 `MirInst.EhCleanup` 照抄、`MirFunc.EhCleanups` 逐项 +1（弱局部
  `-(l+1)` → `-(l+2)`）即可；清单里的局部算作调用点的"使用"，跨 await 才会被溢出/重载。
  `await` 自身也记清单（`Emit` 对 `MirOp.Await` 同样计算）：resume 的 fast/slow fault 块在
  `EhSetCurrent` 之后逐个 release 再 `throw`，并把这些局部强制标为该 await 点 liveAcross；
  同步函数里的 `AsyncWait` 失败路径改走 `GetCallUnwindLlvmBb`。async 根作用域登记了参数
  （帧拥有），所以无 try 的 async 函数抛出时参数也随之释放。
- **resume 路径的 `childTaskLocal` 必须是 ARC 局部**：它持有 AsyncSuspend 存进 awaiting 槽的
  引用，原先 `AddTemp(..., false)` 让 ArcOpt 规则 1 把恢复路径的 release 当非 ARC 删掉——
  **每个真正挂起过的 await 都泄漏子帧及其结果**（`await` 返回对象永不释放）。修完后又暴露
  `resNeedsArc` 漏判泛型 ADT 结果（`Select2Result<…>`：帧释放时按 result-owned 释放，awaiter
  却没 retain → 双释放）：以目标局部的 NeedsArc 兜底。教训：一处泄漏常在掩盖另一处过度释放。
- **pending return 是 keep**：`return v` 先内联各 finally；finally 里的 continue/break/goto/throw/
  另一个 return 会丢弃 v，必须释放它。`EmitUnwindExitToDepth(depth, retLocal, …)` 把 retLocal 作为
  `PendingExceptionKeep{IsReturnValue}` 压栈（UnwindDepth/ScopeDepth 取内联点），沿用逃逸判定；
  且 `LowerReturnStmt` 改为**先跑 finally、再释放 keep**——内层 finally 的 goto 可能推翻内层
  return，提前按 escapesAll 释放外层 keep 会让外层返回值悬空。调用的异常出口清单也带上
  这类 keep（异常离开 finally 区时 pending 异常/返回值都作废）。
- **finally 体按出口路径各降级一份，标签要按实例重绑**：`LowerFinallyBody` 收集体内标签名，
  暂存并移除其块/深度绑定，以当前 `scopes.Count` 重新 prescan，降级后恢复。否则 goto 跳到
  上一份实例的块、清理深度按词法深度算得过浅（把 try 体局部提前释放 → 双释放）。同理 catch
  变量：`symToLocal` 按符号缓存，第二份实例直接复用第一份的局部（从未赋值 → `throw;` 抛 null，
  "Unhandled exception: <null>"），进 catch 子句前先 `symToLocal.Remove(ccSymId)`。
- **async 的 finally 可能换线程恢复**：pending-exception keep 已持有一份引用，进入 finally 前
  `EhSetCurrent(-1)` 清空本线程 CurrentExc（结束时 hand-back 会重新装回），否则挂起线程的
  TLS 槽永久持有该异常。
- **Task.Cancel 要走任务树**：只沿 awaiting 链置位不够，`TaskTree.RegisterChild`/TaskGroup 的
  子任务收不到取消；与 Stage0 一样再调 `zan_task_frame_cancel(frame)`（CancelTreeLocked 覆盖
  await 边与 1-to-N 子链）。
- **接收者先于实参求值**：`r.M(r = other)` 的局部接收者若被实参赋值（`FindReassignedSyms`），
  先钉成 owned 临时量。
- **异步迭代器 / await foreach**：IteratorDesugarer 对 `async IAsyncEnumerable<T>` 合成同一套状态机，
  方法为 `async Task<bool> MoveNextAsync()`，外加 `GetAsyncEnumerator`/`Dispose`；结束或 Dispose
  进入状态 -1（之后恒 false）。`await foreach` 在同一 pass 原地改写为
  `var e = x.GetAsyncEnumerator(); try { while (await e.MoveNextAsync()) { T v = e.Current(); … } }
  finally { e.Dispose(); }`。AST 里整数字面量无符号，负常量要写成 `Unary(-, 1)`。
- **Result/Option 的后缀 `?`**（`LowerTryPostfix`）：标签判 Err/None → 以本函数返回类型的同名
  变体提前返回（跑 finally、释放作用域与语句临时但不清空临时表），否则取 Ok/Some 载荷。
  **已知缺口**：ADT 对象释放时不释放 ARC 载荷（`Result<int,string>.Err("x")` 泄漏串），需按
  变体建析构，另行处理。
- `case_async_eh_cleanup_parity`（leakcheck/arc-guard，仅 zanc2：Stage0 不解析
  `(s = new Sink(..)).Name`）守住。

## `~Copyable`（move-only struct）所有权

- **标记与判定**：Binder 把 `struct S : ~Copyable` 记成 `SymExtraFlags.NonCopyable`。
  `MirLowerHelper.FindStructDtor` 取 `~S()`/`deinit`；有析构的 `~Copyable` 结构即使没有引用字段
  也算 "需要 ARC"（`StructTypeHasRefFields` 与 codegen 同名谓词同步），于是作用域登记、语句临时、
  调用异常出口清单、类字段/数组元素析构全部复用 ARC 管线——release 即 drop。
- **drop flag 而非引用计数**：用户变量与按值参数各配一个 bool 局部（`MirLocal.DropFlag`，
  `EnsureDropFlag` 在入口块头插 `false`）；codegen 的 `EmitArcRelease` 只在标志为真时先清标志
  再 drop，所以条件 move（`if (c) Consume(h);`）、异常出口后再到作用域出口都恰好一次。
  `CountUses` 把标志算作被其 owner 使用，否则 DCE 删掉标志的常量存储。
- **retain 即 move**：`Emit` 拦截 `~Copyable` 类型的 `Retain`：`Copy dst <- src; Retain dst`
  （或单独 `Retain v`）改为从源转移——语句临时 `TryTakeOwnedTemp`、有标志的局部清标志；
  源是借用（字段读取、`in` 形参）时把目标降为非 owner（`NeedsArc=false`）。往有标志的局部
  `Copy/Move` 自动补 `flag=true`。这样 var 初始化、赋值、return、三元、字段存储一处搞定。
- **调用边界**：`FinalizeCallArgs` 对按值形参（非 ref/out/in）消费实参；callee 的按值参数是
  owner（入口置标志、根作用域登记，不再 retain）；`in` 形参在 MIR 里是值类型局部，必须显式
  标为非 owner，否则 callee 出口把调用方的值 drop 掉。构造函数里对 `this` 的 `~Copyable` 字段
  赋值是初始化，不 drop 旧（零）值。`PinBorrowedFieldArg` 不钉 `~Copyable`（钉住的副本会被 drop）。
- **drop 顺序**：`EmitStructPtrRelease` 先调用户析构（传结构指针），再逆序 drop 字段；
  `EmitStructPtrRetain` 对 `~Copyable` 为空操作。MirPrunePass 在类型被引用时保活其析构。
- **异常出口上的析构要藏起 pending 异常**：drop 也在调用异常出口清单/throw 路径上跑，此时
  PendingExc 已置位；析构体里每个调用的 post-call 检查都会看到它并半路退出（lpad_prefix_chain_lifo
  d11：第 9 个 `~Track` 里 `List.Add` 扩容→返回检查→`Add` 没写入）。用户析构一律经
  `zan_sdrop_<sym>` 包装调用：取出并清 pending、retain 钉住、调析构、再 `zan_eh_pending_set`
  装回并 release（析构里逃逸的新异常让位于原异常）。
- **临时量寿命**：按 C++/Rust 语义活到整条语句结束（Stage0 在借用调用后立刻 drop，顺序差异
  不进测试）。
- **顺带修复（progressive_ownership 的段错误）**：结构字段是泛型结构值（`Span<int> Data`）时，
  实例化类型的 SizeBytes 取自泛型定义（定义布局前为 0），后续字段偏移全叠在 0 上——写
  `Offset` 覆盖 `Data.arr` 指针，析构时崩。`Binder.EnsureGenericStructInstLayout` 按代换后的
  字段类型给实例化单独布局。
- **已知缺口**：async 函数里的 drop flag 未跨 await 保存（AsyncLowerPass 不重映射 `DropFlag`）；
  Stage0 的所有权诊断（E2151 类不能含 `~Copyable` 字段、E2152 use-after-move、E2153 逃逸闭包捕获、
  E2154 装箱）尚未移植；从字段/数组元素 move 出（部分 move）未建模；泛型 `~Copyable` 结构未处理。
- `case_noncopyable_ownership`（leakcheck/arc-guard，Stage0 输出一致）守住。

## GUI 组：包清单 `[embed]`、初始化器成员查找、反射 GetFieldString

- **症状先查资源，别先怀疑 CSS 算法**：Tag 高度 0、输入框 -1、皮肤包 "not found"、图表主题
  不切换——全是 `skins/base.css`/皮肤包/`chartthemes` 没进可执行文件。手动
  `--embed <pkg>/skins=skins` 一试即知。zanc2 只认命令行 `--embed`，从未实现 Stage0
  `main_codegen.c` 的"包清单 [embed] 声明式资源扫描"。
- **`Driver/PackageEmbeds`**：对每个已加载源文件向上找最近的 `zan.pkg`，解析 `[embed]`
  （`mount = "rel" [if Sym_] [filter=k] [gate=k] [baseline=a,b]`）。`if Sym_` 的活性按
  Stage0 符号口径 `<所属类短名>_<方法>` 前缀匹配**未被裁剪**的 MIR 函数（`Skin_` = Skin 类在用；
  `NativeDriverLinker.MirUsesSymbolPrefix` 的 `Contains` 太松，别复用）。filter/baseline 只
  限制目录顶层子目录（顶层文件总保留），`gate` 键为 "1" 时才并入 `zan.proj` 的 filter 列表。
  显式 `--embed` 同 mount 优先。结果走 `CodegenOptions.EmbedSpecs/EmbedFilters`；有资源时
  对象缓存与分片照旧关闭（缓存键不含资源内容）。**新源文件要进 `scripts/compiler_sources.txt`
  并重跑 cmake 配置**（列表在配置期读入，不会自动重配）。
- **初始化器 `Name = v` 先找值成员**：Sema（`CheckObjectInitializer`）先 `LookupValueMember`
  再 `LookupMember`，MIR 降级却直接 `LookupMember`——派生类同名方法（`Column Gap(int)` 遮住
  `Flex.Gap` 属性）被选中，方法符号 slot = -1 → 写到偏移 0 覆盖 vtable → 段错误
  （gui_declarative_html_modern_test）。没有 vtable 的探针里偏移 0 恰好是字段，结果"看起来对"，
  回归用例要给基类加虚方法。
- **`GetFieldString` 只读字符串字段**：与 `GetFieldObject` 共用无类型指针 getter，`List<string>`
  字段被当串返回（乱码，且按串 release 漏掉对象）。新增 `zan_refl_get_field_str` 先查字段记录
  [4] kind == FkString，否则返回 ""（Stage0 `__zan_refl_get_str`）。
- `case_gui_parity_embed_init_reflect`（leakcheck/arc-guard）守住三处。注意 `Pinyin` 静态表
  在 `--check-leaks` 下报 405 对象泄漏（旧编译器 + 手动 --embed 同样），属另一问题，用例只让
  Pinyin 类存活、不建表。

## ORM / 运行时组：匿名键、Apple 分配器、静态抽象与关联类型、单次求值自增、循环内 alloca（2026-12-04）

- **匿名对象 `new { a, b }` 是字符串**（Stage0 契约，`parser_expr_primary.c`）：解析期脱糖为
  `Convert.ToString(a) + "\t" + Convert.ToString(b)`，`Name = v` 取右值，`new {}` 为 `""`。
  ORM 的 `GroupBy` / `OnConflict(Func<T,string>)` 依赖这个复合键；zanc2 旧实现生成 A=-1 的
  NewObj，键全部相同（orm_group_aggregate / orm_upsert / orm_execution_snapshot）。
- **Apple ld64 没有 `--wrap=malloc`**：核心运行时 `CoreCrt` 在 `#if APPLE` 下按名调用
  `zan_mem_malloc/calloc/realloc/free`；`--fast-alloc` 的 exe 链入 zanrt_mem.o（强定义），其余由
  `rt_timer_misc.zan` 的 `[Weak]` 转发到 libc。`RuntimeLocator` 只对 exe 链 zanrt_mem
  （gc_fast_alloc_linked）。
- **POSIX `WriteStdoutBytes` 先 `fflush(NULL)`**：Console 直接 write(2)，用户 `[DllImport] printf`
  进 stdio 缓冲，不冲刷则顺序颠倒（dllimport_variadic）。
- **`using` 的 Dispose 按静态类型找不到时沿基类/基接口找**（`FindDisposeSym`；`GetInterface`
  返回**类型 id**，要 `Types.GetType(t).SymId`）；接口/虚方法走 vtable 分派并加空值守卫
  （`using (IConn c = null) {}` 合法）（system_contract_v3）。
- **静态抽象成员经 `T.` 访问**：Sema 绑到接口成员，MIR 在特化时按实参类型重定向到同名静态实现
  （属性可匹配字段）；数值原语的 `Zero/One` 直接折叠常量。
- **关联类型**（接口 `type Item;`，实现 `type Item = int;`）：Binder 把实现的绑定登记到
  `TypeInterner.SetAssocBinding`，`T.Item` 建投影类型，`SubstituteType` 替换基后解析；接口调用结果
  类型为接口关联形参时按接收者映射（`ResolveIfaceAssocResult`）。
- **值类型接收者去虚化**：从类型形参特化成 struct 的接口/虚调用必须直接调 struct 方法——struct
  没有 vtable，`call_virtual` 读的是字段（static_abstract_inumber_assoc_types 打印指针）。
- **`a[i()]++` / `++d[i()]` 单次求值**：Unary ±± 对非标识符目标复用
  `TryLowerSingleEvalCompoundAssign`，新值经 `EmitSingleEvalNewValue`（decimal/可空走运算符符号），
  后缀返回 `singleEvalOld`（selfhost_nullable_decimal_lifted）。
- **codegen 临时槽必须进入口块**：`IntrinsicCodegen.Vectors` 的 `.Low/.High` 溢出槽、decimal
  运行时调用槽、Reflect/Delegates 辅助槽原来 `BuildAlloca` 在当前插入点——在循环里就是每轮
  动态 alloca，栈线性增长。JsonScan.SkipWhitespace 栈溢出（json_scoped_scratch），WebSocket
  4 MiB 帧掩码在协程小栈上 SIGBUS（ws_reader_close，rc=138）。一律用 `BuildEntryAlloca`
  （codegen 内无 `PositionBefore`，其 `PositionAtEnd(curBb)` 复位安全）；函数序言里的局部与
  运行时辅助函数体内的 alloca 不受影响。
- **math_pi_cpu_builtin 是 Stage0 错**：Stage0 本机三元组为空串，`__zan_cpu_feature` 恒 0
  （dd30daefb 刻意复刻）；zanc2 走真实探测报 neon=true，正确，不改。
- **陈旧核心陷阱**：build/zanc2 优先找 `build/zanc2_rt/zanc2_zanrt_core.o`（stage2 目标产物，可能
  旧），ctest 传的是 `build/zanc2_zanrt_core.o`。探针务必 `export ZAN_RUNTIME_OBJ=$PWD/build/zanc2_zanrt_core.o`。
- `case_selfhost_parity_orm_group`（leakcheck/arc-guard）守住以上各条（含百万次循环的向量/decimal 临时槽）。

## 第 9 轮：checked 常量、Binding 闭包格、矩形数组元素、数组不变性、回跳 goto、条件模式绑定、分支临时的异常出口、finally 的再抛与词法上下文（2026-12-05）

- **checked 常量不能折叠**：`ConstFoldAndDcePass` 对带 `Checked` 的一元负号与 `+ - *` 常量直接折出回绕值，
  吞掉了 OverflowException。checked 整型运算一律留给运行时检查（selfhost_wave12_iface_null_checked_neg）。
- **被捕获变量的初始化也走 Binding 合成**：`LowerCellVarDecl` 原来直接 `LowerExpr`，`Binding<T>` 闭包格
  拿到裸值。改为与普通 var 一致的 `ShouldSynthesizeBinding ? LowerBindingValue : LowerExpr`（binding_lambda_capture）。
- **矩形数组 `T[,]` 元素释放**：载荷先存 `rank*8` 字节维度再存元素，`zan_arr_release(arr, elemFn)` 从载荷头
  迭代，所以 rank>1 一直传 null elemFn——元素从不释放。现在 codegen 为每个带 ARC 元素的多维数组类型生成
  `zan_arr_rel_md<tid>`：rc==1 时从 `arr + rank*8` 起逐个置空并释放，再 `zan_arr_release(arr, null)`
  （selfhost_array_class_owner / selfhost_array_delegate_owner）。
- **数组不变**：`IsAssignable` 原来允许引用元素协变（`object[] o = new P[1]`），但运行时没有协变写检查，
  `o[0] = "s"` 就能把 string 塞进 P[]。现在只有同秩同元素类型才隐式转换（Stage0 同口径 E2024/S0110）。
  显式 `S[] → T[]`（元素或秩不同）非 null 必抛 InvalidCastException；`object → T[]` 走 `EmitCheckedRefCast`
  （原来完全不查）。**已知缺口**：数组头没有元素类型标识，`object → T[]` 只查秩不查元素。
  **Stage0 错**：Stage0 对真 `Payload[]` 做 `(Payload[])erased` 也抛，zanc2 正确（selfhost_erased_array_owner）。
- **回跳 goto 释放标签后声明的局部**：标签记下所在作用域 `ArcLocals.Count`（`curLabelArcMarks`，按标签块），
  同作用域回跳时释放其后登记的 owned 局部并置空——声明会再执行一次，旧值已死；置空保证之后的出口清理
  不二次释放（selfhost_backward_goto_owner）。
- **if/while/for 条件里的 `is T x` 绑定只活在该语句**：条件含模式绑定时开一层条件作用域
  （`CleanupScope.NullAfterRelease`，释放后置空——同一语句再走一遍可能短路跳过绑定）。while/for 的
  回边与假出口（新加的 falseBB）各释放一次，break/continue 的目标深度取条件作用域之外。局部入口统一
  零初始化，所以未执行的绑定释放是空操作（arc_is_owned_operand）。
- **分支内调用抛出时仍要释放外层语句临时**：`SaveStmtTemps` 把外层临时藏起来给分支用，但它们在分支里
  仍然活着；`&&`/`?.`/三元/switch 臂内的调用抛出时 `ComputeCallEhCleanup` 看不到它们——
  `Make() is N n && Fail()` 漏掉 `Make()` 的结果。现在保存列表入栈（按 MirFunc 归属过滤），
  `PopSavedStmtTemps` 按身份截断（终止路径可能不还原内层列表；NullChain 的终止分支也改为弹栈）。
- **finally 之后的再抛释放到外层帧深度**：原来只调 `EmitCatchExitCleanup`（只覆盖外层 catch 作用域），
  try 之前声明的普通局部（`N prior = S.Cur; try {…} finally {…}`）在异常穿过 finally 时泄漏。
  `EmitRethrowCleanup` 与 `throw` 语句同口径：`EmitCleanupToDepth(外层 unwind 帧深度或 0)`，catch 作用域是
  这段的后缀，所以是超集不会双放（arc_static_member_shadow）。
- **finally 体按 try 语句的词法上下文降级**：finally 会在每条出口路径各降级一份。`UnwindFrame` 记下 try 处的
  `CatchExLocal` 与 `JumpDepth`：裸 `throw;` 指 try 外层的 catch（而不是 return 所在的内层 catch，也不是
  try 自己的未匹配异常），finally 里的 break/continue 指向包住 try 的循环（而不是 return 所在的内层循环）
  （finally_lexical_context）。
- `case_selfhost_parity_r9`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 10 轮：属性多态派发、内联抛出的临时清理、接收者及时退役、S12 弱 this、委托调用的 Binding 实参（2026-12-05）

- **属性没有 vtable 槽**：`Symbol.SlotIndex` 对属性是幕后字段下标，原来 virtual/abstract/接口属性一律
  直调本类 getter 或读幕后字段（`base view = new D(); view.V` 读到基类值，接口属性读出垃圾）。现在
  Binder `ResolveVtableAndPolymorphism` 在方法之后给多态属性的每个访问器分槽，存 `SymbolTable` 旁表
  `GetPropAccessorSlot(prop, 1|2)`（override 按名复用基类槽）；`MaxDeclaredVtableSlot` 统一 Binder 与
  VTableBuilder 的槽计数。MIR 发 `CallVirtual` + `PropGetterCall/PropSetterCall`（SymId=属性，
  FieldIdx=代入后的属性类型），codegen 按 `(this[, value]) -> T` 自建函数类型；`base.P`（含
  `Binding<T> b = base.P`）通过 `propBaseRecv` / `bindingBaseTarget` 静态绑定。接口 itable 在方法之后
  追加属性访问器，条目 id 为负（`MirModule.EncodeIfacePropAccessor`）。
- **自动属性要填槽**：virtual 自动属性、或与所实现接口属性同名的自动属性，另合成幕后字段访问器
  （`AccessorKind` 3/4，`propAutoAccessorFuncId`），只用于填 vtable/itable 与 prune 保活；
  直接访问照旧读写字段。**已知缺口**：泛型类的自动属性实现接口/虚属性仍无合成访问器（槽为空）；
  索引器不参与多态派发。
- **内联抛出必须带 EH 清理**：Cast/除零/checked/越界由 codegen 直接跳 unwind 块，原来只有调用带
  `EhCleanup`，于是 `(IC)MakeObj()` 抛 InvalidCast 时语句临时和作用域局部全漏。`InstMayRaiseInline`
  的指令也算清理表，`EmitThrowOwnedToActive` 与空接收者冷路径改走 `GetCallUnwindLlvmBb`。
- **接收者临时在消费它的调用返回后立即退役**：调用产生的接收者（`a.ReturnThis().Observe()`）与
  接收者钉住临时（字段/元素/被捕获格局部）在该调用后马上 release，而不是语句末——同一表达式里
  后续求值要看到它已死（Stage0 口径）。ref 返回与 async 方法除外。钉住只针对闭包格局部
  （`IsCellCapturedSym`），普通局部不能在调用中被改写，不付 retain/release。
- **DCE 不能删会抛的算术**：`int u = x / z;`、`checked(a + b)` 结果没人用也要保留（`ArithMayThrow`）。
- **S12**：`+=` 右侧 lambda 且订阅目标以 this 为根时弱捕获 this（`MirClosureInfo.WeakCaptureIndex`：
  闭包构造不 retain、GC 遍历跳过、析构 `WeakRelease`），包装函数入口升级弱引用，已死则直接返回。
- **委托调用的实参转换**：`sink("owned", …)` 的形参类型来自委托签名（`ExtractDelegateFuncSig`），
  原来没有 callSymId 就跳过 Binding 合成，把 string 当 Binding 传进去（总线错误）。
- **测试口径修正**：arc_callback_receiver_lifetime 的“闭包强转接口”段原断言实参先执行——那依赖 Stage0
  不检查该强转（Stage0 上 `o is IC` 直接段错误）。按接收者先求值，受检强转先抛 InvalidCast；断言放宽为
  只查捕获并释放，两种编译器都成立。
- **未修的同组差异**：selfhost_wave14_null_method_group_vcall_refl——空接收者异常消息文本与反射调用
  空接收者的软失败口径不同（非本轮 5 例）。`event Action E` 形式的事件 `+=` zanc2 生成整数加（Stage0
  会合成 `__Event_Action`），另立题。
- `case_selfhost_parity_r10`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 11 轮：全量 conformance 复扫、可空引用接收者、深层释放防爆栈（2026-12-05）

- **复扫先查环境再查编译器**：1777 例 zanc2 扫出 90 例失败，逐例用 Stage0 重跑并比对实际输出——输出逐字相同或 Stage0 同样失败的（仓根相对路径、CMake 专属旗标/辅助文件/TZ、Windows 专属、`.out` 无尾换行）都不是自举缺陷，最后只剩个位数真差异。
- **`build/zanc2_rt/` 会陈旧**：RuntimeLocator 优先这里，但只有 `zanc2_runtime` 目标才会重建整束（core/mem/io/timer…）。只建 `zanc2` 时该目录可能只有一个旧 core.o——缺 `zanrt_mem.o`（`gc_fast_alloc_linked` 退回弱桩）、带旧 Console 刷新语义（`dllimport_variadic` 行序错乱）。扫描前先 `cmake --build build --target zanc2_runtime`。
- **可空引用接收者 `C?` 必须按 `C` 解析成员**：sema 对 `Dictionary<K,V>?` 已剥掉 `?` 再查成员，MIR 却把 Nullable 类型直接交给 `ResolveAncestorTypeForOwner`/`ResolveFieldAccessLayout`，泛型 owner 解析失败，`p.Count` 退化成按名 `get_field`（读出指针值当计数），`foreach` 一次都不迭代。真实后果：淘宝 SDK 把空 `files?` 字典判成非空、表单请求被发成 multipart、签名不匹配。统一走 `RecvTypeSubst`（仅剥引用元素的 Nullable，值类型 `S?` 保留包装）；foreach 的可迭代类型同样剥。Stage0 对未判空的可空解引用直接报 E2109，回归用例须先判空。
- **深层释放链防爆栈**：一次放掉 20 万节点链表时，ArcRelease→析构→ArcRelease 每层递归一次。纯 Zan 运行时照 Stage0 的 `arc_defer_depth`：线程局部深度超过 100 时把对象挂到 `CoreEhTls.ArcDeferHead` 链，由最外层释放迭代排空（含排空过程中析构新挂入的）。
- **自举语义更正确但用例钉着 Stage0 的**（不改用例、也不迁就）：`int.Parse` 溢出 zanc2 抛 `OverflowException`（Stage0 抛裸 `Exception`）；arm64 上 `Cpu.HasNeon` zanc2 报真。
- **尚缺能力**：请求剖析钩子——Stage0 在每个 await 发 `zan_task_profile_wait(self, file, line, col, kind)`、经 `zan_task_run_profiled` 驱动任务步、把 `zan_rt_alloc_add` 改接 `zan_task_profile_alloc_add`（`construct_await.c` / `emit_target.c`）；zanc2 未发，`web_request_profile` 等资源/等待归因用例失败。

## 第 12 轮：请求剖析钩子、热路径内联探针、反射方法 thunk 按需（2026-12-05）

- **请求剖析钩子补齐**：`ScanGcTelemetryNeeds` 见到 `zan_task_profile_begin` 即开 `needsRequestProfile`——分配计数改接 `zan_task_profile_alloc_add`（`AllocCounterFn`），每个挂起点发 `zan_task_profile_wait(self, file, line, col, kind)`（kind 按产出挂起的内建判：timer/yield/gate/join/socket_recv/socket_accept/dns/child），`AsyncStartCall` 旗标的启动调用走 `zan_task_run_profiled`，完成体在写 done 前发 `zan_task_profile_checkpoint`。wasm 不发。
- **`s.Length` / `arr.Length` 不要每次 opaque 调用**：`zan_str_len_fast`（alwaysinline）在同页时直接读头部缓存长度（堆串 [-12]、字面量头字低半），否则才调 `zan_str_len`；`zan_arr_len_fast` 读 [-16]。两者与 `zan_str_len` 都标 `memory(argmem: read)` + nounwind + willreturn，LLVM 才能把循环条件/越界检查里的重复读 CSE 掉。`zan_eh_tls_get` 标 `memory(none)` 同理。
- **`s == null` 不走值比较**：一侧类型是 TypeNull 且无 `StrValueEq` 旗标时直接指针 icmp。
- **反射方法 thunk 必须按需**（编译耗时离群的根因）：`BuildMethodsTable` 原先给每个可达类型的每个方法都发 `zan_refl_meth_*` thunk，把本来不可达的方法全部钉活——game_ctext_draw 28k thunk、LLVM 后端 40s/43s、二进制 18.7MB。thunk 唯一读者是 `zan_refl_invoke`，于是照 Stage0 `refl_method_needs_thunk`（`ReflectCodegen.Demand.zan`）：没有任何反射 invoke 就全空；否则只保留 字面量 invoke 名 ∪ `PropSpec.Accessor/Setter` 字面名（PropSpec 内部 invoke 是封闭派发）∪ 带用户特性的方法 ∪（存在计算名/按下标 invoke 时）同元数且名字出现在程序字面量池、内联 HTML 事件处理器、`.html` 设计文档或 `On*` 钩子里的方法。dll 输出全保留。方法记录本身（名字/签名/特性）照旧，HasMethod/枚举不受影响。结果：game_ctext_draw 37→16s、18.8→10.0MB；cef_browser_model 100→34s、50.9→23.9MB。
- **按下标 invoke 不等于“全部”**：`InvokeAt` 的下标来自 FindMethod/枚举，按 Stage0 记成该元数的计算名即可；ModelBinder 的 `MethodCount`/`GetMethodName` 枚举只读名字，不能因此退回全量。

## 第 13 轮：拼接融合、流式 `return this` 借用返回、整数键恒等哈希（2026-12-05）

- **`a + b + c` / 插值一次分配**：左脊上全是字符串 `+` 的链（`IsStringConcatNode`：Plus、无用户运算符、结果类型 string）与 `$"…"` 的各段收集后按三段一组发 `StrConcat`（`SrcC` 为第三操作数），codegen 走内部 `zan_str_concat3`：头部探针取长度 → `zan_str_alloc(total)`（不清零；`zan_str_new(null, n)` 会 memset，白付一遍）→ 每段 ≤16 字节用两次重叠的定宽读写内联拷贝，长段才 memcpy。str_concat 30→16ms。
- **流式方法的 +1 返回是纯开销**：`sb.Append(c)` 返回 `this`，被调方 retain、调用方丢弃再 release，两次不透明原子调用。`ReturnBorrowPass`（ArcOptPass 之前）把“所有返回都是 `copy %0`+retain，或把同一 `%0` 转交给另一个此类方法”的方法改成 +0 返回：删被调方的 retain、`MirFunc.ReturnsBorrowedArg0` 置位，每个直接调用点后插 `retain dst`，ArcOptPass 再与随后的 `release dst` 对消。约定变化必须封闭：virtual/override/abstract、所属链上有接口、导出、属性访问器、被做成委托（MakeClosure）、Invoke 终结子目标、无目的局部的调用一律排除；`%0` 必须是类类型且从不被改写/释放。转交形状允许 `t` 与 `r` 上 retain/release 平衡，但不允许先 release（+0 时可能放掉调用方的对象）。反射方法 thunk 读该旗标自己 retain。sb_append 11→7ms、sb_chain 5→2ms。
- **整数键字典别用 SplitMix 定位**：顺序键被打散到 8MB 表里随机访问，每次查找一次缓存缺失。照 Stage0 `ZAN_DICT_KEY_INT`：`ZanCoreRt.HashKeyFast<T>` 对整数类直接返回键值，Dictionary/HashSet 按 `mixed` 选哈希；插入或重建时位移超过 32 即整表切回 `HashKey`。`maxProbe` 记录最大位移，查找最多探 `maxProbe+1` 格——否则稠密段里的缺失键（如 `i + 2^17`）要扫完整段。dict_set 11→3ms、dict_get 17→4ms。
- **评测别信首跑**：macOS 首次执行新二进制约多 0.36s（首执行扫描），计时取第二次。
- **未追的差距**：`i.ToString()`（Stage0 计时 0ms，疑似整段被优化掉）与短串分配——纯 Zan 分配器（`WrapFreeImpl`/`SmallCls`/`pthread_getspecific`）在拼接剖面里占大头；List 是前奏类、Stage0 是内建融合布局。
- `case_selfhost_parity_r11`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 14 轮：MemoryOrder 真正生效、`[NoInline]` / `[Cold]`（2026-12-05）

- **两个编译器都把 `Atomic.*(…, MemoryOrder.X)` 一律发成 seq_cst**：order 实参被忽略，arm64 上每个 Relaxed 读都是 `ldar`、每个 RMW 都是 `*al`。纯 Zan 运行时（分配器、ARC 头部、调度器）照 C 运行时标注了 Relaxed/Acquire/Release，却全付了顺序一致的代价。zanc2 现在按常量实参映射（`IntrinsicCodegen.OrderArg`；MirCodegen 先用 `ConstArgsOf` 取单定义 `const_int` 局部）：Relaxed→monotonic、Consume/Acquire→acquire、Release→release、AcqRel→acq_rel；对访问种类非法的组合向强处收（load 的 Release→seq_cst、store 的 Acquire→seq_cst、CAS 失败序 Release→monotonic、AcqRel→acquire），非常量或缺省仍 seq_cst；`Fence(Relaxed)` 不发指令。WrapFreeImpl 的 acquire/release 指令 18→3，拼接基准再快 ~11%。Stage0 仍是 seq_cst（更强，结果一致）。
- **降序之后要扫并发用例**：194 个 thread/async/task/atomic/channel conformance 经 zanc2 跑完，190 通过；余下 Windows 专属 1、`.out` 无尾换行 1、`task_action_selected_public` 本来就不编译 1，以及 `async_gate_lifetime` 退出时 arc-guard 报重复释放——把 order 强制回 seq_cst、关掉借用返回/三段拼接/恒等哈希都照样复现，是既有 zanc2 ARC 缺陷，另立题。
- **`[NoInline]` / `[Cold]`**（Rust `#[inline(never)]` / `#[cold]`、Go `//go:noinline`）：Binder 记 `SymExtraFlags.NoInline/Cold`（Cold 隐含 NoInline），codegen 发 LLVM `noinline` / `cold`。运行时慢路径（`CacheGetSlow`、`SmallSlow`、`FatalBlock` 标 Cold，`DrainRemote` 标 NoInline）原先被内联进 `SmallCls`，快路径每次保存 12 个寄存器；现在只剩 3 对。Stage0 忽略未知特性，同一份运行时源码两边都能编。
- `case_selfhost_parity_r12`（`-O1 --check-leaks --arc-guard`，真工作线程）守住以上各条。

## 第 15 轮：取消路径只放掉帧真正拥有的局部（2026-12-05）

- **`async_gate_lifetime` 的重复释放根因**：`AsyncGate.Wait` 里 `lock (this)` 把 `this` 复制成临时并 retain，锁区结束（await 之前）就 release。AsyncLowerPass 的 `liveAcross` 为了 EH 保守地把“任何落地块读到的局部”视为处处活跃（`unwindUnion`），锁临时因此被当成跨 await 存活；取消分支（await 恢复后 `#92` 置位、快路径取消、抢占点取消）按 `liveAcross` 逐个 release，于是锁临时被第二次释放——外层协程被 `Task.Cancel` 后经子边传播取消、再 `Close` 唤醒时触发，Run 结尾释放 gate 时 arc-guard 报错。故障路径用 await 自己的 `EhCleanup` 清单，一直是对的。
- **修法**：帧保存/重载仍用 EH 保守的 `liveAcross`；取消分支改用 `ownedAcross` = 不并入 `unwindUnion` 的普通流活跃性 ∪ await 自身异常出口清单（`ComputeLiveAcrossAwait(fn, sites, false)`，无 EH 时与 `liveAcross` 同一数组）。它是 `liveAcross` 的子集，名单里的局部都已从帧重载；拥有的值在正常路径上总有一次作用域末 release（或转移），所以普通流活跃性不会漏放。子任务是否单独 release 的判断也随之改用 `ownedAcross`，保持与局部循环一致。
- **“活跃”≠“拥有”**：任何按活跃集合发 release 的地方都要先问这个集合是否被保守放大过。
- **扫描口径**：带 `--check-leaks` 跑 thread/async/task/channel 一类 conformance 时，zanc2 有 44 个用例报既有泄漏（新旧取消降级逐一对比输出相同；常见“6 objects 216 bytes”一类线程/调度器形状），与本轮无关，另立题。
- `case_selfhost_parity_r13`（`-O1 --check-leaks --arc-guard`：try/finally 内、锁区之后、循环内、经子边传播的取消，以及正常唤醒）守住以上各条。

## 第 16 轮：--check-leaks 口径对齐——静态字段退出释放、async 结构体结果、ADT 载荷析构（2026-12-05）

- **静态字段退出释放**：Stage0 在 Main 正常返回后调 `__zan_static_cleanup` 释放全部静态字段（声明序、释放后置空）再报泄漏；zanc2 原先不做，`static AtomicInt counter` 这类最常见写法在 `--check-leaks` 下必报“2 objects 72 bytes”，静态对象的析构也从不运行。`MirCodegen.EmitStaticCleanup` 在同步入口两条返回路径和 `EmitAsyncEntryFinish` 两条路径上、`EmitReportLeaks` 之前遍历 `mir.GlobalFields` 与泛型静态（创建序列表），跳过 `[ThreadStatic]`、`[Weak]`、const 和编进模块的运行时源字段；含引用字段的结构体走 `EmitStructPtrRelease`，指针类按类型释放。泄漏扫描里 31/45 个失败用例由此转绿。
- **async 结构体结果归帧所有**：>8B 结果存在帧体 `MinFrameSize` 处，读取方（await 恢复、快路径）对字段 retain，帧自己那份从没人放——await 和 `Task.Spawn` 孤儿两种用法都漏。完成时若结果类型 `StructHasRefFields`，codegen 把内部 thunk `zan_async_resrel_<tid>_<off>`（按偏移释放结构体字段并清零）写进帧头 `OffCleanup`（48，此前空闲），`CoreArc.ArcFinalize` 释放 ZCOF 帧时先取出并调用它。Stage0 程序不链纯 Zan CoreArc，不受影响。
- **ADT 载荷从不释放**：`enum Shape { Circle(string name) }`、`Result<int, string>.Err(s)` 构造时 retain 载荷，但对象析构表里根本没有 ADT 条目，载荷全部泄漏（连最简单的 `var r = Result<int,string>.Err(Mk())` 都漏一个串）。现在按 tag 分支释放该变体的 ARC 载荷（`EmitAdtDestructorFunc`，布局复刻 `ComputeAdtPayloadLayout`）。非泛型 ADT 沿用枚举符号作 site、进 `zan_dtor_table`；泛型实例布局随类型实参而变，一个枚举符号 site 装不下，于是需要析构的实例在 `EmitNewAdtObj` 时惰性分配泛型段 site（接在最大 spec 下标之后，按类型去重，降低顺序确定，分片编译各单元一致），析构进 `zan_gen_dtor_table`。
- **看到泄漏数下降别只看总数**：本轮各项只加释放，不会制造新泄漏；判断回归看 arc-guard 的重复释放报告。负载高时 `async_nested_yield`、`mysql_async_nonblocking` 会按时序抖动，重跑判定。
- **剩余已知**（与本轮无关，另立题）：`async_aggregate_frame`(5)、`async_structured_concurrency`(3)、`atomics_volatile_fence`(1 array)、`selfhost_lifted_switch_lock_ownership`(3)、`selfhost_lambda_fieldinit_pattern_ownership`(2) 仍报泄漏；`atomicint_arc_cell` bounded=false；`task_tree_structured_cancel` retire_finished=2（期望 0）；ADT 装箱成 `object` 后 `is` 不区分类型实参且退出时重复释放（Stage0 直接拒绝该写法）。
- `case_selfhost_parity_r14`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 17 轮：语句临时、switch 守卫、async 委托结果、async Main 收尾、arc-guard 下的任务树退役（2026-12-05）

- **`arr.AsSpan(...)` 的 Span 对象没人放**：`LowerConstructSpanFromArray` 用 `MakeNewGenericObj` 造了 +1 的 Span 却没 `TrackOwnedTemp`，每次调用漏一个对象（`atomics_volatile_fence`）。凡是 lowering 自己 `new` 出来交给表达式的值，都要登记成语句临时。
- **switch 表达式守卫**：守卫表达式的临时原先挂在 arm 外层，守卫失败分支又 `RestoreStmtTemps`——匹配路径上 scrutinee 被提前放掉、其他路径漏放。改为守卫值算完立刻 `FlushStmtTemps(arm.Span)`，失败分支不再恢复外层列表；scrutinee 由外层语句收尾一次。
- **switch 语句带绑定的守卫会抛**：绑定局部 `case Box b when Boom(b)` 在守卫期间不在任何作用域的 ArcLocals 里，守卫抛异常时 EH 清单看不到它。守卫前 `PushScope()` 并把绑定局部登记进去，`FlushStmtTemps` 之后摘掉该作用域（连同 `scopeLockHandles` 槽位）。
- **async 委托结果**：结果是委托（16B 胖指针）时同第 16 轮的结构体结果，完成时把释放 thunk 写进 `OffCleanup`，thunk 用 `EmitDelegateReleaseValue`。
- **async Main 不等孤儿任务**：Stage0 的 async 入口在 `EmitWait` 后跑 `zan_co_sched_run` 直到调度器空闲；zanc2 直接返回，`Task.Spawn` 未 await 的任务帧与其局部全部报泄漏。`AsyncCodegen.EmitSchedDrain` 在 `EmitAsyncEntryFinish` 的 `EmitWait` 之后调用它，静态清理与泄漏报告都在其后。
- **arc-guard 隔离区跳过了任务树退役**：`ArcFinalize` 在 `--arc-guard` 下把 ZCOF 帧毒化后直接 return，`__zan_co_frame_free_fast` → `zan_task_retire` 从不执行，于是父任务结束不取消 `TaskTree.RegisterChild` 挂上的子任务（`task_tree_structured_cancel` 只在 arc-guard 下 retire_finished=2）。新增 `zan_arc_set_co_retire` 钩子，async 初始化时注册 `__zan_co_frame_retire_keep`（rt_io_sched / rt_co 各一份：仅对 TRACKED 帧 `TaskRetire(frame, 空释放)`），隔离分支毒化帧头后调用。教训：调试开关的“不释放”分支只能跳过归还内存，不能跳过释放的语义副作用（退役、注销、取消传播）。
- **CMakeLists 分片提交出过错**：第 16 轮从 HEAD 拼 blob 时 r14 块插进了 r13 的 `set_tests_properties` 中间（多出一行 `LABELS`），随后他人提交把 r14 块删掉、`case_async_eh_cleanup_parity` 丢了 `LABELS` 行。本轮按工作区正确布局恢复该区段。拼 CMake blob 后务必 `git show :CMakeLists.txt | sed -n` 看一眼插入点前后。
- **剩余已知**：`atomicint_arc_cell` bounded=false 是数 slab 的用例碰上 arc-guard 隔离（内存不归还），不是泄漏——这类用例只按无 guard 口径比对；Windows 专属 `gate_templates_dispatch`、`win_taskscheduler_smoke`；`task_action_selected_public` 本来就不编译；ADT 装箱成 `object` 的 `is`/重复释放问题同第 16 轮。
- `case_selfhost_parity_r15`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 18 轮：ARC 中性调用——数组元素/字段接收者的循环内 retain/release（2026-12-05）

- **剖面**：vcall（`sh[i].Area()`）与 foreach 的 70–80% 采样落在 `zan_arc_retain/release`：每次迭代对取出的元素 retain 两次（元素临时 + 接收者副本）、调用后 release 两次。ArcOptPass 把任何调用都当屏障，于是一对都消不掉。Stage0 靠闭世界去虚化+内联把它们吃掉。
- **`ArcNeutralCallPass`（紧跟 ArcOptPass）**：先求全模块“不会释放”的函数摘要——函数体只做读、算、分配、retain（指令白名单），不 release/drop、不把引用写进字段/元素/指针/静态（标量写可以）、无 throw/try/非空异常出口清单，且所调用的函数都满足；`call_virtual` 要求同名的所有实现都满足（按简单方法名归组，去掉限定与泛型后缀；无函数体的非 extern 函数是抽象/接口声明，不计入）。乐观不动点，递归保持成立。然后同块 `retain x … release x` 之间只有这类调用与纯计算时删掉这一对：x 来自的槽（数组元素、字段、参数）全程没人能放掉对象。
- **两个细节**：① 区间内会抛的指令必须在自己的异常出口清单里列着 x（说明没有落地块替它 release），并改挂一份去掉 x 的新清单；函数有 try 而某调用无清单则放弃。② 接收者副本 `%8 = copy %7` 要先消自己那对，`%8` 才成为“纯别名”（从不 retain/release/存储/返回/进清单），外层 `%7` 那对才能消——按轮重复直到不动；判纯别名只看仍被指令引用的清单（消对后旧清单还留在 `fn.EhCleanups` 里）。
- **效果**：vcall 0.74→0.10s、generic 0.63→0.12s、foreach 3.75→0.97s。foreach 剩余差距来自枚举器（堆上状态、每步版本检查与双重边界检查），不是 ARC。
- **闭世界前提**：虚调用按模块内实现判定；运行时动态载入、覆写同名方法的外部 Zan 代码不在模型内。
- `case_arc_neutral_call_parity`（`-O1 --check-leaks --arc-guard`）守住：可消的（接口/泛型约束/字段接收者、List 元素）与不可消的（被调方覆盖接收者所在槽、try 内抛出）。

## 第 19 轮：`foreach` 遍历内建 List<T> 内联成索引循环（2026-12-05）

- **剖面**：去掉循环 ARC 后 foreach 仍是 Stage0 的 4 倍。热循环里：ListEnumerator 是堆对象，idx/cur/list 每步写回内存；每步重查 list 非空、经 GetVersion 读版本、Count 与数组长度双重边界检查、索引器调用后读一次待决异常。LLVM 无法把堆对象字段留在寄存器。
- **修法**（`MirLowerer.Foreach.zan`，在通用枚举器路径之前）：类型带前奏 List 的私有字段 `items/count/version` 与 `EnumerationModified()` 时，直接降成 `if (list == null) 跳过; ver0 = list.version; i = 0; 每步先比版本（变了就调 EnumerationModified 后退出），再比 count，x = list.items[i]`。可观察行为与 ListEnumerator 一致：空表零次、try 内变更抛 InvalidOperationException、否则 stderr 诊断并结束本次枚举；元素在循环体前拷出并 retain，循环体扩容/清空列表不影响当前元素。
- **效果**：foreach 0.97→0.06s（Stage0 0.26s、C++ 0.05s）。
- **注意**：Stage0 在 try 内的变更只打诊断不抛异常，与 zanc2 前奏的既有语义不同；本轮保持 zanc2 自己的语义。
- `case_foreach_list_lowering`（`-O1 --check-leaks --arc-guard`）守住以上各条。

## 第 20 轮：List 扩容就地 realloc、索引器单分支检查、抛出点可见的 PendingExc 写（2026-12-05）

- **全面基准先行**：只测几个微基准会误判“已追平”。`_scratch` 三方对比（C/C++/Go 参考、Stage0、zanc2，26 个程序，测运行时间/峰值内存/编译时间/产物大小，输出逐个对拍）显示 16 个仍慢 1.4–8 倍。性能结论必须基于整套对比。
- **List.Grow 逐元素拷贝**：前奏 `Grow` 是 `new T[2n]` 加带边界/空检查与异常出口的逐元素循环，旧数组拷完才释放，峰值内存翻倍（list 449MB 对 Stage0 195MB）。新增运行时 `zan_arr_grow_unique(slot, newCount, elemSize)` 与内建 `ZanCoreRt.ArrGrowUnique<T>(ref T[] slot, int newLen)`（`IntrinsicKind.CoreRtArrGrowUnique`，codegen 按 slot 类型取元素大小）：数组 rc==1 时搬移不拷贝——平时整块 `realloc`（含 32B 头）并清零新尾部；`--arc-guard` 下改为新建+memcpy、旧块按释放口径隔离（rc 置 0、不 free、不放元素），陈旧借用仍会被抓到；共享/不朽/空数组返回 0，由前奏回退到原循环。效果：峰值 list 449→259MB、foreach 104→67MB、strs 568→441MB。
- **索引器两次检查**：`(uint)i >= count` 后 `items[i]` 还有一套空检查+长度检查+各自的抛出块。改为 `(uint)i >= (uint)count || (uint)i >= (uint)this.items.Length` 一次判断后读，LLVM 把数组自带的两套检查折掉。**不要**写成 `T[] a = this.items;`：数组局部会在每次调用上原子 retain/release，读循环从 100ms 退到 760ms；直接读字段是借用。
- **抛出路径汇回循环**：被内联的被调方抛出时调用不透明的 `zan_eh_pending_set`，调用方随后读 `tls->PendingExc` 判断——LLVM 不知道这里必为非空，抛出分支经判断汇回循环，循环里的不透明调用阻止字段读外提。`EhCodegen.EmitSetPendingVisible` 在调用后再显式写一次同一个值，调用方的判断被前推折叠，抛出边直接去展开路径。TLS 指针必须在写入点现取（`zan_eh_tls_get` 是 memory(none)，会与函数入口那次 CSE）：越界/空接收者等越行帮手函数是在另一个函数的 `curEhTlsPtr` 仍然有效时生成的，用缓存指针会触发“Referring to an instruction in another function”（-O0 才报，-O2 照样编译失败——别拿失败后残留的旧可执行文件计时）。`zan_eh_tls_get` 返回值另标 `nonnull dereferenceable(3*ptr)`。
- **剩余**：list 读循环仍是 Stage0 的 10 倍（100ms 对 9ms）：count 与数组长度的检查留在每次迭代里，因为 LLVM 不知道堆对象指针可解引用，无法把字段读越过条件出口外提；Stage0 能向量化。需要给对象指针补 dereferenceable 信息（`zan_arc_alloc` 调用点、类类型参数/字段读），另起一轮。
- `case_list_growth_parity`（`-O1 --check-leaks --arc-guard`）守住：各类元素经 Add/Insert/Reserve/AddRange 扩容后单一所有者，try 内（含被内联进循环的取值）越界读写抛出，空接收者帮手函数抛出可被捕获。

## 第 21 轮：插值洞按已降值的局部定型——`ref T` 返回不再被多释放一次（2026-12-05）

- **现象**：`stackalloc_ref_returns` 输出正确，但 `--check-leaks --arc-guard` 下 stderr 报 `over-release / double-free on string`。二分到 `$"{sb.Slot(0)}"`（`Slot` 返回 `ref Items[i]`）：同样的值用 `+` 拼接、赋给局部、直接传参都没问题。
- **根因**：`LowerInterpString` 用 AST 节点类型（`ref string`）给洞定型，而 `LowerExpr` 已经 `load` 成借用的 `string`。`EnsureStringLocal` 的“已是 string 原样返回”只比对 `TypeString`，`ref string` 漏过去，掉进兜底的 `cast … as string` 并 `TrackOwnedTemp`——语句末尾 release 一个从未 retain 的借用值。`LowerStringConcatChain` 早就按局部类型定型，所以 `+` 路径正常。
- **修法**：插值洞与拼接链一致，`partVal >= 0` 时取 `curFunc.Locals[partVal].TypeId`。顺带 `{buf.At(1):D4}` 这类 `ref int` 带格式的洞也走数值格式化分支。
- **教训**：降低后再定型时以降出的局部类型为准，不要用 AST 节点类型——`ref T` 返回、ref 局部的节点类型带 `ref`，值已经解引用；“兜底 cast + 记为自有临时”遇到借用值就是多一次 release。
- `case_interp_ref_return_hole`（`-O1 --check-leaks --arc-guard`，`EXPECT_RC=0` 让 stderr 参与比对）守住。

## 第 22 轮：List 读循环追平 Stage0——不检查的取元素、索引器可内联、新对象可解引用（2026-12-05）

- **剖面**：读阶段 100ms（Stage0 9ms，已向量化）。每次 `l[i]` 都要读 count、读 items、读数组头长度、比两次、读待决异常；LLVM 不能把这些读外提，因为每次检查都有条件出口，且对象指针没有可解引用信息。
- **`ZanCoreRt.ArrAt<T>(T[], int)`**（`IntrinsicKind.CoreRtArrAt`）：不带空/越界检查的取元素，只给前奏用，前提是调用方自身不变量已保证下标合法——List 的 `count <= items.Length` 且 items 非空（所有写 items/count 的路径都核过）。返回值同任何调用结果一样是 +1，ARC 元素由 codegen `EmitArcRetain`。getter 改成 `if ((uint)i >= (uint)count) throw ...; return ArrAt(items, i)`，只剩一次与循环条件相同的比较，LLVM 折掉后循环向量化。setter 仍走带检查的写（要放旧值）。
- **内建调用的实参也会 retain/release**：`ArrAt(this.items, i)` 的数组实参每次被 retain/release 一对（原子），读循环退到 750ms。`ArcNeutralCallPass.CallIsReleaseFree` 把 `CoreRtArrAt` 认作不会释放；注意前奏调用走 `DirectFuncId`，要经 `mod.Funcs[fid].SymId` 解析内建种类，只看 `inst.SymId` 会漏。
- **getter 不被内联**：list 作参数时 getter 没被内联（160ms）——内联开销算的是整个抛出块（构造异常、字段赋值、字符串 retain/release）。把异常**构造**挪进 `[NoInline] static IndexOutOfRangeException IndexError()`，`throw` 留在 getter：getter 变小可内联，抛出点的 PendingExc 写仍可见。反例：把整个 `throw` 挪进 NoInline 帮手函数——调用方看不到帮手一定会抛，抛出边又汇回循环（本地 list 从 9ms 退到 90ms）；试过在调用后加 `llvm.assume(pending != null)`，但 InstCombine 在被调方内联前就把它化成 load 的 `!nonnull` 并删掉，调用方拿不到，已撤回。
- **`zan_arc_alloc` 调用点标 `nonnull dereferenceable(payload)`**（`AddValueAttr(call, 0, ..., onCall: true)`）：运行时 OOM 时 panic 不返回空、交回 payload 字节，新对象的字段读可越过条件出口外提。`zan_eh_tls_get` 的返回属性改用同一个 `AddValueAttr`（删掉上一轮重复的 `AddReturnAttrValue`）。
- **效果**：读阶段 本地 100→10ms、参数 163→9ms、字段 162→28ms（Stage0 9/10/70ms）；list 基准 0.178→0.097s（C++ 0.076s）。剩余是 Add 阶段（约 40ms 对 27ms）。其余基准无回退。
- `case_list_growth_parity` 增补：string 列表经参数/字段读、越界经工厂函数抛出可捕获。

## 第 23 轮：ArcNeutralCallPass 跟随 move 改名、数学外部函数、递归按最大不动点判定不释放（2026-12-05）

- **剖面**：nbody 内层 `Body b = bs[j]` 每次迭代原子 retain/release 一对；trees 的 `Check(n.l)` 递归每层两对，采样约 40% 落在 `zan_arc_retain/release`。
- **move 改名**：取元素降成 `%t = get_elem; retain %t; b = move %t; ... release b`，配对查找遇 `Move` 即放弃。新增 `RenameTarget`：`%t` 全函数只被定义、retain、这次 move 引用（`CountRefs` 计操作数槽与清理表，终结符使用 +1000，多算只会更保守）且 `b` 是自有非 ref 非参数局部时，配对改跟 `b`；清理表去除按区间内当时的局部逐条做。
- **数学外部函数**：`Math.Sqrt` 是 extern，原先一律算“可能释放”。`IsScalarMathExtern`：`Symbol.FullNameId` 以 `System.Math.`/`System.MathF.` 开头且参数、返回全是标量即算不释放。注意 `FuncName` 返回的是短名（`Sqrt`），按前缀判断要用 `FullNameId`。
- **递归最大不动点**：`Check` 体内有 release（自己那对），原来直接判为会释放，于是递归调用两侧的对永远消不掉。现在函数体里的 release 与清理表条目只要都是“假定当前集合不释放时成立的中性对”的闭合端即可（`ReleasesArePaired` 在指令副本上模拟 OptimizeFunc 的几轮消除，核对每个 release 被配上、每个清理条目被对应区间去掉）。不动点从乐观集合往下收缩，`FindNeutralRelease` 对集合单调，所以结论成立：每对都是借用期内的 +1/−1，不会降到 0。是否真被消除不影响该结论。
- **必须保留的对**：区间内覆盖槽位（`bs[i] = new`）、调用会清字段的函数、递归函数自己释放子节点（`n.r = null`）——都由原有屏障挡住，测试逐一核对 MIR 里的对仍在。
- **效果**：nbody 2.08→1.15×Stage0；trees 2.48→2.17×（`Check` 不再有 ARC 操作）。trees 剩余差距不在配对：Stage0 retain/release 内联（无调用）、按布局释放、malloc 不清零、几乎不碰 EH TLS；zanc2 是出行 `zan_arc_retain/release` 调用 + 魔数头检查、calloc+memset、每次调用 `EhTlsGet`→`pthread_getspecific`，以及构造函数实参 retain 后调用方再 release（所有权未转移）。
- `case_arc_neutral_recursion_parity`（`-O1 --check-leaks --arc-guard`）守住：改名+数学函数对被消除、递归中性、上述三种不可消除情形、递归深处空解引用抛出可捕获且计数平衡。

## 第 24 轮：常用库路径——StringBuilder、字符串查找、闭包内联、叶类去虚、解析（2026-12-05）

- **StringBuilder（8.2→2.4×）**：剖面 63% 是 retain/release，却不在用户代码里——`Append(int)` → `AppendI64Digits` → `AppendU64Digits` 层层 `return this.X(...)`。ReturnBorrowPass 已把它们改成借用返回，但两处问题：被调方那步对**任何** `r = copy …` 的返回都删掉 `retain r`（应只对 `copy %0`），把转发块变成先 release 后 retain 的形状，PassThroughCallIndex 认不出；转发块里平衡的 `retain t; r = copy t; release t` 原样留着，内联后每次 Append 两对原子操作。修法：被调方只处理 `copy %0`；转发块（无清理表提到 t/r 时）把对 t/r 的 retain/release 全删——值就是调用方自己持有的 arg0。另 `Ensure` 拆成内联的容量判断 + `[NoInline] Grow`；`NativeMemory.PutString` 改用已有的 `EmitShortCopy`（≤16 字节重叠读写，不调 libc memcpy）。
- **字符串查找（3.6→2.5×）**：前奏 `CStrLen()` 每次 IndexOf/StartsWith/EndsWith/Contains/Replace 都对两边字符串逐字节（带越界检查）找 NUL。字符串内存以 NUL 结尾（运行时 StrIndexOf 本就用 strlen），改为运行时导出 `zan_str_clen` → libc strlen（向量化）。
- **闭包调用（6.1→0.65×）**：`ic.fn` 每次迭代重读 env 槽 0（间接调用可能写它）。槽 0 只在创建时写，标 `!invariant.load` 后 GVN 把创建处的 store 转发过来，调用变直接。但变直接发生在 CGSCC 已经访问完调用方之后（`Apply` 内联进 `Main` 后才可见；devirt 重复只跟踪遍历前就是间接的调用点），小 lambda 永远不被内联。全模块再跑一轮 inline+清理会让编译器自举多 24% 编译时间，不可取。新增 `ClosureInliner`（主流水线后）：找出对小 `zan_closure_*`（≤48 条指令）的直接调用，调用点标 `alwaysinline`，跑 `always-inline`，只对受影响的调用方 `LLVMRunPassesOnFunction` 清理（LLVM 20+，缺失则跳过清理）。注意 Stage0 的 `HashSet.Count` 是方法、zanc2 是属性——自举代码里别用，计数自己维护。
- **叶类去虚（generic 2.9→1.26×）**：`items[i].Score()` 对 `T=Item` 仍是接口调用。`VTableBuilder.ResolveLeafImplFunc`：接收者静态类型是非泛型模板的 class、闭世界里没有任何类（含泛型模板）以它为基类、沿派生→基找到签名完全一致且有函数体的实现，就直接调用（仍在空保护之后，空接收者照旧抛/软失败）。
- **字符串下标探针**：`zan_str_len_fast` 原是 alwaysinline，内联先于 CSE，循环里每个 `s[i]` 一套页探针+标签检查。字符串**并非不可变**（有按下标写的路径，会把缓存长度置成未测量），所以不能在函数入口缓存长度；改为把长度探针与新的 `zan_str_idx_limit`（Zan 串→长度，原始 C 缓冲→long.MaxValue，负下标经无符号比较落到越界）保持为 `noinline` + `memory(argmem: read)` 调用，交给 LLVM 别名分析合并/外提，主流水线后由 ClosureInliner 一并晚内联。辅助函数内部不能再调另一个晚内联函数（一轮 always-inline 不处理新生成的调用点），长度探针在其中展开。
- **解析**：`Int64.TryParseStatus` 每位一次 64 位除法 `(limit - d) / 10` 判溢出，改为预算 cutoff/cutlim；运行时 `BufAppendU64` 改为倒写进暂存区后一次拷贝。numfmt 仍 2.2×，`int.Parse` 单测 3.5×，下一轮。
- **结果**：sbuild 0.176→0.055、strops 0.251→0.181、lambda 0.152→0.017、generic 0.128→0.055、nbody 0.747→0.406（第 23 轮）。全 26 个输出对拍一致。
- `case_common_paths_parity`（`-O1 --check-leaks --arc-guard`）守住：链式 Append 各整数类型与边界值、短/长串与多字节字符；Split/IndexOf/StartsWith/EndsWith/LastIndexOf/Replace；long/int 解析边界与溢出/格式异常；闭包按引用捕获、委托换绑；接口/虚调用在叶类与有派生类时、空接收者异常；字符串下标正常与越界（含负下标）。

## 第 25 轮：共享开销——EH 块线程本地缓存、retain/release 内联快路、小块清零（2026-12-06）

- **参照物改为 C/Rust/Go**：Stage0 只是自举宿主，不是性能目标。基准每题配 C/C++、Rust（`rustc -C opt-level=3`，仅 std、无 unsafe）、Go 三份同算法同输出的实现，主指标是 zanc2/最快原生。注意几题会被优化器折叠（Rust/C 的 asyncchain、threads，Zan 的 lambda/exc/dict），比较前先核对是否真的在跑负载。
- **EH TLS（trees −10%）**：每个可能抛出的函数入口调用 `zan_eh_tls_get` → `EhTlsGet`（栈帧 + 原子读状态）→ dyld 桩 → `pthread_getspecific`，trees 约 16% 采样。`EhCodegen.TlsCache`（Darwin、非 Android/OHOS 的 Linux；Windows 是 FLS/纤程、Android 是 emutls、wasm32 本就是全局变量）：模块内 `internal thread_local @zan_eh_tls_cache` + `noinline` 的 `zan_eh_tls_cached`（读缓存，空则调运行时并写回），调用点照旧标 `memory(none) nounwind willreturn` 供 CSE/外提，主流水线后由 ClosureInliner 晚内联。运行时编进模块时，CoreArc 深释放守卫的 `ArcReleaseTls` 改走导出 `EhTlsGetPtr()`，`EmitDirectCall` 把对 `zan_eh_tls_get` 的直接调用换成同一缓存读。
- **缓存不能悬空**：线程退出时 `EhTlsExit` 原本 free 块，而后续 pthread key 析构里的 Zan 代码仍可能经缓存写 PendingExc/TryDepth；Darwin 上 TLV 存储与各 key 的析构顺序也不受控，不能指望在 EhTlsExit 里清缓存。改为上述目标上把块挂到永不释放的 `s_ehRetired` 链（链接借用 [+0] CurrentExc，codegen 从不碰它）：每个退出线程 32 字节，换来零悬空。
- **属性只加在自己的声明上**：`GetEhTlsGet` 原对已存在的定义（运行时编进模块，返回 nint）也加 `memory(none)`/`nonnull`——后者让 zanrt_core 校验失败，前者对函数体是假话。现在只在本模块新建声明时加函数属性，契约统一放在每个调用点。
- **retain/release 快路（trees −18%）**：zanc2 从不置 ObjTwNonAtomic，所有对象都走原子 RC，且每次都是出行调用 + 魔数头逐项判断。`MirCodegen.ArcFast`：`zan_arc_retain_fast/zan_arc_release_fast`（内部函数、主流水线不内联、之后晚内联）= 判空 + relaxed 读 8 字节头 + `(hdr & (Stack|NonAtomic|Immortal|Freed)<<32) == 0` 且 rc 落在 [1,饱和)（release 要求 [2,饱和)）+ 一次 `atomicrmw add monotonic` / `sub release`。字符串、字面量、数组、盒子经 object/接口局部变量也会走到这里：它们头字的高字节 0x5A（"ZANS"/"ZANARRAY"）恰好带 Freed 与 NonAtomic 位、字面量带 Stack 位，于是自动落到运行时；rc ≤ 1 的最终释放一律走运行时，泄漏跟踪、`--arc-guard`、深释放守卫都看得到。快路递减与别的线程竞争到 0 时交给新导出 `zan_arc_release_last`（acquire 栅栏 + `ArcReleaseGuarded`）。
- **小块清零**：calloc 的 libc `memset` 调用（含桩）约 9%。`ZeroSmall`：≤64 字节用条件链式 8 字节写（尺寸类按 8 对齐，整字不越块）；写成计数循环会被 LoopIdiomRecognize 变回 memset 调用。
- **巨型函数不晚内联辅助**：chart_audit_regression 编译 147s——一个函数里几千份内联快路共享同一批常量与 TLS 地址，MachineCSE 每次合并都对这些 vreg 的全部使用清 kill 标志，平方级。ClosureInliner 对单函数超过 400 个辅助调用点的保持调用（闭包体照旧内联），降到 56s。
- **结果**（trees 1.63→1.12s，同机 Rust 1.07、C 0.92、Go 0.78）：对最快原生 dict 0.68、sbuild 0.50、spectral 0.99、strs 1.03、hello 1.04、foreach 1.11、sdict 1.13、fib 1.16、mandel 1.23、vcall 1.32、fannkuch 1.34、trees 1.43、nbody 1.81、structs 1.87、generic 1.92、fileio 2.08、numfmt 2.14、sort 2.23、list 2.55、json 2.83、strops 3.52、threads 7.8（Rust/C 的 asyncchain、exc、lambda 被折叠，不计）。
- **踩坑**：`this.builder.BuildCall2(this.arcFastTy, this.GetArcFastFn(...), ...)`——实参从左到右求值，`arcFastTy` 在首次调用时还是 0，LLVM 段错误；先取函数再读类型。新增源文件要重跑 `cmake -B build`，否则 zanc2 的源文件清单不含它。
- `case_arc_eh_fast_paths`（`-O1 --check-leaks --arc-guard`）守住：object 数组里字面量/堆串/数组/盒子/类对象/List 反复拷贝；4 线程共享对象 retain/release 竞争、最后引用在任意线程释放，析构计数归零；300 个短命线程抛出并捕获后主线程照常抛/捕；30 万节点链表释放走深释放守卫。

## 第 26 轮：线程计数——AtomicInt 用字段原子内建、标量原子内建算不释放（2026-12-06）

- **剖面**：threads 7.8×最快原生。4 线程各 100 万次 `P.total.Add(1)`，每次 5 个争用同一批缓存行的原子操作（C 只有 1 个）：静态字段接收者 retain/release、`AtomicInt` 内部 `long[]` 单元 retain/release、出行调用 `zan_atomic_int_add`。配对消不掉是因为 `Add` 调的是 DllImport 外部函数，ArcNeutralCallPass 只能当它可能释放。
- **AtomicInt**：计数改为对象自己的 `long value` 字段，全部操作走 `Atomic.Load/Store/Exchange/CompareExchange/FetchAdd(ref this.value, ..., SeqCst)`（Stage0 与 zanc2 都支持对类字段取 ref 做原子操作），直接生成 ldaddal 等硬件指令。旧的 `Native*` 句柄 API 保留兼容。
- **ArcNeutralCallPass**：`CallIsReleaseFree` 把原子/易失内建（`IntrinsicCatalog.IsAtomicOrVolatile`）在结果与所有实参（`ref T` 按 T 计）都不是 ARC 值时认作不释放（`ScalarOnlyCall`）。于是 `AtomicInt.Add` 进入不释放集合，调用方对静态字段接收者的配对被消掉。静态字段借用不加 retain 不会比原先更不安全：读字段与 retain 本来就不是原子的，别的线程并发覆盖并放掉最后引用时，retain 本身也会落在已释放对象上。
- **顺带发现（未修，另立任务）**：zanc2 接受 `Atomic.Exchange(ref 引用字段, n)` 并漏掉新值的 retain（`--arc-guard` 报重复释放），Stage0 在类型检查报 E2040 只允许整数类目标。测试里没有用引用原子。
- **效果**：threads 0.36→0.034s（C 0.033、Rust 0.037、Go 0.045），其余无回退。
- `case_atomic_release_free`（`-O1 --check-leaks --arc-guard`）守住：AtomicInt 各操作返回值；4 线程经静态字段 Add 与字段 FetchAdd 计数精确；线程内持有的对象析构计数平衡。

## 第 27 轮：字符串与 JSON——串/数组 RC 内联快路、串运行时操作、ThreadLocal 槽表（2026-12-06）

- **串 retain/release 快路（strops 1.64→1.09s，放大版）**：第 25 轮的对象快路对 "ZANS" 头一律落运行时。新增 `zan_str_retain_fast/zan_str_release_fast`（同样主流水线不内联、ClosureInliner 晚内联）：判空 + 8 对齐且 16 字节头同页（与运行时 HdrOk 一致，原始 C 缓冲照旧落运行时）+ relaxed 读头，标签 == "ZANS" 且 rc ∈ [1,饱和)（release 为 [2,饱和)）走一次 RMW；字面量（头 bit63）直接跳过；竞争到 0 交新导出 `zan_str_release_last`。
- **数组快路**：数组 RC 是 [arr-32] 的独立 i64（<0 永生/静态，0 已释放），`zan_arr_retain_fast/zan_arr_release_fast(arr, elemRelFn)`：rc ≥1 / ≥2 一次 RMW，<0 直接返回，其余（0 给 `--arc-guard`、最终释放给泄漏跟踪与元素释放）落运行时；竞争到 0 交 `zan_arr_release_last(arr, fn)`（`ArrRelease` 尾部拆出来的同一函数）。类析构/字段槽的串、对象、数组 retain/release 也改走快路（析构函数里原先全是出行调用）。
- **串运行时操作**：前奏 `IndexOf(char,int)`/`StartsWith`/`Replace` 原先先 strlen 再逐字节带越界检查；改为运行时导出 `zan_str_index_char`（一遍扫、起点超过 NUL 不越界）、`zan_str_starts_with`、`zan_str_replace`（先数匹配次数，一次分配一次拷贝，无匹配返回 0 由前奏保留原结果）。
- **ThreadLocal（JSON 最大热点）**：`JsonDoc.GetScratch` → `ThreadLocal.Value` 每次 `lock` + `Dict<long,T>` 查找，放大版 json 采样 13%。**`[ThreadStatic]` 只允许非托管值类型**（Stage0 E3099；zanc2 缺这条检查，照收引用字段，线程退出不释放、`--check-leaks` 报泄漏）——别用引用型 ThreadStatic 当缓存。改为 .NET 式：`ThreadLocalSlot.Current()` 用 `[ThreadStatic] int` 给每个线程发 1..127 的编号（用尽得 -1 走字典），每个实例构造时分配定长 `T[] slots`/`bool[] filled`；某槽只被本线程读写，命中无锁；字典仍是 Values/IsValueCreated 的事实来源。Dispose 不清槽表（别的线程可能正在读自己的槽再 retain，清空会竞争），快路先查 disposed。慢路 `[NoInline]`，否则锁与 EH 清理内联进调用方。
- **按文档取一次，不按键取**：即便 ThreadLocal 快路只要 ~3.7ns（紧循环），真实解析里每键一次 `GetScratch` 仍比 TLS 方案慢 ~17ns/键——两次 `_tlv_get_addr` 桩在分配密集循环里代价远高于微基准。`FromDoc` 改为入口取一次 `keyPool` 沿递归传下（公开 `FromDoc(doc,at)`/`InternKey(doc,s,l)` 签名不变），解析 573→409ms；键比较改为一次 `NativeMemory.Compare`（memcmp，`string.Length` 是字节长度）。`WriteToAt` 合并相邻字面量 Append、单字符用 `Append(char)`。
- **剖面工具的坑**：`sample` 的"top of stack"在尾调用/无帧叶函数处会把时间记到别的符号（InternKey 一度显示 20%，直接计时只占 ~50ms）。判断要靠同一编译器下 A/B 两个构建（只改一处）+ 分阶段 Stopwatch 计时，而不是单看采样。原子 RC 本身不贵：本机无争用 retain+release 一对 1.5ns（普通加减 0.5ns）。
- **结果**（对最快原生，out5→out6）：strops 3.49→2.29、json 2.82→2.07（放大版 1.88→1.37s），其余持平。JSON 剩余差距是结构性的：每个对象约 10 次堆分配（值、两个 List 及其底层数组、子值、串），Rust 版约 5 次。
- `case_string_array_rc_fast`（`-O1 --check-leaks --arc-guard`）守住：IndexOf(char,start) 起点越界/多字节、StartsWith 空/超长前缀、Replace 无匹配/删除/重叠/多字节；静态永生数组进字段、共享数组最后一次释放、字符串数组元素释放、4 线程共享数组与串。`json_key_intern_scratch`（conformance）守住：同哈希槽不同键、转义键、非 ASCII 键、4 线程各自 scratch 解析、ParseScoped 内嵌 Parse。
