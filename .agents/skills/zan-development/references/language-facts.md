# Language facts — the full list

> SKILL.md §3 keeps the highest-frequency compile blockers; this file holds
> every fact: cast/`is` semantics, generics, strings, collections, async,
> numerics, and each "it doesn't compile" trap. Read it before fighting
> the compiler.

* Ternary `cond ? a : b` and type tests compose: `x is T ? a : b` parses
  as the conditional (C# rule — `?` starts the true-arm when a top-level
  `:` closes the construct). The nullable marker still wins when no `:`
  follows: `x is int? i` tests against `int?`. **Unwrap patterns are not
  supported**: `maybe is int n` (int? -> int) does not compile — test
  `maybe is int?` instead. `as` on failure yields an empty string for
  value-shaped targets, not null: check `!= ""`. （the parse
  ambiguity was fixed in zanc; the old advice to write `(x is T) ? a : b`
  is obsolete.)
* **转型失败不抛异常，静默给目标类型的默认值**：`(string)某个非字符串对象`
  得到 `""`，类转型失败同样静默。所以从 `object` 取值必须先 `is` 判类型，
  别指望"转型失败"来暴露类型不对——它会把错误藏起来。（探针实测）
* **泛型 `is T` 对字符串无效，具体类型的 `is string` 有效**：字符串装在
  `object` 槽里没有分配点元数据，运行期类型名会报成 `object`；类类型不受
  影响（`object o = new Box(); o is Box` 为真）。所以 `T Get<T>()` 里想用
  `is T` 校验字符串会误判成"类型不符"——要判字符串就在注册时记类型标签
  （`typeof(T).Name`），别指望运行期 `is`。
* **`throw <表达式>` 按静态类型走**：`catch (Exception e) { throw e; }` 会把
  具体异常类型退化成 `Exception`，外层的 `catch (MyEx)` 接不住（只接得住
  `Exception`）。要保类型就 `catch (MyEx e) { throw e; }`，或者别在
  `catch (Exception)` 里原样 rethrow——这条在"统一 catch 再抛"的包装层里
  很容易踩，会让上层再也分不清异常种类。
* **lambda 传给返回 `object` 的委托时，返回值必须显式是 `object`**：
  `Factory f = () => { return "x"; };`（赋值给委托变量）能编过，但
  `Take(() => { return "x"; })`（形参是返回 object 的委托）报
  "no overload matches"——**传参位置**的 lambda 转换比赋值位置严格，写成
  `return (object)"x";`。
* **`object` 槽不装箱值类型**：`List<object>` 装不了 int。"任意值"容器
  （参数化用例集合、异构结果表）只能收引用类型（string / 自定义类），
  要装 int 就按类型分开收。
* **委托不能装进 `object` 变量再比 null**：`object f = someDelegate;` 之后
  `f == null` 会直接 access violation 崩掉。委托要留在类型化字段里
  （`public delegate object Factory();` 这类具名委托类型可以直接用）。
* **lambda 不能是 async；异步委托只能用方法组**：`async (JsonValue a) =>
  {...}` 连解析都过不去（"unexpected token 'async' in expression"）。异步
  委托的正规写法是**具名方法 + 方法组**：`MyFn f = h.Handle;`（`Handle` 是
  `public async string Handle(JsonValue)`）——编译、运行都对。**最坑的是
  同步 lambda 赋给 async 委托**：不报错，但**调用返回空串**（实测
  `r3=` 空），静默错、还看不出错。所以异步委托一律用具名方法。
* **async 方法的静态类型就是它的结果类型，不是 `Task<T>`**（实证，2026-10-22）：
  `Task<List<int>> t = MakeAsync();` 报 "cannot convert 'List<int>' to
  'Task<List<int>>' in initializer"；把 async 调用先存进 `Task<T>` 变量再
  `await`，编译器认为 `await` 的结果**还是那个 Task 本身**（类型对不上）。
  **直接 `await f()`**（`List<int> b = await MakeAsync();` 编译运行都对）。
  推论：Zan 里 `Task<T>` 变量几乎没有用武之地——async 调用与它的结果同型。
* **未 await 的 async 调用当值用是编译错误 E2110**（实证，2026-11-22）：静态类型
  虽是结果类型，不 await 时 irgen 产出的是**协程帧**——`int n = F();`、
  `c += F();`、`return F();`、`if (!this.Can(bit))` 读到的是截断的帧指针（静默
  错值；与 `+` 组合还让 LLVM 校验失败）。server-collab 模板的 `!this.Can(...)`
  权限判断因此恒为假、拦截失效。合法形态只有三种：`await F()`（**同步方法里也
  可以**，会把协程驱动到完成）、语句级 `F();`（脱钩执行）、`Task.Spawn/Task.Run`
  实参。回归：`tests/diag/async_call_without_await.zan`。
* **`using (var x = ...)` 可用**（2026-11-22 修复，此前把 `var` 当类型名报
  undefined type）：与局部声明同口径推断，正常/异常路径都调 `Dispose`
  （`using_var_inferred`）。
* **`AtomicInt` 不需要 Dispose**（2026-11-22）：计数单元是 ARC 管理的 `long[1]`，
  最后一个引用消失时随对象释放；曾每实例 malloc 一块原生单元从不释放。跨线程
  共享时**不要**在别的线程可能还在用时自建原生句柄再手动释放——生命周期交给
  ARC（`atomicint_arc_cell`）。
* **对临时数组直接取下标会释放该临时**（2026-11-22 修复）：`new T[n][i]`、
  `F()[i]`、`F()[i].x` 曾让临时数组永不释放（`Queue<T>` 构造里的 `new T[1][0]`
  让每个 Queue 泄漏一块）。元素是**含受管字段的结构体**时数组仍按借用保留
  （取出的字段借用数组），热路径上先存局部再取（`index_temp_container_release`）。
* **每次捕获异常曾泄漏约 136 字节**（2026-11-22 修复）：catch/重抛/协程根从不
  结束 native `__cxa` 展开令牌。修复后 `std::uncaught_exceptions()` 在每次 catch
  后归零（`eh_native_token_release`）；长驻服务里用异常做控制流不再线性涨内存。
* **字符串方法是编译器内建，不在 stdlib 里**：`Trim` / `ToLower` /
  `ToUpper` / `StartsWith` / `EndsWith` / `Substring` / `IndexOf` /
  `LastIndexOf` / `Split` / `Replace` / `Contains` / `Equals` 定义在
  `src/compiler/builtin_api.c` 的 `members_string`——grep `stdlib/**/*.zan`
  找不到**不等于没有**。（同理 `StringBuilder`、`Task`、`Convert`、
  `Console` 也都是内建类型。）
* **`JsonValue.Get` / `At` 的返回值可空**：`.Str(...)` 直接串上去会被编译器
  拒绝（"'At' can return null; accessing 'Str' on its result faults at
  runtime"）。存到局部变量判空、或用 `?.`。写解析类代码时**包一层
  null 安全的取字段辅助函数**最省事（一串 `Get(...).Str(...)` 会炸出几十
  个编译错误）。
* **`JsonValue.PutJson(key, string)` 只收 JSON 串**；要塞一个已经建好的
  `JsonValue` 得用 `Put(key, value)`。把 `JsonValue` 传给 `PutJson` 报
  "cannot convert 'JsonValue' to 'string'"——`PutJson`/`AppendJson` 是
  "把一段**文本**解析进文档"，`Put`/`Append` 才是"放一个值"。
