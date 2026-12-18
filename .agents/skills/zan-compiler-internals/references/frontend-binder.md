# 编译器前端解析、绑定与语义检查契约

## 1. 扩展方法候选筛选与重载评分

- **接收者兼容性双向同步**：
  扩展方法的接收者兼容性判定必须同时应用于候选筛选（Filtering）与重载评分（Scoring）。当具体类实现接口、派生接口继承基础接口时，非泛型接口扩展方法应当能够被调用。
- **评分优先级准则**：
  ① 精确类型匹配（Exact Type Match）优于接口兼容匹配；
  ② 接口兼容匹配优于未受约束的裸类型参数（Type Parameter）。
- **泛型接口实参区分**：
  单纯通过符号层次遍历 `implements` 无法区分泛型实参（例如 `I<int>` 与 `I<string>`），必须保留完整的泛型类型实例化匹配路径，防止误匹配或漏匹配。

## 2. 语法解析器（Parser）分派契约

- **变量声明探测（`looks_like_var_decl`）**：
  在解析歧义位置（如泛型调用 vs 比较运算、局部变量声明 vs 表达式）时，前瞻分派必须严格核验类型指示符与后续标识符。
- **类型位置的节点分类**：
  语法树中位于类型位置（如字段类型、返回类型、泛型实参、局部变量类型）的标识符是 `AST_TYPE_REF`，而非通用的表达式标识符 `AST_IDENTIFIER`。后续 Binder 和 Checker 遍历时必须区分节点语义，严禁将类型引用降级为变量查找。

## 3. 调用形状与静态性判断

- **接收者槽位与静态性强相关**：
  在发射调用指令时，调用形状的接收者参数槽必须严格根据目标方法是否为静态方法来确定。实例方法必须提供有效的 `this` 接收者指针；静态方法和纯函数不得占用接收者槽位。
- **属性访问静态与实例区分**：
  访问属性时，若属性声明为 static，禁止通过实例接收者直接读写；反之实例属性必须绑定至有效实例对象，防止语义层绕过导致 IRGen 阶段解引用空接收者指针。

- **泛型构造器的方法组目标必须贯穿闭合（2026-11-15 实测）**：
  `new Picker<Item>(Rows.Of)` 的 `CellOf<T>` / `RowOf<T>` 形参必须按 constructed owner
  闭合后再做 checker 候选判断、胜出 target 标注、IR 构造器评分及 typed 发码；
  checker 复用 `zan_binder_subst_named`，IR 查找显式传 owner（`find_ctor_inst`），
  发码复用 `subst_delegate_sig`。只补 checker 会从 E2037/E2038 前进到 IR E3024，
  只补发码则根本选不到构造器。命名/重排参数的判断与 target 标注共用映射，保留
  params 既有展开规则，不能将源方法组标成开放委托，也不能放宽不兼容签名。
  判定器：`generic_delegate_ctor_methodgroup`（RowOf/CellOf、重载、named/reordered），
  `cs_b04_named_args`、`params_optional_combination`、`diag_method_group_selected_signature`
  与 `diag_method_group_selected_receiver`；另用错误 T 的 ctor 探针确认 E2037 仍拒绝。
  直接委托赋值绿不代表泛型 ctor 绿，最小探针通过后仍须重建实际消费该泛型构造器的程序。

- **cctor 与实例构造器分属不同判重集合（2026-11-18 host 实证）**：
  `static C()` 与 `public C()` 的空参数表相同，但可同时声明，且不能依赖声明先后。
  `binder/binder_sym.c` 的 `member_clash_one` 仅在两个 `SYM_CONSTRUCTOR` 的
  `MOD_STATIC` 位相同时调用参数等价判重；不能改测试为带参构造器绕过 E1004。
  本轮两个静态需求 fixture 曾因此同时编译失败；修后它们与 `static_constructor`
  probe 通过。正例在 `static_constructor.zan` 覆盖两种声明顺序；
  `duplicate_instance_constructor.zan` 与 `duplicate_static_constructor.zan`
  保证同类重复构造器仍报 E1004，不能为允许 static/instance 共存而关闭构造器判重。
