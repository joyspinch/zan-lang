# Zan 语言与库用法

## 类型推导、类型检查与所有权

* `var count = 10;` 由初始化表达式推导局部类型。字段、形参和没有初始值的声明写明确类型。`using (var resource = ...)` 在作用域结束时执行清理。
* `object` 能保存装箱值。`var xs = new List<object>();` 后可 `xs.Add(42);`，再用 `xs[0] is int` 判断并以 `(int)xs[0]` 取回。需要同一类型的集合优先用 `List<T>`。
* 引用下转和拆箱失败抛 `InvalidCastException`。引用型 `value as Dog` 不匹配时返回 `null`。先判断再解引用。`x is T ? a : b` 可用于条件表达式。
* 结构体可作为数组元素。按值取出的是副本，修改副本后要写回目标。结构体装入 `object` 或实现的接口后仍保留具体类型，验证含受管字段的复制、覆盖与释放。
* 异常传播要验证实际捕获类型。覆盖派生异常、`throw;` 重抛和跨异步等待的路径，防止包装层丢失原始异常。

## 异步、文本与集合

* `Func<int, Task<int>> next = async x => { await Task.Yield(); return x + 1; };`
  支持在异步 lambda 内挂起。普通 lambda 内的 `await` 会报 E3032。
  `static x => ...` 禁止捕获外层局部变量。异步委托仍须符合目标签名。
* `Task<int> winner = await Task.WhenAny(a, b);` 后用 `await winner` 读取结果或异常。
  需要下标时写 `await Task.WhenAnyIndex(a, b)`。`List<long>` 仍返回下标。
  `task.IsCompleted` 是 `bool`。`await task.WaitAsync(timeout, token)` 只取消当前等待。
* `new TimeSpan(ticks)` 单位是 100 纳秒。秒数用 `TimeSpan.FromSeconds(1.5)`。
  `TotalSeconds` 属性保留小数，旧的 `TotalSeconds()` 方法向零截断。
* `string.Length` 和字符串下标、切片按 UTF-8 字节计算。`"中😀"` 的
  `ByteLength()`、`Utf16Length()`、`RuneCount()` 分别为 7、3、2。
* `using Zan.Linq;` 后，`xs.AsDeferred().Where(...).Select(...)` 在枚举时读取列表。
  直接调用 `xs.Where(...)` 仍在调用时创建结果列表。
* **先保存任务，再统一等待**。`async string Fetch(string url)` 的调用可保存到
  `Task<string> t = Fetch(url);`。要取值，写 `string page = await t;`。
  `string[] pages = await Task.WhenAll(t, Fetch(b), Fetch(c), Fetch(d));`
  保留传入顺序。也可传 `Task<string>[]` 或 `List<Task<string>>`。
  混合结果类型或含普通 `Task` 时，等待完成后没有结果数组。
  `Task.WaitAll(...)` 同步阻塞并用 `AggregateException` 汇总失败。
  `Task.WaitAll(tasks, 500, token)` 的 500 毫秒由整批任务共享。
  超时返回 `false`，取消抛 `OperationCanceledException`。两者都只停止等待，
  原任务仍可再次等待。回归用例为 `task_wait_all_timeout`。
  GUI 线程用 `await Task.WhenAll(...)`，避免等待时阻塞界面。
  早期版本对多个任务实参推断错了返回类型，回归用例为 `task_all_params`。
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
* **字符串方法是编译器内建，不在 stdlib 里**：`Trim` / `ToLower` /
  `ToUpper` / `StartsWith` / `EndsWith` / `Substring` / `IndexOf` /
  `LastIndexOf` / `Split` / `Replace` / `Contains` / `Equals` 定义在
  `src/compiler/Sema/TypeChecker.Builtins.zan`——grep `stdlib/**/*.zan`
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
* **`string.IndexOf(needle, startIndex)` 的第二参是起始下标**（编译器内建，
  实证，2026-10-27）：从 `startIndex` 起找，返回**绝对下标**（找不到 -1）。
  自己写"查找第一个匹配位置"的辅助函数时**别写成"找到就继续往后找"**——
  那样只要找到过一次，函数最后仍会走到"没有更多匹配"那条分支，把已经
  找到的位置返回成 -1，"存在吗"这个问题永远得到"不存在"的答案。
* 跨包依赖在 `zan.pkg` 的 `[dependencies]` 中声明，应用提交清单和 `zan.lock`。源码根可见不代表单独安装时依赖完整。用 `zan-pm install --frozen` 和 `zan-pm verify` 检查锁定版本。
* Never list attribute names with `*/` inside a `/* ... */` comment —
  `data-on-*/data-if` closes the comment mid-sentence and the rest becomes
  code (209 cascading errors). Separate with `、` or spaces.

* `new T[N]` 创建默认初始化的数组。算法使用非零哨兵时显式填充。列式存储要确认列类型与写入方法相符，回读检查小数与边界值。