* **接口里不能有字段**（Zan 的接口只有方法）。契约要暴露"上一次失败
  的原因"就写成 `LastError()` 方法，实现类里**同时**留一个 `lastError`
  字段给"直接用这个类"的调用方——仓库既有约定（`IRetriever` /
  `IReranker` 都是这么写的）。
* **构造函数不能 `this()` 链式调用**（实证，2026-10-27）：在构造函数体里
  写 `this();` 报 "this call could not be resolved to any callable (no
  method, delegate, operator or builtin matches)"。想复用初始化只能
  **把初始化抄一遍**，或抽成静态工厂方法。想省事就别设计成"一个构造函数
  调另一个构造函数"的形状。
* **`string.IndexOf(needle, startIndex)` 的第二参是起始下标**（编译器内建，
  实证，2026-10-27）：从 `startIndex` 起找，返回**绝对下标**（找不到 -1）。
  自己写"查找第一个匹配位置"的辅助函数时**别写成"找到就继续往后找"**——
  那样只要找到过一次，函数最后仍会走到"没有更多匹配"那条分支，把已经
  找到的位置返回成 -1，"存在吗"这个问题永远得到"不存在"的答案。
* **跨包 namespace 免声明**：`zanc --package-project <repo>` 会扫所有
  `packages/*/src/`，跨包 `using` 直接可用，**不需要在 `zan.pkg` 里声明
  依赖**（`Zan.Ai` 一直用 `Zan.Net` 的 `System.Net.Http.Client`，从没声明
  过）。新加一个包只要 `packages/<Name>/src/<Ns>/...` + `zan.pkg`，
  编译器就能解析到它的命名空间——不必先想好包名再改一堆引用。
* **`Convert.ToString` 支持 int/long/double/bool**（编译器合成，stdlib 的
  `Convert` 类里只写了 base64/hex 那套）——拼字符串时不用手写 `"" + n`。
* Never list attribute names with `*/` inside a `/* ... */` comment —
  `data-on-*/data-if` closes the comment mid-sentence and the rest becomes
  code (209 cascading errors). Separate with `、` or spaces.
* No C#-style collection initializers: `string[] xs = { "a", "b" };` fails
  to parse (`unexpected token '{'`). Build a `List<string>` with `Add`
  calls instead. （test-probe compile)
* **Enums must be top-level** — `class Foo { public enum Bar { A } }` then
  `Foo.Bar.A` fails with `cannot resolve member 'Bar'`. Declare the enum
  at namespace scope (repo convention: one file per enum, e.g.
  `Models/Agg.zan`, `Models/ColKind.zan`) and use the bare name.
* **There is no NaN constant, but NaN is producible and detectable** —
  `0.0/0.0` yields NaN and `v != v` detects it（`double` has no
  `IsNaN`/`IsInfinity`; use `v != v` and a threshold for infinities）.
  Still, don't use NaN as the "not computable" marker in a data table:
  it renders platform-specifically through `Convert.ToString` and poisons
  any downstream average. Leave the value unwritten and expose a separate
  **validity mask**（a `List<bool>` parallel to the row indices）instead.
* **Column stores truncate on type mismatch** — `DataCol.PutDouble` on an
  `Int` column casts to `long`（16.67 → 16）. When a computed result is
  fractional, write it to a **new Float column**, never over an integer
  source column. （`Zan.DataFrame` window functions）
* `new T[N]` is zero-initialized — a non-zero sentinel needs an explicit
  constructor pass. Every slot reads `0` right after allocation; if an
  incremental `Clear` only resets slots it has recorded (dirty buckets,
  a used-slots list), the constructor — where nothing is recorded yet —
  must loop-initialize all N slots itself, or the first insert chains onto
  slot 0: self-loops, duplicated query hits, nearest-search hangs.
  （spatial-hash probe hang)
* TLS client trust roots differ per platform （MySQL/PG self-signed
  interop): Windows verifies via Crypt32 SSL chain policy against the system
  store; Linux auto-loads the distro CA bundle (`/etc/ssl/certs/
  ca-certificates.crt` and siblings); macOS loads the system bundle
  (`/etc/ssl/cert.pem` + Homebrew OpenSSL copies). Self-signed / private-CA
  servers should use an explicit anchor, not disabled verification: PG
  connection string `sslrootcert=`, `MySqlConnection.OpenSecureParamsAsync`
  sixth arg `sslCa` (PEM path; unreadable file fails explicitly).
  `HttpClient` has no public custom-CA hook. For private-CA interoperability
  tests use `TlsContext.CreateClient().AddTrustedCert(caPath)` + `TlsStream`,
  keeping chain and hostname verification enabled.
* **TLS 宣告的签名方案必须在对应版本的握手验签分派中实现**：核对
  ClientHello 的 `signature_algorithms` 与 TLS 1.2 `ServerKeyExchange`、
  TLS 1.3 `CertificateVerify` 的实际分派；不能因 TLS 1.3 支持某方案就认为
  TLS 1.2 也支持。Python ssl/OpenSSL 3 的默认 TLS 1.2 服务端会从已宣告
  列表选择 `rsa_pss_rsae_sha256 (0x0804)`；曾因 SKE 只接受 `0x0401/0x0403`
  而在验签前拒绝。修生产分派并复用 `VerifyPssSha256`，保持 RSA/EC 证书
  密钥类型匹配；不要删宣告、限制服务端套件、关闭 verify 或跳过来让测试变绿。
  **独立证据先行**：用 Python `ssl.MemoryBIO` 与生产形状的 ClientHello 捕获
  默认服务端 flight，读取 SKE 的 group/scheme，再以
  `openssl dgst -sha256 -verify pub.pem -sigopt rsa_padding_mode:pss
  -sigopt rsa_mgf1_md:sha256 -sigopt rsa_pss_saltlen:32 -signature sig.bin signed.bin`
  独立验签；`signed.bin` 是 `client_random || server_random || ServerECDHParams`。
  `0x0804` 要求 SHA-256、MGF1-SHA256、32 字节盐；不可接受任意盐长。
  把公开证书/随机数/SKE 固化为离线 conformance，含篡签、改随机数/公钥、
  方案重标记、密钥类型错配、长度与重复消息负例；不保留私钥。
  生产互操作再用默认 Python SSL 服务端、每次生成的 CA 与显式信任测试完整链、
  错 CA、错主机名、缺中间证书，检查负例仍失败，缺依赖显式 skip。
  判定器：`tests/conformance/tls12_rsa_pss_exchange.zan` 与
  `tests/integration/net_interop_test.py`（独立 Python/OpenSSL 实跑通过）。
* **包级 static 持有 rc 集合 = 进程退出时的泄漏**（实证，2026-10-20）：编译器
  退出期只释放**主编译单元**的静态字段，`packages/*/src/**` 里的
  `static List<T>` / `static Dictionary<K,V>` 不参与回收——集合本身与它持有的
  整条对象图都留到进程结束，`--check-leaks` 逐条报出。stdlib 的
  `Activity.Current` 同理，靠 `Stop()` 显式清空。所以：**常驻可变状态放实例**
  （使用者持有，生命周期跟着走），别放包级 static；确需进程级单例就提供
  显式清空入口。
* **值结构体没有运算符**（实证，2026-10-20）：`System.Numerics.Vector3` 只有
  `Add`/`Subtract`/`Multiply`/`Dot`/`Cross` 等静态方法，**没有 `+ - *` 运算符**
  ——写数学库必须逐分量展开（`new Vector3(a.X*b, a.Y*b, a.Z*b)`），
  写 `a * 2.0f` 会在 codegen 阶段炸成 "Both operands to a binary operator are
  not of the same type"。同理结构体字段不可用运算符表达式赋值。