- **实例构造候选过滤必须贯穿 checker（2026-11-18 focused diff 实证）**：
  binder 合法地把 cctor 与实例构造器都记为 `SYM_CONSTRUCTOR`，所以
  `check_ctor_available` 和 `check_ctor_call_arguments` 都必须在计数、arity、
  可访问性及实参匹配之前排除 `MOD_STATIC`。仅修后端实例构造表并不够：
  仅有 cctor 的类传入实参曾错报 E2018；声明 `C(int)` 再写 `new C()` 曾被
  零参 cctor 提前放行，构造体静默不执行。
  契约：仅 cctor 时 `new C()` 合法、`new C(1)` 报 E2017；声明实例 `C(int)`
  后 `new C()` 报 E2018。判定器为 `static_constructor` 正例及
  `static_ctor_instance_argument`、`static_ctor_no_implicit_instance` 两反例；
  修复后的通过状态以主线程本轮重建与定向日志为准，不改 manifest 降低断言。

## 4. 闭包捕获与控制流分析

- **捕获变量而不是捕获值快照**：
  Lambda 表达式和局部函数捕获外部局部变量时，捕获的是变量的存储单元（Cell），以便在闭包内外实现共享修改。对闭包对象的保活必须遵循引用计数协议。
- **可空分析穿透复合控制流**：
  在进行可空性检查（Nullability Check）和空值守卫扫描时，静态分析必须穿透 `lock` 等同步块语句，同时核验锁体内外表达式与返回语句，避免误报合法的空值守卫逻辑。
## 5. 命名空间解析与包依赖（nsresolve）

- **只有 `using` 能解析包内类型，限定名不行**：
  同一命名空间树在 `stdlib/` 与 `packages/` 下各有提供者时，
  `System.Data.DataFrame`（限定名）报 `undefined type`，
  `using System.Data;` 后写 `DataFrame` 才行。
  但 `stdlib/` 下的限定名**可以**用（`System.Text.StringBuilder` 正常）。
  - 坑出处：写包间桥接时误以为限定名能省掉 `using`，结果编译不过，
    一度以为桥必须放在使用方包里。
  - 动作：跨包引用一律用 `using`，别赌限定名。
- **`using <命名空间>;` 是"整棵命名空间树"级加载，不是按文件**：
  `using System.Data;` 会把 `Zan.Data`（12 个顶层文件，含
  `DbValues` → `System.Data.Orm` → `System.Data.Sqlite`）与
  `Zan.DataFrame` 一起拉进来。编译单元数会从 12 涨到 33。
  - 注意这只是**源码**被拉进来（`SqliteConnector` 这类类型可解析）；
    原生驱动（`sqlite3`）是 `--publish` 时按 `driver.manifest` 打包的，
    普通编译不链。
  - 判定依赖代价的方法：拿"只用某命名空间"的最小程序编译，看
    `Compiled N files` 的 N。
- **依赖方向要用编译单元数定量，不能凭直觉**：
  实测 `Gui.Component.Chart` 依赖 `System.Data` 只多 19 个单元
  （337 → 356）；反向让 `System.Data` 依赖图表要多 297 个。
  - 判定：把桥放在**消费方**包（图表侧），让基础包不感知上层。
- **同一命名空间树可被多个包提供**：`using System.Data;` 同时命中
  `Zan.Data` 与 `Zan.DataFrame`，类型名冲突会在 checker 期报
  `undefined type`（不是重载歧义）。新增类型前要确认该命名空间下
  其它包没有同名类。
- **`ZANPKG_MISSING namespace=...` 是警告不是错误**：
  缺 `System/Text/Json`、`Gui/Styling` 等子命名空间时仍能编译通过
  （子命名空间按需加载），但对应能力不可用。看到这行要确认
  缺的是不是自己依赖的能力。

## 6. 前端模糊测试的 harness 纪律

- **harness 必须和被测程序一样预留大栈**：编译 fuzz harness 时带上与 `zanc`
  一致的栈预留（Windows MSVC 目标：`-Xlinker /STACK:33554432`；GNU ld：
  `-Wl,--stack,33554432`）。
  - 坑出处：不带时 harness 用的是进程默认 1MB 栈，**约 50 层括号嵌套就爆栈**，
    1560 个变异体里 23 个报 stack-overflow，看着像编译器有内存缺陷；实际上解析器
    有 `ZAN_PARSER_MAX_EXPR_DEPTH=512` 守卫（`src/compiler_c/parser.c:1573`），
    真 `zanc` 上同样的输入报的是 "expression nesting too deep (max 512)"。
  - 判定：肇事输入原样喂给真 `zanc`——真程序给诊断而 harness 崩，是 harness 的
    栈配置问题；真 `zanc` 也崩才是产品缺陷。
- **先拿 artifact 再下结论**：libFuzzer 把肇事输入写在 `-artifact_prefix` 指定的
  目录；先拿那个文件单点复现，再判断是产品缺陷还是 harness 假阳性。