## 网络与平台差异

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
  判定器：`<zan-net>/tests/conformance/tls12_rsa_pss_exchange.zan` 与
  `<zan-net>/tests/integration/net_interop_test.py`（独立 Python/OpenSSL 实跑通过）。

## ARC、委托与泛型

* 对象字段持有回调时，核对回调是否强持有原对象。区分直接方法组、闭包与事件订阅，用释放后观察和泄漏报告验证。
* **闭包捕获 `this` 会成引用环**（实证，2026-10-21）：把委托（闭包）存进自己
  的字段、闭包又捕获 `this` → 环 → ARC 回收不掉（`--check-leaks` 报出）。
  委托要捕获就捕获**独立的辅助对象**（如订阅表），别捕获宿主。
  控件内部子按钮事件同理：owner 持有子按钮、Click 闭包再强捕获 owner 也成环。
  用专用 action 对象保存 `weak` owner，闭包只捕获 action，触发时判 owner 存活；
  辅助对象不能再用强字段指回 owner。Tabs 曾因此留住 1006 个对象，修法见
  `github:joyspinch/zan-gui/src/Zan/Gui/Widgets/Models/TabsAction.zan` 的 `weak Tabs owner`。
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
* **包级泛型委托可以自己声明**：`public delegate void EcsEach3<T1,T2,T3>(T1 a,
  T2 b, T3 c);` 合法，可作方法参数（依赖型实例化 `EcsEach3<int, T, U>` 也能用），
  写 ECS/事件这类"带类型参数的回调"不必绕开泛型。
* **运算符重载可用，标量只能在右**（实证，2026-10-22）：值类型写
  `public static V operator +(V a, V b)` 合法（同名同参的一组 `+ - * /`）。
  混合标量时**只能标量在右**：`v * 2.0` 合法，`2.0 * v` 编译器报
  "cannot apply operator to 'double' and 'V'"——语言限制，别绕。
* **列表与字典**。`new List<int>(8)` 预留容量，`Count` 仍为零。已有列表可用 `Reserve(n)` 扩容。按值删除用 `Remove(item)`，按位置用 `RemoveAt(index)`，连续区间用 `RemoveRange(index, count)`。修改列表中的结构体时，读取到局部变量、更新字段后写回该索引。
* `Sort()` 与 `Sort(comparison)` 原地排序。保留输入顺序时先构造 `var sorted = new List<int>(values);`，再调用 `sorted.Sort()`。比较器按负数、零、正数表示先后关系。
* `List<T>.Count`、`Dictionary<K,V>.Count`、`Keys` 和 `Values` 是属性。每次读取 `Keys` 或 `Values` 都会构造新列表。按键排序后用 `map[key]` 取对应的值，避免把重新排序的键与原来的值逐下标配对。
* 标准库的 `Queue<T>`、`Stack<T>`、`HashSet<T>`、`LinkedList<T>` 使用 `Count()`。对不同 SDK 版本或同名类型，核对实际导入的声明。
* 跨文件共享结构体变更后，用不同字段值验证完整读写和传参，覆盖嵌套字段和数组元素。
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
  清理未确认也判失败。参考 `<zan-data>/tests/integration/mysql_acceptance.py`，fixture
  为同名 `.zan`；编译验收仍由持共享构建锁的会话执行。
* **`StringBuilder` 是编译器内建的**（实证，2026-10-26 复核修正）：
  见 `src/compiler/Sema/TypeChecker.Builtins.zan`——它**不是
  stdlib 源码**，但 `using System.Text;` 后可以直接用
  （`Append`/`AppendLine`/`ToString`/`Clear`）。stdlib 源码里搜不到
  `class StringBuilder` 不代表它不存在——**内建类型要查编译器内建表核实，别只看 stdlib 目录**。
  （`List<T>` 与 `Dictionary<K,V>` 同理，都是内建。）
* **`JsonValue.Parse` 对坏 JSON 抛异常，不是返回 null**（实证，2026-10-26）：
  畸形 JSON 抛 `JsonException`（"Malformed JSON at position N"）。
  解析**外部输入**（网络响应、用户文件）必须自己兜 try/catch——
  以为它返回 null 而直接 `if (root == null)` 判断的代码，遇到畸形响应
  会把异常抛给调用方。`JsonValue.ParseLenient` 是不抛的版本（返回
  已解析的部分）。
* **实例方法组强持有接收者**：`callback = this.Handle` 与裸 `Handle` 都创建接收者闭包；对象持有委托、委托又持有对象就成强环，需清空或解除订阅。直接回挂当前对象触发 E2009，宿主返回当前实例方法组触发 E2072（自举尚缺此返回警告）；局部别名与任意对象图不在静态警告的完整覆盖范围内，不能把“无警告”当作“无环”。静态方法组、已有委托字段与同名局部遮蔽不得误报。回归：`method_group_this_cycle` / `method_group_this_return` / `method_group_this_clean`。
* **闭包捕获 `this` 逃逸方法作用域会触发 ARC 警告**（实证，2026-10-23）：
  `return this.Of<string>(n, i => this.random.String())` 报 "returned closure
  captures 'this' and escapes method scope"。定式：先把要用的字段拷进局部
  变量（`Random r = this.random;`），lambda 里只用局部变量，警告消失。