* **`new T(...)` 的值语义有坑**（实证，2026-10-20）：结构体构造临时对象在
  表达式层面是**地址**，传给按值形参 / 存进集合槽位 / 赋给结构体字段时，
  编译器需要按值取出——这条链路历史上没归一（`List<Vector3>.AddRange` 元素全 0、
  `Vector3.Add(new Vector3(...), ...)` codegen 失败）。已在 irgen 收口
  （`coerce_struct_value` / `coerce_args_to_params`）。写新代码时若又遇到
  「结构体值莫名其妙变全零 / codegen 报 Call parameter type does not match」，
  先怀疑这条链路，别改用户代码绕开。
* **泛型实例化：类型实参在 `new` 处必须是具体类型**（实证，2026-10-21）：
  具体类里写 `new Foo<Bar>()` 没问题；泛型类里写 `new Inner<T>()`（T 是**类级**
  类型参数）也没问题——`Base<Signup>` 实例化时 T 就具体化了。但**泛型方法内**
  `new Foo<T, V>`（V 是**方法级**类型参数）不行：变体不会被
  `discover_generic_insts` 记录 → 不发射 → 调用退化成擦除版 → 取值一律
  null/false/0，**不报错不抛异常**，规则静默失效。设计时把类型实参留在类级，
  或改用 `Func<T, V>` 形参而不是按 V 实例化泛型类。（TASKS A418）
* **依赖型泛型基类会算错字段偏移**（实证，2026-10-21）：`class Validator<T> :
  Plan<T>` 能编译，但特化出的 `Validator<Signup>` 读基类字段的偏移是错的——
  基类构造里字段还是好的，继承来的方法里再读就成了 null（"null reference
  where an object is required"）。具体实例化的基类（`class X : Base<Signup>`）
  正常；泛型类持有依赖型泛型**字段**（`class Base<T> { Inner<T> inner; }`）
  正常。要"泛型基类的成员"就用组合（字段），别用依赖型基类。（TASKS A419）
* **泛型类的虚方法体拿不到类型参数**（实证，2026-10-21）：`class Ch<T> : Base`
  里 `Base.Accepts(object)` 是虚方法、`Ch<T>` 覆写它并写 `return m is T;`——
  **经基类引用虚调用恒为 false**（`Base b = ch; b.Accepts(o)`），直接调用
  `ch.Accepts(o)` 才对；虚方法体里转交非虚方法也没用。**方法组转委托同样
  抹掉 `is T`**（`Func<object,bool> f = chan.Accepts;` → 恒 false），用
  lambda 包一层才恢复。类型判定要**定型成委托放在派生类构造器里**
  （`this.acceptsField = (object m) => { return m is T; };`），基类只调委托；
  或者把 API 设计成非泛型。（TASKS A447）
* **泛型方法在包单元里、类型实参靠推断 → 不单态化**（实证，2026-10-21）：
  包里的 `Register<T>(Chan<T>)`，外面 `bus.Register(ch)`（推断）→ 方法体里的
  `is T` 恒假（**静默不生效**：消息没人收）；写显式 `bus.Register<Order>(ch)`
  就对。同一形状放单一编译单元里推断与显式都对。**跨单元调用泛型方法时，
  类型实参要显式写**。（TASKS A448）
* **值类型装不进 `object`**（实证，2026-10-21）：`object boxed = (object)v;`
  （v 是 int）→ **当场 access violation**（0xC0000005），没有诊断也没有消息。
  lambda 返回类型与委托返回类型不兼容（`Func<Order,object> f = (Order o) =>
  o.id;`）→ **编译期不报错**，运行期给非 null 的垃圾指针，进程退出时 ARC 去
  回收它再崩一次。凡是 `object` 参与的地方只放**引用类型**；值类型结果要用
  泛型端点一路保留。（TASKS A449）
* **闭包捕获 `this` 会成引用环**（实证，2026-10-21）：把委托（闭包）存进自己
  的字段、闭包又捕获 `this` → 环 → ARC 回收不掉（`--check-leaks` 报出）。
  委托要捕获就捕获**独立的辅助对象**（如订阅表），别捕获宿主。
  控件内部子按钮事件同理：owner 持有子按钮、Click 闭包再强捕获 owner 也成环。
  用专用 action 对象保存 `weak` owner，闭包只捕获 action，触发时判 owner 存活；
  辅助对象不能再用强字段指回 owner。Tabs 曾因此留住 1006 个对象，修法见
  `packages/Zan.Gui/src/Gui/Widget/Models/TabsAction.zan` 的 `weak Tabs owner`。
  验收同时真实触发 select/close/add 三条 Click 并断言行为，再做泄漏检查；
  `case_tabs_set_label` 已通过，不能只验证创建/销毁或编译通过。
  **S12 起**（2026-11-24）：`+=` 目标以 `this` 为根（`Click`、`btn.Click` 中
  btn 是实例字段、`this.x.Click`）时，右侧 lambda 由编译器**弱捕获** `this`，
  这一形状不再成环，直接写 `btn.Click += () => Save();` 即可；目标是局部量/
  形参（`Button b = …; b.Click += …`）仍是强捕获，照旧成环——先存进字段再订阅。
  委托存进自己普通字段（非 `+=`）的环不受影响，仍按上面的办法拆。
  **绑定器已处理**：窗体把自己当模型时，`ModelBinder` 与 DocWire 的处理器闭包经
  `Gui.ModelRef` 弱持窗体（独立 ViewModel/JsonValue 仍强持），`Form.Show` 的文档
  装配不再成环；自写类似"宿主持有登记表、登记的闭包回指宿主"的结构照此办理。
  **S11 起**：类之间经字段（直接或经集合）声明出来的强环，编译器报 W2111 并给
  回指针加 `weak` 的 fix-it（`--diag=json` 里可直接应用）；见到 W2111 照改即可。
* **`object.ToString()` 调不通**（实证，2026-10-21）：在 `object` 静态类型的
  接收者上调 `ToString()` 报 "this call could not be resolved to any callable"。
  用 `is` + 强转（`if (v is string) { string t = (string)v; }`）。装箱进
  `List<object>` 的**值类型**在 `is` 下不认（探针里装箱 int 不匹配 `is int`），
  别把值类型存进 `object` 再取回来。
* **`Math.Min/Max` 按实参类型定型**：`int,int` 返回 `int`；`uint` 与有符号整数统一到 `long`，`ulong` 与有符号整数无可用重载、须显式转换，其余含 `long` 的整数对返回 `long`；有浮点实参时返回 `double`。不要因旧成员索引只列 double 就给全整数调用加收窄强转。类型检查与发码必须共用同一规则，长整数要用超过 `2^53` 的值验证，unsigned 高位还须验证无符号比较。
* **计算属性可写**：`public bool IsValid { get { return ...; } }`（只有 getter
  形态）；`List<T>.Count`、`Dictionary<K,V>` 的 `Count`/`Keys`/`Values` 也是属性。