- **Windows 下 ASan 是动态库**：`clang_rt.asan_dynamic-<arch>.dll` 必须与宿主架构
  一致（x64 机器拷 aarch64 的会得到 0xC0000135 DLL 找不到），并放在 harness
  可执行文件旁边或加入 PATH。
- 现成入口：`tests/fuzz/fuzz_frontend.c`（libFuzzer 入口，覆盖
  lexer/parser/nsresolve/binder/checker）+ `scripts/fuzz_frontend.ps1`
  （编译 + 播种语料 + 跑 + 收集 artifact）。

## 7. 前缀运算符表：两个后端必须逐项对齐（差分门抓不到语法层的分叉）

- **坑（2026-10-21 实测）**：C 宿主的解析器前缀表达式表少了一个 `+`
  （一元正号），自举侧一直有。于是 `+x` 在 C 宿主是**解析期**报错
  （`unexpected token '+'`），在自举侧照常编译。两个后端在**语法层**就分叉了，
  而差分门**全程绿灯**：差分门比的是程序 stdout，而这个用例在 C 宿主侧根本
  编译不过 → 连 conformance 套件都进不去，差分门自然无从比对。
  - 同一类分叉还有一种更隐蔽的形态：**一边派发重载、一边恒等返回**。
    实测类上的一元 `operator +`：C 宿主派发重载（输出 6/8/10），自举后端
    原样返回操作数（输出 5/7/9）——差分门同样看不见。
- **动作**：给任一后端增删改**运算符、关键字、字面量后缀**时，必须逐项对照
  另一后端的同一张表（前缀表达式集合、中缀运算符集合、类型关键字表），
  两边的表**一起改**。这类"语法表"目前**没有任何自动门**——差分门、conformance
  套件都是建立在"宿主能编译"这个前提上的，语法层分叉天然在它们的视野外。
- **口径**：差分门只能钉住"两边都能编译的程序输出一致"。**语法层**的分叉要
  另外钉：把两端口径一致的形态写成 conformance 用例并进差分门用例清单
  （例：`unary_plus`）；口径**不一致**的形态（例：类上的一元 `operator +`
  重载）**不要**进清单——那会把分叉钉成"两边一致"，改登记成自举缺口，
  免得差分门给假绿灯。
- **排查法**：两后端对同一程序的结论不同时，先分清是"一边编译失败"还是
  "输出不同"：前者是语法/检查层分叉（差分门看不见），后者才是降级层分叉
  （差分门能看见）。

## 8. `type_error` 哨兵**不发诊断**——返回它之前必须自己报

- **坑（2026-10-21 实测）**：checker's 一元运算分支对非数值操作数只
  `return c->binder->type_error`，而这个哨兵**本身不发诊断** → 错误一路漏进
  irgen：`-"x"` 造出对字符串指针的整数减法（LLVM 校验失败："Integer arithmetic
  operators only work with integral types"），`~"x"` 更是把编译器自己打崩
  （0xC0000005）。二元路径早就有 "cannot apply operator to 'X' and 'Y'"，
  一元这边只是漏了同款判定。
- **动作**：任何"类型不对就返回 `type_error`"的分支，必须在返回**之前**自己
  发一条诊断；哨兵只负责让后续阶段别再往下算，不负责报错。自举侧没有
  `type_error` 这个概念，检查器要么放行、要么自己报——两边都要落到"自己报"。
- **口径**：一元算术（`-` / `+` / `~`）的操作数 = 数值（char 与二元算术同口径，
  也算数值）或类 / 结构体（走重载路径）；类型参数与 `type_error` 不报——前者
  会在实例化时被具体类型替换，后者已经有别的诊断在报。
- **`!` 是另一条口径（2026-10-21 实测）**：一元 `!` 的操作数必须是 **bool**，与
  二元 `&&` / `||` 的 "both operands must be bool" 同口径，**不是"数值即可"**。
  坑在 `!` 打在非 bool 上**不产生非法 IR**——生成的是 `icmp eq <指针>, 0`，
  合法但语义荒唐（恒假），差分门与 conformance 全绿。措辞：
  `cannot apply unary '!' to 'X': the operand must be a bool`。
- **`!` 不像 `-` / `+` / `~` 那样只查原始类型名**：宿主没有 `operator !`，
  一元 `!` **没有重载路径**，所以类实例跟字符串一样非法（要一起报）；反过来，
  `bool?` 也不是 bool（宿主自己的二元 `&&` / `||` 也不接受可空 bool），要报。
  豁免只有两条：`type_error`（宿主）与**类型参数**（两边都得放行，实例化时才
  知道具体类型）。自举侧对应的两个细节：可空标志在类型节点的 `op == 1` 上，
  类型参数用 `binder.IsTypeParam(name)` 判——**别用 `IsPrimitive` 过滤**，
  那会把类实例整个放过，两端口径就分叉了。