* **`int` 的十六进制字面量超过 0x7FFFFFFF 要 `unchecked`**：
  `unchecked((int)0x80000000)`；否则溢出编译报错。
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
* **泛型里 `new T()` 需要 `where T : new()` 约束**（已修复，原 TASKS A462）：
  未声明 `where T : new()` 时编译期直接报 `E2057`，不再静默返回 null；
  或要求调用方传工厂委托（`Func<TTarget>`）。
* **线程亲和与确定性检查改为特性驱动**（`[UiThreadOnly]` / `[UiDispatch]` / `[NonDeterministic]`）：
  标记 `[UiThreadOnly]` 的类及其子类在后台线程（`Thread.Start` / `Task.Run`）直接访问
  触发 W2211/E3109，经标记 `[UiDispatch]` 的方法投递的回调豁免；标记 `[NonDeterministic]`
  的命名空间/类型/成员在 `[Deterministic]` 作用域内被拒绝（S0132）。
* **结构体是值语义，成员赋值改的是副本**（实证，2026-10-28）：`Pt q = h.P;
  q.X = 99;` 之后 `h.P.X` 仍是原值——`q` 是副本。凡是"变换/映射/原地更新"
  类 API，签名必须**交还新值**（`Func<TSource, TTarget, TTarget>`），就地
  改成员改的是副本、调用方看不到。（`Zan.Mapping` 的成员规则按这条设计。）
* **委托家族 C# 同名，多参按 arity 自动合成**（实证，2026-11-02）：
  `stdlib/System/Action.zan` 声明 `Action<T>`、`Func<T,TResult>`、`Predicate<T>`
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
* **泛型方法里可以创建捕获泛型形参的闭包**（实证，2026-10-29）：
  `void Register<T>(...)` 里把 `fromJson(argsJson)` 写进 lambda 再赋给
  `Func<string, R>` 能正常工作（`T` 在闭包里可用）。这条让"泛型强类型 +
  显式序列化委托"这种没有反射也能做的设计成立。
* **`Directory.GetFiles` 返回完整路径（C# 口径，实证 2026-11-02）**：磁盘项拼 ReadPath 解析目录、内嵌项拼原始 path；裸文件名用 `Directory.GetFileNames`（承接旧裸名契约，内嵌枚举同语义）。注意 `GetDirectories` 仍是裸目录名（既有调用面大，迁移另行安排），完整目录路径用 `GetDirectoryPaths`。曾按裸名实现是 C# 移植陷阱，已迁 48 站点（27 处拼接裸名改 GetFileNames，叶子提取/计数类保持 GetFiles 自动升级）。
* **`File.AppendAllText` 不加 BOM**（实证，2026-10-29）：追加的内容原样写入，
  换行按传入的字符串来（自己带 `\n`），不会替你补 BOM 或转成 CRLF。
  读回来用 `File.ReadAllText` / `ReadAllLines`。
* 用解析 API 验证外部文本。需要区分无效值和合法零值时检查 `TryParse` 的布尔结果，测试空输入、格式错误和超界值。
* **`JsonValue.SetAt(i, v)` 只替换已有元素，不追加**（实证，2026-10-21）：它内部
  是 `if (i < items.Count) items[i] = v;`——对 `NewArray()` 建出来的空数组调
  `SetAt(0, ...)` **静默什么也不做**，序列化出来是 `[]`。追加元素要用
  `Append(v)`（另有 `AppendStr` / `AppendInt` / `AppendDouble` / `AppendBool`）。
  症状是"JSON 报告里数组永远是空的"，而 `Set` 写对象字段是好的——同一个类里
  一半正常一半为空，很容易怀疑是自己数据结构写错了。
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

## 包和命名空间

* `using X;` 只加载声明 `namespace X;` 的文件。引用 `X.Y` 的类型必须单独导入 `X.Y`。核对条件编译后的实际声明，目录名只能帮助定位。
* 包若在清单头部声明 `namespace_root`，只为这个根和它的后代建索引。`namespace_layout = "directory"` 还要求 `src/` 下的路径与命名空间逐段匹配，注意大小写和 `Models/` 规则。目录布局不会改变精确导入语义。
* **ORM 的 `Insert<T>` / `Select<T>` / `Update<T>` / `Delete<T>` 是扩展方法，
  不是 `IDbConnection` / `IDbExecutor` 的接口方法**：真身在纯反射 ORM 库
  `github:joyspinch/zan-data/src/Zan/Data/Orm/`（`DbExtensions.zan` 按反射物化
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