* **`string` 内建成员很全**：`Length`（字节数）、`Substring`、`IndexOf`、
  `LastIndexOf`、`Contains`、`StartsWith`、`EndsWith`、`Replace`、`Trim`、
  `ToUpper`、`ToLower`、`Split`（→ `List<string>`）、`Equals`；`==` 按内容比较。
  `Dictionary<K,V>`（也可写 `Dict<K,V>`）有 `Add`/`Remove`/`Clear`/
  `ContainsKey`/`TryGetValue`。注意当 `TryGetValue(k, out v)` 写在短路 `&&`
  右侧（如 `map != null && map.TryGetValue(k, out v)`）时，编译器确定赋值检查
  （E2098）不会跨短路认定 `v` 已赋值——须先写初值（`T v = null;` 或 `0`）。
* **IEEE-754 位重解释与硬件位指令已内建**：直接用 `NativeMemory.AsF32(int)` /
  `AsF64(long)` / `AsI32(float)` / `AsI64(double)` 与 `System.Numerics.BitOperations`
  （`PopCount` / `LeadingZeroCount` / `TrailingZeroCount`，参数为有符号 `int`/`long`，
  不是 `ulong`），严禁手写逐位乘 2 / 归一化循环拼 IEEE-754。
* **空条件字段访问 `expr?.field` 在引用类型堆字段上的已知 ARC 坑**：当 `expr` 返回
  临时对象且 `field` 是堆分配的引用字段（如动态拼接的 `string`）时，`emit_null_cond`
  返回借用字段却被调用方当所有权释放，二次读取会触发 UAF；访问引用类型字段时优先
  存局部判空（`var x = F(); if (x != null) { ... x.field ... }`）。
* **lambda 一半返回 null 时**：先把局部变量按显式类型声明好再返回
  （`ValidationResult outp = null; ... return outp;`）——`return null;` 与
  `return value;` 并列时，返回类型推断可能挑中 null 那支。
* **lambda 可以隐式转成自定义委托，且能捕获闭包**（实证，2026-10-23）：
  自声明 `public delegate void CaptureFn(byte[] buf);` 之后，
  `(byte[] buf) => { world.Capture(buf); }` 可以直接当参数传，**带花括号
  的块体也支持**（不只是单表达式 `x => x`），闭包捕获局部对象同样成立。
  所以"把游戏逻辑以回调方式交给库"不需要绕开委托去写静态单例——
  委托 + 闭包就能把状态带进去（静态字段持有 rc 对象会在退出期泄漏，
  闭包是局部变量、随会话一起释放）。
* **链式调用上的空安全会被拦**：`result.FirstFailure().property` 报
  "'FirstFailure' can return null; accessing 'property' …"。先存进局部变量判空
  再用（`?.` 亦可）。
* **基类构造的调用语法是 `: base(expr)`**（写在构造签名后），不是体内的
  `super(...)`；派生类构造会隐式调用基类的无参构造。
* **字符字面量只认单字节，非 ASCII 走码点数值**（实证，2026-10-21）：
  `'中'` 报 "unterminated character literal"（只取到 0xb8）；要按码点比较
  写数值常量（`0x4E2D`）。字符串字面量里的转义支持 `\xNNNN` 与 `\uNNNN`
  （各 4 位十六进制），**没有 `\U`**——代理对（emoji）写不了转义，只能把
  字符直接写进源文件。
* **用户类可以声明 `params T[]` 尾参**（实证，2026-10-21）：`public void
  AddRow(params string[] cells)` 合法，调用处多出来的实参自动打包成数组。
* **按码点遍历字符串**：用 `Encoding.DecodeCodePoint(s, byteIndex, cpOut)`
  （返回消耗的字节数，`cpOut[0]` 是码点），别自己解 UTF-8。`string.Length`
  是**字节数**，不是字符数也不是显示宽度——显示宽度（中文 2 列、组合记号
  0 列）要另算，见 `Zan.Cli` 的 `TextWidth`。
* **右trim 用 `StringExtensions.TrimEnd`**（`s.TrimEnd()`）：内建 `Trim()`
  只去两端；渲染表格/日志时想去掉行尾空白得用扩展方法。
* **保留字坑**：`out`、`fixed`、`base` 都不能作变量名/参数名/字段名。编译器
  现在会**直接点名**：报 "'base' is a reserved word and cannot be used as a
  name here"，而且**只报这一条**（改前是 "expected variable name" /
  "expected ')'" 这类通用消息，还跟一串级联报错，只能靠"换个名字就好了"
  反推）。写"分批解析"这类代码时容易撞上，起名用 `baseIndex` 之类。
* **泛型容器的两条现状**（实证，2026-10-21）：
  - 泛型类里的 `List<T>`（T 是类级类型参数）**装结构体元素**现在可用了：
    元素类型会按实例替换，写入读回原样（`Zan.Game.Ecs` 的组件池就靠它）。
  - 但**泛型类不能持有值类型字段**（`class Box<T> { T value; }`）：字段布局
    不随实例特化，写入会超出槽位 → 堆损坏、读回是垃圾。要在泛型类里放值
    类型，就放进 `List<T>`（或让泛型类只持有引用类型字段）。详见
    `TASKS.md` A421。
* **包级泛型委托可以自己声明**：`public delegate void EcsEach3<T1,T2,T3>(T1 a,
  T2 b, T3 c);` 合法，可作方法参数（依赖型实例化 `EcsEach3<int, T, U>` 也能用），
  写 ECS/事件这类"带类型参数的回调"不必绕开泛型。
* **运算符重载可用，标量只能在右**（实证，2026-10-22）：值类型写
  `public static V operator +(V a, V b)` 合法（同名同参的一组 `+ - * /`）。
  混合标量时**只能标量在右**：`v * 2.0` 合法，`2.0 * v` 编译器报
  "cannot apply operator to 'double' and 'V'"——语言限制，别绕。
* **`List<T>` 取结构体元素是副本**（实证，2026-10-22）：`list[i].field = x`
  改的是**副本**，不写回原元素。要就地累积（接触冲量、缓冲池槽位这类）就用
  **类**元素（`List<ContactPoint>`），别用 struct。同理 `List<T>` 没有
  `Sort` / `Remove(T)`，只有 `Count/Add/Reserve/AddRange/Insert/RemoveAt/
  Clear/Contains/IndexOf/LastIndexOf/Reverse/ToArray`。
* **结构体跨文件的字段布局曾被降级成指针**（实证，2026-10-22）：类的字段类型
  声明在**另一个文件**时，旧编译器把字段类型降级成 `i8*` → 布局整体错位 →
  **静默内存损坏**（值是错的，不是崩）。已修（`irgen.c` 的 `map_type`）。
  判定器 `tests/conformance/struct_field_layout/`——新写"跨文件共享结构体"的
  代码时先跑它，别自己判字段偏移。
* **`List<T>.Count` 是属性，不是方法**（实证，2026-10-22）：写 `list.Count()`
  编译器直接报 "'List<T>.Count' is a property, not a method: drop the '()'"。
  内建 `Dictionary` 的 `Count`/`Keys`/`Values` 同理。**stdlib 的
  Queue/Stack/HashSet/LinkedList 目前是 `Count()` 方法**（属性化改造未做）——
  自己封装的类（`CellPath.Count()`）也是方法，**别把两类写法混用**。
* **stdlib 集合全部可 foreach**（实证，2026-11-02）：Queue/Stack/LinkedList/HashSet
  实现 IEnumerable<T>，活枚举 + version 检测，迭代中修改下一次 MoveNext 抛
  InvalidOperationException；ConcurrentQueue 走 ToArray 快照（迭代中并发入队不影响
  本次迭代）。顺序口径：Stack 顶→底、LinkedList 头→尾、HashSet 按插入序。
  foreach 不调用枚举器的 Dispose，无需手动释放。