- **改口径前先量存量**：`!` 的历史用法比一元算术宽（C 风格的 `!someInt` 会全量
  报错）。先全仓扫 `!\s*[A-Za-z_]` 看命中量，再决定是改代码还是放宽口径。
  实测：59 包全量扫描只命中 2 处真·误用——`Zan.Mvc` 的 `!force`（`force` 是 int
  字段，改成 `force == 0` 语义等价）与 `stdlib` `RandomExt.zan` 的 `!items`
  （`items` 是 `List<T>`，改成 `items == null`）。其余 5000+ 命中都是 bool。
- **诊断落地与回归**：语义检查在纯 Zan 编译器主干（`src/compiler/Sema/`）实现，
  并用 `tests/diag/` 负向诊断用例把报错码与措辞钉住（Stage0 归档若涉及同改须保持同口径）。

## 9. 语言能力缺口要堵在**编译期**——`new T()` 与 `where T : new()` 约束系统

- **坑（2026-10-21 实测）**：`class Maker<T> { T Make() { return new T(); } }`
  编译通过、运行期交出 **null**，第一次成员访问就崩进程（0xC0000005）。根因：
  类型参数没有构造入口，irgen 的 new 分支**既没报错也没生成构造调用**，只是把
  "未初始化的引用"返回了——静默错值，测试完全看不见。
- **动作**：
  1. 无约束的 `T` 在标量 `new T()` 时要在编译期拦截，措辞
     `cannot instantiate a type parameter 'T'`（两个后端口径一致）；
  2. 支持 `where T : new()` 约束（类与方法均可声明）：带 `new()` 约束的类型
     参数允许 `new T()`；
  3. 类型实参必须满足 `new()` 约束：值类型（struct）天生满足；类类型必须非抽象
     且具备可访问的无参构造函数（或隐式默认构造），否则报
     `'X' must have a public parameterless constructor to satisfy 'new()' constraint for 'T' of 'Y'`；
  4. 发码侧（`irgen_expr.c`）在实例化特化体中通过 `resolve_type_ctx` 解析出具体
     目标符号并调用其构造函数或生成零值。
- **分清两种形态**：`new T()`（标量）与 `new T[n]`（数组）**不是一回事**。
  数组的元素类型在实例化时被替换，路径是通的（实测 `T[] buf = new T[3]`
  正常），一刀切禁掉会打断合法代码。判据：宿主侧 `is_array` 为真时类型已被包成
  `TYPE_ARRAY`，类型参数判定自然不触发；自举侧 `NewExpr` 节点的 `ival == 1`
  是数组形态（`ival == 2` 是集合初始化式）。
- **推广**：凡是"宿主侧返回了一个半成品值"的分支，都是同一种病——检查器要在
  编译期把语义缺口堵住，而不是让运行期交出 null / 0 / 野指针。

## 10. 限定名解析与类型身份比较

- **坑（2026-10-21 / 2026-10-24 实测）**：
  当限定名未命中真实类型时（如 `Gui.Action`），`nsresolve.c` 会退化提取简单名（`Action`）。
  旧逻辑提取后直接 return，导致该简单名跳过了当前命名空间与 `using` 解析链，保留为裸名 `Action`；
  而其它地方（如参数位置）被 mangle 的类型则是 `System_Action`。检查器（`checker.c` 的 `checker_type_equal`）
  按名字字符串比较，导致同一类型在实参位是 `Action`、形参位是 `System_Action`，被误判为类型不匹配
  （`cannot convert 'Action' to 'System_Action'`）。
- **动作**：
  1. `nsresolve.c` 在限定名未找到全名退化为简单名后，不能直接返回，必须继续执行 `using` 与上下文命名空间解析，
     将其重写为目标类型的 `final` 名字（`System_Action`）；
  2. 检查器 `checker_type_equal` 与 ARC `types_equal` 增加符号级同一性判定：
     若 `a->sym && b->sym && a->sym == b->sym`，则类型身份一致；
  3. 沉淀 conformance 测试 `tests/conformance/ns_fallback_mangled_type.zan`。

## 11. 数组的元素类型是**另一个**节点——每个遍历器都要下钻 `array_element`

