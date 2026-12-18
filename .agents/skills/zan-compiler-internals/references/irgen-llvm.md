# LLVM 代码生成与底层指令下沉契约

## 1. LLVM Builder 与指令发射基本契约

- **`LLVMBuildGlobalStringPtr` 必须在有效 BasicBlock 内调用**：
  在 LLVM C API 中，调用 `LLVMBuildGlobalStringPtr(builder, str, name)` 等构建指令时，`builder` 必须已经通过 `LLVMPositionBuilderAtEnd(builder, bb)` 关联了有效的 BasicBlock。对未定位或已脱钩的 builder（如 IRGen 主流程结束后已退出的 `g->builder`）调用会导致指令插入空块内部，触发底层 SIGSEGV 崩溃。在合成辅助函数中返回空串时，必须在自身已定位的 entry block 内通过 `LLVMBuildGlobalStringPtr` 生成或直接发射常量指针。
- **`LLVMBuildSelect` 两臂均会求值**：
  带内存分配或副作用的辅助操作（如数字转字符串、格式化缓冲）严禁放进 select 的死臂，否则无论条件真假都会分配并造成内存泄漏。必须使用条件分支（`LLVMBuildCondBr`）分别在独立 BasicBlock 中计算，并在汇聚块通过 `LLVMBuildPhi` 进行合流。
- **`LLVMIsGlobalConstant` 与 `LLVMIsConstant` 的语义差异**：
  `LLVMIsConstant` 测试的是 LLVM ValueKind 是否为 Constant 的派生类，对所有全局变量（GlobalVariable）恒为真。要判定变量是否真正只读，必须使用 `LLVMIsGlobalConstant`。若用错，会将可变的全局缓冲区放入只读数据段（.rdata），导致运行时写入触发段错误。
- **避免为内部全局符号手动指定 Section**：
  类似 `llvm.global_ctors` 等内部符号依赖 LLVM 后端特定的段降级机制。对其显式调用 `LLVMSetSection` 会破坏后端处理逻辑，导致静态初始化链断裂。

## 2. 内建原语与整数重载判定

- **内建硬件原语整型重载判断必须基于语义类型**：
  在 Zan 的 IRGen 体系中，整数字面量（`AST_INT_LITERAL`）在 `emit_expr` 中默认发射为 64 位整型（`i64`）。当降低包含多重载的硬件原语（如 `PopCount`, `LeadingZeroCount`, `TrailingZeroCount`, `RotateLeft`, `RotateRight`, `ReverseEndianness` 等）时，不可仅凭发射值的 LLVM 类型宽度（`LLVMGetIntTypeWidth == 64`）判断宽度，否则 32 位整数字面量会被误判为 64 位。必须通过 `infer_expr_type(g, arg, locals)` 查询语义类型（`TYPE_LONG` / `TYPE_ULONG` 为 64 位，其余标量为 32 位）。
- **`emit_*_call` 拦截原语的方法名比对**：
  使用 `method.len == N && memcmp(method.str, "Name", N) == 0` 时，长度 `N` 必须与字面量长度严格相等（统一使用 `sizeof("Name") - 1`）。长度不匹配会导致拦截静默穿透至链接期符号解析，报未定义引用。

## 3. 硬件向量与 SIMD 下沉契约

- **Vector128 寄存器映射与零开销互转**：
  `Vector128` 在 Zan 中定义为 16 字节值结构体 `{ long Low; long High; }`（LLVM `%struct.Vector128 = type { i64, i64 }`）。通过 `extractvalue`/`insertelement` 与 `extractelement`/`insertvalue` 实现纯 SSA 寄存器与 `<16 x i8>` / `<2 x i64>` 的双向转换，不经过任何 `alloca` 栈内存中转，直接映射到 128 位 XMM 寄存器。