* **解析失败异常类型对齐 C#**（实证，2026-11-02；2026-11-03 扩 bool）：try 内
  int.Parse("abc") 抛 FormatException、超界（99999999999）抛 OverflowException，
  long.Parse 接受全宽值（3000000000、MaxValue）——此前一律误判成
  IndexOutOfRangeException。int.TryParse("s", out v) 的 out 已按预期写入
  （曾静默不写，调用方拿原值）。`bool.Parse` 也是编译器内建（2026-11-03）：
  true/false 的大小写任意变体，其余抛 FormatException，null 走 parse guard
  （"null string passed to a parse function"，int.Parse 同款，非 FormatException）。
* **批次 6 糖的 API 面**（实证，2026-11-03）：`Directory.GetFiles(path, pattern)`
  二参重载只匹配文件名（'*'/'?'，Windows 不区分大小写），返回仍是完整路径；
  `DateTime.TryParse/Parse` 吃 ISO-8601（无时区按 UTC，偏移 ±HH:MM/±HHMM 均收）；
  `SharedTable.TryGetInt/TryGetIntAt` 用 native 探针 `zan_shared_table_try_get_int(_at)`
  区分"0 值命中"与"没读到"（GetInt 二者都返回 0）；`BlockingQueue.EnqueueFor(item, ms)`
  超时回 false、负超时无限等；`Decimal.Round(d[, decimals])` 银行家舍入（ToEven）；
  `new Guid(string)` 收规范/花括号/N 三形态归一规范小写，非法抛 FormatException。
* **Mutex 不可重入——锁内禁调工厂/回调**（实证，2026-11-03）：Zan `Mutex.Lock`
  是不可重入 OS 锁（C# Monitor 可重入），同线程二次 Lock 即自死锁。凡
  「锁内解析依赖/调 valueFactory/回调可能再进同一把锁」必须两段式：锁内查缓存
  + 登记 building 标记，工厂在**锁外**调，回锁回填。DI ServiceProvider
  单例/Scoped 已改此型（曾同线程自死锁），环依赖抛 InvalidOperationException
  （.NET 同文案）。ThreadLocal 的 valueFactory 也在锁内执行，不得重入同一
  ThreadLocal。
* **Random 取高位不取低位**（实证，2026-11-03）：stdlib Random 是 64 位 LCG，
  低 k 位周期只有 2^k——按 LSB 写 NextBool 曾退化周期-2 交替（"0101…"）。
  现约定：Next/NextBool 取 63..33 高位，NextBelow(bound) 用 Lemire
  `(u32*bound)>>32` 免模偏置；NextRaw/Seeded 序列未动（复现契约保留）。
* **Task.Spawn 只收 asyncCall 实参**（实证，2026-11-03）：方法组
  `Task.Spawn(Program.M)` 报 E3064，要写 `Task.Spawn(Program.M(1))`——需要
  标识时给方法加参数再传。委托作实参撞重载歧义（E2103，如
  `AddSingleton("B", (p)=>…)` 撞 `(string, object)` 重载）时，先赋给
  `ServiceFactory f = (p)=>…` 局部变量再传。`string + object` 拼接是
  E2040，object 须显式 cast string。
* **并发 API 面**（实证，2026-11-03）：`Gate.SignalAll()` 广播唤醒全部等待者
  （无等待者时 bank surplus+1，与 Signal 单唤醒对称）；`File.Move` 源缺失抛
  FileNotFoundException、rename 失败抛 IOException（不再静默）；
  `Environment.ProcessorCount` 走 runtime 探针（GetSystemInfo/sysconf），
  不读 NUMBER_OF_PROCESSORS 环境变量（污染免疫、非 Windows 不再恒 1）；
  `string.AsView()` 返回非 owning {ptr,len} 视图，临时 string 上取视图
  ARC 释放后即悬垂（B-ID112，语言级生命周期缺口，勿脱离源对象生存期用）。
* **ctest 用例选择速查**（实证，2026-11-03）：conformance 用例注册为
  `case_<name>` 与 `case_det_<name>` 双变体，标签只有 full/standard（无
  smoke）；单跑 `cd build && ctest -C Release -R "case_x|case_y"`；
  test.ps1 参数是 `-Tier`/`-Match`（无 -Filter）。golden `.out` 只能用
  cmake -P 的 execute_process 生成（PowerShell 重定向得 0 字节）；比对
  用 stdout-only——`2>&1` 会把 stderr 软诊断（"runtime error: …"）混进
  golden 造成假 DIFF。
* **空安全是编译期硬检查**（实证，2026-10-22）：`JsonValue.Get(key)`、
  `List.First()` 等标为"可返回 null"的调用，其结果**直接取成员**会被编译器
  拦下（"'Get' can return null; accessing 'IsArray' on its result faults at
  runtime"）。定式：先存进局部变量判空再用，或用 `?.`。
  ——**`Has(key)` 判断过也不算数**，编译器不据此消解 null。
* **异常有两级继承**（实证，2026-10-22）：`class SubEx : BaseEx`，`BaseEx :
  Exception` 合法，`catch (BaseEx)` 能接住子类抛的实例。
* **接口可以带 `out` 参数**（实证，2026-10-22）：`interface I { bool TryGet(string
  k, out byte[] v); }` 合法，实现类与经接口类型的调用点都正常。
  接口类型可作字段、参数；实现类可显式赋给接口类型变量。
* **字节数组没有区间切片**（实证，2026-10-22）：`raw[1..3]` 语法不存在
  （报 "expected ']', got '..'"）。要切片就新建数组循环拷贝。
  `byte[].ToStr(0, len)` 给出字节的字符串视图（可含 NUL），反向用
  `Encoding.UTF8.GetBytes(text)`。
* **二进制协议假对端必须用 `byte[]` 组帧并以显式长度 `Socket.Send` 发送**
  （PG fixture 挂起实证，2026-11-10）：字符串拼接与 `SendString` 走 NUL
  终止语义，帧内 `0` 会截断内容；PG 长度字段/载荷因此不完整，对端一直等
  剩余字节。即使 `byte[].ToStr(0, len)` 可含 NUL，也不能再拼串或用
  `SendString` 发送；帧头与载荷直接写入字节数组，保留完整长度。
* **MariaDB 真互操作先完整收包，再校验握手版本**（11 项生产验收实证，
  2026-11-11）：TCP 的一次 `recv(n)` 不保证拿到 n 字节；用带截止时间的
  `recv_exact` 先收完整 4 字节包头，再按 3 字节小端长度收完整 payload，
  校验包长界限、初始 sequence=0、protocol=10、版本 NUL 与后续字段边界。
  MariaDB 的 wire greeting 可在 `SELECT VERSION()` 前多出兼容前缀 `5.5.5-`
  （实测 `5.5.5-10.11.14-MariaDB-…`）；版本比较只接受精确相等，或确认
  是 MariaDB 后允许这个已知前缀，保留 wire/SQL 两个版本作证，不能任意
  截断版本或取消协议校验。分片接收用 mock 每次仅返回 1 字节检验，另测
  非法 sequence 拒绝，无需为脚手架检查反复启动数据库。