- **AST 形状**：`T[]` 在语法树里是**两层**——解析器把元素类型包进一个**合成的**
  `AST_TYPE_REF`（`parser.c` 的 `parse_type` 收尾处），合成节点持有数组标志，
  **元素本体挂在 `array_element` 指针上**（`ast.h` 的 `type_ref.array_element`）。
  合成节点上的 `name` 只是元素名字的一份**拷贝**。
- **坑（2026-10-21 实测，A469）**：名字解析阶段（`nsresolve.c` 的 `nr_walk`）
  原来只走 `type_args`，**不下钻 `array_element`** → 元素节点的名字从没被改写过。
  于是限定名元素类型（`Outer.Inner[]`）保留着点号原样，绑定期的
  `scope_find("Outer.Inner")` 查不到（嵌套类型不是作用域符号）→
  `undefined type 'Outer.Inner'`。同一个类型写成普通引用（`Outer.Inner x`）却
  正常——因为那条路径上的节点**是**被解析阶段改写过的那个。
  - 动作：遍历 `AST_TYPE_REF` 时，除了 `type_args` 还要走 `array_element`
    （元素节点自己也可能是包装节点——`T[][]` 是两层包装，递归即可）。
  - 顺带：元素节点与包装节点**同名**，所以 "ambiguous type" 这类诊断只能报
    一次——包装节点报，元素节点解析时把歧义检查静默掉（否则同一条诊断出现
    两遍）。解析阶段是**改写名字**的地方，遍历器不下钻 = 名字永远不被改写。
- **自查口径**：凡是"限定名在普通位置能用、在数组位置报 undefined type"的
  现象，先查那个位置的遍历器有没有下钻到元素节点。

## 12. 声明前瞻（`looks_like_var_decl`）：类型名的三种形态与 `?` / `[]` 后缀

- **类型名有三种 token 形态，各走各的规则**：声明前瞻里
  1. **关键字类型**（`string` / `int` / `bool` …）→ 关键字分支，**根本不看 `?`**，
     所以 `string?[]` 天生能过；
  2. **简单标识符**（`Encoding`）→ `TK_IDENT` / `TK_QUESTION` 分支；
  3. **限定名**（`System.Text.Encoding`）→ `TK_DOT` 分支。

  改前瞻必须**三处一起核**，否则会留下"简单名能写、限定名不能写"的洞。
- **真正的分界线是"两个维度"，不是一个**：实测（A479）`T?` 与 `T?[]`、
  简单名与限定名是**两个正交维度**——`Encoding? e` 能写、`Encoding?[] a` 不能写；
  `System.Text.Encoding? e` 不能写、`System.Text.Encoding?[] a` 不能写。
  只拿一两条探针就下结论会把边界记错（坑出处：A479 台账初版把它写成
  "简单名 vs 限定名"，实测真正的差别是「`?` 后是否跟 `[]`」**加上**「是否限定名」）。
- **`T?[]` 与 `cond ? [1,2] : x` 的分辨**：秩后缀的方括号里**只允许空白与逗号**，
  数组字面量里有表达式 → 靠这一条把"可空数组"和"三元里的数组字面量"分开。
- **限定名分支必须收紧到"标识符 + `;` 或 `=`"**：否则 `A.B ? c : d` 这种
  **限定名开头的三元表达式**会被当成声明，声明解析器会把 `?` 当成三元问号
  吃掉，后面一路报 `expected ':'`。
- **`?` 后跟 `?.` / `??` 不是类型后缀**：`TK_QUESTION` 分支要继续排除 `?` 与 `.`
  （`a?.b` / `a ?? b` 是表达式）。
- **纯 Zan 编译器前瞻对齐**：纯 Zan 主干 `src/compiler/Frontend/Parser.zan`
  与 Stage0 `looks_like_var_decl` 判的是同一件事
  ——「这一行是声明还是表达式」。一个后端认了、另一个没认，就是分叉；而差分门
  只比"能编出来的程序"，看不出"一个能编、一个不能"。
  - 坑出处（A481，2026-10-21）：自举的 `SkipType()` 把 `?` 一律当可空标记吃掉，
    `IsDeclStart()` 又只要求"类型后跟一个标识符"、**不要求后面是 `;` 或 `=`**
    → 语句开头的三元表达式 `flag ? a : b` 被拆成"类型 `flag?` + 名字 `a`"，
    自举编译不过（宿主能编）。宿主在 `TK_QUESTION` 分支要求
    「标识符 + `;` 或 `=`」，正是这条防线。
  - 修法：`SkipType()` 报告是否吃到 `?`（`skipNullable` 字段），**只在类型带 `?`**
    时追加"名字后面是 `;` 或 `=`"；类型不带 `?` 的局部函数（`int Add(int a) {}`）
    走原来的宽松规则，不受影响。
  - 判据一句话：**声明的名字后面必须是 `;` 或 `=`**；`?` 到底是可空标记还是三元
    问号，靠这一条区分。