- **非对齐加载与存储**：
  对于底层缓冲区加载与存储，必须显式调用 `LLVMSetAlignment(ld, 1)`，防止在非 16 字节对齐的缓冲区上触发 General Protection Fault (#GP) 异常。
- **类型化数组下标与字节偏移缩放**：
  对类型化数组（`float[]`, `int[]`, `long[]` 等）执行向量加载时，源码中的 `offset` 是元素下标。IRGen 阶段必须通过 `infer_expr_type` 获取元素宽度（`float`/`int` 为 4 字节，`long`/`double` 为 8 字节等），将 `offset * elem_size` 后再进行 GEP 字节寻址，避免步长错位。
- **目标架构指令集特性基线（`tm_features`）**：
  开启底层机器指令时，特性开关必须严格符合目标平台的 ABI 基线。例如 Android x86_64 ABI 保证 SSE4.2 但不保证 AVX/AVX2；LLVM 中 CRC32 拆分在独立的 `+crc32` 特性下。不能无条件开启宿主机支持的高级指令，防止交叉构建的产物在目标环境运行时抛出 SIGILL 非法指令异常。

## 4. 泛型类的类型参数字段：槽位是"按值内联"，读路径必须按实例替换类型实参

- **槽位表示是"按值内联"，不是"存指针"**：泛型类 `class Box<T> { T value; }` 的
  `value` 槽位按值内联存放——`generic_field_slot`（IRGen 阶段）按已知实例的最大
  ABI 尺寸把槽位加宽成 `[N x i64]`。指针方案在擦除上下文里会悬垂（擦除形态拿到的
  是调用方临时量的地址），所以内联才是唯一安全的选择。
- **读路径必须和写路径用同一套替换**：写路径 `field_store_type` 按**当前实例**
  （`g->cur_inst`）替换类型实参 → 写进去的是内联值；读路径若按**擦除形态**替换
  （`infer_expr_type(this)` 给的是 `g->current_type_sym->type`，即不带类型实参的
  声明类型），字段类型停在类型参数上 → `map_type` 退化成指针 → 把内联值的前 8
  字节当指针解引用 → 16 字节结构体直接 `0xC0000005`。
- **统一入口 `field_type_at(g, fsym, recv)`**：做"按接收者实例的深度替换"
  （`subst_type_param_deep`，浅替换只认裸 `T`，`List<T>` 这类嵌套实参会停在擦除态）。
  接收者是擦除形态**且就是当前类**时才用 `g->cur_inst` 兜底——别的泛型类的擦除
  形态不能拿当前实例的实参去替换，否则替错类。
- **浅替换 ≠ 深度替换**：`subst_type_param` 只处理字段类型本身就是 `T` 的情形；
  字段类型是 `List<T>` / `Inner<T>` 时必须走 `subst_type_param_deep`，否则元素
  类型停在类型参数上，按值语义退化成"存指针"，结构体元素写进去的是临时对象的
  地址，读回来就是野指针。
- **坑出处**：2026-10-20 实测 `Box<Pos>`（Pos = 4 个 int）`Set` 后 `Get` 读回即
  `0xC0000005`；写路径早就按实例替换，读路径没跟上（擦除接收者 + 浅替换）。
  回归用例：conformance 里的"泛型类值类型字段"用例（值类型字段读回、
  构造赋值、`int`/`string`/带 string 的结构体实参）。
- **残留限制**：擦除上下文（泛型方法、泛型参数化类型）里访问类型参数字段仍是
  固有限制——擦除版方法拿不到类型实参，既不知道值类型该占多少字节，也无法接管
  一份拷贝。引用类型实参时内联与指针都是 8 字节，恰好不炸；值类型实参会读错。
  见项目台账 A434。

## 5. 泛型类的基类实例必须一并注册——否则基类方法只有擦除版变体

- **实例注册表决定方法变体是否存在**：具体实例按 `type_sym + type_args` 去重
  登记（`add_generic_inst`），只有登记过的实例才会发出对应的方法变体，变体名
  形如 `Plan_Add$string`（`$` 后缀是实参的 mangled 名）。
- **派生实例要连带注册基类实例**：`class Validator<T> : Plan<T>` 实例化成
  `Validator<Signup>` 时，基类实例是 `Plan<Signup>`。只登记派生实例 →
  `Plan<T>` 的方法只剩擦除版（`Plan_Add`），调用退化成擦除版：基类方法体里
  `this.properties` 拿到的是擦除槽位的指针，与派生类看到的字段不是同一个东西
  （实测运行期 `0xC0000005`）。
- **替换要用派生实例的实参**：`subst_type_param_deep(g, t->base_type, t)`——
  基类类型里的 `T` 要用**派生实例已经替换好的实参**再替一次，不能用声明处的
  裸 `T`（浅替换只认裸 `T`，`List<T>` 这类嵌套实参会停在擦除态）。
- **注册必须早于布局计算**：结构体槽位按已注册实例的最大 ABI 尺寸加宽
  （`generic_field_slot`），而结构体 body 一旦设定不可再改 → 漏登记的实例会
  事后把槽位撑窄，按值内联的字段就会踩到相邻内存。
- **坑出处**：2026-10-20 实测链式泛型基类（`Validator<Signup> : Plan<Signup>`）
  的基类方法读字段拿野指针。IR 对照：修复前只有 `Plan_ctor`/`Plan_Add`/
  `Plan_Count`（全是擦除版），修复后多出 `Plan_ctor$string`/`Plan_Add$string`/
  `Plan_Count$string`。回归用例：conformance 里的"泛型基类值类型字段"用例
  （非泛型派生类 / 泛型派生类 / 基类具体实例共存 三条路径）。
- **深度上限**：基类成环（理论上不该出现）用深度上限 16 兜住，递归不会无限展开。

## 6. `--emit-ir` 的产物必须自述目标特性

- **编译器的后端档位 ≠ 消费方的默认档位**：编译器建 TargetMachine 时选的
  CPU/特性（如 x86-64 + sse3…avx2/fma/bmi）是**编译期**决定的；把
  `--emit-ir` 落出的 .ll 文本交给外部工具（llc 等）时，消费方默认按
  generic CPU 处理 → 图里残留的宽向量类型（256 位）拆不开 → 后端 fatal
  error。**zanc 自己出的二进制是对的，坏的是给外部消费的 .ll 文本。**
- **IR 里没有这层信息**：文本 IR 不带 target-cpu/target-features，函数级
  `attributes` 与 module flags 在 LLVM 20 的 llc 上都不作为合法化依据。
- **落地形态**：IR 头部写注释自述（`; zanc-target-cpu:` /
  `; zanc-target-features:` + 消费方该用的后端命令行），同时往 stderr 打
  同一条提示。实测：按提示带 `-mcpu/-mattr` 消费同一份 .ll 即通过，不带
  仍 fatal error。
- **别用"先跑一遍 opt 优化再喂后端"绕过**：优化器会把死函数和冗余结构一起
  干掉才让后端过，编译器自己产出的 IR 仍然过不了自己的后端——那是掩盖，
  不是修复。
- **坑出处**：2026-10-20 实测（256 位向量路径在 generic CPU 下触发
  `Do not know how to split this operator's operand!`）。

## 7. 运算符重载：一元与二元同名，靠形参个数区分；重载结果是"拥有型临时值"

- **一元与二元重载同名**：解析器把 `operator -` / `operator +` 一律映射成
  `op_sub` / `op_add`，一元与二元靠**形参个数**区分（重载是 static 的：1 个
  形参=一元、2 个=二元）。**重载解析的探针里实参个数决定选中哪个**：二元路径
  的探针带 1 个显式实参（+1 接收者），一元路径的探针**不带实参**。照抄二元
  路径的探针会把一元重载判成 arity 不匹配而落回内建算术。
- **一元运算不能复用内建算术的 codegen 路径**：内建一元负号是对**整型**做
  `neg`；落到类/结构体上就是对指针做 `sub` → LLVM 校验失败（"Integer
  arithmetic operators only work with integral types"）。类/结构体上的一元
  运算必须**先查重载**，没有重载就报人话诊断（fail-closed），不能默默当 0。
- **重载的接收者既可能是"值"也可能是"槽位指针"**（`new` 表达式返回槽位
  地址）：按值传参前要 load，否则把指针塞进调用里，LLVM 校验直接失败。
- **重载结果是"拥有型临时值"，必须在拥有型临时值登记表里登记**：表达式产出一个
  新对象时（调用、`new`、二元重载……），消费方（赋值、传参）要按转移/释放
  处理。没登记 → 赋值时不转移所有权 → 重载里 new 出来的对象漏一条引用
  （leakcheck 变体直接红）。**新增任何"表达式产出新对象"的路径，都要在这张
  表里登记。**
- **坑出处**：2026-10-20 修一元 `operator -` 重载被误编译成指针减法时踩到：
  重载调通了但漏一条引用——二元路径在拥有型临时值表里有登记，一元没有。
## 8. 内建转换特判必须按静态类型分流：「指针」不等于「字符串」

- **只有 `string` 能当 C 字符串读**：编译器内建的转换/格式化特判
  （`Convert.ToString` 等）里，"实参是指针" **不等于** "实参是字符串"。类实例、
  数组、委托、`object` 在 LLVM 层都是 `i8*`，跟 `string` 长得一模一样，只能靠
  **静态类型**（`infer_expr_type`）区分。
  - 坑出处：2026-10-20 实测 `Convert.ToString(<类实例>)` 会拿 `strlen` 去量
    对象指针——对象头里的指针字节被当成文本，一路扫到进程映像里的某个 0 字节
    为止：程序打印出了进程里的符号名（`PostQueuedCompletionStatus`），并以
    0x80000003 崩掉。**这是越界读 + 内存信息泄露**，不是"输出不好看"。
- **结构体不能落进整数格式化分支**：`Convert.ToString(<结构体>)` 此前落进
  `emit_itoa_into`，生成 `call i64 @__zan_itoa64(ptr %s, %struct.Pt %v, i32 0)`
  ——形参类型不匹配，LLVM 校验失败（"Call parameter type does not match function
  signature"），编译直接死在代码生成阶段。
- **动作**：内建转换/格式化特判一律先取实参的**静态类型**再分流：`string` →
  拷贝；数值 → 格式化；**类 / 结构体 / 数组 / 委托 → 报人话诊断
  （fail-closed）**，不要"猜一个能编译的路径"。
- **只在能证明类型不对时才拦**：静态类型推不出来（类型参数、泛型实例化等）
  时允许退回旧路径——否则 `Convert.ToString(T)` 这类泛型代码会被误伤。
- **`object` 是特例，只能放行**：它是带标签的引用，编译期看不出里面装的是
  字符串还是类实例；而 `object` 上**连通用 `ToString()` 都调不通**
  （"this call could not be resolved to any callable"），所以没有正确的
  实现可选。放行 `object` 的代价是它仍按 C 字符串读：里面装的是字符串时
  结果正确，装的是类实例时仍会越界读。治本要等 `object` 的通用 `ToString`
  或把 `Convert.ToString` 声明进 stdlib（见 TASKS.md A443 / A444）。
- **配套事实**：这类内建特判是**编译器自造的接口**——`stdlib/System/Convert.zan`
  里没有声明 `ToString`，`src/compiler_c/builtin_api.c` 的 `members_convert` 里
  也没有（补全符号索引 `zanc --emit-symbols` 因此补全不出 `Convert.ToString`）。
  公开面该住在 stdlib，别住在编译器里。
## 9. 内建数值 / 文本特判同样必须先判静态类型——`sitofp` 与 `atoi` 一样会咬人

- **数值特判不能"先转再问"**：`Math.Sqrt/Sin/Cos/Tan/Log/Exp/Atan/Asin/Acos/
  Abs/Max/Min/Pow/Floor/Ceiling/Round` 这族内建在 C 宿主里是"把实参转成
  double 再调 libm"。若转换发生在类型判定**之前**，类实例（LLVM 层是
  `i8*`）会被喂给 `sitofp i64` → 造出 `sitofp i64 i8*` → **LLVM 校验失败**
  （"LLVM verification failed"），用户拿到的是一句完全看不懂的话。
  - 坑出处：2026-10-21 实测 `Math.Sqrt(<类实例>)` 就是 "LLVM verification
    failed"；`Math.Max(<类实例>, 1)` 同样炸——**双参特判尤其危险**：两个参数
    必须**分别**判，写成 `!(isInt(a) && isInt(b))` 会让"一个指针 + 一个整数"
    整条溜过去。
- **文本解析型内建只接受字符串**：`int.Parse` / `double.Parse` / `long.Parse`
  / `...TryParse` 的实参必须是 `string`；传类实例时旧路径会拿对象的
  **首字节**当 C 文本去 `strtoll`（扫描很短所以不越界，但**静默返回 0**——
  比崩溃更难查）。`Convert.ToInt32/ToInt64/ToInt/ToDouble` 接受字符串**或**
  数值，判定口径不同，要写成**两个独立谓词**
  （`type_is_text_arg` / `type_is_textual_or_numeric`），不要复制成两份
  类型清单。
- **诊断文案里的 `%s` 必须配字符串指针**：`zan_diag_emit` 走 printf 语义，
  写 `'%s'` 却传 `(int)name.len` 会让 printf 把**长度当指针**解引用 →
  访问冲突（0xC0000005）。带长度的字符串一律用 `'%.*s'` + `(int)len, ptr`。
  - 坑出处：2026-10-21 自己写 `Convert.ToDouble` 诊断时踩到：`%s` 配 int 长度，
    编译器自己崩在诊断打印上。
- **纯 Zan 主干守卫须落在分派入口**：`src/compiler/Sema/TypeChecker.Builtins.zan` 与
  `src/compiler/Mir/MirLowerer.Ops.zan` 处理 `Math.*` / `Convert.*` 时守卫同样须落在
  **分派入口**，不要只补某一个分支，防止非法实参生成错误 IR 或运行期错值。

## 10. 源文件里的裸 NUL 字节会让 ripgrep 静默跳过整个文件

- **症状**：搜索某个函数时，ripgrep 对该文件返回 **0 命中**，或只吐一句
  "binary file matches" 而不给行号与上下文——看起来像"这个函数根本不存在"。
  根因是文件里混进了**裸 NUL（0x00）字节**，多半是手写注释时把 `\0`
  写成了真字节。
  - 坑出处：2026-10-21 在 `src/compiler_c/irgen_call.c` 的注释
    「无 \0 范围内的切片」里写进了真 NUL，ripgrep 随即把整个
    `irgen_call.c` 当二进制跳过——"这个守卫写在哪个文件"直接落空，
    一度让人以为守卫不存在。
- **动作**：注释里要写 NUL 就写**转义** `\0`（两个字符），不要写真字节；
  怀疑文件被当二进制时用 `rg -a` / `grep -a` 复核；写完源码后顺手扫一遍
  裸 NUL 再提交。

## 11. 调用实参的所有权：正常路径与异常路径必须用同一套判定

- **契约**：调用实参里的"拥有型临时量"（`new` 出来的对象、lambda 闭包、
  临时集合……）归**调用方**所有——调用正常返回后由调用方释放
  （`emit_release_owned_call_temp`），调用**抛异常**时由异常展开器释放
  （入栈的 EH 临时槽）。两条路径判定的是**同一批对象**：判定不同源，
  就会有一边漏放，表现为 `zanc --check-leaks` 报
  "captured local / closure" 或 "N object(s) still reachable at exit"。
- **坑**：早先实参的 EH 入栈判定要求 `infer_expr_type(arg)` 非空
  （`at && is_rc_managed_type(at) && … expr_yields_owned_rc_value(…)`），
  而**裸 lambda 没有自然类型**——推断出来是空的，于是 lambda 实参在异常
  路径上根本没入栈：调用一抛，闭包连同它捕获的局部（堆 cell）一起留在
  堆上。正常路径却认它（`emit_release_owned_call_temp` 先判
  `expr_yields_delegate_value`），两边判定不同源。
  - 坑出处：写一个"注册回调、重名注册时报错"的测试辅助层时，把捕获了局部
    变量的 lambda 交给注册函数，注册函数在重名时抛异常——conformance 的
    leak 轮当场报出 2 个对象泄漏（`captured local` + `closure`），最小复现
    只要 6 行：把捕获了局部变量的 lambda 传给一个会抛的方法即可。
- **动作**：判定收口到一个共用谓词（`call_arg_is_owned_temp`），正常路径与
  EH 路径都调它；委托值**不能**拿推断类型当前提（裸 lambda 推不出类型），
  要走 `expr_yields_delegate_value`。
- **委托实参的 EH 槽**：委托在 IR 里是函数指针，而展开器按 **i8ptr** 取回
  闭包指针再跑它的析构，所以入栈的槽必须是 i8ptr（位转换后存），槽种类用
  `ZAN_EH_SLOT_DLG`。存成函数指针类型会让展开器的 `load i8ptr` 类型不符
  （非法 IR）；存成 `ZAN_EH_SLOT_OBJ` 更糟——`zan_rt_release_dyn` 会把闭包
  头字当成 site 下标去查析构表，读坏内存。
- **展开顺序**：EH 临时栈是 LIFO。被捕获局部的 cell 由作用域绑定持有
  （`own_box_cell`，先入栈），闭包实参后入栈 → 展开时先放闭包（闭包析构
  释放它对 cell 的引用）再放 cell，计数刚好归零；反过来就会多释放一次。
- **lambda 必须建立自身函数级 EH/ARC 边界**（2026-11-18，宿主后端已验证）：
  `emit_lambda_typed` 切走外层 lpad 栈是为了隔离宿主 alloca，但清空后必须为
  lambda 安装自己的方法级 lpad；否则 `arc_own_local → lpad_register_local`
  在 depth=0 时跳过登记，被调方法抛异常并外逃就会漏掉 lambda 的局部对象。
  在参数捕获 cell 建立前记录本函数 EH 临时栈水位，复用 `init_fn_lpad` /
  `finish_fn_lpad` 及按调用位置筛选局部的既有 cleanup；展开仅释放本函数拥有的
  局部/cell 与水位以上临时量，闭包借用的捕获不接管、不释放。正常尾部也须释放
  owned locals，再 disarm；表达式体丢弃的 owned 结果按既有临时量协议释放。
  嵌套 lambda 发码前保存、结束后恢复外层 lpad 内容与深度、catch/finally/pending、
  EH armed/循环边界、函数返回契约及 ctor/main/no-runtime 标记、locals/active cleanup、
  `this`/async frame、类型与泛型实例/方法绑定、ARC 语句深度及调试位置；不能把外层
  alloca 带入 lambda IR，也不能让内层清理作用域覆盖外层后续发码。
  主线程报告新 host 的 `case_lambda_local_exception_cleanup`（weak lifetime，覆盖
  非捕获/捕获/嵌套、参数 cell、泛型 this、正常退出及直接 throw）与
  `case_lambda_lpad_stack`、`case_delegate_callee_exception_owner`、
  `case_delegate_argument_exception_owner`、`case_async_finally_nested_lambda`、
  `case_lambda_value_return`、`case_lambda_struct_return` 全部 PASS；原消费者
  `conformance_gui_model_binding_equivalence` 严格 ARC PASS，JsonDoc 的原 leak2 归零。
  业务断言全过不能替代生命周期断言与泄漏检查；不可通过外移局部对象或关闭 ARC
  绕过缺陷。以上证据不外推为 selfhost、所有交叉目标或全部异步异常路径已验收。
- **构造路径也是调用，实参同样要登记**：类构造与结构体构造（字段初始化式）
  都是调用，实参里的拥有型临时量归调用方所有——构造函数一抛，就得由展开器
  放。早先这两条路径**只把对象压进 EH 临时栈，实参没登记**：
  `new Holder(Make(), true)`（`Make()` 返回一个列表，构造抛异常）→
  `--check-leaks` 报 1 个列表泄漏；而同样形状的普通方法调用
  `Thrower(Make())` 干净——差别就是普通方法调用路径有
  `emit_call_arg_eh_push`，构造路径没有。
  - 修法与普通方法调用路径**同源**：逐实参 `emit_call_arg_eh_push`，
    调用后**逆序** `emit_eh_tmp_pop`（EH 临时栈 LIFO：实参后进先出，
    对象槽最后弹）。`emit_eh_tmp_pop` 只弹槽不释放，真正释放仍由正常路径的
    `emit_release_owned_call_temp` 负责——两条路径做的是同一批对象。
  - 坑出处：类路径靠"对象析构顺带释放字段"把结构体路径的同类问题盖住了
    ——同一个形状换个载体就漏，测的时候必须把类与结构体分开测。
- **属性 setter 的临时接收者只清理一次**（2026-11-11 trace + 反汇编实证）：
  `expr/expr_prop.c` 的 `emit_property_setter_call` 已释放 `obj_ast/recv`；
  `ops/ops_assign.c` 的 setter 分支不得再次释放。`owner.Child.Value = v`
  中 Child getter 只返回一个 +1 临时，重复 release 会把 owner 字段仍持有的
  对象归零；后续 getter 报 stale retain。普通字段直写不经过 setter helper，
  仍须调用侧清理临时接收者。`game_pipeline_suite` 的
  `second.Clock.TimeScale = 0.0` 曾命中，新增判定器
  `arc_property_setter_temp_receiver`（修复后验证由收口会话执行）。
- **bare 自定义 getter 的 owned 判定与显式成员访问同源**（2026-11-11 实证）：
  `AST_IDENTIFIER` 若实际解析为自定义 getter，其返回值与 `this.Prop` 一样按
  owned 临时量处理，不能因语法是裸标识符就归为 borrowed；先解析 local shadow，
  局部变量遮蔽属性时仍按局部变量处理，auto property 与普通 field 的 borrowed
  规则也须保留，不能把所有裸标识符一概改成 owned。
  `emit_property_getter_call` 的 `obj_ast` 必须描述传入 `recv` 对应的 receiver，
  隐式 this 访问使用 `AST_THIS_EXPR`，static getter 无 receiver；不可把属性
  结果 AST 当作 receiver AST 传入，否则临时量清理会释放宿主本身。
  集合属性返回的 owned 临时 receiver 进入 `Contains`、`IndexOf`、
  `LastIndexOf` 特化路径时，也须配对 own/drop：调用后消费临时集合的所有权，
  不得遗漏 drop，也不能释放 borrowed receiver。
  bare getter owned/receiver AST 与上述三个方法的 own/drop 已经 probe 验证；
  `arc_implicit_property_receiver` 严格 golden 比较及 `--check-leaks --arc-guard`
  均通过，原 16 个残留已消失。InputNumber lifecycle 的 11 项严格 golden
  及同组合检查亦通过；正式 CTest 验证仍待。
  无 `-g` 时两个分配点可能共用 site 编号，不能仅凭 site/行号归因；须用
  allocation/release trace 或 `-g` 确认实际来源。本次 trace 确认 Bundle 正常，
  旧 line 75 归因来自共用 site，泄漏实际为临时集合 receiver 漏释放。
- `List.AddRange(Snapshot())` 的 source 是调用方 owned 临时量，内建展开不能绕过
  通用调用的释放协议：source 求值后复用现有 EH 临时槽，在 null/空源/复制完成
  的共同 done 点撤槽并 `emit_release_owned_call_temp`；借用局部 source 不释放。
  `case_list_addrange_source_lifetime` 覆盖 int/reference-token 临时源、空/null、
  借用源、self AddRange 与 source 抛异常；旧 compiler 漏集合及元素共5对象，
  修复后 -g/leak/ARC/strict/HARD direct 与单case正式零漏通过。

- **发布构建不能按 DTO 外形裁掉动态反射元数据**（2026-11-14 探针对照）：
  `object.GetField*` 与 JSON 的嵌套对象读取依赖分配描述符里的具体类型 meta；
  `typeof(T)` 有字段列表不代表实例能动态读值。实际发射对象 GetType/Get/Set/Invoke
  时，普通无注解、无接口、无虚方法的 DTO 也须保留 site meta 和相应发射可达性，
  不能只保留多态类。仅显式 `typeof(T)` 则只保留其递归元数据根，不开启全分配点
  元数据；预热、descriptor、legacy 表与 body-root 共用 `refl_needs_site_meta`，
  晚发现动态需求纳入冻结前固定点。`publish_reflect_ctor_demand_metadata` 同时验证
  无关类/List 的正常使用、死 GetType 不开启需求与无关字段名/hook 不进入发布 IR。
  `publish_reflect_object_metadata.zan` 在旧 publish 构建读取 Id 即失败，调试构建正常；
  修复后两种构建均精确输出、空 stderr，覆盖嵌套 int/string/bool 与对象身份。
  探针收据 `build/test-out/gui-publish-reflect-20261113T201915Z/report.json`；
  正式定向四用例 `case_publish_reflect_object_metadata`、`case_reflect_typeinfo`、
  `case_reflect_members`、`case_reflect_object_getter_ownership` 均 exit 0；冻结收据
  `build/test-out/gui-publish-reflect-formal-20261113T203716Z/result.json`，
  compiler SHA-256 `b781046c6e21abf2be53207c4c2e2b2b56a6be27656bbb7c65f4c0aa3d0c75e7`，
  `success=true`、`changedInputs=[]`。
- **反射元数据与构造调用能力分开记账**：字段/JSON 动态读取所需的 `refl_used`
  不能因裁剪构造器删除；构造调用需求从实际发射的活 `CreateInstance` 记录，死方法
  不开启需求，未知 TypeInfo 流保守保留。构造器 body root、类/List thunk 和合成站点
  共用谓词。隐式初始化器与泛型特化也能产生需求，须在死桩与站点表冻结前，将
  body、需求、metadata、方法表及站点统一求固定点，并用 ready 状态保证幂等。
  发布 IR 门禁检查无构造 thunk/死构造专用 marker；元数据查询可合法常量折叠，
  不要求物理表存在，另用运行期数量/参数 golden 验证。能力级保留不等于逐类型裁剪。
- **成员发现、签名查询和调用需求分别保留**：发布模式从实际发射的 TypeInfo 查询登记
  返回类型、参数类型、方法注解与构造签名能力，纳入发射固定点；收敛后统一投影已有
  initializer，保留方法行、顺序、名字、参数数量、flags、retkind 与 thunk，仅解除无人
  查询的签名细节。无构造查询且无 CreateInstance 才解除 ctor 表引用；调用分派不依赖
  被清除的类型字符串。投影阶段仍处理 8 槽逻辑方法记录，15 槽 TypeInfo 头部保持；
  最终输出再转为紧凑池与索引表，内部 ABI 与跨库重建要求见 `runtime-abi.md` §12.1。
  投影遇未知表形状保守跳过，不在该阶段新建站点。`publish_reflect_signature_demand_names/late` 与 IR 门禁
  验证死查询不贡献需求、名字枚举及属性读写正常、反射 hook 晚发现查询仍保留完整签名。
  `ZAN_NO_PUBLISH_REFLECT_DEMAND=1` 可关闭整组需求裁剪，供同源 A/B 与回归定位。
- **启动初始化的需求与依赖排序共用可执行图（2026-11-18 host 实证）**：
  `emit_static_init.c` 的函数图以 Main、库导出、既定特性/HTML 回调及已激活初始化器为根，
  合入反射 getter/setter、Invoke 与 CreateInstance 的间接边；元数据、调用桩和清理函数
  不能独立激活类型。新增初始化器、闭合泛型特化和反射需求都加入 body 固定点，收敛后
  用同一图从各初始化器求依赖，再按声明顺序 DFS 跳回边；字段/自动属性先于 cctor。
  普通模式的死方法诊断补发必须晚于启动集合冻结。用 `publish_static_init_demand`
  及 `_reflect` 同时验证活依赖与 metadata-only/死循环负例；普通 IR 可保留诊断体的
  字符串和零初始化存储，但不得出现对应的 `__zan_sinit_`。publish 的全 IR 负项不能放宽。
- **闭包查询复用图，不逐个 use 重新扫描 LLVM users（2026-11-18 采样实证）**：
  大型 GUI 应用编译 CPU 超过 1000 秒，三次取样两次命中旧 `sinit_reaches_root`、一次命中
  `LLVMGetBasicBlockParent`，确认重复反向扫描瓶颈。每轮只建一次函数索引和邻接表，
  公共根闭包算一次后按函数索引查询；最终排序每个初始化器只做一次 BFS，复用映射。
  IR 新增后下一轮重建，不能跨轮沿用过期闭包。修后定向 probe 不再卡在该扫描。
- **反射名字解码必须保留 managed string 的常量 GEP 偏移（2026-11-18 IR 实证）**：
  真实 Invoke 名字为 `getelementptr ([25 x i8], ptr @literal, i64 0, i64 16)`，
  前 16 字节是托管头。只递归 operand0 会把头和负载整体与八字节方法名比较，误判
  不匹配，令共享 thunk 仍调用 `dead: unreachable` 的 OnShared/OnSecond，运行退出
  0x80000003。按 GEP 源类型、常量索引及 target layout 累计字节偏移，定位聚合负载，
  以 payload 首个 NUL 截断后比较，避免尾部 padding 干扰；先判 LLVM kind 再取字符串。
  已知不匹配仍返回 0，只有无法解析的动态值返回 unknown，不能把全部不匹配放宽来
  掩盖裁剪错误。验收同时检查 thunk、实际 callee 非死桩及真实调用；表/payload 正确
  不能证明 callee body 可执行。host 反射初始化 probe 与相关 IR 门已通过；不外推自举。
- **主对象与分片对象共用发布分节策略**：对象写出前统一准备可回收节，不能只在主对象路径设置；准备时机须晚于分片规划，避免 COMDAT 改变可移动性。Windows COFF 强定义使用独立 `$` 子节和 NODUPLICATES COMDAT，保留重复强定义报错；弱运行时后备函数、既有 ODR 组、TLS 与显式特殊节保留原契约。MinGW 函数节须带 `$函数名`，才能生成独立展开信息。验证必须检查最终链接的活/死函数与数据符号，并实际运行；未定义符号可能在 GC 前报错，不能用其消失与否代替裁剪验证。
- **方法名形似事件不等于独立保留根**：发布模式通用 `On*` 调用桩与 body root 共用实际发射的 `Invoke*` 名字需求。字面量精确去重，计算名字与含 NUL 名字保守回退；死方法不贡献需求，晚发现名字须继续固定点。成员签名与 HasMethod 不随调用桩裁剪，属性和注解保留既有契约。派生反射表包含继承实例方法，声明基类即使没有自己的 metadata/site 也须参与闭包；继承访问器须按派生 owner 中的属性名识别，不能要求其声明也出现在派生成员表。`publish_reflect_invoke_demand_literal/dynamic` 与 IR 门禁共同验证死 hook 裁剪、动态回退、继承调用、晚发现调用及属性读写；冻结站点表和生成死桩的时序不变。
- **字段 TypeInfo 不证明实例方法体可达**：保留字段与方法签名查询，把实例 hook/thunk 的接收者资格另行判断；派生分配可接收基类声明的方法，动态 CreateInstance、库导出和托管 extern 返回/ref/out 维持保守契约；extern 数组元素与结构体字段须递归检查并替换闭合泛型实参，string、byte[] 和纯数值结构体不应误关裁剪。运行时 guard 的 site=0 对象仍有真实虚表 store，不能仅凭普通分配站点缺失认定无实例。回归同时验证 metadata-only 的 HasMethod 以及字段 TypeInfo 构造派生实例并调用继承 hook。
- **接口候选不能给自身制造保留证据**：发射候选时保存具体类型与闭合虚表的 instruction metadata；活性固定点只在独立分配站点、真实虚表 store 或保守回退存在时启用候选调用边。候选的 tag 比较属于观察，不能当构造证据；普通调用、委托和未知 metadata 保守处理。不能在发射时按尚未完整的 sites 提前过滤，也不能等候选 body 发出并 new 自己后再判断。用 late allocation、继承实现、闭合泛型正例和自分配死实现负例联合验证。
- **ARC 抵消只认同一 SSA 对象**：同一字段地址的两次 load 可在中间回调改写后得到不同对象，不能据地址相等抵消 retain/release；仅剥离 pointer cast 后的 SSA identity 足够。若要跨 load 优化，必须先证明内存没有被改写。分片在自定义 ARC 优化之前提取，裁剪改变函数所在模块会暴露旧优化缺陷；用弱引用生命周期与正常优化 GUI 运行验收，不能靠关闭 ARC 优化交付。
- **共享 LLVM 常量必须遍历全部 owner 判断活性**：相同虚表槽数组可被 LLVM 合并为同一常量，不能只取第一个 owning global；任一 owner 的构造器或虚表活用命中就保留方法体。递归深度耗尽及未知 owner 保守保留，避免把活虚调用变成 unreachable 桩。回归须同时包含无 override 的活派生类、未用兄弟类和真正 override，并实际执行虚分派。
- **nothrow 闭包必须把未知间接调用记为可抛**：无法解析调用目标时，仅跳过边会把
  反射、委托和虚调用 wrapper 误证为 nothrow，错误塌缩 `invoke` 后异常越过局部
  catch。回归覆盖间接反射方法、构造器和委托 relay 的捕获及 leak/ARC 清理；
  原生助手名称白名单也不能替代对其间接调用体的分析。
- **发布模式字段反射必须保持默认公开与 private 字段的既有语义**（2026-11-14）：
  `reflect_fields.c` 不能按原始 `MOD_PUBLIC` 位删除字段记录；Zan 省略修饰符默认
  public，而且既有 `reflect_members` 也要求显式 private 字段可由反射读取。
  保留静态成员/遮蔽排除，删除发布专用可见性过滤；不能给业务 DTO 补 public
  掩盖编译器差异。编辑器探针实际执行却输出 `{}`，是 FieldCount 为零，
  不是 UiDriver 未注册；保留分配 site meta 也不能代替保留字段记录。
  `publish_reflect_object_metadata` 已覆盖两类公开字段、private 字段与嵌套 JSON；
  调试/发布对照 `gui-reflect-visibility-20261113T214511Z` 均精确输出、空 stderr。
  正式四项收据 `gui-publish-reflect-formal-20261113T214533Z` 全通过、changedInputs=[]，
  compiler SHA-256 `b4b07c7899d799c52929974064974c52a43f1c046acc44e61f86b12e970814b1`。
  此处不证明发布模式的方法反射调用可达性完整；额外整例发布对照仍有差异。
- **诊断字符串缓存的键必须拥有覆盖缓存寿命的存储**（2026-11-14 红绿与正式验证）：
  `generics/generic_str.c` 的 `emit_string_literal_rc` 缓存不能直接保留调用方的
  `zan_istr_t` 的借用指针 `text.str`；guard 消息可来自重复使用的栈缓冲，内容改写后，
  缓存查找会把新消息误命中为旧 LLVM 字符串常量。入缓存时用
  `zan_arena_strdup(g->arena, text.str, (size_t)text.len)` 复制键字节并保留长度，
  让键随编译 arena 存活；不能靠改变量名、关 null guard 或调整栈布局绕过。
  最小探针中 `menuResult` 与 `editorTabs` 的 live 调用均返回 17；旧 debug/publish
  的两条 null 诊断都误报 `menuResult`，runExit 1、`FAILURES 1`，红证据
  `build/test-out/gui-guard-literal-20261113T203712Z/report.json`。修复后两模式分别
  正确报告 `menuResult` / `editorTabs`，runExit 0、`FAILURES 0`、空 stderr，绿证据
  `build/test-out/gui-guard-literal-20261113T204012Z/report.json`。
  正式 `case_null_receiver_literal_identity` exit 0；冻结收据
  `build/test-out/gui-publish-reflect-formal-20261113T204138Z/result.json`，
  compiler SHA-256 `56a16f3380c1eb4ee7f18daa29f58588fadae77c7866026baea4ee1cb9afc931`，
  `success=true`、`changedInputs=[]`。此结论只覆盖最小诊断身份回归及该正式用例。
- **反射 getter 转移已有 +1，字段读取才补 retain**（2026-11-13 正式验证）：
  `GetFieldObject` / `GetFieldString` 的 getter thunk 已转移 getter 返回的 owned
  引用，反射属性分支不得再 retain；直接字段加载是 borrowed，仍须 retain 后返回。
  多 retain 会让调用方消费后仍剩一份引用。保留 object/string 与 null 的原语义；
  `tests/conformance/reflect_object_getter_ownership.zan` 覆盖字段、自定义 getter、
  self、已有/新建/null 字符串及 object 投影，结合 weak 观察验证 owner/payload 释放。
- **委托实参求值后立即登记 EH owner**（2026-11-13 正式验证）：
  `emit_delegate_call` 每求值一个拥有型临时实参就调用 `emit_call_arg_eh_push`，
  保护它免于后续实参求值或 callback 抛异常时泄漏；正常返回先撤实参 EH 槽，再用
  `emit_release_owned_call_temp` 释放，维持 callee 槽与实参槽的 LIFO 顺序。
  `tests/conformance/delegate_argument_exception_owner.zan` 覆盖属性返回的
  CancellationToken 临时量及捕获闭包的正常/抛异常路径；借用值不得当作新 owner 释放。
  上述两项正式验收收据：`build/test-out/gui-refactor-old-targeted-20261113-043955-487017/result.json`
  （`success: true`、`changedInputs: []`），编译器 SHA256：
  `62e483dc1acc4d2fadc5bb972178c6b15066b7b4745237a2503e87f82a2667be`。
  该证据仅覆盖这两项，不替代 UiWorkScope 或整个 Gui 批次验收。

- **async native local catch 也须展开委托临时 owner**（2026-11-13 单项正式验证）：
  `src/compiler_c/stmt/stmt_try.c` 的本地 catch 必须调用共享 EH 临时槽展开，不能因
  已接住 callback 异常就跳过 owned 实参清理。async 的临时栈 mark 在每次 resume
  调用入口从当前线程 TLS 深度初始化；本次首次进入词法 try 时再覆盖为该处 mark。
  await 可能换线程恢复，不能把旧线程深度持久存入协程帧后继续使用。
  独立探针 before：`build/test-out/gui-refactor-async-probe-20261113-044829/run.stdout`
  显示抛异常路径 token retained；fixed：
  `build/test-out/gui-refactor-async-probe-20261113-045236/run.stdout` 显示对应 token released。
  `tests/conformance/async_delegate_argument_owner.zan` 覆盖未挂起与真实 await 恢复后的
  捕获回调正常返回、静态回调抛出、捕获回调抛出共六路径，并在强局部退栈后观察
  token/payload 释放。编译器 `8f7293ca` 下 `case_async_delegate_argument_owner`
  已正式通过，同 exe strict 精确 golden、空 stderr、无泄漏通过；单项日志见
  `build/test-out/gui-refactor-old-targeted-20261113-045325-830758/case_async_delegate_argument_owner.ctest.stdout`
  及同目录 `case_async_delegate_argument_owner.strict.stdout` / `.strict.stderr`。
  最终 `build/test-out/gui-refactor-old-targeted-20261113-045325-830758/result.json`
  已收口为 success true、changedInputs 空，三项正式及同 exe strict 均通过；
  编译器 SHA256 保持 `8f7293ca21a6df25713f85dbb34687c8ff77b5bee898db8f2efa98087d520c13`。
  该收据仅覆盖 async delegate owner、UiWorkScope latest/重叠 Drain 与 App 模型宿主作用域，
  不代表整个 Gui 或性能验收完成。

- **调用结果接收者的方法组也须参与签名评分**（2026-11-13 单项正式验证）：
  `MakeAction().Run` / `box.Echo(MakeAction()).Run` 的接收者是 `AST_CALL`；
  checker 与 IR 的方法组识别须按调用结果的静态类型（含泛型实参替换）评分，
  不能当未知普通值给零分而误选派生 `OnClick(RoutedEventArgs)`，丢失基类 Action 订阅。
  不以拆临时变量绕行；保留字段/属性遮蔽，接收者只求值一次，委托保活临时接收者，
  清空委托后释放。`tests/conformance/call_receiver_method_group.zan` 覆盖直接调用、
  泛型包装与显式 BindEvent 对照，并断言事件重载仍有效及 weak 生命周期。
  修前 `8f7293ca` 探针 `build/test-out/gui-refactor-method-probe-20261112T214508.890925Z/`
  记录 compile0/run1/IR0，原 IR 第2603/2819行误调 `@CallReceiverButton_OnClick`。
  修后编译器 `9e19805aef733ee812824157d59340ba0a387cb436e026e17ed07486d4bab7bd`
  的 `case_call_receiver_method_group` 正式及同 exe strict 通过，精确 golden、空 stderr；
  证据为 `build/test-out/gui-refactor-old-targeted-20261113-054856-068349/result.json`
  的该 case 条目（officialPass/strictPass true、exeUnchanged true）。整组14项仍在运行，
  不以该单项通过代替批次或整个 Gui 验收。

- **List.RemoveAt 的 owned 接收者须配对 own/drop，状态在索引求值后读取**（2026-11-13 正式验证）：
  `src/compiler_c/call/call_collections.c` 的内建展开先且仅一次求值 receiver，立即用
  `emit_intrinsic_own_recv` 登记 owned 临时接收者的 EH owner，再求值 index；完成删除后
  用 `emit_intrinsic_drop_recv` 撤槽并释放。属性 getter/调用结果返回的 +1 不能漏释放，
  借用 field/local 不能误释放；index 抛出与负数/Count 越界也须由共享 EH 协议清理。
  index 可以扩容或清空同一 List，故 count/data 必须在 index 返回后从已求值 receiver
  读取，再做边界检查与移动；提前缓存旧 buffer/count 会使用失效缓冲区或过期边界。
  保留自然 `owner.Undo.RemoveAt(index)` 写法，不能改业务为临时变量绕过编译器缺陷。
  旧编译器 `9e19805a` 红探针
  `build/test-out/gui-refactor-removeat-probe-20261112T221147.945574Z/result.json`
  记录 compile0/run1/IR0，输入及编译器/exe 未漂移；`run.stdout` 在
  `property history lists released` 断言异常后报告4个仍可达对象。该旧执行止于属性
  生命周期失败，未走完后续扩展的索引副作用路径，不能把它描述为所有路径的红证据。
  新 `tests/conformance/list_removeat_owned_receiver.zan` 覆盖属性/借用/临时调用结果、
  receiver/index 各求值一次、立即释放被删元素、保留剩余元素、undo/redo 转移、index
  抛出、负数/Count 越界，以及 index 扩容/清空后的当前状态与捕获后可继续使用。
  编译器 `de010ab40cc4cd59de6cad827e870d76dc8aeac1fcca2db32c9aed4841b44fbb`
  下 `case_list_removeat_owned_receiver` 与实际 `conformance_gui_datatable_multirange`
  均正式及同 exe strict 通过，精确 golden、空 runtime stderr、无泄漏、exe 身份不变；
  最终收据 `build/test-out/gui-refactor-old-targeted-20261113-061253-399479/result.json`
  于06:14:44关闭，success true、2/2、changedInputs 空、compilerUnchanged true。
  此验收只覆盖上述两项；属性补丁与 Designer 仍待独立验收，不代表整个 Gui 通过。

## 12. Nullable decimal：类型表示、提升运算与 pointer ABI 同源（2026-11-11 实证）

- binder 值类型清单必须包含 `TYPE_DECIMAL`；`decimal?` 应构造为带 decimal
  payload 的 `TYPE_NULLABLE`，不能误作普通 decimal 加可空引用标记，否则 null
  初始化/赋值/返回、比较与算术结果推断会一起失配。
- lifted decimal 的五算术与比较必须复用现有 decimal pointer ABI；聚合 payload
  不能传给 `LLVMConstInt` 或整数算子。仅在双方 `HasValue` 分支求值 payload，
  再用 phi 合流；事后 select 不会抑制死臂的零除/溢出。比较保留双方 null 相等、
  单边 null 不等、关系比较遇 null 为 false 的契约。
- checker/result inference、混合整数提升、复合赋值、`++/--` 和一元 `+/-`
  必须采用同一 nullable decimal 口径；复用现有 ABI/包装，保持 place 单次求值、
  prefix 返回新值、postfix 返回旧值。回归：`selfhost_nullable_decimal_lifted`
  宿主 probe 已实测 60 个 true；同时检查普通 `int?` 与非 nullable decimal 路径。

## 13. Task 方法组：类型 owner、fresh closure 与虚分发（2026-11-11 宿主实证）

- 泛型方法中把 `job.Execute` 作为委托传递时，`LowerMethodGroup` 要按显式接收者的开放类型解析声明类，捕获目标方法的 `SubGctx`。隐式 `this` 才沿当前类查找。误用外层方法的上下文会让 `new Receipt<T>()` 取到 `Work<T>` 的分配槽，导致运行时类型判断错误，字段布局不同时还会调用错误的析构函数。最小回归见 `tests/conformance/generic_method_group_receiver.zan`。
- 类型限定方法组（`Task.Run(C.Work)`）必须从 binder 的类型符号绑定候选 owner；
  识别 type receiver 后同时设置 owner，不能只改 receiver 分类。irgen 的 identifier
  表达式类型推断只查 local/field，类型名没有值类型，`expr_class_sym` 可返回空。
  坑出处：裸静态方法组已能发射，但自然写法 `Task.Run(TaskMethodGroupBinding.StaticWork)`
  仍报 E3064 unresolved Task.Run；补齐 bound type owner 后通过。保留 local/field 遮蔽。
- 新建 method-group closure 的初始 owner 必须显式交接给 Task 路径：frame retain
  后释放 fresh closure 初始引用，不能依赖原实参 AST 的通用临时量分类；裸方法名、
  静态方法组与实例方法组的分类不同。receiver 是调用/new 临时量时，闭包保活 receiver
  后还须释放 receiver 初始 owner。坑出处：仅补 frame retain 会让裸实例方法组连带
  receiver 留活；以自然裸/限定静态、裸实例、`Make().Work`、`new C().Work` 回归，
  并用弱引用检查任务完成后的 receiver 释放。
- 方法组 thunk 调用虚方法必须复用正常调用的虚分发路径（`emit_dispatch_call`），
  不能直接调用静态选中符号的 LLVM 函数；基类变量持有派生对象时，Task.Run/Spawn
  必须调用 override。坑出处：直接 `zan_call2(target)` 固定到基类实现；自然方法组
  回归覆盖基类引用上的 Run 与 Spawn，预期均为派生输出。
- 验证范围：宿主 `task_method_group_binding` 与 `task_action_owner` 各连续 8 次
  输出匹配，正式定向 CTest 2/2 PASS（6.42s）；7 个相关诊断用例此前 PASS。
  自举尚未完成 methods 方法组对拍，不将宿主证据外推为自举已验证。

## 14. Selfhost 短路表达式：私有临时列表必须在已求值路径闭合（2026-11-11 实证）

- 根因：GenBinary 的 &&/|| 创建私有 stmtTemps/stmtTempTypes，操作数中的
  EmitDelegateCallVal 会 retain callee 并 AddTemp；若合流后直接恢复外层列表，
  这些 owner 会被丢弃。数组 descriptor 与元素 dtor 即使正确，调用过的 delegate
  元素仍残留引用，WeakReference 在替换元素和数组销毁后仍报存活。
- 动作：左侧 GenCond 生成 i1 后，在发短路分支前 EmitTempReleases；右侧
  GenCond 生成 i1 后，在右侧出口、跳合流前 EmitTempReleases。仅释放实际求值
  路径的 owner；不得在未求值路径使用右侧 SSA。条件结果是独立 i1，释放载荷
  不改变条件。此法不依赖 eaActive，不能假设 async 也有 entry 临时槽。
- 列表与 phi 纪律：GenCond 本身不清临时列表；EmitTempReleases 末尾重建两表，
  所以左右两侧清理互不重复。bpre/bpost 必须在释放发射之后读取 curLbl，防止
  release helper 新增控制流后 phi 指向过时前驱。嵌套短路各闭合自己的列表，
  外层已有 owner 保留在保存的列表中。
- 验证证据：selfhost_shortcircuit_callee_owner 宿主与同一 gen1 均精确匹配
  10 行，覆盖 &&/|| 左右 callee、跳过 RHS、嵌套短路、calls=5 与清空最后
  delegate 后 payload 销毁；三个数组 ownership fixture 自举亦精确匹配。
  不将这些正常路径证据外推为异常展开或 allocator 故障注入已经验证。

## 15. Nullable 标量 rank、数组 slot stride 与 sbyte 输出（2026-11-11 实证）

- selfhost 的 nullable 标量判定必须同时要求 `ival == 0`：`T?[]` / `T?[,]` 是数组，不能只看元素名和 nullable 标记就进入标量 boxing。`IsNullableValue` 的 rank 门禁须供类型映射、存取与 ARC 分类共用；误把整个数组当 nullable 标量可造成错误 boxing、指针误解和堆损坏。
- 数组 slot stride 必须按实际存储表示决定，先判数组/nullable 再判元素名字：嵌套数组引用槽 8 字节，当前 selfhost nullable 标量 box 指针槽 8 字节，非 nullable byte/sbyte 才是 1 字节，非 nullable decimal 是 16 字节。不能让 `byte?` / `sbyte?` 依名字走紧凑字节槽；分配、descriptor、index load/store 和矩形数组路径必须采用同一 `ArrElemSize`。这些是 selfhost 表示，不可直接套成 host nullable 聚合布局。
- host nullable sbyte 的本轮错误在输出扩宽而非数组 stride：`Nullable.Value` 推断保留 TYPE_SBYTE，payload extract 得到正确 i8，但 `emit_widen_i64_for_print -> zan_iwiden` 对 <=8 位整数做 ZExt，使 -113/-7 变成 143/249。Console.WriteLine/Write 的整数出口利用表达式语义类型，对 TYPE_SBYTE 显式 SExt 到 i64；byte 保持原零扩展。LLVM i8 本身不携带 signedness，不能为修 sbyte 全局把 i8 扩宽改为 SExt；本次也未证明所有转换/格式化出口的 signedness 已闭合。
- 回归锚点：`selfhost_nullable_byte_array_stride` 覆盖 byte?/sbyte? 一维及矩形数组、null、替换、alias 与负值输出；nullable rank fixture 覆盖数组不能误进标量路径。主会话报告新增 3 组对拍 PASS、6 项 host CTest 全 PASS（7.27 秒）。nullable ARC 检查未开启：上述证据确认功能输出与本轮布局路径，不外推为 nullable box 引用计数/析构无泄漏或异常展开已验收。

## 16. 异步 GenVarDecl：捕获 cell 标准头与 lambda 目标签名（2026-11-11 实证）

- async `GenVarDecl` 的提前返回分支必须遵循普通局部声明的闭包契约：被捕获局部的 cell 统一由 `OwnedCell(pty0)` 创建，不能用裸 `malloc(TypeSizeBytes(...))`。初始化、默认 struct 初始化和其他默认初始化的 captured cell 均须覆盖；cell 的零初始化 payload 由标准分配器提供。
- 原因：closure environment 会 retain cell，lambda 访问与环境析构会 retain/release cell，async frame 的 spill 保存 cell 指针，正常退出与异常 frame cleanup 通过 `EmitCellRelease` 释放 cell。`zretain/zrelease` 读取 payload 前的标准 24 字节头 `[class id, refcount, destructor]`；裸 malloc payload 没有该头，不能混用。复用 `OwnedCell` 的 typed payload destructor，不能额外手工释放 payload 或给捕获再加一套所有权。
- async 局部的 lambda initializer 必须在 `GenExpr` 前按声明的 delegate 类型调用 `AnnotateLambda`，与普通 `GenVarDecl` 一致。否则 `Func<int>` 会生成错误的 `i8*` 返回 thunk，并把整数值 `inttoptr`；目标类型必须同时决定 thunk 定义、closure 函数指针和调用签名。
- 实证：旧 `closure_capture_async` 生成 IR 对 malloc(8) 的 captured x cell 调用 zretain/zrelease，并将三个 Func<int> lambda 生成 i8* 返回；运行退出 3221226505（0xc0000409），无 stdout。IR 契约违规已定位，未取异常栈，不将退出码单独当作根因证明。修后 IR 的 x cell 为 `zalloc(i64 8, ... @zowned_dtor_0, null)`，closure 函数指针及 `__lambda_0/2/3` 定义返回 i64，lambda body 为 `ret i64`。
- 验证边界：主会话报告修后 5 个定向用例真实 PASS（5/5），新 gen1 SHA256 为 `f224bc6d6e70963fd7405f6512a0a0f8cdc861245503ba45226e441c7a6e239b`，证据目录 `_scratch/production-array/closure-async-closeout-20261110T182512186`。这是 5 项定向收口，不是全生产 24 项重跑；不外推为所有 async/EH/cancellation 路径均无泄漏。本次只读复核新 IR，未额外构建或运行。
- 后续同源检查点：正式 fixedpoint 脚本直接执行 exit0，gen2/gen3 IR 均 28,474,342 字节且 SHA256 `b02b35372deb80cf02200f716b554341f0d71aeaa6dc387601a2540d99e64e75`；复用本轮 gen1（`1b6e49ea41a4818393c6073266b191a1e916478fbe31dab78085b63e89fd4770`）执行正式 production driver，24 行为 + 10 指定拒绝全部通过，输入前后 hash 未变。证据 `_scratch/production-array/fixedpoint-checkpoint-20261110T184252495`。均为 direct script/driver，不能写成 CTest 或 full release PASS；不覆盖后续源码变动。

## 17. Async pending return：撤销 owner 与最终结果缓存必须同源（2026-11-11 实证）

- Selfhost 返回值先 retain 并写 frame slot6，再执行可挂起 finally；finally 逃逸异常、下一次 resume 取消或 frame cleanup 必须 load → clear → 按声明类型 release。helper 显式传 retTy，独立 cleanup 生成前保存类型；正常 completion 将 owner 转给 awaiter，不能在每次 throw 时撤销，finally 内部 catch 后仍可能继续返回。替换 return 先 retain 新值再释放旧值，允许两者别名。

## 18. 异步 throw 清理 O(N²) 抑制与空 `__zan_sinit_` 裁剪（2026-11-23 实证）

- **异步 `throw` 与 `emit_async_complete` 禁止重复清理预分配帧局部及其别名**：`emit_async.c` 在进入函数体前把全部帧局部预填在 `locals[0 .. current_async_frame_local_count - 1]`，并在 `irgen_async_coops.c` 将协程根 landing pad（`catch_bb = current_async_exc_bb`、`throw_locals_base = 0`）压入 `lpad_stack`。当异步 `throw` 无更内层用户 `catch_bb`（排除 `top->catch_bb == g->current_async_exc_bb`）或走 `emit_async_complete` 时，控制流必经 `co.exc` → `co.complete` (`emit_async_complete_epilogue`) 一次性释放并清零全部帧局部；此时 `stmt_jump.c` 与 `irgen_async_pending.c` 必须以 `current_async_frame_local_count` 为 `rel_base` 下界并跳过 `frame_owner >= 0` 的帧别名释放（保留非别名局部及局部 `try/catch` 内清理）。否则 N 局部 + N `throw` 退化为 O(N²) IR（`conformance_async_throw_ir_scaling` 32→64 从 325% 降至 196%）。
- **无 `cctor` 与静态初始化器的类型省略 `__zan_sinit_` 函数但保留 `static_init_types` 登记**：`finalize_static_rc_cleanup`（`irgen_stmt.c`）依赖 `g->static_init_types` 判断哪些活跃类型/泛型实例需要在退出时释放未初始化静态 RC 字段（如 `static T Cached;`）。因此 `sinit_activate`（`emit_static_init.c`）仍登记活跃 `(sym, inst)`，仅当 `sinit_type_has_init_work` 为真时才创建/发射/调用 `__zan_sinit_*`（否则 `fn = NULL, emitted = true`），`GCTX_SLOT_SINIT_FN` 已兼容 `NULL`。定向回归 `case_generic_static_rc_cleanup` 与 33 项定向 suite（含 `publish_static_init_demand_ir` 等）全过，500 实体单函数异步+`throw` 探针 `-O0`/`-O2` 均 `--check-leaks` 零泄漏。
- 宿主 typed RVAL 还兼作 pending return 缓存。pending discard 已释放 owner 后，RVAL 可能残留旧指针；orphan 清理必须以最终 RESULT 是否交付值为准，先清 RVAL，指针结果从 RESULT 解码，聚合只在实际交付时按类型释放。不得用旧 RVAL 再 release，也不得关 arcguard 掩盖错误。
- 实证：selfhost_async_pending_result_owner 的旧 gen1 异常及取消两处 WeakReference 错误为 true；修后四路径（正常跨 Yield、finally 内部 catch、异常终结、取消）均匹配 golden。修后 gen1 c7614f9ab367a98983898b7b5e05ecd0a3d8ad07fbafec11145c49e9af7f0454，另 3 项 focused 通过。宿主普通 probe 虽绿，正式 CTest arcguard 首次报 stale release；修 RVAL/RESULT 后原 fixture 与 async_spawn_result_release 的 arcguard+check-leaks probe 和两条正式 CTest 均通过（4.79 秒）。
- 边界：独立 cleanup callback 与 finally 第二次 return 只有生成/链接覆盖；最新改动未重跑 fixedpoint 或完整 production driver。前一 checkpoint 的 fixedpoint+24行为+10拒绝通过不可冒充本次新源码结果。证据 _scratch/async-pending-owner。

## 18. 同步 pending return：handler 水位与 finally 外层 EH（2026-11-11 实证）

- 返回先求值及retain，再运行finally；预留给调用方的owner必须登记。selfhost仅同步return建立entry栈record，记录typed payload及destructor；handler武装时保存pending链水位，longjmp前摘链清槽并按类型展开。正常return摘链不release；finally内部catch不得撤销原返回，替代return须先保活新值再撤销旧值。跨函数Fail不能靠EmitExitFins之后的term判断补救。
- 全部handler（含async trampoline）保存同步链水位；不能让协程pending record跨挂起留在栈上。lambda、task action和函数入口需保存/清空/恢复编译期pending状态。复用OwnedPayloadDtor类型化释放，object字符串边界不能统一当class。此协议只登记返回owner，不代表一般同步局部变量异常展开已完成。
- 宿主同步pending槽必须登记现有owned local清理，正常交付清槽；执行离开的finally先切外层landingpad/EH上下文，并保存恢复嵌套栈条目。finally-only landingpad若同函数有外catch，原生phase1需可见catch clause，否则直接跳帧，不能靠cleanup阶段再补catch。
- 实证：旧selfhost五处class释放失败及delegate/typed-array异常撤销失败；host还有重复finally和丢catch。根修后两新fixture（23行/8行）及6邻近selfhost共8项emit/link/run全MATCH；host两新+exception_finally_paths+exception_finally_managed_owner正式CTest全PASS，4.90秒。邻近SameFrame没有原host基线，不声称本改动引入。证据_scratch/pending-return。
- 最新同步修复尚未重跑fixedpoint/27项生产driver；此前checkpoint固定点28,476,832字节一致、25行为+10拒绝全绿不能外推本次新源码。

## 19. 同步 finally 内嵌套异常不能覆盖正在传播的异常

- 原异常的对象和类型必须一起保存。同步 throw、裸重抛、catch 类型不匹配后的传播在运行内联 finally 后，只有控制流正常返回才发布原异常；finally 逃逸的新异常继续传播。不要把同步 SSA 保存方式用于可能挂起的 async 路径。
- 实证：selfhost_sync_finally_payload 旧 gen1 三次进入错误的外层 handler，新 gen1 与两个 pending-return 回归均匹配预期。另有独立探针证明普通同步局部在同帧和跨帧异常时仍漏释放；异常派发修复不等于 ARC 保活或局部 owner 展开。证据见 _scratch/sync-owner-eh-review。

## 20. 失败的 await 必须沿最内层异常清理入口展开

- `emit_async_check_sub_exc` 从子帧接管异常、清空原 owner 并释放帧后，
  按当前词法作用域进入最内层 landing pad；只含 `finally` 的块同样是入口。
  该块完成后，异步传播继续进入尚未清理的外层入口。
- 显式 `throw` 路径已用 `emit_finallys_left_by_throw` 发射清理，随后走只找
  catch 的入口。不要把两个入口混用，否则会跳过清理或重复执行。
- `async_await_exception_finally` 验证子协程立即失败和挂起后失败时，两层
  `finally` 各执行一次、顺序正确且异常载荷完整。网络回归还必须检查套接字
  关闭和池许可归还；收到预期异常本身不能证明清理已发生。

### ANF 跨 await 暂存接收者时必须区分静态类型名与实例值

- 实例接收者必须在含 await 的实参求值前暂存，保持原接收者及语言求值顺序；静态类型名不能提升成值。原生内建静态类型可能没有普通 binder 声明，应在没有 binder 符号且没有已解析用户调用符号时查询 `zan_builtin_types` 的 `is_static` 元数据，不能只凭名字或缺失符号猜测。
- 同名局部实例仍须按实例处理。回归同时覆盖 `Console.WriteLine(await Number())` 和局部 `Sink Console`：await 实参将该变量改为 replacement 时，本次调用仍写入 original，下一次调用才使用 replacement。
- 2026-11-11：`case_async_builtin_static_receiver` 与未改写的 `case_async_generic_method` 定向通过（2/2，2.81 秒）；前者完整输出为 `42`、`original:7`、`replacement:9`。这证明本次静态接收者分类与实例求值顺序，不代表所有异步降级路径已验收。

## 22. 500+ 实体 EH `-O2` 扩展性与未限定泛型静态接收者推导（2026-11-23 实证）

- **EH helper `noinline`、冷 `try.lpad` volatile release 与 guard outlining 消除 `-O2` 组合爆炸**：单函数 N 个顺序 `try` + 引用局部时，内联 `__zan_eh_tmp_push` / `__zan_eh_tmp_pop` / `__zan_eh_state_fast` 叠加 `try.lpad` 清理把 CFG 块与 TLS/SSA 数据流放大到 PassBuilder / InstCombine / CodeGen 超时（500 实体 `-O2` >120s、Peak RAM 2,246 MB）。`builtin_eh_state.c` / `builtin_eh_unwind.c` 对这 3 个 helper 标 `noinline`（Windows `tls_fallback` 也设 `noinline`）；`generic_lpad.c` 在 `cleanup_count > 8` 时保持 `try.lpad` release 为 `volatile` 防跨百块重排；`generic_guard.c` 将空指针/边界校验诊断外提为 `__zan_guard_report_merged`（`noinline` + `cold`）和 `__zan_throw_guard`；`arc_ops.c` 按 64-entry 步长做 `volatile` 屏障，并在 `optimizer.c` 给 `InstCombine` 传保守选项。实测 500 实体 EH+ARC 探针 `-O2 --check-leaks` 降至 ~39s（`optimize` 16.4s、`write obj` 20.4s、Peak RAM 501 MB），输出 `500` 且零泄漏。
- **未限定泛型静态接收者（`Box.Create(8)`）必须同时覆盖 checker 与 irgen**：`nsresolve_stamp.c` 仅在非当前命名空间时设置 `ident.is_type_receiver = true`，同命名空间 `Box.Create(8)` 的 `is_type_receiver` 为 `false`。`checker_expr_core.c` 的 `uninstantiated_generic_type_recv` 须改用 `checker_method_group_type_receiver(c, obj) == recv->sym`（同时保留泛型类体内 `Box<T>` 开放性与 `diag_host_generic_invariant_return` 的 E2024 校验）。irgen 侧 `call_dispatch.c`、`expr_infer.c` 与 `generic_discover.c` 不能因 `ident_inst_type == NULL` 回退到擦除 `abort()` 桩 `@Box_Create`：需在发码实参前调用 `infer_generic_static_recv_inst`（`lambda_infer.c`）从实参类型推导闭合泛型实例（`locals == NULL` 时用空 `local_scope_t` 兜底避免 `local_find(NULL, ...)` 解引用空指针），并在 `generic_discover.c` 用带作用域 `collect_inst_expr_scoped` 追踪局部变量/`var`/循环变量类型以收集闭合泛型实例。
- 实证：`case_generic_static_member_access`、`diag_host_generic_invariant_return`、`case_generic_open_call_template`、`case_selfhost_local_exception_owner` 及 76 项 generic/selfhost/EH/async 回归通过；未限定 `Box.Create(x)` / `var b = Box.Create("hello")` / `Pair.Of(42, "ok")` 边界探针 `--check-leaks` 零泄漏。

## 21. 泛型异步帧扫描与恢复体必须使用同一组类型绑定

- `emit_async.c` 的 `async_scan_stmt` 之前，安装当前 work item 的方法类型形参、实参和接收者实例（`w->mtps`、`w->mbind`、`w->cur_inst`）；扫描结束恢复调用者环境。帧槽类型和 ARC owner 分类必须与写入该槽的 resume 体一致。
- 扫描留在开放泛型环境时，恢复体仍可能正确写入具体引用值，却没有为该槽生成释放路径。典型形状是泛型转发器 `return await factory.Open()`，以及等价的命名局部与 `try/finally` 形状；返回值正确不代表 owner 已回收。
- 用 `case_async_generic_frame_owner` 检查结果与泄漏。独立探针使用未优化构建配合 `--check-leaks --arc-guard --strict-runtime`，三种形状都应返回 42 且无运行时诊断。

## 22. 异常态 finally 的原异常拥有者与离开入口（2026-11-11 实证）

同步 finally 暂存异常时必须接管 owned 引用：清空活动 dispatch，正常结束交回并撤销暂存槽；return、向外跳转或逃出的新异常必须释放被替换的拥有引用。内部 catch 不得释放外层暂存拥有者；同一对象的两份引用也必须独立记账。复用内部 owned local 与 landing-pad cleanup，槽和拥有标记先清空再动态析构。前向 goto 的源局部快照必须具有 arena 生命周期，内联 finally 的内部标签需有独立 scope 身份。

同步/异步内联 finally 执行时都必须隐藏正在离开的 try landing pad，否则 helper/await 子任务抛出会重入已执行的 finally。协程根入口必须先设 fin_idx=-1，再增加 lpad_depth；根入口不属于可隐藏的 try。验证同时覆盖显式 throw、抛异常的 helper、嵌套处理、同对象替换、向内/向外跳转以及 Yield 前后由 awaiter 捕获异常，并分别检查完整输出、ARC guard 与泄漏报告。进程退出 0 不能替代泄漏检查。

### await 的 async 分类必须覆盖扩展方法

- `await_target_is_async` 在没有适用实例/接口方法后调用共享 `find_extension_method`，按选中声明的 `MOD_ASYNC` 决定取帧。泛型 async 扩展的静态返回类型仍是结果类型，不能依赖 Task 类型或假定 checker 已填 resolved_sym。
- 缺扩展分类时，`await executor.ReadAsync<Entity>()` 曾落到同步 emit_expr，挂起后的返回值变成空白/垃圾整数；加分类后同步根驱动与 async 嵌套等待均返回42。判定器：`case_async_generic_extension` 和真实 SQLite `case_orm_executor_extensions`；保留同步扩展 await 的直返语义。
- 自举后端单独依赖 `ExprVal.asyncCall`（EmitAwait）；`EmitExtensionCall` 对 async 方法必须发 `i8*` 帧返回签名，并用 `AsyncFrame` 携带替换后的结果类型，不能登记为普通 ARC 临时。`PickExtension` 同样先拒绝显式泛型元数不符候选。修前同一用例输出 -1/-1/垃圾整数；局部修复并按 canonical 清单重建 gen1 后，单案差分 PASS（1 passed, 0 gaps, 0 failures），已登记 diff_cases。

## 23. 自举同步异常清理入口与线程隔离（2026-11-11 实证）

同步显式 throw、callee/guard 抛出应统一进入 try landing；catch 的同级 finally 需要不重新匹配 sibling catch 的清理入口。锁异常出口也需 landing，并在发射 monitor_exit 前退休该路径的 monitor 槽，避免外层 finally 改写退出时重复解锁；编译期状态随后恢复供其他 CFG 路径生成。用第二个原生线程取得同一把锁来证明释放，单看外层 catch 输出不够。

自举五个 EH 全局与两个 pending-return 全局必须一致使用 thread_local；异常缓冲保留对齐。协程每次 resume/rearm 取当前线程的新深度与 watermark，挂起时恢复入口深度，不能跨挂起保留本机栈记录。同步 landing 改造不代表异常 payload 已有 ARC 所有权；嵌套取消 pending return、向外跳出 finally、异步异常身份需要独立验证。对拍退出 0 仍可能漏 finally；用完整语义输出、旧新同源探针和固定点分别取证。

## 24. 同步 pending-return 的作用域、水位与 finally 索引复用（2026-11-11 实证）

替换返回 B 尚未提交时，外层返回 A 的记录必须保留；B 的 finally 抛出若被 A 内部 handler 捕获，仍须返回 A。只有标记 A 的 handler 全部退休后，才能在仍武装的 B 下摘除并释放 A，同时修复前驱链接。不能用空指针守卫掩盖失效 watermark。向外 break/continue/goto 按目标的作用域祖先取消退出的 owner，内部跳转保留；switch 只改 break 目标，不能覆盖循环 continue 目标。

记录只关联返回起源的 finally 边界；发射 finally 本体时清空 ambient syncPendingReturn，避免嵌套非 return 清理把同一记录登记到第二个边界。隐藏已完成 finally 尾部时，bodies/scopes/live/monitor 与 finActive 的数值索引必须一起保存、过滤及恢复，否则新 try 复用隐藏索引后被误认为 active，finally 静默漏执行。lambda/task 原生函数发码需隔离并恢复 pending、作用域及 clone 标签状态。

实证：原 nested probe 访问冲突 3221225477，修后 inner/1；break probe 从 2/true 变为 2/false。中间版索引碰撞 probe 退出 0 却只输出 3，修后 observe/3。最终 sync_pending_scope 的 80 行输出与弱生命周期全部匹配，8 个既有控制通过，独立 runner 两次通过；证据 _scratch/sync-exception-landing/pending-after-20261111T103048184。此结论不覆盖异步异常身份、完整 payload ARC 或普通局部异常展开。

## 25. 异步异常身份与 named catch binding 独立拥有（2026-11-11 实证）

待传播 value/type 与 bare rethrow 的不可变快照必须按嵌套活动范围保存到协程帧，不能让 entry alloca 或线程 dispatch 充当跨挂起存储。finally 正常完成恢复原 pair，replacement/return 终止不恢复。显式 throw、callee 和 failed await 统一走 cleanup landing；catch 清理不得重新匹配 sibling catch。通用 spill 可被 foreach 追加，快照撤销必须按注册身份移除，不能盲删末尾。

named binding 与原异常快照分开：初始化取得自身引用；正常、异常、return 和向外 goto 全部归还。async 先清 local/frame 再 typed/cell release，避免后续 spill 复活旧 owner；捕获变量遵守统一 cell 布局。goto 按目标 catch 范围判断，内部跳转保留，嵌套跳回外 catch 只释放离开的内层。同步 binding 同样不能借用初始化却在退出时释放。

实证：原 async probe 退出0却覆盖原异常，修后 nested/original/nested/original。中间版正确传播后暴露同步 named catch 消耗 static 异常引用，连续 replacement 发生堆损坏；binding 独立 retain 并补全出口后自然矩阵通过。identity 45行覆盖实例标记、挂起、bare、替换、cell及weak出口；自然fixture重复同一A/B且无额外keepalive。锚点identity通过不等于payload生命周期通过；中间版CTest不能冒充最终实现证据。完整异常payload协议和普通local unwind仍开放，详细身份/固定点见本次提交说明与 TASKS.md 的 B-ID 台账。

## 26. 自举异常记录转移与消费式 Task.Result（2026-11-11 实证）

异常是否活动必须由 record 的 active 状态决定，不能用 payload 指针非零替代。take 转移后清空来源，clone 必须取得独立拥有引用；已有 record 应直接转移，不能复用旧 owned 标记重新 publish。跨 catch/finally 与 resume 的 owner 链和 handler watermark 必须同时保持有效。

failed await 与消费式 Task<T>.Result 共用 EmitAwaitCheckExc：先检查 frame slot17 active，take 到 dispatch、清空旧 value/type 镜像，恢复调用者异常上下文，再用 zexc_frame_free 释放被消费帧，最后 raise。成功分支读取结果后释放一次；decimal 两字必须在释放前取出。Result 等待完成不代表成功，不能未查错误就读 slot6；每 handle 单次消费，不以重复读取要求偷换所有权协议。

实证：旧 Result 对立即失败与 Yield 后失败均返回0、跳过 catch 且 weak 仍活；修后 Wait 不消费异常、catch 内存活、catch 后死亡，成功值保持正确。exception_payload_ownership 的130行与其余三份异常 fixture 由同一 fresh gen1 验证，正式 selfhost_exception_ownership 单条通过。弱引用观察不得加强引用锚点；字符串内容/NUL/逃逸通过不代表完整分配平衡。runner 应删旧产物/通过标记，检查 LLVM、精确输出、退出码和 stderr，并对构建至子测试结束的已记录输入作前后身份比较；自动 stdlib 依赖未入清单时不得声称完整依赖闭包。固定点证明和旧版三项门结果不得冒充后续改动的固定点证据。

成功协程的终态完成也必须恢复本次 resume 入口保存的异常深度：EmitAsyncComplete 在 owner 清理与恢复后，将 asyncEhDepth 写回 __exc_sp 再 ret；挂起路径退栈不覆盖正常完成路径。否则调用方预先安装的 catch 被已返回 resume 的 trampoline 盖住，成功 await/Result 后直接 throw 会访问冲突或堆损坏。必须把 caller try 装在成功任务之前再 throw；成功之后才装新 try 会掩盖缺陷。立即/Yield×同步/异步调用×await/Result 八形旧六红两绿（async await rearm 掩盖），修后八形全绿。此例说明静态疑点需要精确控制 handler 安装顺序的实证，旧绿探针的排列不等于反证。

## 27. 自举普通局部的异常清理是 typed slot 协议（2026-11-11 实证）

局部拥有值在 materialize 后登记到统一异常 owner 链，kind3 保存 typed slot 地址和析构函数，不能保存旧 value 快照。entry 先置 null；normal exit 先 retire、清槽再 release；unwind 先摘链清槽再析构。cell 的独立 ownerSlot 也必须 entry null，不能依赖不属于 locReg 的 EA 自动初始化。异步登记必须指向稳定 frame 槽，不能指向本次 resume 的 alloca；save/reload 不得恢复已清掉的拥有值。captured await 声明要先创建 cell，再将结果写 payload，frame 槽保存 cell 指针。

所有拥有范围都要闭合，不能只检查 Block/catch：query range 每次覆盖 retain 新值并 release 旧值，结尾 retire；pattern guard false 释放绑定；switch expression 引用结果先独立保活，phi 默认值用 ZeroConst 而非仅识别 i8*。loop header、foreach 元素和 switch section 绑定均是独立拥有范围。内部跳转需按目标范围退出清理；源语言是否允许该 goto 另由宿主约束决定，不能把修好清理机制当成扩大语言许可。宿主前向 owning goto 的 E3083 必须在自举保持一致。

实证：third gen1 `ebe2ded3d5aa19596d3f47785bc030f3ef2a0fab8f6378a79ca2ad13ce333f4e` 的 46 行扩展诊断在 LLVM、exact stdout、stderr 和记录源身份检查下通过；随后 host oracle 证明其中 owning goto 应拒绝，已拆分为正例与 reject 回归，不能把原 46 行称作语言差分通过。string async 返回临时槽先 clear 再 release 后，durable 分配从 18/17 变为 18/18，11组总计134/134；临时实参在 await 挂起前的独立清理仍需下一版验证。

### await 拥有型字符串必须同时通过字符串分类（2026-11-12 实证）

- `expr_yields_owned_rc_value` 已将 `AST_AWAIT_EXPR` 归为 owned；`is_string_expr` 也必须按 `infer_expr_type` 的 `TYPE_STRING` 识别其结果，字符串比较与拼接才能消费这份拥有引用。仅补所有权分类不足以触发字符串运算路径的释放。
- 探针必须让 async producer 返回动态分配字符串；字面量的 immortal 引用计数会掩盖漏释放。修前三次短路 await 比较残留三个对象，修后 IR 比较后有对应释放，动态探针及 `--check-leaks --arc-guard` 通过。回归：`case_async_await_string_operator`、`case_mvc_session_revocation`。

### lazy RHS 的 ANF 必须在守卫内正规化（2026-11-12 实证）

- `&&` / `||` 的右支含 await 时，用帧内结果局部和条件守卫承载右支的完整 ANF；提升语句留在守卫体内，不能提前执行死臂，也不能把原始 await 留在二元运算中导致挂起前 SSA 值在恢复入口失去支配关系。
- 普通 `AST_BINARY` 的右操作数含 await 时，先求值并将左值快照到帧内局部，再正规化右支，保持左到右求值及异步修改来源前的原值。`AST_ASSIGNMENT` 的左侧是存储位置，必须排除此值快照转换。
- 回归：`case_async_await_string_operator` 覆盖 await 在左右及两侧、右支修改来源后的左值快照、live producer 调用次数与死臂；`case_async_lazy_call_args` 覆盖嵌套 lazy 表达式及接收者/实参顺序。两条正式定向用例的 golden、泄漏与 ARC 检查均通过；不外推为所有异步路径已验证。

## 28. 同步 finally 的选中 handler 传播与终止清理（2026-11-12 Windows 实证）

- finally-only 的 catch-all 可成为原生选中 handler。landingpad selector 为 0 时沿 cleanup resume；非零时必须保留原生 payload 并继续向外搜索 handler。Windows GNU SEH 上对选中 handler 发射 `LLVMBuildResume` 会回到同一帧，重复 finally 与 ARC release；`_Unwind_Resume_or_Rethrow` 在终止传播时还会直接 abort。当前选中路径用 `_Unwind_RaiseException`，返回表示传播失败（END_OF_STACK 或 unwind error），再进入已安装的 terminate handler。
- 当前函数没有外层 landingpad 不能推出调用者没有 catch；不能据此直接终止或仅特判 Main。回归必须包含 callee finally 后由 caller catch 接住，以及同函数精确匹配与不匹配 catch。
- terminate 必须先打印异常，再清空 TLS owned/exc/tid 后按原类型释放 Zan owner，避免递归终止时二次释放；原生 payload 不得当作 Zan 对象释放。随后复用正常 Main 的静态字段清理。terminate 函数体在 Main 完成静态字段发现后发射，跨函数插入须保存恢复 builder、current_fn 和 debug location。
- `sync_finally_terminal_unwind` 的直接探针以 `--arc-guard --check-leaks` 验证通过：父进程精确 PASS/exit0；finally-only、不匹配 catch、foreign native throw 三个子进程均 exit1，finally 一次且有预期诊断，捕获输出不得隐藏 ARC、leak 或 runtime error。测试用自有 fixture 根与重复进入退出码守卫；不能只依赖 Process.CaptureSafe 的 timeout。此证据限定 Windows，其他目标仍需各自验证。

## 29. 混合整数与 nint 必须保留原生宽度（2026-11-12 Windows/Linux x64 实证）

- checker、IR 类型推断与 selfhost 的数值/条件表达式提升必须一致：`long` 之后、窄整数之前保留 `nint`，并覆盖两种操作数顺序。漏判会把 `int * nint` 推成 int，使正确的 int32 回绕截掉指针高位；指针解码或 Process 捕获中的复制故障应先追值与原生指令，不能交换业务操作数绕行。
- 用高 32 位非零的加减乘、比较、嵌套表达式、混合条件表达式和 long 对照回归；`nint_mixed_arithmetic` 与完整 `sync_finally_terminal_unwind` 在 Windows/Linux x64 严格直接探针均 exit0、golden 匹配、stderr 空。保持 long 优先级、目标原生位宽和 int32 回绕规则；此证据不等于 32 位目标或 selfhost bootstrap 已验证。

### 条件委托实参的目标类型与临时 owner（2026-11-13）

- 普通 lambda 没有自然类型，lambda/null 三元式可判为 owned 却推断为 NULL；不能以缺少推断类型跳过清理。
- 从已解析形参取得 expected delegate type，交给 typed conditional；两臂递归走 emit_arg_typed，保持自然 ternary lambda。
- 显式 delegate cast 包裹 lambda/conditional 时向内传自身目标类型，其余 cast 保留既有转换语义。
- fresh/borrowed 混合臂只在 borrowed 路径补 retain，使 PHI 两路均携带一份 owned 引用；retain 后重取前驱基本块。
- 纯 borrowed/borrowed 或 borrowed/null 不补 retain、不登记 owner、不额外 release；字段/属性遮蔽方法组的规则保持。
- 仅为缺少自然类型的 owned 委托发射建立 scope 内记录，以 AST、实际 LLVM value、LLVM function 联合匹配。
- 记录不写永久 AST、不借 infer cache；normal release 与 EH 登记共享有效类型查询和 call_arg_is_owned_temp，委托 EH 用 DLG 槽。
- delegate invoke 的实参也走 emit_arg_typed；callee throw 与 later-argument throw 必须在求值后立即登记同一 owner。
- 编译器 1ce04ee... 构建通过；三模式 fixed 全过：build/test-out/conditional-owner-20261113T133228.258195Z。
- 正式四项 official+strict 均通过：conditional_delegate_argument_owner、delegate_argument_exception_owner、async_delegate_argument_owner、delegate_callee_exception_owner。
- 正式收据：build/test-out/gui-refactor-old-targeted-20261113-213312-101310/result.json。

### 分片全局定义复用模块文本，避免逐值 LLVM 打印（2026-11-13 实证）

- 分片组装慢先用 `ZAN_SHARD_TRACE=1` 区分 bodies/globals/declares/types，不能把全局打印耗时归到闭包递归。大模块上逐全局调用 `LLVMPrintValueToString` 的重复打印器初始化代价可远大于实际输出。
- 在链接属性调整后的模块文本单次索引中，另建全局记录切片表，按需读取完整记录，复用现有函数切片机制；支持跨块长行和 LLVM `\XX` 转义名，缺失/读取失败显式报错，保留 comdat/alias 拒绝和部分索引清理。不要改成跨分片跳过依赖收集。
- 同为 14 分片：`build/test-out/gui-shard-timing-20261113T221956Z` 首片 bodies=4s、globals=67s；`gui-shard-timing-20261113T222443Z` 全部 14 片的组装阶段均在 4s 时间戳内完成。该对照只证明记录的分片组装阶段提速。
- 正式 `conformance_shard_deep_refl` 收据 `build/test-out/gui-shard-formal-20261113T222542Z/result.json`：pass=true、changedInputs=[]，compiler SHA-256 `b60f8582d6e7a2de62067a4879c1b248447223a53ad0b7d75302b7b6750f8357`。

### 函数异常清理按活跃拥有者分组，不能累积所有局部（2026-11-15 实证）

- 巨型分片先流式区分函数体、globals、指令数与 PHI incoming。Gallery 首片221MB中单函数体占94%，共享函数 landing pad 有9980前驱；局部清理账本与前驱的乘积导致大量空 PHI。不能靠禁用 SROA、降优化、改分片阈值或拆业务代码掩盖根因，也不能由片段大小断言具体后端 pass 超时。
- 同步普通/泛型函数按当前有序清理集合复用 pad，键包含槽身份和完整所有权元数据；临时参数栈先 unwind，再逆序清局部，最后 resume。try/catch/finally 与 async 不套用同步函数分组。
- 活跃局部必须来自实际发码上下文，并连同函数身份保存/恢复。forward goto 在 label 补发 finally 时使用 source_locals 副本，固定函数入口表会漏清；lambda 切换也不能借用旧 current_locals。反例必须由 callee 真抛出，显式 throw 的主动清理会掩盖问题。
- async 词法 alias 通过 frame_owner 清真实帧 owner，清槽后再 release；try 异常边和正常离域分别验证。boxed cell 退场后，循环重入须建立新 cell，并从当前 owner 重取 payload/cell；逃逸闭包保留旧 cell，不能只清 payload。统一 finalize 下沉须处理两根 uses、PHI 前驱、函数身份、初始化发布顺序与剩余 use 诊断。
- switch 表达式推断结果时须临时带入 pattern 变量类型并恢复 locals，含 NULL scope；否则类型缺失回退 int 会截断指针。表达式标为 owned 时，隐藏结果槽也须登记所有权，arm 借值 retain、拥有值转交，正常 load 后清槽，异常走既有 ledger，不能只修类型而留下双释放。
- `eh-active-cleanup-20261115/tests-final.log` 精确十项全部通过（4.66s），含 `exception_active_cleanup_variants` 与 `selfhost_local_exception_owner`；47项 raw 输入前后稳定，compiler `172d034a…`。最新版最大探针 Work PHI incoming 从12417降至194，普通/泛型三对象严格逆序释放。覆盖 goto、初始化抛出、循环、借用参数、闭包逃逸及再次挂起；这些证据不代替应用发布、实窗或帧预算验收。

### 方法组目标传播与递归委托值表示（2026-11-15 定向验证）

- 字段 initializer、对象 initializer 与 conditional 两臂都须贯穿声明的委托目标：checker 按目标校验并标注，类型推断读取标注，IR 复用 `emit_arg_typed`；泛型字段先用 `field_store_type` 闭合。只为 lambda 传目标会让方法组退回首个同名重载；候选选择继续共用 `zan_binder_method_group`，不在消费者重复决议。
- `map_type(TYPE_DELEGATE)` 只映射 opaque value pointer；调用点与 thunk 独立构造 `LLVMFunctionType`。为值指针递归展开签名会让 `delegate void R(R next)` 在编译期栈溢出（无诊断，Windows exit `-1073741571`），不能误判成程序运行失败。
- `type_mentions_tp` 用当前路径 visited 跳过同指针环，继续检查其他分支；64 层预算耗尽保守返回 true。此项是静态防护，不是递归类型相等、替换或任意深度泛型图已正确的证明；本轮未单独隔离验证 visited 分支及预算边界。
- 主代理收据：新 host build exit0；仅定向 `method_group_target_contexts`，host/gen1 各阶段全 PASS，含递归委托赋值、`recursive(null)` 及精确 golden。该结果不外推为全量 conformance、bootstrap 固定点或全部递归泛型已验证。

## 30. Mach-O 上 thread_local 永远是一次调用（2026-11-23 Mac arm64 实证）

- `LLVMInitialExecTLSModel` 在 Mach-O 上不生效：任何 thread_local 访问都编成
  经 TLV 描述符的 `blr`（`_tlv_get_addr`），约 0.5 ns，接近一次空调用的一半。
  EH 状态（`__zan_eh_self`）每个可抛函数入口读一次，递归/小函数密集时可见。
- Apple arm64 改走 pthread TSD 直读：`mrs TPIDRRO_EL0` & ~7，再取 `base[key]`
  （`pthread_getspecific` 的实现本身）。key 惰性创建并**自检**（setspecific
  后直读必须读回同值），不符就把 key 置 -1，退回原 TLV 缓存路径——快路径不依赖
  未经验证的布局。fib(35)：48 ms → 28~31 ms。
- 判定 Apple 目标要看 `LLVMGetTarget(g->mod)`：宿主构建时 `g->target_triple`
  是空串（只有交叉编译才填），按它判平台的分支在本机构建里静默不生效。
- 量 TLS 收益别用会被内联的循环：内联后读状态被提出循环，差异为零；用递归或
  虚调用，并用 otool 确认入口序列确实变了。

## 31. 数组元素接收者的钉住只防"调用期间改写该槽"（2026-11-23 Mac arm64 实证）

- `arr[i].M()` 的接收者照例 retain + EH 临时栈压入 + release（两次原子），
  接口/虚调用热循环里占 ~8 ns/次。钉住防的是调用期间有人改写那个数组槽把
  `this` 释放掉——只有"能写数组槽或跑任意用户代码"的东西做得到。
- `zan_elem_receiver_needs_no_pin`（stmt_borrow.c）：M 的**全部**可能实现
  （静态类型所有子类 / 接口所有实现类）都是叶子体，且下标与实参只含局部读、
  字面量与原始数值运算时免钉住。窗口里没有任何代码能释放对象，所以连数组
  本身是借用的形参也安全。
- 叶子体必须带类型判：`string + obj` 会调用户 ToString，`a + b` 可能是
  `op_add` 重载，裸标识符可能是属性 getter，`x[i]` 可能是索引器——运算/赋值/
  转换只放行原始数值/布尔/字符/枚举，成员只放行 this 的**字段**。
- 调用点拿不到 AST_CALL：`g->hold_call_expr` 在 AST_CALL 分派处保存/恢复。
- 实测接口调用循环 1580 ms → 179 ms；回归用例 arc_elem_receiver_borrow 钉住的
  五种危险形态（改写自身槽、调用、属性、重载运算符、有副作用实参）在
  --check-leaks --arc-guard 下都必须通过。

## 32. 每个检查点的冷路径都内联展开会撑大全部 IR（2026-11-24 Mac arm64 实证）

运行期检查（越界/空/强转/溢出）原先在每个检查点内联展开失败路径：读
eh.top、构造 24 字节异常对象、写 EH 状态、`__cxa_allocate_exception` +
`invoke __cxa_throw`、软失败上报——每点约 20 条指令 4 个块。自举编译器
（4.6 万行）有约 1.8 万个这样的点，占 IR 约五分之一，LLVM 逐个优化、选指令。

做法：模块内一个 `internal noinline cold` 的 `__zan_guard_raise(state, vt,
msg, tid, file, line, col, msg2)`（`zan_eh_guard_raise_fn`），检查点只剩一条
call/invoke（`zan_emit_raise_call` 按 `zan_raise_unwind_dest` 选 lpad，与
`emit_raise_exception_impl` 同一规则；async 帧只认带 catch 的 lpad）。语义不变：
try 内抛出经调用点的 lpad 展开，try 外上报后返回。需先跑内联 finally 的点
（`finally_count>0`）与 wasm 仍走旧路径。

实测：IR 指令 1.78M → 1.46M（−18%），基本块 −15%；-O0 7.7s → 6.5s；-O2 峰值
内存 1171 → 917 MB。-O2 墙钟不变（67s）——`ZAN_LLVM_ARGS=-time-passes` 显示
时间平摊在整条标准管线（ISel 20%、InstCombine 12%、RA 8%），没有病态 pass：
剩下的杠杆是继续减 IR 量（内联 release、字符串拼接）与按分区并行 codegen。
规律：任何"每个点都可能失败"的冷路径，先想能否收成一个共享冷函数。

## 33. 编译慢先看"为什么拉进来"，再看 LLVM（2026-11-24 Mac arm64 实证）

一个几十行的 Gui Tabs 测试编译 90s、峰值 4.2 GB、2.5 万个函数、339 万条 IR。
前端只占 1s，时间全在 LLVM——但根因在拉入：`ZAN_PULLIN_DEBUG=1` 显示
`Zan.Gui.Charts/.../ChartController.zan because controller`。prune_scan 把
**类名**以 Controller/Dao 结尾的类当 MVC 控制器常驻拉入，而 MVC 自己
（main_synth.c `zd_class_is_controller`）按**基类链**判定。无基类的
`ChartController`（还有 Game 的 `FpsController3D`）于是把整个图表包拖进
每个 Gui 程序。改为：类名后缀只在后跟基类列表或类型参数（`:`/`<`）时才算
（宿主 prune_scan.c 与自举 main_pullin.zan 同步），直接 `: XxxController`
基类本就由 TK_IDENT 分支覆盖。gui_tabs：90s/4.2GB → 45s/2.2GB，输出不变。

排查顺序：`--time` 看阶段 → `--emit-ir` 按类名统计 define 个数 →
`ZAN_PULLIN_DEBUG=1` 找最早把无关包拉进来的那一行 `because`。

同期发现：LLVM 23 删了 `default<Os>/<Oz>`，体积档改 O2 管线 + optsize/minsize
（必须在 `zan_opt_run_passes_on_module` 内做，分片模块也走这里）；Unix 宿主
`cc` 链接行从不带发布分片对象（generated_objects），任何分片发布都缺符号。
剩余大头是开发构建为每个方法生成反射 thunk（gui_tabs 8.4k 个，占函数 40%）。

## 34. 普通构建走封闭世界：开发能反射调用的 = 发布后能调用的（2026-11-24）

`g->closed_world = publish_mode || (!-g && !库 && !ZAN_NO_DEV_PRUNE=1)`。普通构建
复用发布的按需方法体与反射可调用面；未达方法体仍生成一遍拿代码生成诊断，随后
`zan_llvm_delete_body` 删掉（保 linkage），交给死桩循环——注意 body 已释放
`param_types`，删前置 NULL，否则 double free（rc 134）。gui_tabs 45s/2.2GB →
22s/1.3GB。

切换当天普通构建即暴露两个**发布早已存在**的静默错误，教训：反射规则只在
`--publish` 生效时，它的 bug 没有测试面——让日常构建走同一规则才有覆盖：
- `obj.InvokeInt("Add6", …)` 普通公开方法：thunk 只给钩子，Invoke 静默返回 0。
  现规则：字面名被 Invoke 点到的任何方法给 thunk；有计算名 Invoke 时，再给名字在
  整个编译单元以标识符形字符串字面量出现过的方法（`refl_collect_literal_names`，
  emit 开头一次 AST 遍历、排序去重、bsearch）。Gui 的 PropSpec/DocWire 都有计算名
  Invoke：一律全给是 28s/1.8GB，按字面量池收窄后 21.6s/1.34GB。运行期纯拼接名
  不支持，方法加特性保留。用例 `reflect_invoke_computed_name`。
- 不带 `public` 的 `override`：行不导出，Invoke 落到基类行跑基类实现。
  override 继承被覆盖成员可见性。

验证坑：`run_case.cmake` 在 exe 比 zanc/源码新时**复用旧 exe**——换环境变量做
A/B 前必须 `touch build/zanc`，否则基线跑的是上一轮的二进制。

## 35. 编译器"内存泄漏"先分清泄漏、常驻与峰值（2026-11-24 Mac arm64 实证）

`leaks --atExit`（`MallocStackLogging=1`）编自举编译器只漏 36MB，几乎全是从不
`LLVMContextDispose` 的上下文——不是峰值来源。峰值用 `--time`（macOS/Linux 已接
`procmem.h`）分阶段看：自举 -O2 前端 52MB、irgen 500MB、优化 700MB、**目标文件
代码生成 1.8GB**。拿 `--emit-ir` 产物喂原版 `llc -O2` 同样 27s/2.0GB，`-filetype=null`
也一样——是 LLVM 代码生成随**整个模块**累积，与单个大函数无关（最大函数单独
`llvm-extract` 后 llc 只要 170MB），切四份每份 ~500MB。

三处修复：
- 字符串长度探测逐点内联 ~30 条指令/10 个块，改调共享内部函数
  `__zan_str_len[_arr]`（参数带 file/line/col 供空值报告）：自举 IR 1.37M → 934K，
  -O0 5.5s/594MB → 4.4s/476MB，产物 12.3MB → 8.4MB。
- 超大函数（>4000 条）加 optsize 压低往里内联：-O2 峰值再降 ~200MB，运行速度不变。
- `codegen_split.cpp`：优化**之后** SplitModule 切分、写 bitcode、释放原模块、各线程
  独立 context 重载并发射。不同于发布 shard（优化前切，丢跨分片内联，自举编译器
  实测运行慢 45%），这条路运行速度不变、输出逐字节相同；代码生成 25s → 9.7s。

验证坑：机器负载高（其他会话并行构建，load 12–16）时单次计时可差 40%，
运行速度对比必须交替多轮跑。

## 36. irgen 慢先 `sample`，别猜（2026-11-24）

普通构建切到封闭世界后 gui_tabs 的 irgen 占 11s。直觉是"诊断补发未达方法体"，
改掉后内存 1.26GB → 767MB，但 irgen 只降到 8.3s。`sample <pid> 5` 一看：
`refl_owner_can_have_instance` 占 3589/4000 样本——每个方法、每轮固定点都重扫全部
分配点与全部类基链，O(方法×站点)。改为增量索引（站点/struct 只增不减，新项各
折入一次；"vtable 被存入对象"命中后永久记真，未命中下次再查），irgen 8.3s → 1.8s。
gui_tabs 全程 21.6s/1.34GB → 11.9s/760MB。谓词从"只在发布跑"变成"每次构建跑"
时，它的复杂度问题才会暴露——同 §34 的教训。

诊断补发现仅限用户源码：封闭世界下未达的 stdlib/`packages/` 方法不再生成
（`from_stdlib`/`from_package` 看 `type_sym->decl`）；`-g` 等全量构建不能跳过——
那里补发的方法体会以 live=3 保留给反射。`ZAN_DIAG_LIB_BODIES=1` 恢复库覆盖。

## 37. 每次调用都付的税：入口 EH 簿记要按"本函数是否压过临时"省掉（2026-11-24 Mac arm64 实证）

跨语言基准 fib(40)：Zan 0.24s，C/Rust 0.18s。-O2 IR 里每个方法入口都取一次线程
EH 状态（TSD `mrs TPIDRRO_EL0` + 判空 + 慢路径）、读 `tmps.top` 存入 `fn.tmp.mark`，
递归调用全是 invoke + 落地垫调 `__zan_eh_tmp_unwind`——哪怕函数一个临时都不压。
`__zan_eh_tmp_unwind` 恒 MAYTHROW，LLVM 删不掉这套东西，连尾递归消除都做不成。

修法：`g->eh_tmp_push_seq` 在 `emit_eh_tmp_push[_slot]` 处自增；`init_fn_lpad` 记起点，
`finish_fn_lpad` 时没变就不发 unwind，并用 `eh_drop_tmp_mark` 删掉入口 alloca/store/
load 及无人用的字段 GEP 与状态取址（同步清 `eh_state_cached`/`eh_state_fields`）。
无需释放局部的落地垫只剩 cleanup+resume，LLVM 折成普通 call。依据：本帧 mark 之上的
临时只能来自本帧——压过临时的被调帧各自回卷，没有函数级落地垫的帧（async 体）由
awaiter 或最近的 catch 回卷到更低的 mark。fib 0.24s → 0.18s（与 C 持平），字符串
构建 0.32 → 0.30s。`ZAN_EH_FN_MARK=1` 恢复旧行为做 A/B。

连带暴露：macOS `CLOCK_MONOTONIC` 只按整微秒走，而 `Stopwatch.Frequency()` 报
1GHz——调用变快后 `case_bench_suite` 的"measured time is positive"大概率读到 0。
Apple 上改用 `clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)`（41.7ns 分辨率，含睡眠）。
测试"变快后才失败"先怀疑测量工具的分辨率，别回退优化。

## 38. 构建缓存：计时先关缓存；按模块字节做键要先读回（2026-11-24 Mac arm64 实证）

zanc 默认开 LLVM 后端缓存（`docs/BUILD_CACHE.md`）：优化前模块与最终模块的 bitcode
哈希命中时直接取优化结果与目标文件，`--time` 里 optimize/write obj 几乎归零。
**给优化器或后端做 A/B 计时，一律加 `--no-build-cache`**（或重建/`touch` zanc——
二进制 mtime 在键里）；`--time` 末尾的 `build cache:` 行能看出这次是否命中。

键只认"闭世界、泛型、反射决定完之后的模块字节"，不重做任何决策，所以正确性不靠缓存
理解这些规则。踩过的两个坑：
- **bitcode writer 不是模块语义的函数**：同一个模块，优化后在内存里直接写，与读回后
  再写，字节不同——函数内符号表按 StringMap 的插入历史排序，`mustprogress` 读回时被丢。
  未命中路径存档后必须**改用读回的模块**继续，下一次构建的对象键才对得上。
- **结构体类型名在 LLVMContext 里**：读进 irgen 同一个上下文，同名类型会变成
  `String.1`，字节又不同。存档前把结构体类型去名（优化后没有按名找类型的代码）。
- **优化之后 `irgen.mod` 是另一个模块**（命中换入缓存模块，未命中换入读回模块）。
  优化后跑的代码只能按名字找函数/全局（`LLVMGetNamedFunction`），不能用 irgen 缓存的
  `g->rt_*`、`g->functions` 等 LLVMValueRef——那是悬垂指针，不崩但判断静默出错
  （实例：`zan_strip_unused_co_sched_init` 用 `g->rt_co_sched_init`，缓存构建不删调用，
  exe 比关缓存大 38 KB，`build_cache_memo` 的"关缓存产物相同"抓到）。
验证三件套：冷/热/`--no-build-cache` 三次产物 `cmp` 逐字节相同；用例 `build_cache_memo`。

## 39. 内联后才相遇的 retain/release 要在内联后消（2026-11-24 Mac arm64 实证）

`Make(i).Get()`（Make 返回静态字段，+1）100M 次循环 1.0s，换成局部变量也一样——
不是临时栈的锅：每轮两次原子 retain/release。早期 `zan_opt_arc` 在内联前跑，
retain 在 Make 里、release 在调用方；内联后 retain/release 自己也被内联成原子
指令，没人能配对。做法：主管线期间 `zan_rt_retain/release[_dyn]`、`zan_rt_str_*`、
`__zan_eh_tmp_push/pop` 加 noinline（记下原 alwaysinline），管线后：
1. push(v)…pop 同块且窗口无可展开调用 → 删（临时栈条目只在展开时读）；
2. 同块 retain(x)…release(x)，窗口满足 `is_safe_arc_intermediate` 且**不含任何
   异对象 release**（B-ID96 别名规则，同早期 pass）→ 删；
3. 软空守卫形态：retain(x) 在 B 末尾，B 分叉到冷报告块 T 与合流块 S，S 里
   release(phi[x,B][scratch,T]) 或 release(x)：删 retain，T 顶部补回 retain，S 改
   release 一个 B 边为 null 的新 phi；
4. 恢复原内联属性，跑 `cgscc(inline)` + 轻量清理。
结果 1.0s → 0.03–0.11s，`--publish`（-Os）同样受益。

踩坑：第 4 步一开始给所有助手加 alwaysinline，把原本冷路径上外联的大 release
全内联了，自举编译器 54s/1.6GB/8.3MB → 160s/4.2GB/23MB。必须恢复**原**属性交给
代价模型。真实程序命中少（自举 17 对、gui_tabs 29 对），收益集中在 getter/属性
链热循环；编译时间与产物大小不变。

另：`selfhost_diff` 的 firebird_wire 5s 超时在机器 load 25+ 时必然抖（3s user
→ 5–6s wall，无界空闲链版本同样超时）；先看 user 时间再下结论。owner 节点
缓存深度改存在空闲链头节点里，少一个 thread_local（Mach-O 每次访问都是
`_tlv_get_addr`）。

## 40. 对齐 C 先建对照基准，再逐项拆因（2026-11-24 Mac arm64 实证）

`_scratch/bench_suite/`（Zan 与 C/C++ 成对、`run.py` 比 user+sys）一次找出 7 个
差距。先用 `--no-runtime-checks` 把"守卫"与"其余"分开，再对 C 侧做反向实验
（`-ffp-contract=off`、`-fno-strict-aliasing`、把常量 n 改 volatile、结构数组改
指针数组）定位到底是哪一个语言/编译器差异——比读汇编猜快得多。

- **委托调用 10×**：每次经 Func 形参调用都 retain 闭包 + 临时栈 push/pop
  （两次原子 + 两次 TSD 查找）。形参/局部若函数内从不写、不按 ref 传、不被
  lambda 捕获（`body_writes_ident` + 按名 `local_is_lambda_captured`；形参没有
  binding_decl，按名构造 AST_PARAM 查即可），槽位自身的引用保证闭包存活，
  省掉整套簿记：1.48s → 0.15s（= C 函数指针）。
- **nbody 去守卫后仍 2.2×**：C 加 `-fno-strict-aliasing` 正好慢到 Zan 的水平——
  缺 TBAA。`emit_field_ptr` 给字段地址打 `!zan.fo`（字段字节偏移），`opt_tbaa.c`
  在优化前把它转成 load/store 的 `!tbaa`。按**偏移**而非类做键：不同对象不重叠，
  派生类前缀布局相同，同对象不同偏移的标量字段不重叠——这三条成立就安全；
  显式布局（可重叠）、聚合类型字段、访问类型≠字段类型一律不打（不打=与谁都
  可能别名）。0.79s → 0.41s（= C 指针版）。`ZAN_NO_TBAA=1` 做 A/B。
- 内联后 ARC 收尾扩到跨循环区域：`Body a = bs[i]` 的 retain 在外层、release 在
  内层循环之后；区域内无调用/指针存储/异对象 release、所有路径都到 release、
  区域块只从区域内进入，才可消。
- 守卫（软失败 phi(x, scratch) 让 LLVM 无法证明非空）、Dictionary、Array.Sort、
  分配器是独立根因，各自另开任务。

## 41. 发布档提速与优化并行：切在内联之后，别切在内联之前（2026-11-24 Mac arm64 实证）

`--publish` 比 `-O2` 慢有两个独立原因，要分开量：默认 `-Os`（全函数 optsize）和
优化**前**分片（shard，跨分片不内联）。自举编译器编自身（CPU 秒，同一时段）：`-O2`
3.54；旧 publish 4.28；publish 不分片仍 `-Os` 4.37；publish `-O2` 仍分片 4.49。
修法：publish 默认 `-O2`、不再默认分片（`ZAN_SHARD=1` 仍可显式开，换内存/编译时间），
产物与 `-O2` 同速（12.8–13.2G），代价是体积 4.6MB → 8.1MB、编译 22s → ~34s、峰值
~1.4GB（整模块内联本身就要 ~600MB，分片的 ~400MB 做不到）。

优化并行（`codegen_split.cpp`）：`buildPerModuleDefaultPipeline` = 模块化简半段
（CGSCC 内联 + 函数化简，需整模块）+ 模块优化半段（向量化/展开/收尾，函数局部）。
优化阶段只跑前半段，后半段随 SplitModule 分区在各线程里跑完再发射。两段拼起来与
`default<O2>` 逐函数相同（`ZAN_CODEGEN_SPLIT=0` 下对比 `otool -tv`）。优化阶段
22.4s → 18.5s，总 30.5s → 27.6s（交替 5 轮取最小）。坑：
- 分区后半段末尾的 GlobalDCE 会删掉本分区不再引用、但别的分区还在引用的
  `linkonce[_odr]` 定义（虚表）→ 链接缺符号。切分前把它们改成 `weak[_odr]`。
- 节准备（Apple fast-alloc 改名 malloc→zan_mem_*、COFF 函数节）必须在后半段之后，
  改为每分区优化完回调 `zan_irgen_prepare_object_sections`。
- 需要整模块的 pass 只能放在两半之间：§39 的内联后 ARC 收尾要把 ARC 辅助函数再内联
  回去，分区里它们只是声明，所以它跑在前半段之后、切分之前。
- 构建缓存（§38）缓存的是前半段后的模块：键里区分"后半段待跑"，命中时用
  `zan_opt_plan_finish` 恢复同样的待跑状态，否则命中会静默跳过后半段。

ThinLTO（试过，没落地）：llvm-split → 各分区 `thinlto-pre-link<O2>` → `llvm-lto2`
进程内后端，编译 ~16s，但产物指令数 +17–22%、cycles +6%；调大
`-import-instr-limit` 更差。整模块化简贵（单独 opt 24s，而 12 个分区各自化简合计
<10s）恰恰因为跨分区内联多——这正是运行速度的来源，ThinLTO 补不回来。

度量坑：同一份 IR 只换代码布局（不同切分份数）的自举编译器，`time -l` 的
instructions retired 就能差 10%（程序行为依赖地址）。单个二进制 A/B 无效：每种
配置至少编 3–4 个不同切分份数的二进制、各跑多轮取均值；机器负载 >20 时 wall time
没有意义，用 cycles。

## 42. 排序与 List 循环：先看算法，再看检查（2026-11-24 Mac arm64 实证）

- **先拿 C 移植版对照**：`Array.Sort(int[])` 慢 C++ 3×，看着像代码生成问题，其实
  把 Zan 的内省排序逐行抄成 C 也是 0.29 s——关掉运行期检查的 Zan IR 已和 C 一样
  干净。差距是算法：libc++ 对算术类型用位图分块划分（BlockQuickSort），比较
  结果不再驱动分支；随机数据上 Hoare 划分每元素一次误预测。改成 64 元素一块、
  位图记"放错边"、`TrailingZeroCount` 成对交换后关检查 0.09 s = C++。
  等值元素要单独处理（左邻枢轴不小于本层枢轴 → "等于归左"划分并跳过整段），
  否则全等/少值输入退化成 O(n²)→堆排序。
- **`List<T>` 窄槽宽度标签检查是 List 循环的主要开销**：每次特化访问先读表头
  esz、不等就调 `__zan_list_repack`。这条冷调用留在循环里，LLVM 只能每轮重读
  标签/数据指针/Count，循环也无法向量化（关检查 0.11 s，去掉检查 0.02 s）。
  `list_width_hoist.cpp`（主管线后）：循环里所有调用都不可能把表改成别的宽度
  （只认识的运行时助手、只读调用、同宽 repack）且检查块支配全部回边/出口时，
  前置头里查一次、循环内分支折成直通，再跑 licm/gvn 清理。切分管线下放在两半
  之间（后半段只有 LICM 没有 GVN，不先清理收益归零：0.14 → 0.09 s）；整管线
  路径放在管线后并补跑 loop-vectorize（关检查读循环 0.11 → 0.03 s）。
  提前 repack 语义不可见（只改槽宽不改内容），所以只需保证 lp 在前置头有效。
  出口到 `unreachable` 块（OOM puts+exit）不算活出口，否则 Add 循环永远不满足
  支配条件。`ZAN_NO_LIST_HOIST=1` 关断；回归 `codegen_list_width_hoist`。
- LLVM 23 删了 `Instruction::Br` 并废弃 `BranchInst` 访问器（拆成
  `CondBrInst/UncondBrInst`）；C++ 遍历分支形态按 `LLVM_VERSION_MAJOR` 分两套写，
  建无条件跳转用 `IRBuilder::CreateBr`（各版本通用）。
- 数组长度 load 带 `!range [0, INT64_MAX)` 后，InstCombine 把 `idx<0 || idx>=len`
  并成一次无符号比较。`!invariant.load` 实测几乎无收益，且数组释放后同址复用
  会违反其语义，不加。
- 剩余差距（开检查 1.5×）是每次数组访问的软检查：冷路径 `__zan_guard_raise`
  会返回（try 外 soft 报告后继续），不是 noreturn，LICM 提不出长度、也做不了
  区间检查消除。要再收需要编译器做循环级越界检查消除，不是改排序写法。
- `List<string>` / `Comparison<T>` 排序慢 C++ 4×，改走数组测不出收益：交换路径
  每次 retain/release（数组内交换本应 ARC 中性），比较是调用——是 ARC 层面的事。
- 机器 load 20+ 时只看 user 时间、A/B 交替跑取最小值；`sample` 在本机取不到
  调用图，用 `objdump -d` 看热循环指令数更可靠。

## 43. 软失败暂存、构建缓存与 ARC 消对的安全边界（2026-11-24）

- **软失败暂存**原是进程共享的 4 KB 静态区：线程 A 经空对象写入的值线程 B 能读到
  （新用例 `soft_scratch_isolation`，旧运行时打印 111），字段偏移超过 4 KB 直接写坏
  相邻静态内存。改为每线程惰性映射 [保护页][头+1 MiB][保护页]；线程退出时**清零回池**
  而不是 unmap——逃逸进暂存的指针（如空对象字段的 ref）仍落在合法且已清空的内存，
  不会指向被复用的映射。`ZAN_SOFT_SHARED_SCRATCH=1` 回旧行为。
- **构建缓存**条目按输入做键、读回直接链接——旁置摘要防不住能写目录的人。安全前提
  是"只有本用户能写"：`backend/` 0700、条目 0600、父目录须本人/root 所有且他人不可写
  （粘滞位除外），读前逐条确认属主与权限，不满足即未命中重建。
- **内联后 ARC 消对**只在同线程推理；源自 volatile/atomic load 的对象（无锁发布）一律
  不消。Zan 没有 Volatile/Interlocked，同步靠锁（调用）——调用本就截断窗口。

## 44. 内联后 ARC 区域：遇到不安全点就地补回 retain，别整片放弃（2026-11-24）

guard 版本化后 nbody 的快循环有若干出口进带检查的原循环（含 guard_raise 调用），
区域消对原先"任一路径遇不安全指令就放弃"，外层 `Body a` 的 retain/release 留着。
改为：路径遇到调用/invoke/返回/指针存储等非 ARC 中性点时，在该指令前**克隆一条
retain** 结束此路径——此后与原程序完全一致；到达 release 的路径消掉这对。区域块
仍须只从区域内进入、不得回到 retain 所在块，补回点上限 8。nbody 带检查 0.55 →
0.44s（C 0.37）。

mandel 的 1.28× 全是 FMA：C 去掉 `-ffp-contract` 正好与 Zan 同速。只给浮点指令加
`contract` 标志不够——LLVM 先把 `zr*zr` CSE 成多用途，后端就不融合了。clang 的做法
是前端在同一表达式内直接出 `llvm.fmuladd`；Zan 在优化前（局部仍在 alloca、尚未 CSE）
把"单用途 fmul 喂 fadd/fsub"改写为 fmuladd，等价于不跨语句。`--fp-contract` 开启，
默认关（末位结果随 CPU 变，默认保持 C# 式逐位一致）。

## 45. 泛型容器的字段数组接收者别钉住：`items[i].M()` 34× → ~1×（2026-11-25）

`Box<T>.Total()` 里 `items[i].Score()`（items 是 this 的字段）每次调用都钉住接收者：
带闭包标签判定的 retain、临时栈 push/pop（两次 TSD）、"是串还是对象"的动态探测
再外联 `zan_rt_release_dyn`——late ARC 认不出这种形态，内联后也消不掉。已有
`zan_elem_receiver_needs_no_pin`（简单下标/实参 + leaf 被调者 = 窗口内无任何释放）
只认**局部**数组基址；字段读同样无副作用，`this` 由调用者保活，leaf 规则也保证
字段不会在窗口里被换掉，于是放宽到 this 的实例字段（裸 `items` 或 `this.items`）。
generic 基准 1.01 → 0.04s。非 leaf 被调者（会改写字段数组）照旧钉住——新用例
`elem_receiver_field_array` 两种都覆盖并开泄漏检查。

另记（已修，2026-11-25）：异常基准内存随抛出次数线性增长（1.5M 迭代峰值
83MB，C++ 2MB）而泄漏检查无报告——Zan 异常本体在 EH 状态里，`__cxa_throw` 的原生
对象只驱动展开，却从没人释放。所有权规则：**落地后不会再被原样重抛的原生对象，
在 landing pad 块里当场 `__cxa_begin_catch` + `__cxa_end_catch`**（`emit_eh_native_delete`，
即 C++ `catch (...) {}` 的做法）。
只有 `emit_eh_propagate_tail_lpad` 的"同步、无 catch、函数内无外层 lpad"分支
原样重抛（`_Unwind_RaiseException`/`resume`），由 `eh_lpad_reraises_native` 判定、
与尾部同一规则；其余（有 catch 的 try.lpad、catch.cleanup.lpad、async 协程根
co.lpad）要么被 Zan catch 收下、要么尾部抛新对象，一律当场删。放在 lpad 块里
天然只作用于"真有原生对象"的入口，同函数直接跳 catch（async rearm）不经过它。
不用 `_Unwind_DeleteException`：它也能释放，但 `std::uncaught_exceptions()` 只在
begin_catch 时 −1，会随抛出次数永久增长，进程里依赖它的 C++ 析构逻辑会误判。
同步 finally 用 return 吞掉异常的那一条（外层无 lpad）仍不释放，罕见未处理。
回归：`eh_native_exception_reclaim`（10 种抛出形状 ×6.2 万轮，RSS 增长 <8MB 且
uncaught_exceptions()==0；未修时 +151MB）。坑：用例模式带 `--arc-guard`，释放的 Zan
对象进检疫区永不回收，每次 `new Exception` 本身就涨 RSS——用例改抛共享对象。

## 46. foreach 不被向量化：两条管线的 List 槽宽外提差异（2026-11-25）

foreach 遍历 List<int> 比 C++ 慢 4–5×，可 `--emit-ir` 看到的循环已经向量化——
`--emit-ir` 走整条管线，正常构建走"前半段 / 分区并行后半段"，list 槽宽外提在两半
之间跑，看到的 IR 不同：
1. 修复块被跳转线程化合并了 foreach 的"集合被改"检查与元素读取，`match_check`
   要求修复块只有 `repack; br ok`——放宽为"repack 是修复块第一条"：外提后修复块
   不可达，只要入口条件是 `esz == C`，走 ok 边本来就是原程序的行为。
2. 前半段循环未旋转（头块先判"还有没有"再进体），检查不支配出口，`hoist_one`
   拒绝——零次迭代时 lp 可能无效。foreach 的预头已经读过 lp 的 Count，lp 在那里
   必然有效，提前 repack 只改槽宽，所以"预头（或其单前驱链）读过 lp"也放行。
3. 外提清理管线补 `loop(loop-rotate)`：未旋转的循环后半段向量化器不接。
foreach 0.34 → 0.05s（C++ 0.07）。教训：性能问题先确认看的是真实构建的产物
（`otool -tv` 看二进制），`--emit-ir` 与正常构建的管线不同。

## 47. 冷路径要的东西别在热路径算：guard 的 EH 状态与结构体构造标记（2026-11-25）

structs 基准（值类型 Vec 的 Add/Scale/Dot 内联进循环）2.1× C：热循环每轮两次线程
EH 状态查找（原子读 TSD 键 + mrs + 判空 + 慢路径调用，前后还有寄存器溢出）。
三处来源：
1. 每个运行时检查把 EH 状态作为 `__zan_guard_raise` 的首参传入——状态在热路径
   算好只为冷路径用，LLVM 不会把原子读沉到冷分支。改为助手内部自取，站点传 null。
2. 函数入口缓存的状态在用户都消失后仍留着：原子读与惰性初始化调用算副作用，没有
   pass 会删。`zan_opt_drop_dead_eh_state` 在优化前删掉无人使用的查找（及挂在其上
   的无用 GEP）。`ZAN_KEEP_DEAD_EH_STATE=1` 关。
3. 结构体构造器（A528）入口存临时栈顶、每个出口写回；构造体内一次 push 都没有时
   写回的就是原值。`drop_unused_ctor_mark`：槽位的读者只用来写回栈顶时，删掉入口
   读、槽位与全部写回（有 unwind 调用读它就保留）。
structs 0.34 → 0.17s（C 0.15）。

## 48. 启动开销看运行时构造函数：时区库与 /dev/urandom（2026-11-25）

hello 启动 5.9ms vs C 4.6ms。C 版只链 Zan 运行时目标文件就同样慢——差额全在运行时
构造函数。逐项计时：崩溃处理器为了信号安全在启动时就 `localtime_r` 算时区偏移，
首次调用加载 tz 数据库 0.5–5ms；哈希盐 `fopen("/dev/urandom")` 155µs（getentropy 1µs）。
改为：崩溃时间戳用 UTC（带 " UTC"），启动不再碰时区；哈希盐 Apple 用
`arc4random_buf`、Linux 用 `syscall(SYS_getrandom)`，失败回退 urandom。启动 5.9 → 5.2ms。
顺修：`zan__crash_civil` 算出的日 `dd` 从未写回 `*d`，崩溃日期恒为 01 号（编译器
"unused variable 'dd'" 警告早就指着它）。教训：给每个进程都跑的构造函数计时，
别假设 libc 调用便宜；未用变量警告要看。

## 49. 生产型负载基准：栈溢出、共享计数器钉住、await 走调度器（2026-11-25）

JSON / 文件 / 线程 / async 四项对 Go 跑出三个问题：
1. **fileio 段错误**：`StringBuilder.Append(char)` 的 i64 临时 `ch.tmp` 在使用点
   `LLVMBuildAlloca`——非入口块的定长 alloca 对 LLVM 是动态分配，嵌套循环里每次
   append 栈涨 16 字节，5×20 万次撑爆 8MB 主栈。扫语料还有约 20 处同类（反射实参槽、
   弱引用链表游标、GC 遍历、原生委托缓冲……）。`zan_hoist_static_allocas`：优化前
   （含 -O0）把所有常量大小 alloca 挪进入口块（Zan 无用户 stackalloc，全是编译器
   临时）。踩坑：`LLVMGetEntryBasicBlock` 对声明返回垃圾指针而非 NULL，先判
   `LLVMIsDeclaration`/块数。
2. **共享 `static AtomicInt` 的 `.Add(1)`** 每次两次竞争 RC 原子 + 临时栈 push：静态
   字段接收者被钉住，而 `AtomicInt.Add` 只调 `[DllImport("crt")] NativeAdd`、本不算
   leaf。leaf 扫描接受本类 crt 外部方法（入口 `zan_atomic_*`/`zan_stopwatch_*`/
   `zan_monotonic_*`、实参与返回皆原始类型）；新增 `zan_field_receiver_needs_no_pin`
   （静态字段或 this 字段 + 简单实参 + leaf 被调者）。threads 2.08× → 0.70× Go。
3. **await 一个立即完成的 async 方法** 2M 次 3.5s、内核态 4.8s：每次都经协程调度器
   派给工作线程（互斥量/条件变量/kevent/管道）。应像 C# 那样同步跑到第一个真正
   挂起的 await——另案。

## 50. 分区后端：按来源单元切模块，缓存才能跨用户编辑命中（2026-11-25 Mac arm64 实证）

构建缓存阶段 2（docs/BUILD_CACHE.md，`build_partition.cpp`）：开发构建把方法体按来源单元
（stdlib/包目录、每个用户文件）切成独立模块，各自优化、出码、按内容缓存。踩过的坑：
1. **共享助手不能带首个调用点的位置**：`__zan_str_ocmp` 惰性生成时把第一个请求站点的
   loc 写进函数体，改用户文件一行注释就让 10 个库单元（它被复制进去）全部失效。查法：
   `ZAN_PART_DUMP=<目录>` 两次构建逐单元 diff。共享助手的诊断位置要么由调用方传参
   （`__zan_str_len_arr` 的写法），要么用零位置。
2. **计数器命名**（`__zan_desc_N`、`lambda_N`、`Foo_ctor.N`、`__zan.refl.type.N`）随用户
   代码重新编号；分区器按"前缀 + 结构内容哈希"改名（三轮细化）。新增 irgen 符号若按创建
   顺序编号，单元命中率会掉——能按语义命名就按语义命名。
3. **整模块才能做的事在切分前做**：nothrow 塌缩（`zan_shrink_collapse_invokes`）把
   `__zan_`/`zan_` 前缀的**声明**当成不抛；单元里 `__zan_guard_raise` 只剩声明，在单元上
   跑会错误塌缩 invoke。单元管线用 `zan_opt_run_passes_on_unit`（不跑塌缩）。
4. **优化后检查要看到全程序引用**：外部库裁剪按"模块里还有没有这个声明"、调度器剥离按
   "zan_co_* 有没有使用者"判；剩余模块把各单元优化后仍引用的符号挂进 `llvm.compiler.used`
   （对目标文件无影响），否则会剥掉单元要用的 `linkonce` 虚表、`zan_embed_*` 定义而链接失败。
5. **一个大单元会把并行吃掉**：自举编译器全部用户代码曾是一个单元，-O2 冷构建 58 s →
   93 s；用户代码改为每文件一个单元后 70 s → 22 s，大单元先发。
6. 剩余模块里只被单元用过的局部常量/函数要在切分后立即删掉，否则剩余模块的键随单元内容变。
7. **分区暴露了 late ARC 区域消对的漏洞**（`late_try_region`）：某条路径在补偿点（如未内联
   调用的 `invoke`）结束、已补回 retain，可它的后继仍流进区域里另一条路径的 release 块，那个
   release 被删 → 每次泄漏一个引用（`case_orm_zansql` 分区后 `Mutex_Lock` 不再内联时复现）。
   规则：区域内非入口块只能由"扫描继续到分支"的区域块进入（`late_region_t.cont`）；在 release
   或补偿点结束的块不算区域内前驱。排查法：`ZAN_NO_LATE_ARC=1` 消失即锁定 late ARC，再按函数
   二分哪个调用不内联时出现。

## 51. 大型值类型的局部清零与复制（2026-12-12，Windows x64）

`--publish -O2` 的异步小程序会按需编入崩溃日志代码。日志中 4–8 KiB 的 `InlineArray` 缓冲区若按聚合值整体 `load`、`store`，LLVM 20 的 SROA、EarlyCSE、InstCombine 会展开大量元素。只改 `new` 的清零仍会留下入口初始化和临时值复制，单个 4 KiB 缓冲区的独立 LLVM 探针峰值就超过 500 MiB。

用 `ZAN_CODEGEN_TIME=1` 配合 `--time --no-build-cache` 区分建模、优化和发射。分析发布路径时保留运行库源码和链接模式，另加 `--emit-ir <文件.ll>`，单用 `-c` 会改变运行库选择。大块局部值清零用 `memset`，同类型复制用可重叠的 `memmove`，按目标布局取实际大小，避免额外对齐假设。不同类型继续走转换逻辑。回归见 `large_aggregate_copy` 和 `co_sched_lockfree_burst`。

## 52. 区分 MIR 分析开销与后端峰值（2026-12-13，Windows x64）

用 `ZAN_MIR_TIME=1`、`ZAN_CODEGEN_TIME=1` 和 `--time --no-build-cache` 分开测量。发布构建可能出现多组运行库计时，应按模块对照。`--check-only` 只覆盖部分分析，不经过完整 MIR 优化流水线。`render3d_perf_bench` 中 `ReturnBorrowPass` 曾占 MIR 优化约七成，原因是每处间接使用都重扫函数表。按符号汇总排除项时必须覆盖共享该符号的全部特化，直接函数编号只排除对应函数，闭包保留原有的两种解析。

大函数要分别量基本块数、局部变量数和跨块变量数。`FlowSafetyPass` 的入口表可用跨块变量的序号压缩，条件事实的值仍用原局部编号。常量折叠在处理终结指令后按目标局部恢复最新全局值，保留 Phi 新推导的常量。ARC 活跃性用位集时要合并每个后继的整字，未收敛不能证明跨块死亡。回归 `arc_cross_block_opt` 覆盖分处两个 64 位字的引用和泛型委托。千分支探针中 MIR 耗时显著下降，完整编译峰值却几乎没变，需单独验证检查阶段和最终产物。

Windows 上若 `common_paths_parity` 仅末尾 `é` 比对失败，先查原始 stdout 与预期文件。两者均为 `C3 A9` 时，CMake `execute_process` 的默认解码可能按控制台代码页转为 `E8 8C 85`。运行 Zan 程序并比较 UTF-8 输出时指定 `ENCODING UTF-8`，保持预期文件不变。

## 53. 单模块生成 LLVM IR 时的 MIR 生命周期（2026-12-13，Windows x64）

`CodegenOptions.ConsumeMir` 只供一次性编译使用，默认关闭。开启前先在最终 MIR 上完成原生驱动解析和 `RuntimeLocator.ScanMirRuntimeNeeds`，把结果保存在链接计划中。`ProgramNeedsIoRuntime` 位于运行时初始化器重写之前，此时的结果不能用作最终链接依据。缓存命中跳过代码生成，链接时仍从完整 MIR 扫描。用 `compiler_runtime_link_cache` 验证两条路径。

跨函数指令扫描必须在逐函数释放前完成，包括异常传播分析和 `ReflectCodegen.EnsureDemandScan`。`LowerFunction` 返回后才能释放该函数的指令列表，后续调用者仍要查被调函数的参数局部表。反射、调试信息和模块验证完成后才释放语法树、语义分析结果及局部表。链接和打包仍使用函数元数据、块数、符号表和字符串表。分片编译和 `.zmod` 声明导出保留原生命周期。

测量时同时记录进程峰值工作集和 LLVM 优化阶段的工作集。大函数在生成 IR 结束附近可能先达到峰值，提前释放只在随后的长时间优化期间显著降低占用。对比 Windows PE 时记录 COFF 与调试目录时间戳差异，分开核对依赖、诊断、二进制内容和执行输出。

## 54. 循环标量 Phi 与 ARC 区域消除（2026-12-13，Windows x64）

- 用 `--emit-mir` 检查循环外的 `retain` 与内层循环结束后的 `release`。`MirOp.Phi` 的参数池是交替的前驱块号与局部变量号，算引用次数时只读奇数位。终结指令的实际操作数直接标记为不可改名，避免逐块扫描所有局部变量。
- `ArcNeutralCallPass.InstStep` 仅放行纯标量 Phi。继续检查唯一入口、唯一闭合释放、异常清理与释放屏障。`tests/codegen/arc_neutral_region.zan` 的 `Step` 应无配对 ARC，`Evict` 覆写数组所有者时须保留，`Overrun` 仍须捕获越界。用带 `--check-leaks --arc-guard` 的运行结果和 MIR 一起判定。
- 内建 `System` 与 `System.Collections.Generic` 跨命名空间有可见性边界。修改 `BuiltinPrelude` 后要验证无标准库与自动加载标准库两种路径，后者的 `HashSet<T>` 封装字典，不能代替内建 HashSet 的覆盖。