* **WSL 数据库验收只管理自己创建的隔离实例，finally 必须留清理证据**
  （MariaDB 11 项与 cleanup 全通过实证，2026-11-11）：只读确认现有工具；
  排他创建 `/tmp/zan-mysql-UUID`，创建成功才记为 owned，权限 0700。初始化
  与进程启动传 `--no-defaults`，datadir/socket/pid/log 全指向 owned 目录；
  先 socket-only 配置临时凭据，再开放随机 loopback 端口。worker 直接持有
  mariadbd 子进程，宿主 finally 发 stop/关闭 stdin，worker finally 等待
  子进程退出（有界 terminate→kill），再删自己的目录；不按进程名杀服务，
  不改现有数据库或停整个 distro。WSL 启动与 Windows loopback 转发探测带
  分阶段日志和有界超时，每轮报告进独立 `build/test-out/` 子目录。环境
  preflight 单独标 scope，不能当包验收通过；缺工具 explicit skip 且非零，
  清理未确认也判失败。参考 `tests/integration/mysql_acceptance.py`，fixture
  为同名 `.zan`；编译验收仍由持共享构建锁的会话执行。
* **stdlib 的异常类型比想象中少**（实证，2026-10-22）：只有 `ArgumentException`、
  `InvalidOperationException`、`IOException`（`FileNotFoundException` 继承它）、
  `JsonException`、`NotSupportedException`、`TimeoutException` 等。
  **没有** `DirectoryNotFoundException` / `UnauthorizedAccessException`——
  写 catch 子句前先确认类型存在，否则编译报 "undefined type"。
* **`out` 是保留字**：局部变量不能叫 `out`（报 "'out' is a reserved word
  and cannot be used as a name here"）。`Math`、`String` 这类**大写标识符
  按类型/命名空间解析**——`Math.PI` 在表达式里能用，但 `Math.PI.ToString()`
  会报 "'PI' is not a known variable, type, or namespace"。
* **`double` 没有 `IsNaN` / `IsInfinity`**（实证，2026-10-22）：用
  `v != v` 判 NaN、用阈值比较判无穷（`v > 3.4028234663852886e+38`）。
* **Zan 没有 `char` 类型**（实证，2026-10-23）：字符串是 UTF-8 字节串，
  "单字符"就是长度为 1 的字符串；`s[i]` 返回**字节**（int）不是字符。
  `string.Split` 的分隔符是 **string**（`s.Split(".")`；写 `s.Split('.')`
  编译不过），**返回 `List<string>`**（不是 `string[]`），按字符拆用
  `s.ToCharList()`，拼串用 `+`。
* **`StringBuilder` 是编译器内建的**（实证，2026-10-26 复核修正）：
  `src/compiler/builtin_api.c` 的 `BT("StringBuilder", ...)`——它**不是
  stdlib 源码**，但 `using System.Text;` 后可以直接用
  （`Append`/`AppendLine`/`ToString`/`Clear`）。stdlib 源码里搜不到
  `class StringBuilder` 不代表它不存在——**内建类型要用
  `src/compiler/builtin_api.c` 核实，别只看 stdlib 目录**。
  （`List<T>` 与 `Dictionary<K,V>` 同理，都是内建。）
* **`JsonValue.Parse` 对坏 JSON 抛异常，不是返回 null**（实证，2026-10-26）：
  畸形 JSON 抛 `JsonException`（"Malformed JSON at position N"）。
  解析**外部输入**（网络响应、用户文件）必须自己兜 try/catch——
  以为它返回 null 而直接 `if (root == null)` 判断的代码，遇到畸形响应
  会把异常抛给调用方。`JsonValue.ParseLenient` 是不抛的版本（返回
  已解析的部分）。
* **包的命名空间按目录推导，`using` 要写到最深的那层**（实证，2026-10-26）：
  `packages/Zan.Net/src/System/Net/Http/Client/HttpClient.zan` 声明的是
  `namespace System.Net.Http.Client;`——`HttpClient` **不在**
  `System.Net.Http` 里，`using System.Net.Http;` 拿不到它，必须
  `using System.Net.Http.Client;`（`System.Net.Http` 里放的是
  `HttpResponse`/`HttpRequest`）。判定方法：grep 目标类型所在文件的
  `^namespace` 行，别按目录名猜。
* **泛型方法从数组实参推不出类型参数**（实证，2026-10-23）：
  `Pick(arr)`（`arr` 是 `string[]`）报 "could not be resolved to any callable"，
  必须显式 `Pick<string>(arr)`；`List<T>` 实参则能推断（`rng.Pick(list)` 正常）。
* **泛型 `T` 上调不到 `.Equals`**（实证，2026-10-23）：`List<T>` 元素上写
  `items[i].Equals(value)` 报 "could not be resolved to any callable"。要按值
  去重就用 `HashSet<T>`（相等规则：值类型按值、字符串按内容、其他引用类型
  按身份）。
* **实例方法组强持有接收者**：`callback = this.Handle` 与裸 `Handle` 都创建接收者闭包；对象持有委托、委托又持有对象就成强环，需清空或解除订阅。直接回挂当前对象触发 E2009，宿主返回当前实例方法组触发 E2072（自举尚缺此返回警告）；局部别名与任意对象图不在静态警告的完整覆盖范围内，不能把“无警告”当作“无环”。静态方法组、已有委托字段与同名局部遮蔽不得误报。回归：`method_group_this_cycle` / `method_group_this_return` / `method_group_this_clean`。
* **闭包捕获 `this` 逃逸方法作用域会触发 ARC 警告**（实证，2026-10-23）：
  `return this.Of<string>(n, i => this.random.String())` 报 "returned closure
  captures 'this' and escapes method scope"。定式：先把要用的字段拷进局部
  变量（`Random r = this.random;`），lambda 里只用局部变量，警告消失。
* **`int` 的十六进制字面量超过 0x7FFFFFFF 要 `unchecked`**：
  `unchecked((int)0x80000000)`；否则溢出编译报错。
* **Zan 没有装箱：值类型装不进 `object`**（实证，2026-10-27）：`(object)42`
  编译期报错 `cannot convert 'int' to 'object': value types cannot be boxed`。
  `object` 只能装引用（类实例、字符串、数组、委托、接口）。要"擦除"一个
  值类型的结果，就把类型一路保留在泛型里（`QueryEndpoint<T, TResult>`、
  `Func<T, TResult>`），别指望 `object` 能兜住。
* **lambda 的返回类型必须和委托的返回类型兼容**（实证，2026-10-27）：
  `Func<Order, object> f = (Order o) => o.id;` 编译期报错
  `cannot convert 'int' to 'object' in lambda return`——委托返回 `object` 时，
  lambda 必须返回**引用类型**；表达式体和块体（`{ return o.id; }`）都会被拦。
  反过来 `Func<Order, bool>` 配 `=> o.id` 正常。
* **泛型类覆写虚方法时，类型参数在特化版里可用**（实证，2026-10-27）：
  `class Ch<T> : Base` 覆写 `Base.Accepts(object)` 并写 `return m is T;`，
  经基类引用的虚调用现在判定正确（每个实例化一张 vtable）。早年的绕行
  "把类型判定挪进派生类构造器、定型成委托再交给基类调用" 现在**不必**了，
  但保留也无害。
* **`default(T)`、顶层函数、`List<T>.At()` 都不存在**（实证，2026-10-28）：
  `default(int)` 报 "unexpected token 'default' in expression"；文件级
  函数报 "expected type declaration (class, struct, interface, enum, or
  delegate)"；`list.At(0)` 报 "'List<T>' has no member 'At'"（只有下标
  `list[0]`）。要"默认零值"就显式写 `int x = 0;`。