- **教训**：前瞻这类"读几个 token 猜意图"的代码，**边界要拿矩阵测**。
  探针只覆盖你想得到的形态，矩阵才暴露真正的分界线——而且前瞻改动波及
  **全仓每个以标识符开头的语句**，回归面远大于看上去。


## 13. Named array 前瞻与 Task 精确绑定（2026-11-11 实证）

- 数组局部声明与 cast 的 rank 扫描必须一致：host `looks_like_var_decl` 的简单名、限定名、泛型后缀分支均需接受 rank 中的逗号；selfhost `IsNamedCast` 识别命名类型后的连续 `[]` / `[,]`，再交给 `ParseType`。只接受空/逗号 rank 内容，保留 `(a[i])` 下标与 `(x) + y` 分组；不能把自然 fixture 改成别的写法绕过 parser。回归：`selfhost_named_array_cast` 覆盖 class[] / class[,] cast 后读写及两种表达式边界。
- Task.Run/Spawn 的 Action 方法组由 checker 单次选择：零参、无方法类型参数、同步 void；类型接收者要求 static，值接收者要求 instance，隐式 instance 要有 this。零参派生候选即使返回类型错误也隐藏基类，其他 arity 可继续查基类；保留 local/field/property 遮蔽和歧义诊断。成功将实际 MethodDecl 写入 `arg.resolvedSym`，irgen 消费它，不按名字重新筛选；`Make().Work` 需要成员调用类型推断的 `StaticRecv` 回退，类型名没有表达式值类型。
- 内建 Task 路由也只有一个判定来源：CheckCall 每次重置 `callee.isIntrinsic = IsTaskActionCall(call)`，排除同名 local/field/getter；此标记属于 callee，不可混用 call 自身的 resolved-method intrinsic 标记。TaskCallType、Run/Spawn 发射入口及最后 unsupported 兜底都必须尊重该结果。只挡早期内建入口仍会在名称兜底误拒用户 `Task.Run/Spawn`；shadow 用例必须观察用户方法先打印的同步副作用，不能只观察回调执行。
- 访问权限必须检查选中的 MethodDecl：`CheckSelectedInternalAccess(selectedOwner, selected, at)`；按 name 再 FindMethod 会读到首重载的权限，既可能漏拒 internal 零参方法，也可能误拒 public 零参方法。正式跨模块测试每文件一个 namespace，通过已有多源 ZANC_ARGS 输入 helper；conformance helper 放 `helpers/` 避免根 glob 独立注册。回归：`task_action_selected_public`、`task_action_selected_internal` 与 `task_action_shadow`。
- 验证边界：本轮主会话报告新增 3 组 host/gen1 对拍 PASS，6 项 host CTest 全 PASS（7.27 秒）。这不表示所有限定名/generic cast 或访问权限模型均已覆盖；nullable 的本轮验证未开启 ARC 检查。

### 泛型接收者的重载返回类型

- `checker_expr_core.c` 通过实参类型选中实例重载后，用接收者的具体类型实参替换该类直接声明的方法返回类型，包括嵌套的 `List<T>`；不要把初选候选或原始声明的开放类型带回调用方。方法自己的显式类型实参绑定也要保留。继承方法的类型实参应按声明类型的继承关系求解，不能按派生类型参数的位置猜测。
- 判定器：`case_generic_overload_return` 检查 `int` 和 `string` 重载分别返回正确的 `List<具体类型>` 结果；`case_orm_reverse_relation` 检查原始消费者。最小复现无需安装包。

### 同名实例成员不能用不适用候选遮蔽扩展

- checker 的初选、typed fallback 与唯一实参签名都必须先检查调用实参数和显式泛型元数；不能保留已被过滤的同名成员作成功结果。唯一 raw `Query(string)` 曾把合法 `Query<Entity>()` 扩展的返回类型判成 `DbResult`，而 raw 重载组因唯一签名为空反而掩盖缺陷。
- irgen 的共享扩展评分同样拒绝显式泛型元数不符的候选；异步性判定与正常调用都复用这份选择，避免声明顺序决定 async 标记。
- 判定器：`case_extension_member_collision`（唯一/重载 raw 成员）、`case_async_generic_extension`（相反 async 标记与错误泛型元数）、`case_orm_executor_extensions`（真实 IDbExecutor）。

