# Zan Standard Library Specification

## C# migration notes

* For asynchronous waits, use `await Task.WhenAll(a, b)` and `await Task.WhenAny(a, b)`.
  See [tasks and cancellation](#37-systemthreading--tasks-channels--cancellation-implemented-surface)
  for the return types and timeout conventions. Zan also allows synchronous methods
  to wait with `await`. In a lambda, explicitly write `async` to suspend.
* `await using` awaits `DisposeAsync` on normal exit, early return and exceptions.
  A resource can implement `System.IAsyncDisposable` or expose the method directly.
* `string.Length`, `ByteLength()`, indexing and slicing use UTF-8 bytes.
  `"中😀".Utf16Length()` is 3 as in .NET and `RuneCount()` is 2 Unicode scalars.
* Arrays and lists support `[first, ..items, last]`, `[^1]`, `[1..^1]` and
  `is [var first, .., var last]`. Slices copy the requested elements.
  `?[i]` skips `i` for a null receiver. `??=` skips assignment and the
  right-hand expression when a value is already present.
* A `switch` expression with no matching arm throws `SwitchExpressionException`.
  Use a discard arm for an explicit fallback. Set `required` members at creation.
* [Configuration binding](https://github.com/joyspinch/zan-configuration/blob/main/README.md) supports
  `Config.Load<T>(path, section)` and `section.Get<T>(validate)`.

## 1. Design Principles

### 1.1 Source Distribution

The standard library is distributed as **Zan source code** (`.zan` files). It is compiled together with user code — no precompiled binaries, no separate installation step.

### 1.2 Non-Intrusive Architecture

Following aardio's model:

- **No global state pollution** — each module is self-contained
- **Lazy loading** — modules are loaded only when `using` imports them
- **Bundled native deps** — DLLs/SOs live in `drivers/<platform>/` directories next to the module, listed in a `driver.manifest` and bundled on `--publish`
- **Package-extensible** — namespaces can also be supplied by installed packages (`.zan-packages/` + `zan.lock`, see §4)
- **No package manager required for stdlib** — the stdlib ships with the compiler as source; files exist, they work

### 1.3 Platform Abstraction

There is no `native/{win,linux,macos}/` tree. Native driver binaries live in a
`drivers/` subdirectory of the module that owns them, one subdirectory per
target (named after the cross-compile toolchain, see `src/compiler/Driver/`):

```
<module>/drivers/             # example native driver layout
├── driver.manifest           # one `-l` basename per line, e.g. "sqlite3"
├── win-x64/                  # native DLL + import lib
├── win-arm64/
├── linux-x64/
├── linux-arm64/
├── macos-x64/
└── macos-arm64/
```

`zanc` discovers every `drivers/driver.manifest` under the `stdlib` and `packages` roots at
compile time (in `src/compiler/Driver/`); on `--publish`
the listed libraries are copied next to the executable (default
`--link-mode shared`; `--link-mode static` folds a driver into the exe where
a static archive exists).

Cross-platform code is written with conditional compilation. The predefined
symbols are `WINDOWS`, `WIN32`, `LINUX`, `MACOS`, `APPLE`, `ARM64`, `X86_64`,
`RISCV64`, `WASM32`, `WASI`, `MUSL` and `ZAN` (defined in `src/compiler/Driver/`);
stdlib code tests them directly, e.g.:

```csharp
using System;

class PlatformProbe {
    static string Os() {
        #if WINDOWS
        return "windows";
        #elif MACOS
        return "macos";
        #elif WASI
        return "wasi";
        #else
        return "linux";
        #endif
    }
}
```

(`#if WINDOWS` / `#if LINUX` / `#if MACOS` are the forms actually used across
`stdlib/`, e.g. `System/Interop.zan` and `Gui/Backend/Window.zan`.)

---

## 2. Directory Structure

Layout rule: the `System/` root holds **core primitives only** (Array,
DateTime, Guid, Random…). Thematic groups — exceptions, FFI/interop,
extension methods — live in same-namespace subdirectories (`Exceptions/`,
`Interop/`, `Extensions/`, like the pre-existing `Models/`): their files
still declare `namespace System`, and the compiler pulls them in exactly
like root files (first-file namespace probe in `src/compiler/Driver/`
— one level deep, every file in such a subdirectory
must declare the parent namespace). Keep new non-primitive files out of
the root: everything loose there gets compiled into every `using System;`
program.

```
stdlib/
├── System/                          # namespace System（核心基石原语）
│   ├── Action.zan                   # Action/Func/Predicate 基础委托
│   ├── AppPath.zan                  # 应用路径解析辅助
│   ├── Array.zan                    # 数组辅助方法
│   ├── Binding.zan                  # typed property read/write bindings (Binding<T>)
│   ├── BitConverter.zan             # 字节与数值位转换
│   ├── ConsoleColor.zan             # ConsoleColor enum
│   ├── Convert.zan                  # 进制/Base64/Hex 等转换扩展（与编译器内建 Convert 互补）
│   ├── DateTime.zan                 # Date and time
│   ├── Decimal.zan                  # 高精度十进制数
│   ├── DetMath.zan                  # S25 纯 Zan 确定性 IEEE-754 位级一致数学库（无平台 libm 调用）
│   ├── Environment.zan              # 进程/环境变量/目录辅助（与编译器内建 Environment 互补）
│   ├── GC.zan                       # Allocation tracking + memory metrics (A464)
│   ├── Guid.zan                     # UUID generation
│   ├── IDisposable.zan              # 资源释放契约
│   ├── OperatingSystem.zan          # OS 判定辅助
│   ├── Random.zan                   # Random numbers (non-cryptographic)
│   ├── RandomNumberGenerator.zan    # OS CSPRNG bytes
│   ├── RuntimeGuard.zan             # 语言层 [Protected] 零明文内存保护、反调试与多时钟源反加速器
│   ├── RuntimeInformation.zan       # 平台架构/OS 信息
│   ├── Stopwatch.zan                # monotonic clock + elapsed timing (QPC / clock_gettime)
│   ├── StringView.zan               # 零拷贝字符串切片视图
│   ├── TaskJoin.zan                 # async task join helpers
│   ├── TimeSpan.zan                 # Time span
│   ├── TimeZoneInfo.zan             # 时区信息
│   ├── WeakEventManager.zan         # 弱引用事件管理器
│   ├── WeakReference.zan            # 弱引用包装
│   ├── ZanVersion.zan               # version constants
│   │
│   ├── Exceptions/                  # namespace System — 核心运行时与IO异常基类（领域异常如 HttpRequest/Json/Regex/Socket 分别归属对应包）
│   ├── Interop/                     # namespace System — FFI/marshaling: NativeMemory (Copy/Fill/AsF32/AsF64/AsI32/AsI64), Marshal, SafeHandle, Com, Wide
│   ├── Extensions/                  # namespace System — ListExtensions, StringExtensions, MemoryExtensions
│   ├── Buffers/                     # namespace System.Buffers — ArrayPool 等缓冲池
│   ├── Diagnostics/                 # namespace System.Diagnostics — Process 子进程派生、ArcDiagnostics 在线快照与 Tracing/Activity
│   │
│   ├── IO/                          # System.IO 原语基石
│   │   ├── File.zan                 # 基础文件读写与同步/异步双轨 API
│   │   ├── Directory.zan            # 目录扫描、创建与双轨异步操作
│   │   ├── Path.zan                 # 跨平台路径解析、规范化与合成
│   │   ├── Stream.zan               # 基础抽象流
│   │   ├── FileStream.zan           # 文件流
│   │   ├── MemoryStream.zan         # 内存流
│   │   ├── StreamReader.zan         # 文本读取流
│   │   ├── StreamWriter.zan         # 文本写入流
│   │   ├── FileAccess.zan           # 文件访问权限枚举
│   │   ├── FileMode.zan             # 文件打开模式枚举
│   │   ├── ByteBuffer.zan           # 可增长字节缓冲区
│   │   ├── FileInfo.zan             # 文件元数据
│   │   ├── FileInfoEx.zan           # 文件扩展信息与属性探针
│   │   └── SeekOrigin.zan           # 偏移枚举
│   │
│   ├── Collections/Generic/         # System.Collections.Generic 基础集合容器
│   │   ├── HashSet.zan              # 哈希集合
│   │   ├── LinkedList.zan           # 双向链表（含 O(1) AddLastNode/RemoveNode/MoveToLast）
│   │   ├── Queue.zan                # 连续环形数组 FIFO 队列
│   │   ├── Stack.zan                # LIFO 栈
│   │   ├── PriorityQueue.zan        # 最小堆优先队列
│   │   ├── RingBuffer.zan           # 定长环形缓冲
│   │   ├── KeyValuePair.zan         # 键值对（KVP 历史孪生类已收敛统一入本类）
│   │   ├── IEnumerable.zan          # 迭代器接口
│   │   └── IEnumerator.zan          # 枚举器接口
│   │
│   ├── Numerics/                    # System.Numerics
│   │   ├── BitOperations.zan        # 硬件位操作内建（PopCount/LeadingZeroCount/TrailingZeroCount 等）
│   │   ├── MathUtil.zan             # 数学工具（Pi/Log/Exp/Clamp/Lerp 等）
│   │   ├── Vector2/3/4.zan          # 2D/3D/4D float 向量
│   │   ├── Matrix4x4.zan            # 4x4 矩阵
│   │   ├── Quaternion.zan           # 四元数
│   │   ├── Noise.zan                # 确定性噪声
│   │   ├── RandomExt.zan            # xorshift64* PRNG
│   │   └── Spline.zan               # 样条曲线
│   │
│   ├── Text/                        # System.Text
│   │   └── Encoding.zan             # UTF-8/16/32 编码解码
│   │
│   └── Threading/                   # System.Threading 并发基石（Channel, TaskCompletionSource, CancellationToken, AsyncGate, AsyncRwLock, Mutex, RwLock 等）

packages/                            # 独立拆解的高性能可复用包生态
├── Zan.Configuration/               # 配置提供程序体系（IConfiguration, ConfigurationBuilder, JsonFile, EnvFile 等）
├── Zan.Json/                        # 完整 JSON 栈：JsonValue, JsonDoc, Schema, JsonPath, JsonPatch
├── Zan.Formats/                     # 统一格式生态：CSV, TOML, YAML, CBOR, BSON, MessagePack, Protobuf, INI, XLSX, Markdown, QR
├── Zan.Xml/                         # XML DOM / XPath / Writer
├── Zan.IO/                          # 扩展 I/O：MemoryMappedFile、DirectoryTree、DirectoryWatcher、Compression (Deflate, GZip, Zip, Tar, BZip2, Zstd)
├── Zan.Net/                         # 完整网络栈：Socket, Tcp/Udp, Http/Https, Tls, WebSocket, Mqtt, Modbus, Sse, Rpc
├── Zan.Web/, Zan.Mvc/               # Web 服务端框架、路由、WsHub、MVC 脚手架与管理后台模块
├── Zan.Desktop/                     # 桌面与操作系统服务：Automation, TrayIcon, Display, Device, Media, Clipboard
├── Zan.Data/, Zan.DataFrame/        # 数据访问与持久化（Sqlite, MySql, Postgres, Firebird, SqlServer, TDengine, Redis, Orm, ZanDb）与表格分析（DataFrame/Pivot/Merge/Reshape）
├── Zan.Caching/, Zan.Diagnostics/   # 高性能内存 LRU 缓存（MemoryCache）与结构化日志/落地端（MemoryLogSink 等）
├── Zan.Security/, Zan.Ssh/, Zan.Web3/ # 密码学/JWT/X509、SSH 客户端、Web3/RPC/助记词
├── Zan.Ai/, Zan.Tensor/             # LLM 运行时（AiClient, AiStream, Rag, VectorStore）与张量计算
├── Zan.Linq/, Zan.Text/, Zan.Globalization/ # LINQ 与惰性 Stream、Regex/文本引擎、多语言与农历
├── Zan.Gui/                         # 纯 Zan 自举的 GUI 原生渲染框架
│   ├── Zan.Gui.Charts/              # 工业级图表组件
│   ├── Zan.Gui.DataTable/           # 高性能虚拟化表格
│   ├── Zan.Gui.Browser/             # WebView 与 CEF 双驱动内嵌浏览器
│   └── Zan.Gui.Cad/, Zan.Gui.Media/, Zan.Gui.Workplace/
└── Zan.Game/ (+ Zan.Game.Arpg/Board/Cards/Factory/Idle/Tactics) # 游戏引擎架构、物理、寻路、粒子、程序化生成（WFC）与玩法基座
```

**Compiler builtins vs. stdlib files.** `Console`, `Math`, `String`, `List<T>`,
`Dict<K,V>`, `StringBuilder` and the array/string types are implemented inside
the compiler (`src/compiler/Sema/`), so there are no `System/Console.zan`,
`System/Math.zan`, `System/String.zan`, `Collections/List.zan` or
`Text/StringBuilder.zan` files. `Convert` and `Environment` have compiler
builtins complemented by source extensions in `stdlib/System/Convert.zan` and
`stdlib/System/Environment.zan`. There are no `mod.zan` entry points anywhere:
a namespace is simply a directory (see §4).

---

## 3. Core Modules API

### 3.1 System.Console

`Console` is a **compiler builtin** (`src/compiler/Sema/`) — there is
no `System/Console.zan` file. Its members are:

```csharp
// Output
static void WriteLine(object value);
static void Write(object value);
static void PrintLine(object value);    // alias of WriteLine (same lowering)
static void ErrorWriteLine(string value); // writes a line to stderr

// Input
static string ReadLine();
static int Read();                      // reads one character
static int ReadKey([bool intercept]);   // waits for a keypress

// Appearance
static void Clear();
static void ResetColor();
static ConsoleColor ForegroundColor;    // get/set property
static ConsoleColor BackgroundColor;    // get/set property
static string Title;                    // get/set property (console window title)
```

`ConsoleColor` comes from `stdlib/System/ConsoleColor.zan`. There is no
`Error`, `SetCursorPosition` or `SetColor` member. Use
`Console.ErrorWriteLine(string)` for stderr; `WriteLine` writes to stdout.

The built-in `Dictionary<K,V>` (`Dict<K,V>`) exposes `Count`, `Keys` and
`Values` as properties: write `map.Keys`, without parentheses. The standard
library's `HashSet<T>` exposes `Keys()` as a method; it returns a snapshot in
insertion order. These are distinct APIs, so do not substitute one spelling
for the other.

### 3.2 System.Math

`Math` is also a **compiler builtin**. Its members are:

```csharp
static double Abs(double value);
static uint Max(uint a, uint b);
static ulong Max(ulong a, ulong b);
static nint Max(nint a, nint b);
static int Max(int a, int b);
static long Max(long a, long b);
static double Max(double a, double b);
static uint Min(uint a, uint b);
static ulong Min(ulong a, ulong b);
static nint Min(nint a, nint b);
static int Min(int a, int b);
static long Min(long a, long b);
static double Min(double a, double b);
static double Pow(double x, double y);
static double Sqrt(double value);
static double Round(double value);
static double Floor(double value);
static double Ceiling(double value);
static double Sin(double value);
static double Cos(double value);
static double Tan(double value);
static double Atan(double value);
static double Atan2(double y, double x);
static double Asin(double value);
static double Acos(double value);
```

`Min`/`Max` preserve integer results: `int` with `int` returns `int`, and
`long` with `int` or `long` returns `long`, without a floating-point round trip.
Small integer operands promote to `int`; unsigned-only operands involving
`uint` or `ulong` return that unsigned type and compare without interpreting
the high bit as a sign. Mixing `uint` with a signed integer returns `long`;
mixing `ulong` with a signed integer requires an explicit conversion.
`nint` with smaller signed integers returns `nint`. If either operand is
`float` or `double`, both operands and the result use `double`; converting
that result to an integer requires an explicit cast. Type inference and
code generation use the same selection rules.

There are no `PI`/`E` constants, no logarithms (`Log`/`Log2`/`Log10`), no
`Clamp`, and no generic `Min`/`Max`. The trigonometry family is available, but
`Math.PI` is **not** — use `System.Numerics.MathUtil.Pi` instead.

### 3.2b System.Numerics（数值层扩展）

`System.Numerics` lives in `stdlib/System/Numerics/`. The geometry types are
`float` (so they convert to/from the matrix types without precision loss);
scalar and sampling helpers are `double` (the built-in `Math` floating-point helpers use `double` too,
and game-side math in this repository is `double`-dominant).

| File | Type | What it gives you |
|---|---|---|
| `Vector2/3/4.zan` | `float` struct | Existing geometry primitives (`Add`/`Subtract`/`Dot`/`Cross`/`Normalize`/`Lerp`/…). **No operators** — `a + b` does not compile; use the static methods. |
| `Matrix4x4.zan` | `float` struct | `Identity`/`CreateTranslation`/`CreateScale`/`Multiply`/`Transpose`/`Transform` (row-vector convention: `Transform(v, m)` is `v * m`). |
| `BitOperations.zan` | — | `PopCount`/`LeadingZeroCount`/`TrailingZeroCount`/`RotateLeft`/`ReverseEndianness`/`Log2`/… |
| `MathUtil.zan` | `double` | `Pi`/`Tau`/`E`/`DegToRad`/`RadToDeg`/`Epsilon`, `Clamp`/`Clamp01`/`ClampInt`, `Lerp`/`LerpUnclamped`/`InverseLerp`/`Remap`, `SmoothStep`/`SmootherStep`, `Sign`, `Approximately`, `Wrap`/`PingPong`, `MoveTowards`, `DeltaAngle`/`LerpAngle`, `DegreesToRadians`/`RadiansToDegrees`, `Step`, `Hermite`, `RoundTo`, and **`Log`/`Exp`** (the built-in `Math` has neither). |
| `Quaternion.zan` | `float` struct | `Identity`/`FromAxisAngle`/`FromEuler(Degrees|Radians)`/`ToEuler(Degrees|Radians)`/`Multiply`/`Rotate`/`Slerp`/`Lerp`/`Angle`/`Normalize`/`Inverse`/`Conjugate`/`ToMatrix`/`LookRotation`. `q1*q2` means "apply `q2` first"; euler order is YXZ; angle arguments always carry a `Degrees`/`Radians` suffix. `Matrix4x4.Transform(v, q.ToMatrix())` equals `Quaternion.Rotate(v, q)`. |
| `Noise.zan` | `double` class | Seeded, reproducible: `Value2D`/`Value3D`/`Perlin2D`/`Perlin3D`/`Fbm2D`/`Ridged2D`. Values stay in `[-1, 1]`. |
| `RandomExt.zan` | `double` class | xorshift64\* PRNG: `NextDouble`/`NextRange`/`NextInt`/`NextBool`/`NextNormal`/`NextExponential`, plus `Pick<T>`/`WeightedPick<T>`/`Shuffle<T>`/`Shuffled<T>`. Same seed ⇒ same sequence. Not cryptographically safe (use `System.RandomNumberGenerator`). |
| `Spline.zan` | `float` class | Catmull-Rom (`Evaluate`), cubic Bezier (`EvaluateBezier`), Hermite (`EvaluateHermite`), `ApproximateLength`, `Resample` (uniform arc length). Control points are `List<Vector3>`. |

### 3.2c System.RuntimeGuard 与 `[Protected]`（内存防篡改与反加速器）

`stdlib/System/RuntimeGuard.zan` 提供语言/运行时级防篡改基础设施，配合编译器脱糖阶段（`ProtectedDesugarer`）与 `--publish` / `--release` 默认保护工作：

1. **`[Protected]` 字段特性（`System.ProtectedAttribute`）**：
   - 标记在类或结构体的数值/布尔字段上（支持实例字段与 `static` 字段，含字段初始值；支持类型：`int`、`uint`、`long`、`ulong`、`float`、`double`、`short`、`ushort`、`byte`、`sbyte`、`bool`）。
   - 编译器在 AST 阶段将该字段自动改写为 4 个 `long` 隐藏槽（主密文 `V`、按位取反校验 `C = ~V`、每写必换的 64 位 SplitMix64 动态密钥 `K`、独立派生掩码备份槽 `B`）以及同名属性读写器。堆/全局内存中永不出现明文数值；外部内存修改器改写任意一侧时，下次读取自动校验、以完好侧回滚并立即换钥重加密。
   - 注意：脱糖后原字段变为属性，不能直接按 `ref`/`out` 传递；如需禁用脱糖进行 A/B 排查，可传 `--protect-fields=off` / `--no-protect-fields`。

```csharp
using System;

class PlayerWallet {
    [Protected] public long Gold = 1000;
    [Protected] public int Ingot = 50;
    [Protected] public double CritRate = 0.25;
}
```

2. **`System.RuntimeGuard` 反加速器与反调试守卫**：
   - 策略常量：`PolicyOff (0)`、`PolicyWarn (1)`、`PolicyThrottle (2)`、`PolicyExit (3)`。
   - `--publish` / `--release` 默认启用 `--anti-tamper=throttle`，编译器会在 `Main()` 入口自动插入 `RuntimeGuard.Arm(policy)`（并默认启用 `--obfuscate-strings` 与 `--hide-diagnostics`）；也可通过 `--anti-tamper=off|warn|throttle|exit` 或 `--no-anti-tamper` 显式覆盖。
   - 帧循环保护：游戏主循环将每帧时间间隔 `dt` 经 `RuntimeGuard.ClampDelta(dt)` 过滤；Windows 上直接读取内核只读页 `KUSER_SHARED_DATA.InterruptTime (0x7FFE0008)` 与 `QPC`、`GetTickCount64` 三源交叉校验（POSIX 上与 `time(0)` 核对），在用户态变速齿轮/加速器 Hook 时自动将 `dt` 折算回真实内核时间（`PolicyThrottle`）或直接退出（`PolicyExit`，退出码 73）。
   - 公开方法：`Arm(int policy)`、`CheckSpeed()`、`ClampDelta(double dt)`、`Policy()`、`IsArmed()`、`TamperCount()`、`SpeedTamperCount()`、`IsTampered()`、`IsSpeedTampered()`、`IsDebuggerDetected()`、`LastTamper()`、`ResetStatsForTest()`。

```csharp
// 在游戏帧更新中过滤 dt 并提示异常
dt = RuntimeGuard.ClampDelta(dt);
if (RuntimeGuard.IsSpeedTampered()) {
    ShowToast("检测到异常加速，已自动限速");
}
```

### 3.3 System.Collections.List<T>

`List<T>` is a **compiler builtin** (dynamic array with copy-on-write
semantics; `src/compiler/Sema/`). Its built-in members are:

```csharp
// Properties
int Count { get; }
T this[int index] { get; set; }         // indexer

// Modification
void Add(T item);
void AddRange(List<T> items);
void Insert(int index, T item);
void RemoveAt(int index);
void Clear();

// Query
bool Contains(T item);
int IndexOf(T item);
int LastIndexOf(T item);

// Order
void Reverse();
```

There is no `Capacity`, `Find`, `FindAll`, `Map`, `Aggregate`, `ToArray` or
`Slice` on `List<T>` itself.

**Extensions.** Additional operations come from extension methods:

- `System.ListExtensions` (`stdlib/System/Extensions/ListExtensions.zan`):
  `Remove(item)`, `GetRange(start, count)`, and `Sort()` overloads for
  `List<int>`, `List<double>` and `List<string>`.
- `Zan.Linq.Enumerable` (independent package `Zan.Linq`, see §3.6):
  `Where`, `Select`, `SelectMany`, `Any`, `All`, `Count`, `First(OrDefault)`,
  `Last(OrDefault)`, `Single(OrDefault)`, `Take`, `Skip`, `Reverse`,
  `OrderBy*`, `GroupBy`, `Contains`, `Distinct`, `In`, `Like`, `Aggregate`,
  `Sum`, `Min`, `Max`, `Average`, `ToList`.

So `list.Remove(x)`, `list.Sort()` and `list.Where(...)` resolve to the
extensions, not to built-in members (this is why `ListExtensions`/`Enumerable`
need a `using` — see §3.6).

### 3.4 System.IO.File

`File` is a static helper class in `stdlib/System/IO/File.zan`:

```csharp
static string ReadAllText(string path);
static async string ReadAllTextAsync(string path, CancellationToken cancellationToken = null);
static byte[] ReadAllBytes(string path);
static List<string> ReadAllLines(string path);
static async List<string> ReadAllLinesAsync(string path, CancellationToken cancellationToken = null);
static void WriteAllText(string path, string content);
static async void WriteAllTextAsync(string path, string content, CancellationToken cancellationToken = null);
static void WriteAllBytes(string path, byte[] data);
static void AppendAllText(string path, string content);
static async void AppendAllTextAsync(string path, string content, CancellationToken cancellationToken = null);
static async byte[] ReadAllBytesAsync(string path, CancellationToken cancellationToken = null);
static async void WriteAllBytesAsync(string path, byte[] data, CancellationToken cancellationToken = null);
static async void WriteAllLinesAsync(string path, List<string> lines, CancellationToken cancellationToken = null);
static bool Exists(string path);
static void Delete(string path);
static void Copy(string source, string dest);
static void Move(string source, string dest);
static long GetSize(string path);
static void FlushToDisk(string path);
```

On native targets the async helpers await blocking workers for open, read,
write and close. An already canceled token prevents opening the file. Later
cancellation is cooperative at 64 KiB boundaries and may leave a partial
write. Embedded data is read from memory. WebAssembly retains the synchronous
fallback. These methods materialize the whole result in memory.

`File.FlushToDisk` synchronizes an existing regular file through `fsync` on POSIX
or `FlushFileBuffers` on Windows (which requires write access). Flush or close
all writers first. Missing paths,
wrong file types and synchronization errors throw `IOException`; unsupported
backends throw `PlatformNotSupportedException`. It does not synchronize the
parent directory or promise stronger physical-media behavior than the OS call.
`Directory.FlushToDisk` synchronizes an existing POSIX directory with `fsync`;
Windows reports `PlatformNotSupportedException`. Filesystem refusal remains an
error. These two barriers alone do not make a multi-file update power-loss safe.

`File.IsReparsePoint(path)` detects Windows reparse points and POSIX symbolic
links, including dangling links. It queries the final path component; callers
protecting a complete path must also check every ancestor and control concurrent
directory modification. Missing or unqueryable paths return `false`, so this
boolean query is not authorization to open or modify a path.

There is no `File.Open(path, FileMode)` helper on `File` itself — construct a
`FileStream(path, FileMode, FileAccess)` (`System.IO`) for stream-style access.
The `*Async` variants on `File` are plain synchronous wrappers around the sync
methods (no actual `async` IO), as noted in their doc comments.

**Error model (C#-aligned).** Failures throw instead of silently returning
empty/default values:

- `ReadAllText` / `ReadAllLines` / `ReadAllBytes` / `GetSize` / `Copy` (source)
  throw `FileNotFoundException` when the file cannot be opened.
- `WriteAllText` / `WriteAllBytes` / `WriteAllLines` / `AppendAllText` / `Copy`
  (destination) throw `IOException` when opening, writing or final buffered close
  fails. `Copy` also rejects source read errors instead of treating them as EOF.
  An earlier write/read error takes precedence over a later close failure. Successful
  close confirms delivery to the OS, not power-loss durability or a disk flush.
- `Exists` remains a non-throwing boolean probe.
- `FileNotFoundException` derives from `IOException`, which derives from
  `Exception`, so `catch (IOException e)` and `catch (Exception e)` both work.

These semantics live in the stdlib source (`stdlib/System/IO/File.zan`).
When compiling **without** `--auto-stdlib` (no `File` class in the compile
unit), the compiler's builtin `File.*` lowering is used instead, which aborts
the process with `cannot read file` / `cannot write file` on failure.

### 3.5 Zan.Net.Http

For one-off requests, `using Zan.Net.Http.Simple;` supplies `Http.GetAsync(url)`
and `Http.SendAsync("GET", url)`. Dispose the response returned by `SendAsync`.
Import `Zan.Net.Http.Typed` for `Http.GetJsonAsync<T>(url)` and
`Http.PostJsonAsync<TRequest, TResponse>(url, data)` with status checking.
See the [HTTP examples](https://github.com/joyspinch/zan-net/blob/main/README.md#typed-json) for policy and token handling.

```csharp
// HttpClient: using Zan.Net.Http.Client;
// HttpResponse: using Zan.Net.Http;

class HttpClient {                       // independent package Zan.Net (Http/Client/HttpClient.zan)
    HttpClient(string host, int port);   // host:port base; no base-URL form

    // configuration (fluent, return this)
    HttpClient UseTls();                 // HTTPS client
    HttpClient DisableTlsVerify();       // self-signed / dev certificates
    HttpClient SetClientCertificate(string certFile, string keyFile); // always throws NotSupportedException; mTLS unavailable
    HttpClient SetHeader(string name, string value);   // default request header
    HttpClient SetTimeout(int milliseconds);
    HttpClient PinPublicKey(string spkiSha256Base64);
    HttpClient UseCookies();

    // requests — verb helpers return the body string only
    async HttpResponse SendAsync(string method, string path, string body);
    async string GetAsync(string path);
    async string PostAsync(string path, string body);
    async string PutAsync(string path, string body);
    async string DeleteAsync(string path);

    // static one-shot helpers (no client instance needed)
    static async string GetAsync(string host, int port, string path);
    static async string PostAsync(string host, int port, string path, string body);
    static async string GetHttpsAsync(string host, int port, string path);
}

class HttpResponse {                     // builder + parser, no public properties
    // state lives in plain fields (readable within the Zan.Net.Http
    // namespace): statusCode, statusText, body, bodyBytes, bodyBytesLen,
    // contentType, headers, keepAlive

    // static factories
    static HttpResponse Ok(string body);
    static HttpResponse Json(string jsonBody);
    static HttpResponse Text(string text);
    static HttpResponse Bytes(byte[] data, int len, string ct);
    static HttpResponse Redirect(string url);
    static HttpResponse NotFound();
    static HttpResponse ServerError(string message);
    static HttpResponse WithStatus(int code, string text, string body);
    static HttpResponse Parse(string raw);

    // fluent setters (return this)
    HttpResponse SetHeader(string name, string value);
    HttpResponse SetContentType(string ct);
    HttpResponse SetKeepAlive(bool keep);
}
```

`HttpResponse` has **no public properties** — `StatusCode`, `StatusText`,
`Body`, `Headers`, `IsSuccess` etc. do not exist as accessors. Its state is
held in plain fields (visible inside the `Zan.Net.Http` namespace, so
`HttpClient` reads `resp.body` directly) and is normally populated through
the static factories, or from a raw wire response via `HttpResponse.Parse`.
The verb helpers `GetAsync`/`PostAsync`/`PutAsync`/`DeleteAsync` return the
body string only; use `SendAsync(method, path, body)` when you need the
parsed `HttpResponse` (`statusCode` / `statusText` / headers — see "Status
codes" below).

**Error model (C#-aligned).** Connection failures throw instead of silently
returning empty responses:

- `TcpClient.ConnectAsync` returns `null` when the connection fails
  (refused / unreachable); `Socket.ConnectAsync` returns the socket error
  code (0 on success).
- `HttpClient` request methods throw `HttpRequestException` when the TCP
  connect fails, the TLS context cannot be created, or the TLS handshake
  fails. `HttpRequestException` derives from `Exception`.

**Timeouts.** `SetTimeout(ms)` is enforced, not advisory: the connect phase is
bounded by a deadline-polled non-blocking connect and the request/response
phase by the `HttpDeadline` sweeper, which hangs the socket up so a peer that
accepts and then goes quiet cannot park the coroutine forever. Either phase
running out throws `HttpRequestException` with a "timed out after Nms" message.
The sweeper ticks once a second, so the effective granularity is ~1s;
`SetTimeout(0)` disables deadlines.

**Status codes.** The verb helpers (`GetAsync` / `PostAsync` / ...) return the
body only, which makes a 502 error page look like a payload. `SendAsync(method,
path, body)` returns the parsed `HttpResponse` instead, so callers can see
`statusCode` / `statusText` / headers.

**JSON error model (System.Json).** `JsonValue.Parse` throws `JsonException`
("Malformed JSON at position N") on malformed input; the document is
validated with an allocation-free scan before the value tree is built.
`JsonValue.ParseLenient` keeps the previous best-effort behaviour (returns
whatever parsed so far) for authored/tool-emitted documents. The typed
accessors (`Str`/`Int`/`Bool`/`Double`, `As*`) still return the caller's
explicit default when a key is absent or of the wrong kind.

**Streaming forwarder (Zan.Net.Http.Proxy).** `HttpClient` returns a fully
parsed `HttpResponse`, so a forwarder built on it buffers the whole upstream
response: the downstream client sees nothing until the upstream is done, which
makes streaming chat (SSE / chunked token streams) look frozen and leaves
CONNECT / Upgrade unusable. `HttpForwarder` is the streaming path — it moves
bytes with socket primitives only, never materialising a response:

```csharp
namespace Zan.Net.Http.Proxy;

class HttpForwarder {
    HttpForwarder(string listenHost, int listenPort, string upstream);
    // upstream: "https://host[:port]" | "http://host[:port]" | "host:port"

    HttpForwarder SetTimeout(int ms);          // idle timeout, default 5 min
    HttpForwarder SetChunkBytes(int bytes);    // relay block size
    HttpForwarder SetMaxHeadBytes(int bytes);  // head-block cap
    HttpForwarder SetMaxConnections(int max);
    HttpForwarder DisableTlsVerify();          // self-signed upstream
    HttpForwarder DenyConnect();               // refuse CONNECT tunnels
    HttpForwarder SetUpstreamKeepAlive(int maxIdle, int idleMs);
    HttpForwarder DisableUpstreamKeepAlive();  // back to one link per request
    FwdPool UpstreamPool();                    // Hits()/Misses()/IdleCount()

    async void Start();                        // accept loop; one coroutine per conn
    void Stop();
}
```

- Response heads are relayed the moment they arrive, then every body block is
  written downstream as it is read: chunked frames pass through untouched
  (`Transfer-Encoding` is preserved), a `Content-Length` body is relayed
  exactly, and a body with neither is relayed until the upstream closes —
  which is what SSE / `text/event-stream` responses need.
- Request bodies stream the same way, so large uploads are not buffered
  either.
- `CONNECT` and a `101 Switching Protocols` response become raw bidirectional
  byte tunnels (TLS through CONNECT is passed through, not decrypted); either
  direction ending closes both, so no half-open tunnel is left parked.
- Hop-by-hop headers (RFC 7230 6.1) are stripped, `Host` is rewritten to the
  upstream authority and `X-Forwarded-For` is appended.
- Upstream links are pooled and reused (`Connection: keep-alive`), which is
  what makes forwarding a remote API affordable: otherwise every request pays
  a TCP round trip plus, over TLS, a full handshake. A link only goes back to
  the pool when the response end is framed (`Content-Length`, chunked, or a
  by-definition empty 204/304/HEAD body) and nothing is left unread on it, so
  no response tail can leak into the next request; close-delimited streams,
  `101` upgrades and `CONNECT` tunnels still end with the connection. A
  body-less request whose pooled link turns out to be dead is retried once on a
  fresh link. `DisableUpstreamKeepAlive()` restores one-link-per-request.
- https upstreams go through `TlsStream`, so the forwarder itself needs no
  extra TLS plumbing.

See the `http_forwarder_stream` and `http_forwarder_tunnel` regression cases in independent package `Zan.Net`.

---

### 3.6 Zan.Linq.Enumerable

Eager, typed LINQ-style operators over `List<T>` (extension methods; the
static form `Enumerable.Where(list, pred)` also works). Every operator
materialises its result into a new `List`.

```csharp
namespace Zan.Linq;

class Enumerable {
    // filtering / projection
    static List<T> Where<T>(this List<T> src, Predicate<T> pred);
    static List<R> Select<T, R>(this List<T> src, Selector<T, R> sel);
    static List<R> SelectMany<T, R>(this List<T> src, Selector<T, List<R>> sel);

    // quantifiers / counting
    static bool Any<T>(this List<T> src);                      // + (pred)
    static bool All<T>(this List<T> src, Predicate<T> pred);
    static int  Count<T>(this List<T> src);                    // + (pred)

    // element access — First/Last/Single throw InvalidOperationException
    // on empty/no-match (Single also on >1); *OrDefault return the default
    static T First<T>(this List<T> src);                       // + (pred)
    static T FirstOrDefault<T>(this List<T> src);              // + (pred)
    static T Last<T>(this List<T> src);                        // + (pred)
    static T LastOrDefault<T>(this List<T> src);               // + (pred)
    static T Single<T>(this List<T> src);                      // + (pred)
    static T SingleOrDefault<T>(this List<T> src);             // + (pred)

    // partitioning / ordering
    static List<T> Take<T>(this List<T> src, int n);
    static List<T> TakeWhile<T>(this List<T> src, Predicate<T> pred);
    static List<T> Skip<T>(this List<T> src, int n);
    static List<T> SkipWhile<T>(this List<T> src, Predicate<T> pred);
    static List<T> Reverse<T>(this List<T> src);
    static List<T> OrderBy<T>(this List<T> src, KeySelector<T> key);      // int key
    static List<T> OrderBy<T>(this List<T> src, KeySelector<T> k1,
                              KeySelector<T> k2);                          // 2-level
    static List<T> OrderByDescending<T>(this List<T> src, KeySelector<T> key);
    static List<T> OrderByStr<T>(this List<T> src, StrKeySelector<T> key); // string key
    static List<T> OrderByStrDescending<T>(this List<T> src, StrKeySelector<T> key);
    static List<T> OrderByNum<T>(this List<T> src, NumKeySelector<T> key); // double key
    static List<T> OrderByNumDescending<T>(this List<T> src, NumKeySelector<T> key);

    // grouping (order of groups follows first occurrence)
    static List<Grouping<T>> GroupBy<T>(this List<T> src, KeySelector<T> key);
    static List<Grouping<T>> GroupByStr<T>(this List<T> src, StrKeySelector<T> key);

    // set / membership (== semantics; use the *Str forms for string values,
    // or the EqualityComparer overloads for structural equality)
    static bool Contains<T>(this List<T> src, T target);
    static bool Contains<T>(this List<T> src, T target, EqualityComparer<T> eq);
    static bool ContainsStr(this List<string> src, string target);
    static List<T> Distinct<T>(this List<T> src);
    static List<T> Distinct<T>(this List<T> src, EqualityComparer<T> eq);
    static List<string> DistinctStr(this List<string> src);
    static List<T> In<T>(this List<T> src, List<T> values);      // SQL IN
    static List<T> In<T>(this List<T> src, List<T> values, EqualityComparer<T> eq);
    static List<string> InStr(this List<string> src, List<string> values);
    static List<string> Like(this List<string> src, string pattern); // SQL LIKE

    // aggregation
    static A Aggregate<T, A>(this List<T> src, A seed, Accumulator<T, A> f);
    static int Sum(this List<int> src);
    static int Sum<T>(this List<T> src, KeySelector<T> key);
    static double SumNum(this List<double> src);
    static double SumNum<T>(this List<T> src, NumKeySelector<T> key);
    static int Min(this List<int> src);                          // + (key)
    static double MinNum(this List<double> src);
    static int Max(this List<int> src);                          // + (key)
    static double MaxNum(this List<double> src);
    static double Average(this List<int> src);                   // + (key)
    static double AverageNum(this List<double> src);
    static List<T> ToList<T>(this List<T> src);
}
```

Differences from C# (by design or pending compiler work):

- **Eager, not lazy**: every operator runs immediately and returns a `List`;
  there is no `IEnumerable<T>` pipeline.
- **Typed sort keys**: `OrderBy` takes an int key; string and double keys use
  the `OrderByStr` / `OrderByNum` names. Overloads that differ only in the
  delegate's return type would silently mis-bind an untyped lambda.
- **`*Num` aggregate names** for `List<double>` receivers (`SumNum`,
  `MinNum`, `MaxNum`, `AverageNum`) for the same overload-resolution reason.
- **String membership uses the `*Str` forms** (`ContainsStr`, `DistinctStr`,
  `InStr`): the generic forms compare references for strings. For other
  reference types, pass an `EqualityComparer<T>` delegate
  (`delegate bool EqualityComparer<T>(T a, T b)`) to `Contains`/`Distinct`/
  `In` for structural (C# `Equals`-style) semantics.
- **No `ToDictionary`** yet (blocked by a Dictionary generic-value bug).
- `Grouping<T>` exposes `Key` (string), `IntKey` (int) and `Items`.

For deferred list filtering and projection, import `Zan.Linq` and use
`xs.AsDeferred().Where(x => x > 1).Select(x => x * 2)`. Each enumeration
sees the current source. `AsValueEnumerable()` uses the same iterators.
Direct `List<T>.Where` and `Select` still produce immediate snapshots.

### 3.7 System.Threading — tasks, channels & cancellation (implemented surface)

`Task` and `Task<T>` are built into the compiler. An async method runs as a
coroutine state machine. A `long` handle identifies one generation of a task.

| Form | Meaning |
|------|---------|
| `long h = Task.Spawn(Worker(x))` | schedule `Worker` and keep its frame in the local declaration's scope |
| `Task<T> t = Task.Run(Worker(x))` | keep a typed task and read its value with `await t` |
| `Task t = Task.Run(() => { ... })` | run a parameterless action and observe failures with `await t` or `t.Wait()` |
| `await Task.Delay(ms)` / `await Task.Yield()` | suspend this coroutine |
| `await Task.WhenAll(a, b, c, d)` | wait asynchronously for all tasks, with any number of arguments |
| `T[] values = await Task.WhenAll(tasks)` | collect matching `Task<T>` results in input order |
| `await Task.Run(() => 42)` | schedule the function on the coroutine scheduler and read its result |
| `await Task.Delay(ms, token)` | suspend until the delay elapses or cancellation is requested |
| `Task<T> first = await Task.WhenAny(a, b)` | obtain the completed task, then `await first` for its result or failure |
| `await Task.WhenAnyIndex(tasks)` / `Task.WaitAny(tasks)` | obtain the completed task's index asynchronously or synchronously |
| `bool done = task.IsCompleted` | check completion, including faulted tasks |
| `await task.WaitAsync(timeout, token)` | wait with a `TimeSpan`, a cancellation token or both |
| `Task.WaitAll(a, b, c, d)` | block the caller until all tasks finish, discarding results |
| `Task.WaitAll(tasks, 500)` | return `false` if the batch is still pending after 500 milliseconds |
| `Task.WaitAll(tasks, TimeSpan.FromSeconds(2))` | apply one timeout to the whole batch |
| `Task.WaitAll(tasks, token)` | wait until completion or throw `OperationCanceledException` on cancellation |
| `Task.WaitAll(tasks, 500, token)` | combine a millisecond timeout with cancellation |
| `await Task.WhenAll(handles)` | wait for all members of a `List<long>` and propagate the first recorded failure |
| `await Task.WhenAny(handles)` | wait for one member and propagate its failure or return a completed index |
| `Task.IsDone(h)` | 1 if the task finished or its handle is no longer live |
| `Task.Cancel(h)` / `Task.IsCancellationRequested()` | request cooperative cancellation / query the current task |
| `Task.Release(h)` | consume the token and discard outstanding payloads after completion |

`Task.WaitAll` is synchronous. To suspend, use `await Task.WhenAll(...)`.
Task batches reject null tasks. `WhenAny` rejects empty input. Code that
previously expected an index from `WhenAny(Task[])` can use `WhenAnyIndex`.
The `List<long>` overload retains its handle-based contract.
With task arguments, `WhenAny` takes a snapshot of the input and returns
the original winning task, even if it failed or was canceled. Await that task
to observe its result. The other tasks keep running.

```zan
Task<string> first = await Task.WhenAny(primary, backup);
string page = await first;
```

`WaitAsync` throws `TimeoutException` on timeout and `OperationCanceledException`
on cancellation. A later await can still collect the original task's result.
`await Task.Delay(-1, token)` waits for cancellation. Awaiting a task canceled
through `TaskCompletionSource<T>.SetCanceled()` also throws `OperationCanceledException`.
On runtimes with scheduler notifications, task races and interruptible waits
use completion events. A timed wait releases its timer when it finishes early.

`new TimeSpan(ticks)` uses 100 ns ticks. Use `TimeSpan.FromSeconds(seconds)`
to migrate an old seconds-based constructor call. `TotalSeconds` and the
other `Total...` properties return fractional `double` values. Legacy calls
with parentheses such as `TotalSeconds()` truncate toward zero.

`WhenAll` and `WaitAll` accept individual tasks, arrays and lists. When all
arguments have the same `Task<T>` type, `WhenAll` returns `Task<T[]>`.
Mixed result types and plain `Task` arguments produce a `Task` without values.
`await Task.WhenAll()` completes immediately and `await Task.WhenAll<int>()`
produces an empty `int[]`.

```zan
Task<string> first = FetchAsync(url1);
string[] pages = await Task.WhenAll(first, FetchAsync(url2), FetchAsync(url3), FetchAsync(url4));
```

Unless the wait times out or is canceled, both methods finish waiting even
if an earlier task fails. For task arguments,
`await Task.WhenAll(...)` rethrows the first failure in input order.
`Task.WaitAll(...)` throws `AggregateException` on failure.
`InnerExceptions` contains the failures in input order, with thrown strings
wrapped in `Exception`. Use `WhenAll` on a GUI thread to avoid blocking it.

For a timeout or a cancellation token, pass a `Task[]`, `Task<T>[]`,
`List<Task>` or `List<Task<T>>` as the first argument. Import `System.Threading`
for `CancellationToken`. The overloads without a timeout return `void`.
The timed overloads return `true` on success and `false` on timeout.
Use `0` to check immediately or `-1` to wait indefinitely. Values outside
`-1` through `2147483647` milliseconds throw `ArgumentOutOfRangeException`.
Timing out or canceling a wait leaves the tasks running. Keep the tasks
and wait again to collect results or observe failures.

A local `long h = Task.Run(...)` or `long h = Task.Spawn(...)` keeps the task
alive through the enclosing scope. Copying the number into a collection does
not extend that lifetime. For a batch built in a loop, keep the actual tasks
in a task collection through the wait. `handles.Add(Task.Spawn(Worker(x)))`
can lose an early failure before registration and triggers `W2214`.

Each handle-based join holds its own reference to a failure. Another join or
an `await` on the original task can still catch the same exception. Finish
all waits before calling `Task.Release`. A released or expired token cannot
recover the original failure. `TaskJoin.WhenAllPoll` and `TaskJoin.WhenAnyPoll`
only poll completion. Await the tasks themselves to handle failures on those paths.

**Channels** — `Channel<T>` (`stdlib/System/Threading/Channel.zan`) is generic:
`CreateUnbounded()` / `CreateBounded(capacity)`, `TryWrite(T)` /
`async bool Write(T)`, `TryRead(out T)` / `async bool Read(out T)`, `Count()`,
`IsCompleted()`, `Complete()`, `Close()`. A closed-and-drained channel reports
failure instead of blocking.

**Cancellation** — `CancellationToken`, `CancellationTokenSource` and
`CancellationTokenRegistration` (`stdlib/System/Threading/`). A source offers
`new CancellationTokenSource(ms)`, `CreateAfter(ms)`, `CreateLinkedTokenSource(...)`,
`Cancel()` and `CancelAfter(ms)`.
A token offers `Register(callback)` / `Unregister(id)`,
`ThrowIfCancellationRequested()` and `await token.WaitHandle()`. Pass the token
explicitly to downstream operations or bridge it through
`TaskCompletionSource<T>.AttachCancellationToken(token)`.

**Results and exceptions** — `TaskCompletionSource<T>`
(`stdlib/System/Threading/TaskCompletionSource.zan`) is the result-bearing
awaitable: `SetResult` / `TrySetResult`, `SetException` / `TrySetException`,
`SetCanceled` / `TrySetCanceled`, and `await tcs.Task` to consume the outcome
(a stored exception is rethrown at the await point).

**Synchronization & runtime knobs** — `Mutex` (handle-style), `Gate` /
`AsyncGate` (async wait), `AsyncRwLock`, `Semaphore` / `SemaphoreSlim`,
`AtomicInt`, `SharedTable`, `BlockingQueue<T>`, `ThreadLocal<T>`, `Thread`,
`Timer`, `TaskScheduler`, and `AsyncRuntime` (`SetWorkers` / `SetIoShards` /
`SetSyncFast`). The M:N work-stealing scheduler is turned on with
`ZAN_SCHED_WORKERS`. Never hold an OS `Mutex` (`Mutex.Lock` / `WaitOne`) across
an `await` point (a coroutine may resume on another OS thread, causing deadlock
or cross-thread unlock UB); use `AsyncRwLock` (`EnterRead`/`EnterWrite`) or
`AsyncGate` for coroutine-safe synchronization across `await`.

**Callback failures**. Wrap each independent item in a long-running loop with
`TaskScheduler.TryRun(Action)` for synchronous work on the calling thread or
`await TaskScheduler.TryRunAsync(Func<Task>)` for a task factory. Both return
`true` on completion and `false` on failure. A null delegate returns `false`
without a report. A factory returning a null task reports a failure. Neither
entry retries work. Keep cleanup in `finally` and handle expected errors locally.
Once an exception reaches `Main`, the original loop has already unwound.

`Thread.Start` reports an exception escaping the thread body through
`TaskScheduler.AddUnobservedTaskException` subscribers, then ends that thread.
`Timer` reports an exception from a tick through the same subscribers and
continues scheduling ticks. Cancellation callbacks use `TryRun` both during
cancellation and when registering on an already cancelled token. One failed
callback leaves later notifications intact. A subscriber runs on the reporting thread. Keep it
short and call `args.SetObserved()` after recording the failure to suppress the
default diagnostic. Acknowledgement leaves the work result unchanged. An
exception in one subscriber leaves the others running. Nested reports on
the same thread count as unacknowledged and skip subscriber dispatch. Only the
first unacknowledged report per process writes a fixed message to stderr.
Awaited tasks still propagate errors at `await` outside these boundaries.

`Thread.Start`, `Timer` and the protected scheduler callbacks wrap non-Exception throws
(such as strings) in an Exception identifying the callback. The original
string is omitted. Read `TaskScheduler.PublishedExceptionCount` for total
reports, `UnobservedExceptionCount` for reports left unacknowledged and
`HandlerFailureCount` for subscriber failures. These process-wide atomic
counters survive `ClearHandlers()`. Sample their deltas independently because
notifications can be in flight. A dropped Task may retain a failure in its
frame without publishing it. Await the task and handle failures at the job
boundary.

`Span<T>` / `ReadOnlySpan<T>` are compiler-builtin slice structs (pointer +
length) rather than library types — they are the only zero-copy view over
native memory; there is no managed `ArraySegment<T>`.

The async I/O stack is implemented end to end and verified on Linux, macOS and
Windows: one readiness/completion reactor (`src/runtime/`) with `epoll`
(Linux), `kqueue` (macOS/BSD), `IOCP` (Windows) and `select` (fallback)
backends; `Socket.*Async` / `AsyncSocket` / `TcpClient` / `TcpListener` /
`UdpClient` suspend on it.

### 3.8 Zan.Configuration — 配置 provider 体系

`Zan.Configuration` lives in independent package `Zan.Configuration` (`github:joyspinch/zan-configuration`, providing `namespace Zan.Configuration`). A
configuration is a **chain of providers**; the root reads them in reverse
order (the **last added wins**) and every provider answers
`TryGet(key) / Set(key, value) / Load() / GetKeys()`.

**Key space (one rule for every source).** A key is a sequence of segments.
`:` and `__` are equivalent separators, and each segment is normalized to
"first letter upper case, the rest lower case":

| written as | canonical |
|---|---|
| `database:port` | `Database:Port` |
| `DATABASE__PORT` | `Database:Port` |
| `Database:Port` | `Database:Port` |
| `myKey` | `Mykey` |

Canonicalization is idempotent and is applied on **both** write and read, so
`Get("database:port")`, `Get("DATABASE__PORT")` and `Get("Database:Port")`
all hit the same entry. `ConfigurationKeys.Canonical` / `ToEnvironmentName` /
`FromEnvironmentName` expose the mapping.

**Providers.**

| provider | source |
|---|---|
| `MemoryConfigurationProvider` | an in-process dictionary (`AddInMemory` / `AddInMemoryValue`) |
| `EnvironmentConfigurationProvider` | process environment variables |
| `JsonFileConfigurationProvider` | a JSON file (`AddJsonFile`) |
| `EnvFileConfigurationProvider` | a dotenv-style file (`AddEnvFile`) |

**Environment variables.** The variable name is `prefix` + `__` + the
upper-cased segments joined by `__`; a trailing `_` on the prefix is
normalized away (`APP` / `APP_` / `APP__` are the same prefix). So with
prefix `APP`, the key `Database:Port` reads `APP__DATABASE__PORT`, and
`APP__DATABASE__PORT` maps back to `Database:Port`. Only prefixed variables
are visible to a prefixed provider. Known limit: the standard library has
no cross-platform way to *enumerate* environment variables (only `getenv`
point lookups), so this provider answers by key only and `GetKeys()` does
not list environment-backed keys.

**JSON files.** The document is flattened into keys: objects become
`Section:Key`, arrays become `Section:0`, `Section:1`, and scalars keep
their text form (numbers as decimal text, booleans as `true`/`false`);
`null` does not produce a key. `AddJsonFile(path, optional, rootSection)`
puts every key of the file under `rootSection`.

**dotenv files.** One `KEY=VALUE` per line; `#` comments, an optional
`export ` prefix, double-quoted values with `\n`/`\t`/`\r`/`\\`/`\"`
escapes, single-quoted values taken literally, and trailing comments
(` # ...`) stripped from unquoted values. `__` in a key means a section
separator, so `DATABASE__PORT=5432` is the key `Database:Port`.

**Typed reads are strict.** `GetInt` / `GetLong` / `GetBool` parse the text
themselves and fall back to the caller's default when the text is not a
valid value — `Convert.ToInt32` is deliberately *not* used here, because it
returns `0` for `"abc"` instead of failing, which would silently turn a
typo in a config file into a zero.

**Missing files.** A file provider throws `FileNotFoundException` when the
file is missing unless it was added with `optional: true`.

### 3.9 System.Diagnostics.Process

`Process.RunSafe("git", "status", "--short")` and
`Process.CaptureSafe("git", "log", "-1")` accept separate arguments, a
`string[]` or a `List<string>`. Use the list overload with a timeout for
long-running commands. The single-string `Run`, `RunCapture` and `Capture`
overloads invoke a shell and are deprecated. `OpenUrl` accepts HTTP and HTTPS
links. Use `OpenPath` for local files and directories.

`Process.CaptureSafe(exe, args)` starts the executable directly, combines stdout
and stderr, and returns a `ProcessResult` with `exitCode` and `lines`. Arguments
are passed as individual values without invoking a shell. The overload
`CaptureSafe(exe, args, timeoutMs)` uses one monotonic deadline for launch,
output reads, and waiting for exit. `timeoutMs <= 0`, including the default
`-1`, means an infinite wait.

On timeout, `exitCode` is `-1`. Captured output and bytes buffered at timeout
are retained; the direct child is terminated and reaped. A descendant holding
an inherited output pipe cannot extend a positive timeout. This API does not
promise to terminate descendants. Termination and reaping after the deadline
remain subject to OS permissions and scheduling; this is not a hard real-time
guarantee, particularly for a privileged child that changes its user identity.
A launch or capture failure also returns `exitCode = -1`.

`Process.StartProgram(exe, logPath)` returns `0` when the OS accepts the launch
and `-1` when startup fails. On POSIX, this includes failures in redirection,
forking, session setup, and `exec`; a successfully launched executable that
later exits with code `127` is still a successful launch. A nonempty `logPath`
redirects stdout and stderr to that file. The return value describes startup,
not the program's eventual exit status.

`ProcessSpawn.Spawn(exe, args, cwd)` starts a child with a live stdin pipe and
one output pipe for stdout and stderr on Windows, Linux, and macOS. An empty
`cwd` inherits the caller's working directory. On POSIX, executable names without a
slash are looked up in `PATH`, and arguments are passed directly as argv values.
Launch failures, including an invalid working directory or a failed `exec`,
return `null`. A program that launches and exits with code `127` yields a
`ProcessSpawn` whose `WaitExitCode` returns `127`. Unsupported targets,
including WebAssembly, return `null`. POSIX cross-compilation requires a
`zanrt_sync.o` for the target built from the matching runtime source.

`ReadAvailable(maxBytes)` reads up to the requested byte count without blocking
and returns an empty string if no bytes are available. Each POSIX read is also
capped at 64 KiB. `WriteLine` writes UTF-8 followed by a newline and can block
while the child reads. On POSIX a broken input pipe returns `false` without
changing the host's SIGPIPE handling.

`WaitExitCode(timeoutMs)` waits indefinitely for a nonpositive timeout. A
bounded wait returns `-258` on timeout or `-1` on a wait error. Use
`HasExitCode()` to distinguish these statuses from a Windows program that
returns the same value. On POSIX, a completed wait reaps the child. With
`Spawn`, `Kill` targets the direct child and `Dispose` closes the pipes. POSIX
`Dispose` also terminates and reaps the direct child if needed.

`SpawnManaged(exe, args, cwd)` includes descendants in the job lifecycle. On
Windows it assigns the child to a Job Object at creation. If assignment fails,
launch returns `null`. `SpawnCommandProcessor(command, cwd, true)` applies the
same lifecycle to a Windows shell command. Managed waits on Windows terminate
remaining Job Object members and check that the active process count reaches
zero. On POSIX, the child creates its own process group before `exec`. Managed
waits signal surviving group members before reaping the group leader.

Use `Kill()` and `WaitExitCode()` for bounded cancellation. `Close()` closes
handles and reports whether cleanup was confirmed. Windows also requests job
termination when the last job handle closes. On POSIX, the managed scope is the
child's process group. Managed children run with the caller's filesystem and
network permissions.

`SandboxAvailable(cgroupRoot)` checks the Linux sandbox prerequisites. Use
`SpawnSandboxed(exe, args, cwd, readRoots, writeRoot, cgroupRoot)` to require
Landlock, seccomp, and a separate delegated cgroup v2 job. Pass absolute paths
and separate read roots with `\n`. Any launch failure returns `null`. Each job
uses a fixed environment and inherits only the standard streams. `Kill()`
requests termination of its cgroup and `WaitExitCode()` completes after its
members have stopped and the direct child has been reaped. `Close()` reports
whether cleanup was confirmed and can transfer pending cleanup to the runtime.
The service supervisor owns cleanup after host process failure. Use one caller
at a time per instance.

### 3.9b System.Diagnostics.ArcDiagnostics

`stdlib/System/Diagnostics/ArcDiagnostics.zan` 面向 7×24 长驻服务提供无退出在线 ARC 堆快照与热点原子计数剖析接口（由运行时 `zan_arc_dump_snapshot` / `zan_arc_profile_dump` 驱动）：

```csharp
using System.Diagnostics;

// 1. 在线堆与不可达引用环快照（schema: zan-arc-snapshot-v1）
ArcDiagnostics.EnableTracking(true);
long live = ArcDiagnostics.DumpSnapshot("arc_snapshot.json", true); // path 为 null/空则输出到 stderr

// 2. 热点 ARC 原子引用计数剖析（schema: zan-arc-profile-v1；未开启时零开销）
ArcDiagnostics.EnableProfiling(true);
ArcDiagnostics.ResetProfile();
long atomicOps = ArcDiagnostics.DumpProfile("arc_profile.json");
```

- `DumpSnapshot(string? path, bool includeCycles)` / `DumpSnapshot(string? path)` 输出 `zan-arc-snapshot-v1` JSON，包含当前活跃对象/数组/字符串数量与字节数、按分配点聚合的 Top-N 热点、不可达孤儿引用环计数，以及 `arc_profile_enabled` 与 `total_atomic_rc_ops` 字段。
- 热点 ARC 原子计数剖析支持编译期开关 `--arc-profile` / `--no-arc-profile`（开启后绕过内联 ARC 快路径以 100% 计入对象/字符串/数组的原子与非原子 `retain`/`release` 及分配/释放计数；关闭时零额外开销），并支持运行时环境变量 `ZAN_ARC_PROFILE=1`（或 `0` 抑制退出打印）与 `ZAN_ARC_PROFILE_OUT=<path>` 自动落盘。

### 3.10 Zan.Gui — retained preparation and style contracts

**Current implementation** — checked against source on 2026-11-17.
`Zan.Gui` is a package; the following contracts apply to its retained controls
and borrowed input roots.

Lifecycle notifications run in the shared preparation phase, before input
routing or frame presentation. `Control.PrepareLayoutEvents` commits visibility
and size before invoking `Hide`, `Show` or `Resize` handlers. The first visible
preparation establishes a baseline without an initial `Show` or `Resize`.
`RenderTree` does not replay those notifications. Borrowed roots participate
through `LayoutChildren`, `OwnsLayoutChild`, `LayoutChildVisible` and
`LayoutRevision`; they keep their existing parent relationships. After user
callbacks, preparation rechecks the App, root generation, event, preparation
phase and ownership revision. Retirement and rebinding must preserve those
checks so an old walk cannot continue into a replacement session.
`AppPreparationParticipant` implementations call `App.InvalidatePreparation()`
when a business callback invalidates their current preparation turn. It checks
loop-thread ownership and advances the existing preparation ticket, stopping the
remaining input or paint preparation. Installing an input root during a valid
preparation remains supported; root installation alone does not cancel the turn.

Drawing rechecks the frame and node ownership after `OnPaint`, the `Paint` event
and each child traversal. A callback that hides, removes or transfers the current
subtree stops its remaining drawing; a frame invalidated by root, event or
preparation changes stops before another subtree can inherit the obsolete App.
Removing one child leaves valid siblings eligible to draw. Early returns and
exceptions restore the clip stack, style context and paint hash scope.

`OverlayHost` checks its registration and the App/root, event, preparation and
frame identities immediately after measuring or arranging a popup. An invalidated
turn stops before its remaining layout or lifecycle callbacks. Point popups keep
their registration and resume on a fresh preparation. Hidden and zero-size popups
retire during preparation; `RenderAll` only draws prepared controls and does not
change focus, claim clicks or register legacy hit blockers.

Configure a `HudLayer` with `SetBounds` (or `UseDefaultBounds`) and `Bind(app)`
before shared App preparation. `Paint(app)` only draws its prepared tree while
its input adapter remains in that App's current root chain. Repeated painting
does not bind, measure, arrange or reset the region; painting a hidden, detached
or transferred layer does not reinstall it. Adding a member to an already bound
layer invalidates the current preparation ticket. The new member is measured and
arranged by the next shared preparation before it can be painted.
The former `Render`, `RenderIn`,
`RenderViewport`, `PrepareLayout` and `BindInputRoot` entry points are removed.
HUD hit testing forwards the complete `excludedSubtrees` list through both
HUD controls and fallback content. Borrowed hosts share the normal lifecycle
walk; they do not dispatch a second notification traversal. Measurement may
follow a control transferred to another App during a callback, while recursive
measurement in an App already active on that control's measurement stack is
suppressed. Temporary measurement guards are released when the call returns.
When a parent supplies an available width, measurement synchronizes the child's
binding once, resolves its current style, then calculates the width from its
current margins and width declaration. A binding change takes effect in that
same pass; the temporary constraint is restored on return.

`Control.EffectiveClass()` returns the author's `Class` by default. `Input`
overrides it to project `Size`, sanitized `FieldStatus` and `Round` into visual
classes without rewriting `Class` or `GetProp("class")`. Normal style resolution,
cache identity, selector context, `:has`, input parts and input geometry use
that projection. Input painting does not update `liveApp` or
`lastKeyNamedSeq`; host and key-sequence bookkeeping belongs to preparation
and input handling.

`Pagination.Page` is a `Binding<int>`. Use its typed binding or the `page`
property for the current page; the generic property aliases `data` and `value`
are still accepted, but are not Signal objects. For example, with
`using System;` and `using Gui.Widget;`:

```csharp
Binding<int> page = 1;
Pagination pager = Pagination.WithCount(101, 10, page);
pager.SetPage(3);  // page.Get() is now 3
```

`Pagination.SyncBinding()` checks the current binding and rebuilds generated
children before measurement. Its paint path does not read the page binding or
rebuild the tree. The prepared buttons can receive routed input before their
first paint.

`ChatView` bubble avatars are retained children prepared by its layout and scroll
callbacks. Each visible message has its own avatar and generated label; painting
does not change its text or geometry. Avatar clicks use those same prepared child
bounds. Empty messages, reset and switching to log mode retire the avatar children.
The former `Control.RenderAt` overloads, which measured and arranged while drawing,
are removed; hosts prepare layout separately and draw with `RenderTree`.

`App.SetThemeSettingsAction(action)` registers the application callback for the
window caption's theme button. `App.SetAccent(argb)` applies an accent override
that persists across skin changes. Passing `0` restores the skin accent.
`Skin.BuiltInNames()` lists the built-in skins and `Skin.DefaultName()` returns
`porcelain`. `Skin.Names()` also discovers custom skin packages.
For an opaque workspace with no ambient animation, use `app.SetAppearance("zhusha", "default", 1)`
for warm ivory and cinnabar or `app.SetAppearance("songyan", "default", 1)`
for dark pine and bamboo green. `slate` is the neutral gray workspace. A legacy
`brutal` name resolves to `porcelain` when no custom pack has that name.

For aligned editor rows use a single `FormGroup` with `LabelPlacement("left")`.
The default `LabelWidth(0)` measures the widest visible text caption, including
required marks. A positive width fixes the column. Headings can be added as
ordinary children between rows. Responsive groups move captions above fields
below `ResponsiveBreakpoint` (600 logical pixels by default) or when an automatic
column would take over 40% of the width. The default placement remains `top`.
Use `<form-group placement="left" label-width="0">` with `<form-item>` in HTML.

`App.AutomationRoot()` observes the current live layout host, falling back to the
input root when no control owns that layout scope. UiDriver tree snapshots use
this layout tree, while `inputTargets` observe the actual routed input root and
active overlay. A composed input adapter therefore does not hide the window's
visual tree; scope retirement restores the prior host without a static root.
Click subscriptions appear as pointer endpoints independently of Tab focus capability;
labels with click handlers remain observable without entering keyboard traversal.

`App.SetWindowShadow()` may precede the first `SetWindowShape()` call: that first
shape inherits the pending shadow unless its description already supplies a
shadow. Clearing the shape clears its shadow. Shaped `ChildWindow` hosts draw the
same standard background and shadow stage as `Form`; maximization removes the
outer shape and restoration restores its original description and shadow band.
The base `windowbg` and `windowbg::shape` styles use the opaque `--window-bg`
substrate. Software glass keeps translucent controls inside that substrate;
it does not expose the desktop through a rounded window. Explicit shape-background
alpha, native glass and whole-window opacity remain independent choices.

`Layer.Open(app)` and queued messages register with the shared preparation and
input pipeline. App draws their prepared window and queue trees before modal
overlays. Callers no longer use `Layer.RenderStack` or a public `QueueHost` to
measure or draw those trees themselves. Replacing a window footer updates its
actual adopted child; minimizing a window restricts hits to its taskbar bounds.

Sources: [Control lifecycle](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/Control/Control.Lifecycle.zan),
[tree drawing](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/Control/Control.Render.zan),
[App preparation](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/App/App.PreparationParticipants.zan),
[measurement](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/Control/Control.Layout.zan),
[style resolution](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/Control/Control.Style.zan),
[selector context](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Styling/Style/Style.zan),
[selector matching](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Styling/Models/Selector.zan),
[Input](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Widget/Input.zan),
[Pagination](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Widget/Pagination.zan),
[borrowed root adapter](https://github.com/joyspinch/zan-gui/blob/main/src/Gui/Core/InputRootAdapter.zan),
[HUD input root](https://github.com/joyspinch/zan-game/blob/main/src/Zan/Game/Foundation/Gui/HudInputRoot.zan),
[HUD layer](https://github.com/joyspinch/zan-game/blob/main/src/Zan/Game/Foundation/Gui/HudLayer.zan).

## 4. Module Resolution Rules

### 4.1 Search Order

When the compiler encounters `using System.IO`, it **auto-includes every
`*.zan` file in the `System/IO/` directory** of the stdlib root
(in `src/compiler/Driver/`):

1. All `*.zan` files directly under `<stdlib_path>/System/IO/` (one level —
   subdirectories are separate namespaces that need their own `using`).
2. Any additional `*.zan` files found under the same namespace in installed
   packages (`.zan-packages/`, resolved by the package loader in `src/compiler/Driver/`).

There is **no `<project_root>/lib/` override** and no `mod.zan` entry point:
a `using` maps directly to a directory glob. `using System;` imports the
compiler/runtime core names (builtin types like `Console`, `List<T>`) rather
than a directory.

### 4.2 Module Entry Point

There is no entry-point file. A namespace is a directory; every `.zan` file in
it is compiled together when the namespace is `using`-ed, and the file names
are irrelevant to the API surface (all types in the directory are visible).

### 4.3 Native Driver Resolution

Native binaries are owned by the module that uses them, in a `drivers/`
subdirectory:

1. `<module>/drivers/driver.manifest` lists one `-l` basename per line
   (e.g. `zan_gui`, `sqlite3`); blank lines and `#` comments are ignored.
   On macOS, a versioned driver may provide `<lib>.bundle`; when
   `lib<lib>.dylib` is absent, the compiler links the first safe filename in
   that manifest.
2. The driver discovery pass (`src/compiler/Driver/`) scans the `stdlib` and `packages` roots for
   every manifest and indexes the per-target driver directories
   (`win-x64`, `win-arm64`, `linux-x64`, `linux-arm64`, `linux-riscv64`,
   `macos-x64`, `macos-arm64` — matching the cross-compile toolchain names).
3. Native code is called from Zan through `[DllImport]`/`extern` declarations
   (e.g. `Win32Shell.Window.zan` in independent package `Zan.Gui`); the driver DLL/SO is loaded at
   runtime.
4. On `--publish`, the manifest's libraries are copied next to the output
   executable (`--link-mode shared`, the default) or folded in where a static
   archive exists (`--link-mode static`).

### 4.4 Conditional Compilation

Platform-specific code uses `#if` directives with the predefined symbols
`WINDOWS`, `WIN32`, `LINUX`, `MACOS`, `APPLE`, `ARM64`, `X86_64`, `RISCV64`,
`WASM32`, `WASI`, `MUSL` and `ZAN` (defined in `src/compiler/Driver/`; the
stdlib itself is written against these, e.g. `#if WINDOWS`):

```csharp
#if WINDOWS
    [DllImport("kernel32", EntryPoint = "GetCurrentProcessId")]
    static extern int GetCurrentProcessId();
#elif LINUX
    [DllImport("crt")]
    static extern int getpid();
#elif MACOS
    [DllImport("crt")]
    static extern int getpid();
#endif
```

Note the `[DllImport]` conventions used across the stdlib: the library name
has **no `.dll`/`.so` suffix** (`[DllImport("kernel32")]`, not
`"kernel32.dll"`; the C runtime is imported as `[DllImport("crt")]`), and
renamed functions spell out the exported symbol with `EntryPoint = "..."`.
There is no `[CImport("unistd.h")]` attribute.

---

## 5. Naming Conventions

| Element | Convention | Example |
|---------|-----------|---------|
| Namespace | PascalCase | `System.Collections` |
| Class | PascalCase | `HttpClient` |
| Struct | PascalCase | `Vector3` |
| Interface | IPascalCase | `IComparable` |
| Method | PascalCase | `ToString()` |
| Property | PascalCase | `Count` |
| Field (public) | PascalCase | `Width` |
| Field (private) | _camelCase | `_count` |
| Parameter | camelCase | `fileName` |
| Local variable | camelCase | `result` |
| Constant | PascalCase or UPPER_CASE | `MaxValue`, `PI` |
| Enum member | PascalCase | `Color.Red` |
| File name | PascalCase | `HttpClient.zan` |

---

## 6. Documentation Comments

Standard library modules use XML doc comments:

```csharp
/// <summary>
/// Reads all text from a file.
/// </summary>
/// <param name="path">The file path to read.</param>
/// <returns>The file contents as a string.</returns>
/// <exception cref="FileNotFoundException">If the file does not exist.</exception>
/// <example>
/// var text = File.ReadAllText("data.txt");
/// Console.WriteLine(text);
/// </example>
public static string ReadAllText(string path) {
    ...
}
```

The **`zandoc`** tool generates documentation from these comments. It is a
standalone program written in Zan (`src/doc/ZanDoc.zan` + `src/doc/DocMember.zan`, built to
`build/zandoc.exe` by CMake): it extracts the `/// <summary>` / `/// <returns>`
comments and the declarations they precede, and renders them as Markdown or
HTML (note: tags like `<param>`, `<exception>`, `<example>` are currently ignored).
There is no `zan doc` compiler subcommand.