* **泛型里 `new T()` 静默返回 null**（实证，2026-10-28）：`class Box<T> { public
  T Make() { return new T(); } }` —— **编译期零诊断、运行期返回 null**（实测
  `Box<string>.Make()` 得到 null）。编译器不检查 T 有没有无参构造器，也不
  报"无法实例化类型参数"。凡是泛型工厂/容器要造 T，一律要求调用方传
  **工厂委托**（Func<TTarget>`），调用点再判空兜底。
  （已登记 TASKS.md A462，尚未修。）
* **结构体是值语义，成员赋值改的是副本**（实证，2026-10-28）：`Pt q = h.P;
  q.X = 99;` 之后 `h.P.X` 仍是原值——`q` 是副本。凡是"变换/映射/原地更新"
  类 API，签名必须**交还新值**（`Func<TSource, TTarget, TTarget>`），就地
  改成员改的是副本、调用方看不到。（`Zan.Mapping` 的成员规则按这条设计。）
* **委托家族 C# 同名，多参按 arity 自动合成**（实证，2026-11-02）：
  stdlib/Action.zan 声明 `Action<T>`、`Func<T,TResult>`、`Predicate<T>`
  遮蔽内建合成；0 参 `Action` 与 0 参 `Func<TResult>` 仍由内建提供；
  多参请求（`Action<T1,T2>`、`Func<T1,T2,TResult>`、`Action<T1,T2,T3>` 等）
  由编译器按泛型 arity 独立合成同名委托，无需声明直接可用，不同 arity
  互赋正确报 E2024。旧名 ActionT/FuncT/ActionT2/FuncT2/PredicateT 已删。
* **`Thread.Start` 是静态方法**（实证，2026-10-29）：没有 `new Thread(body)`，
  也没有实例 `Start()`——写法是 `Thread.Start(() => { ... })`（`ThreadStart`
  委托在 `System.Threading`）。它是**分离后台线程**，没有 `Join()`，要等结果
  就自己用原子变量 / 队列交接。
* **`File.TryLock(path)` 是跨进程文件锁**（实证，2026-10-29）：返回非 0 是拿到
  句柄，返回 **0 是拿不到**（别的进程或别的句柄正持有）。同进程内第二次调用
  同样返回 0——所以它能当"单写者"闸门用，但**不要在同进程里嵌套调用**。
  配 `File.Unlock(handle)` 释放。
* **`Dictionary` 是内建类型，不在 stdlib 目录里**（实证，2026-10-29）：
  `src/compiler/builtin_api.c` 的 `members_dict`（同 `List<T>` / `StringBuilder`）。
  `Count` / `Keys` / `Values` 都是**属性**不是方法，写 `map.Count()` 报
  "'Dictionary<K,V>.Count' is a property, not a method"。
* **泛型方法里可以创建捕获泛型形参的闭包**（实证，2026-10-29）：
  `void Register<T>(...)` 里把 `fromJson(argsJson)` 写进 lambda 再赋给
  Func<string, R>` 能正常工作（`T` 在闭包里可用）。这条让"泛型强类型 +
  显式序列化委托"这种没有反射也能做的设计成立。
* **`Directory.GetFiles` 返回完整路径（C# 口径，实证 2026-11-02）**：磁盘项拼 ReadPath 解析目录、内嵌项拼原始 path；裸文件名用 `Directory.GetFileNames`（承接旧裸名契约，内嵌枚举同语义）。注意 `GetDirectories` 仍是裸目录名（既有调用面大，迁移另行安排），完整目录路径用 `GetDirectoryPaths`。曾按裸名实现是 C# 移植陷阱，已迁 48 站点（27 处拼接裸名改 GetFileNames，叶子提取/计数类保持 GetFiles 自动升级）。
* **`File.AppendAllText` 不加 BOM**（实证，2026-10-29）：追加的内容原样写入，
  换行按传入的字符串来（自己带 `\n`），不会替你补 BOM 或转成 CRLF。
  读回来用 `File.ReadAllText` / `ReadAllLines`。
* **`var` 是保留字，不能作变量名**：局部变量写 `var x = 1;` 报 "'var' is a
  reserved word and cannot be used as a name here"——和 `out` / `base` 同一类
  坑。要类型就显式写类型。
* **同名泛型与非泛型类型不能共存**（实证，2026-10-21）：同一作用域里写
  `class Foo` 和 `class Foo<T>` 报 "duplicate type declaration 'Foo'"——绑定器
  按**名字**占位（`src/compiler/binder.c` 的类型声明分支用 `scope_find` 查名字，
  **不看类型参数个数**），同名即冲突，与泛型实参无关。要"同一概念的两种形态"
  就让泛型版另起名（如 `BenchCase` / `BenchCaseT`）。
* **嵌套类型不能做数组元素类型**（实证，2026-10-21）：`Outer.Inner[]` 报
  `undefined type 'Outer.Inner'`。但 `Outer.Inner` 作**普通类型引用**、作
  **泛型实参**都正常，**命名空间限定**的数组元素（`System.Text.Encoding[]`）
  也正常——只有"嵌套类型 + 数组"这一格是坏的。数组路径会先解析"包装节点"自己
  的名字，解析不到就早退，元素真正的解析（`array_element`）排在它后面。
  要让嵌套类型进数组/列表元素位置，只能把它提到**命名空间层**。
* **`Exception.message` 不可写**（实证，2026-10-21）：派生异常不能在构造后补
  细节——`e.message = "..."` 编译不过。细节要在 `base(...)` 里拼好：把拼接提成
  静态方法（`static string Combine(string text, string detail)`）再
  `base(Combine(text, detail))`（base 参数里只能调表达式，提成静态方法才
  拼得出来）。
* **`Convert.ToDouble` / `Convert.ToInt64` 对坏输入静默返回 0**（实证，
  2026-10-21）：`Convert.ToDouble("abc")` 给 0 且**不抛异常**——拿它当校验用，
  坏输入会被当成"值就是 0"。诊断数据（账单 / 日志 / 外部 CSV）里一个写坏的
  值因此变成"0 毫秒"而不是"这一行坏了"，把排序和统计整个带偏；诊断数据里
  **错的值比没有值更坏**（人会照着假数据去优化）。要校验就自己严格解析：只接受
  `[+-]?digits[.digits][(e|E)[+-]?digits]`，失败判失败（由调用方决定"跳过并
  计数"还是"报错"）。坑出处：`packages/Zan.Game/src/Game/Data/README.md` 记过
  一次（DataValues 的严格数值解析），`Zan.Game.Profiler` 的账单解析又踩一次。
  **推论：`try { Convert.ToInt32(v) } catch { 回落默认值 }` 永远不会进 catch**
  ——坏输入不抛异常、直接给 0，于是"解析失败就回落默认值"的语义实际变成"坏值
  被读成 0"，而那圈 try/catch 是死代码。配置项、命令行参数这类"读进来再解析"
  的地方要回落默认值，就得自己逐字符严格解析（逐位校验 + 失败返回 false），
  别指望 catch。坑出处：标准库配置子系统的 `GetInt` 一直挂着这样的 try/catch，
  坏配置被读成 0 而不是调用方给的默认值。
* **`JsonValue.SetAt(i, v)` 只替换已有元素，不追加**（实证，2026-10-21）：它内部
  是 `if (i < items.Count) items[i] = v;`——对 `NewArray()` 建出来的空数组调
  `SetAt(0, ...)` **静默什么也不做**，序列化出来是 `[]`。追加元素要用
  `Append(v)`（另有 `AppendStr` / `AppendInt` / `AppendDouble` / `AppendBool`）。
  症状是"JSON 报告里数组永远是空的"，而 `Set` 写对象字段是好的——同一个类里
  一半正常一半为空，很容易怀疑是自己数据结构写错了。