### 显式限定类型接收者必须保留类型身份

- `nsresolve` 精确命中限定类型后，即使把 `Ns.Type` 折叠为标识符，也必须保留
  “这是类型接收者”的标记；binder 按最终类型名只查根类型，checker 与 IR 共用。
  否则同名字段/局部/参数会把 `Ns.Layer.Render` 重新绑成值接收者，checker 报
  E2084；只放过检查器仍会被 IR 局部快速路径或自身字段判断再次误派。
- 仅精确限定类型命中设置标记；裸 `Layer` 与 `this.Layer` 保留值遮蔽，错误
  namespace 不得退化猜简单名。判定器 `qualified_type_receiver_shadow` 同时给
  干扰值类型声明同名方法，以运行输出锁住实际静态派发；最小跨 namespace
  探针保留 weak 同名字段，覆盖真实阻塞形状。
- 身份协议必须覆盖静态字段读写、`++/--`、方法组评分和发码，不能只修直接调用；
  IR 的局部值与类型查询统一分类。泛型基类 AST 克隆也不得把已证明的限定类型
  按同名类型参数替换。正式判定器用互异的静态/局部值、`Func<int>`/`Func<string>`
  重载和基类克隆输出锁住这些入口；独立红例曾无诊断地产生错误值，或在方法组发码报 E3009。
- `get_field_index` 的布局槽也包含 `SYM_PROPERTY`，不能把命中槽等同于裸类型被字段遮蔽。
  当 binder 已选中类型时，同名继承属性仍须允许自然静态路径（如 `App.frameApp`）；
  局部变量/真实字段遮蔽及显式 `this.App` 属性访问另按各自身份处理。判定器包含此交叉形状。

### 方法组转换共享目标驱动的候选选择

- 闭合泛型类上的普通方法组必须经 `route_generic_method` 取得具体函数与签名，再构造实例 thunk 或静态委托；直接使用泛型定义的擦除 ABI 会造成直接调用正确、委托调用错值。不同类型实例必须分别验证，防止 thunk 缓存串用。
- 裸字段接收者与 `this.field` 必须解析为同一实例类型，同时保留同名局部遮蔽。目标委托声明中的 `ref/out` 模式也属于签名；当前不支持该转换时应报 E2098，不能丢掉参数模式按值接受。

方法组匹配不能只返回“存在兼容重载”再按名字取首方法；checker、IR 发码和 ARC 的实例接收者/临时 owner 分类统一走 binder 的 `zan_binder_method_group`，按目标委托签名及类型/值接收者形状选择实际候选，保留字段/属性遮蔽。AST 经 `zan_binder_method_group_target` / `zan_binder_set_method_group_target` 只保存目标委托类型，IR 按当前泛型环境替换后重选，不能缓存某次实例化的候选。外层重载评分仅探测，胜出后才提交实参目标；否则未选候选会污染后续发码和清理。回归用 `method_group_selected_overload`、`method_group_selected_static` 观察实际调用与接收者生命周期，配套 `method_group_selected_receiver`、`method_group_selected_signature` 锁住 E2098；宿主通过不代表自举按名 `FindMethodUp` 的转换路径也已对齐。

## 6. 纯 Zan 编译器（`src/compiler/`）ModuleLoader 条件 `using` 裁剪契约（2026-12-02 实证）