* **`List<T>` 没有 `Sort`**（实证，2026-10-22）：编译器内建成员表里没有它，
  `list.Sort(...)` / `list.Sort((a, b) => ...)` 都不存在。要排序就自己写
  **稳定归并排序**（读—改—写，不用原地交换的下标赋值语义），返回**新列表**
  不改传入的列表——调用方的顺序往往带语义（"帧的时间顺序"），被排序函数改了
  就没法再按时间看了。坑出处：`Zan.Game.Profiler` 的 `ProfSort` 已经踩过并
  写好了可复用的实现；`Zan.Game.Debug` 的实体排序照它的路子写。
* **`Convert.ToString` 不存在**（实证，2026-10-22）：`Convert` 里只有
  Base64 / Hex 那几个（`ToBase64String` / `FromHexString` / `ToHexString`），
  **没有 `ToString` 重载**——`Convert.ToString(5)` 编译不过。数字转文本直接用
  数字自带的 `ToString()`（`5.ToString()`、`v.ToString()`）。浮点要定点格式
  就自己写（`ProfNum.Fixed` 那种），别指望 `Convert.ToString(double)`。
* **`Gui.Mat4` 是唯一能直接喂渲染管线的 4x4 矩阵，布局别搞反**（实证，
  2026-10-30）：`Gui.Mat4` 是**列向量**约定（`v' = M * v`）+ 行主序存储
  （`m[row*4+col]`）：
  - **平移在 `m[3] / m[7] / m[11]`**（最后一"列"），**不是** `m[12..14]`
    （那是最后一行）——写错位置整棵场景树会停在原点；
  - **缩放作用在列上**（第 col 列 = `m[col] / m[4+col] / m[8+col]`），不是行；
  - `System.Numerics.Matrix4x4` 走**行向量**约定（`v' = v * M`，平移在
    `M41..M43`），与 `Gui.Mat4` **差一个转置**；`Quaternion.ToMatrix()` 返回的
    也是行向量矩阵，喂列向量管线必须先转置；
  - `Mat4.Perspective` 是 **D3D 风格深度 0..1**（它没调 `Identity()`，
    `m15 = 0`），所以从 VP 阵提视锥时**近平面取 row2、远平面取 row3 - row2**；
    照搬 OpenGL 风格（row2 + row3）会把远近平面算错。
  坑出处：写 3D 渲染包时先把平移写到 `m[12..14]`（场景全停在原点）、又把
  缩放按行乘（"绕 y 转 90°"的断言挂了）——两次错的都是**布局**不是公式，
  读公式读不出来，只能靠断言钉住。
* **编译器会检查可空返回值**（实证，2026-10-30）：可能返回 null 的方法
  （自己写的取值器，如 `ItemAt(i)`）直接取字段，编译器报 "'X' can return
  null; accessing 'Y' on its result faults at runtime"——先判空再用。
* **结构体数组没有先例**（实证，2026-10-30）：生态里 `float[]` / `int[]` /
  `string[]` / `byte[]` 一堆，`Vector3[]` / `Quaternion[]` 这类**结构体数组
  一次都没出现过**——要存一组结构体（比如六个视锥平面）就用 `float[]` 摊平，
  别赌语言支持。
* **每帧热路径上的排序自己写**（实证，2026-10-30）：`Zan.Linq` 的
  `OrderBy` / `MergeSort*` 每次调用都新分配一组 `T[]` + 键数组 + 结果 `List`
  ——放在"每帧重建一次"的渲染计划这类热路径上就是纯 GC 压力。包内自带一份
  **复用缓冲**的归并排序更合适（`List<T>` 没有 `Sort`，见上面那条）。
* **`using` 指向不存在的命名空间是纯 no-op——只打一条 `ZANPKG_MISSING`
  警告，不引入任何名字**（实证，2026-10-30）：编译器按"命名空间 = 目录"找包
  （`src/compiler/main.c` 的 `auto_include_namespace` →
  `zan_pkg_source_index_visit` → `pkg_index_find_namespace`），而包索引是按
  文件**声明的命名空间**建桶的——`packages/Zan.Gui/src/Gui/Rendering/` 里的
  文件声明的是 `namespace Gui;`，所以既没有 `namespace Gui.Rendering;` 可供
  索引，那个目录**也不会**被当命名空间导入。找不到 = 只打警告。
  - 两条推论：① 写 `using` 指向不存在的命名空间**不会编译失败**，只留一条
    噪声——所以"能编过"不等于"写对了"；② 删掉这类 `using` **不改变任何名字
    解析**，可以放心清。仓库里曾有 97 处这样的 `using`（三个 GUI 包），已清。
* **命名空间与目录是解耦的**（实证，2026-10-30）：`packages/*/src/A/B/C/`
  里的文件可以声明 `namespace A;`——目录只用来"给命名空间找包"，不决定
  命名空间本身。写 `using A.B.C;` 之前先确认**真有这么个命名空间**
  （`grep -rn '^namespace A.B.C' packages/ stdlib/`），别看着目录名就写。
* **子命名空间的类型要显式 `using`**（实证，2026-10-30）：`using System;`
  会把 `stdlib/System` 整棵子树拉进来，靠它"顺便"解析到 `System.Json` 的
  `JsonValue` 是**依赖副作用**——要 `JsonValue` 就写 `using System.Json;`
  （仓库里 6700+ 个文件都这么写），别指望父命名空间兜底。
* **ORM 的 `Insert<T>` / `Select<T>` / `Update<T>` / `Delete<T>` 是扩展方法，
  不是 `IDbConnection` / `IDbExecutor` 的接口方法**：真身在纯反射 ORM 库
  `packages/Zan.Data/src/System/Data/Orm/`（`DbExtensions.zan` 按反射物化
  实体行），静态绑定——泛型基类模板体里的 `db.Select<T>()` 也直接解析。
  看到"接口上没有 `Insert`"**不要去补接口**——补了只是多一份要同步的
  空契约；泛型仓储按惯例继承使用，由派生类把 `T` 落成具体实体。
* **数值热循环的三条性能事实**（实证，2026-12-05，图像解码器提速 3–18 倍）：
  ① `arr[i]` 每次都带空判 + 长度比较 + 从栈上重载数组指针，阻断向量化；对已证明
  下标安全的内核，入口取一次 `nint p = (nint)arr;`（指向元素 0），内层用
  `NativeMemory.At<T>(p, (long)i)` 读写（返回 ref，可赋值），探针里简单求和快
  约 9 倍。数组须被局部变量持有以保活；越界不再有保护，下标必须由结构保证。
  ② 热函数里**调用对象的方法**（如 `reader.Refill()`）会让整个函数带上 EH 临时
  槽 / TLS 状态与参数 retain/release；把状态放进局部变量或 `long[]` 状态块（经
  指针读写），只在慢路径调方法，或把被调方改成只收 `nint`/基本类型的 `static`。
  ③ `Parallel.ForRange` 的循环体里**别反复从共享对象取数组/对象字段**——每次取都
  是对同一引用计数的原子增减，多核下缓存行乒乓，比串行还慢；进并行区前把指针与
  标量收进 `long[]`“计划表”，体内只碰它。另：`ForRange` 区间不足 64 时直接串行
  执行，切勿在其中做线程间互等；真要两段流水线用 `Thread.Start` + `Semaphore`。