- **问题根因**：`CompilerPipeline.ResolveSourceFiles` 在全量 `Lexer` 之前运行 `ModuleLoader.CollectExactReachableFiles`。若 `ModuleLoader.ExtractFileHeader` 无条件跳过 `#` 预处理行，则 `#if WINDOWS using Foo.Win; #elif LINUX using Foo.Linux; #endif` 的非当前目标分支也会被拉入编译与链接（`NativeDriverLinker` 为所有 MIR `fn.IsExtern` `[DllImport]` 发射链接参数），迫使平台实现文件内部额外重复包裹 `#if <OS>`。
- **硬性契约**：
  1. `ModuleLoader` 必须接收 `TargetSpec` 与 `--define` 列表（`CompilerPipeline`、`PackageDiscovery.EntryFilesNeedExternalPackages` 传入；无参构造/双参 `ExtractFileHeader` 默认 `TargetSpec.Host()` 保兼容）。
  2. `HeaderPreprocessor` 按 `Lexer` 同源规则求值 `#if`/`#elif`/`#else`/`#endif`/`#ifdef`/`#ifndef`/`#define`/`#undef`（含 `TargetSpec.DefaultDefines()`、`defined(...)`、布尔逻辑、嵌套 `#if`、`#define`/`#undef` 按文件 copy-on-write 不跨文件泄漏），并在非活跃分支跳过行（不解析其中的 `using`、`namespace`、`{`/`}` 或 `class`/`struct` 提前截断）。
  3. 仅收集活跃分支的 `using` / `using static` / `namespace`，使各平台实现目录可只做“抽象层 `#if <OS>` 导入，平台文件自身零 `#if <OS>`”的整洁分层。
  4. 回归门禁：`compiler_conditional_using_prune`（`tests/run_conditional_using_prune.cmake`，同时覆盖 Stage0 `zanc` 与 `zanc2`，检验未命中平台分支含裸 `[DllImport]` + `#error` 不被装载/链接、`--define`/`-D` 生效、条件 `namespace` 切换与 `#if 0` 惰性分支畸形花括号隔离）。
  5. 索引优化要分别验证递归覆盖和根目录回退。已递归扫描 `X` 可跳过已存在的 `X/Y`，但 `using X.Missing.Flat` 在目录缺失时仍可能命中 `-I` 根的平铺文件。`System` 的非递归包扫描不能覆盖子目录。用 `--emit-deps` 比较文件与顺序，另对全包 `ScanNamespaceIndex` 比较声明、导入和 `AlwaysInclude`，并记录耗时、进程 CPU 时间和峰值工作集。多线程读取在本机增加了 CPU 时间。
  6. 定位模块加载成本时分开计时递归列路径、读源文件、提取声明。对同一包树交替跑新旧探针，核对有序路径和声明摘要。`Directory.GetFiles(..., true)` 和 `ListNames` 通过 `Pal.EnumerateNames` 一次取两类名称，分别与内嵌项去重。递归先输出本层文件，只用通配符过滤文件。保留链接分类、原始内嵌路径和磁盘解析路径，测试 `directory_paths`、`file_embed_subdir` 以及 POSIX 下的 `file_reparse_point`。

## 7. try/catch 末尾 continue 的确定赋值（2026-12-12）

- `CheckStmt` 的返回值表示方法返回。`try` 或 `catch` 末尾的 `continue` 不走到同一次迭代的后续语句，不能把该分支并入 `CheckTryStmt` 的正常出口，也不能把它当成方法返回。`CheckLoopBody` 在循环更新或 `do-while` 条件之前合并当前循环的 `continue` 路径，经过 `finally` 时计入其中的赋值。
- `case_try_catch` 覆盖成功路径赋值、异常路径继续下一轮的局部变量。修改时还需验证未赋值变量在 `for` 更新或 `do-while` 条件处仍报 E2098。

## 泛型值的布局和所有权

`Binder` 在遍历字段前绑定布局特性。普通声明和特化实例共用 `FieldLayout.Place`，只把显式偏移从声明带入实例。`offsetof` 要保留实参并复用 `ResolveFieldAccessLayout`。递归按值布局由定义上的 `LayoutInProgress` 报 S0003，不能用固定深度截断合法嵌套。

绑定后的实例存储用 `Symbol.HasInstanceStorage()` 判定，包含自动属性。对象初始化要在装箱和属性写入前取得特化字段类型。`struct_arc_lifetime` 同时检查清空原值后的副本和离开作用域后的析构次数。

`struct_equality` 检查按实例存储比较的结果。内联数组逐元素短路，可空值先比较标记，两边都有值才读载荷。继承的 `Object.Equals` 在同类型值之间直接比较，参数已装箱时先核对具体类型。不要把结构体栈地址传给读取对象头的运行时函数。

`[N]T` 按值复制，是否需要 ARC 取决于元素。局部、按值参数、闭包和反射要保留同一份元素所有权语义。验证时覆盖原槽并检查副本仍存活，再查作用域结束后的析构计数和泄漏日志。`is` 的目标类型由语义检查记录，装箱、拆箱和反射共用具体类型的分配标识。用相同长度不同元素类型、相同元素类型不同长度做反例。

先按具体类型实参计算字段，再刷新外层可空值和内联数组。方法特化期间新建的类型也要同步大小、对齐和 ARC 标记。LLVM 中用户结构体使用 packed 表示，可空标记后要显式留出对齐空间。读写和反射统一使用 `LlvmTypeMapper.NullableValueIndex`。用 `layout_introspection_static_assert` 同时验证常量、外层字段偏移和实际内存字节。
