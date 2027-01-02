# Zan Language Specification

<p align="left">
  <b>English</b> | <a href="SPEC.zh-CN.md">简体中文</a>
</p>

> This document describes the **current verified semantics** of the Zan programming language (zanc v1.0.0-rc1, 1.0 compatibility baseline in [`docs/COMPATIBILITY_1_0.md`](COMPATIBILITY_1_0.md)).
> All features documented here are backed by conformance tests in `tests/conformance/` or validated via compiler probes.
> Unimplemented or non-standard behaviors are excluded and tracked in Appendix A.

## 1. Overview

Zan is a statically-typed, AOT-compiled systems programming language with C# syntax. It compiles to native machine code via LLVM and uses Automatic Reference Counting (ARC) for memory management.

**Design goals:**
- C# familiar syntax — no lifetime annotations, no cryptic symbols
- Native performance — zero-cost abstractions, stack allocation for value types
- Memory safety — ARC with compile-time cycle detection (via `weak`), no dangling pointers
- Practical — easy FFI, source-based stdlib, lightweight tooling

---

## 2. Lexical Structure

### 2.1 Source Encoding

Source files are UTF-8 encoded with `.zan` extension.

### 2.2 Comments

```csharp
// Single-line comment

/* Multi-line
   comment */

/// XML doc comment (consumed by zandoc)
```

### 2.3 Identifiers

```
identifier := [a-zA-Z_][a-zA-Z0-9_]*
```

Identifiers are case-sensitive. Unicode letters are allowed in identifiers.

### 2.4 Keywords

```
abstract   as         async      await      base       bool
break      byte       case       catch      char       checked
class      const      continue   decimal    default    delegate
do         double     else       enum       extern     false
finally    fixed      float      for        foreach    get
goto       if         in         int        interface  internal
is         let        lock       long       namespace  new
nint       null       object     operator   out        override
private    protected  public     readonly   ref        return
sbyte      sealed     set        short      sizeof     static
string     struct     switch     this       throw      true
try        typeof     uint       ulong      unchecked  unsafe
ushort     using      var        virtual    void       weak
when       where      while
```

`"""` 原始字符串与 `$"""` / `$@"""` / `@$"""` 插值原始字符串已实现：
内容零转义、多行按闭合行缩进剥离、插值洞 `{{`/`}}` 为字面量；洞内不得出现
3 连引号（闭合定界按首个 3 连引号预扫）。用例
`tests/conformance/raw_string.zan` 与 `tests/conformance/interpolated_raw_string.zan`。

`checked` / `unchecked`：checked 上下文里整型 + - * 溢出报软运行时错误
（报点后回绕值继续流动；`ZAN_RT_HARD=1` 时硬陷阱退出），默认上下文环绕。
checked 同时覆盖取负 -MIN、`++`/`--`、MIN / -1 与窄化强转（整型→窄整型、
浮点→整型，用例 `checked_overflow_coverage` /
`checked_float_to_int_overflow`）：try 内抛 `OverflowException`，try 外报
软运行时错误后按溢出值继续（整型回绕 / 浮点→整型饱和）。
`value` 是上下文关键字：仅在属性 setter 体内表示隐式传入值，其余位置可作普通标识符。

### 2.5 Literals

#### Integer Literals
```
42          // decimal
0xFF        // hexadecimal
0b1010      // binary
0o77        // octal
1_000_000   // digit separator
```

Integer literals are `int` (32-bit signed) by default. Suffixes:
- `L` or `l` — `long` (64-bit; `int` is 32-bit, `long` is a distinct type)
- `u` or `U` — unsigned (`uint`/`ulong` per literal size)

#### Floating-Point Literals
```
3.14        // double (64-bit)
3.14f       // float (32-bit)
1.0e10      // scientific notation
```

#### String Literals
```csharp
"hello"                     // regular string
"line1\nline2"              // escape sequences
@"C:\path\to\file"          // verbatim string (no escapes)
$"Hello {name}"             // interpolated string
```

Escape sequences: `\n \r \t \\ \" \' \0 \xNNNN \uNNNN`（`\x`/`\u` 均为 4 位十六进制码点，字符串字面量中按 UTF-8 编码写入，字符字面量中求值为对应标量码点；不支持 `\U` / `\b` / `\f`，也不支持 `$@"..."` 组合形式与 `"""` 原始字符串）。

#### Character Literals
```
'A'         // Unicode character
'\n'        // escape sequence
```

`char` 是 8 字节的 Unicode 码点字（存储宽度对齐 64 位，`sizeof(char) == 8`）。

### 2.6 Operators (by precedence, high to low)

| Precedence | Operators | Associativity | Description |
|------------|-----------|---------------|-------------|
| 1 | `x.y` `x[i]` `f(x)` `x++` `x--` | Left | Member access, indexing, call, postfix |
| 2 | `+x` `-x` `!x` `~x` `++x` `--x` `(T)x` | Right | Unary, cast |
| 3 | `*` `/` `%` | Left | Multiplicative |
| 4 | `+` `-` | Left | Additive |
| 5 | `<<` `>>` `>>>` | Left | Shift（`>>` 算术移位、`>>>` 无符号移位） |
| 6 | `<` `>` `<=` `>=` `is` `as` | Left | Relational, type test |
| 7 | `==` `!=` | Left | Equality |
| 8 | `&` | Left | Bitwise AND |
| 9 | `^` | Left | Bitwise XOR |
| 10 | `\|` | Left | Bitwise OR |
| 11 | `&&` | Left | Logical AND |
| 12 | `\|\|` | Left | Logical OR |
| 13 | `??` | Right | Null coalescing |
| 14 | `? :` | Right | Conditional |
| 15 | `=` `+=` `-=` `*=` `/=` `%=` `&=` `\|=` `^=` `<<=` `>>=` `>>>=` | Right | Assignment |
| 16 | `=>` | Right | Lambda |

Note: `?.`（null-conditional）已实现：
`x?.y` 在 `x` 为 null 时求值为无值的可空类型，非 null 时取成员，与 C# 一致
（`tests/conformance/nullable_reference_types.zan`）。

---

## 3. Type System

### 3.1 Type Categories

```
Type
├── Value Types (stack allocated, copy semantics)
│   ├── Primitive Types
│   │   ├── bool           (1 byte)
│   │   ├── byte           (1 byte, unsigned)
│   │   ├── sbyte          (1 byte, signed)
│   │   ├── short          (2 bytes, signed)
│   │   ├── ushort         (2 bytes, unsigned)
│   │   ├── int            (4 bytes, signed, 32-bit)
│   │   ├── uint           (4 bytes, unsigned)
│   │   ├── long           (8 bytes, signed, 64-bit — distinct from int)
│   │   ├── ulong          (8 bytes, unsigned)
│   │   ├── float          (4 bytes, IEEE 754)
│   │   ├── double         (8 bytes, IEEE 754)
│   │   ├── char           (8 bytes, Unicode scalar)
│   │   └── nint           (pointer-sized integer)
│   ├── struct             (user-defined value type)
│   └── enum               (named constants, integer-backed)
│
├── Reference Types (heap allocated, ARC managed)
│   ├── class              (user-defined reference type)
│   ├── interface           (abstract contract)
│   ├── delegate           (function pointer / tagged closure record)
│   └── array T[]          (managed array)
│
└── Special Types
    ├── string             (immutable UTF-8)
    ├── object             (root type for reference types)
    ├── void               (no value)
    └── T?                 (nullable wrapper)
```

**声明的语言差异（相对 C#，TASKS.md A524）**：`string` 是不可变 UTF-8
字节串，索引与 `Length` 按 **UTF-8 字节**口径：`"中文".Length` 是 6
（C# 2）、`"中文"[0]` 是首字节（C# '中'）。多字节字符的逐字符处理请走
`Zan.Text` 的编解码 API（GBK/UTF-8 转换已就位）或按码点遍历；C# 的
UTF-16 语义（char=码元）不在 Zan 口径内（Zan 的 char 是 8 字节码点，
见 §2.5 类型表）。

`nint` 是普通有符号整数类型（指针宽度），原生内存访问通过 `NativeMemory` / `[DllImport]` 完成，见 §7。`decimal` 有独立类型（`m` 后缀字面量、四则与比较运算，公开面在 `System.Decimal`；已知缺口见 TASKS.md A511——除法 scale、与 double 混算、打印路径）。

**浮点→整型转换口径**：`(T)浮点` 对越界值不产生 poison（TASKS.md
B-ID180）：先按 i64 域判定——try 内抛 `OverflowException`、try 外报软
运行时错误；值随后**按目标位宽饱和**，域外落目标类型的 MIN/MAX（
`(int)-1e308` 是 `-2147483648`、`(short)40000.0` 是 `32767`，不是回绕），
NaN 归 0。checked 上下文里目标位宽域外一律抛 `OverflowException`（用例
`float_to_int_saturation`、`checked_float_to_int_overflow`）。

### 3.2 Type Inference

The `var` keyword enables local type inference:

```csharp
var x = 42;                 // inferred as int
var name = "hello";         // inferred as string
var list = new List<int>(); // inferred as List<int>
```

`var` is only allowed for local variables with initializers. Function parameter types and return types must be explicit.

### 3.3 Nullable Types

Value types can be made nullable with `?`（引用类型本身可空，无需 `?`）:

```csharp
int? x = null;              // nullable int
Point? p = null;            // nullable struct

// Null checking via HasValue / Value
if (x.HasValue) {
    int value = x.Value;    // safe access after check
}

// Null coalescing
int y = x ?? 0;
```

注意：`?.` 已可用（见 §2.6 的更正）；`int? len = s?.Length;` 会得到一个可空值，
用 `HasValue` / `.Value` 读取。启用 `--strict-null` 时，编译器对引用类型的可空标注（`T?` vs 非空 `T`）与判空流分析执行严格检查（详见 [`docs/COMPATIBILITY_1_0.md`](COMPATIBILITY_1_0.md)）。

### 3.4 Generics

```csharp
class List<T> {
    public void Add(T item) { ... }
    public T this[int index] { get; }
}

// Interface constraint
class SortedList<T> where T : IComparable<T> {
    ...
}

// Value-type constraint
T Max<T>(T a, T b) where T : struct {
    return a.CompareTo(b) > 0 ? a : b;
}
```

**Constraint types:** `where T : struct`（值类型）、`where T : BaseClass`（基类）、`where T : IInterface`（接口）。

#### 3.4.1 Dual-Path Compilation & Semantic Guarantees (S30 / S32)

- **`[rule:SPEC-GEN-01]` Monomorphization vs `__Canon` sharing:** Value types (`int`, `double`, `bool`, `struct`, `enum`, `Nullable<T>`), `string`, `Task<T>`/`ValueTask<T>`, `Binding<T>`, and classes that overload `==`/`!=` are monomorphized into specialized layouts and code per type argument. Plain reference classes without `==`/`!=` overloads, `object`, and interfaces share canonicalized `$__Canon` code paired with a per-instantiation `__gctx` runtime dictionary when the generic body contains no unconstrained duck-typed member/operator access on type parameters. *(Anchors: `tests/conformance/generic_dual_path_matrix.zan`, `tests/conformance/generic_canon_gctx.zan`)*
- **`[rule:SPEC-GEN-02]` Concrete type identity & reflection parity:** Both compilation paths preserve exact concrete type identity: `typeof(T)`, `is T`, `as T`, `(T)x`, and `TypeInfo` queries (`typeof(T).Name`, `typeof(T).FieldCount`) resolve to the concrete type argument (via `__gctx` under `$__Canon`), never to an erased placeholder. *(Anchors: `tests/conformance/generic_dual_path_matrix.zan`, `tests/conformance/generic_canon_gctx.zan`)*
- **`[rule:SPEC-GEN-03]` Static field isolation & default values:** Static fields on generic types (`Box<T>.Counter`) have distinct storage per concrete instantiation across both monomorphized and `$__Canon` paths (`Box<Alpha>.Counter` and `Box<Beta>.Counter` do not alias). Uninitialized fields and array elements of type `T` are zero-initialized (`0`, `false`, zeroed struct for value types; `null` for reference types; Zan does not provide a `default(T)` expression syntax). *(Anchors: `tests/conformance/generic_dual_path_matrix.zan`, `tests/conformance/generic_statics.zan`)*
- **`[rule:SPEC-GEN-04]` Constraints & virtual dispatch:** Generic constraints (`struct`, base class, interface) are checked at instantiation time; virtual/interface dispatch on generic classes routes through per-instantiation vtables when overridden bodies depend on `T`. *(Anchors: `tests/conformance/generic_constraints.zan`, `tests/conformance/generic_virtual_dispatch.zan`)*

---

## 4. Declarations

### 4.1 Namespaces

```csharp
namespace MyApp.Core;       // File-scoped namespace (preferred)

// or block-scoped:
namespace MyApp.Core {
    ...
}
```

A type and a namespace can share a fully qualified name, including when the namespace is an implied parent of a subnamespace.
For example, `Gui.Backend.Platform` can qualify static members of the type, while `Gui.Backend.Platform.Abstractions` can qualify members of the subnamespace. Declaration order does not affect resolution.

### 4.2 Using Declarations

```csharp
using System;               // Import namespace
using System.IO;
```

### 4.3 Struct Declaration

```csharp
[StructLayout]              // Optional: C-compatible (sequential) layout
public struct Vector3 {
    public float X;
    public float Y;
    public float Z;

    public Vector3(float x, float y, float z) {
        X = x; Y = y; Z = z;
    }

    public float Length() => Math.Sqrt(X*X + Y*Y + Z*Z);

    public static Vector3 operator +(Vector3 a, Vector3 b) {
        return new Vector3(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
    }
}
```

Structs:
- Allocated on the stack (or inline in containing type)
- Copied by value on assignment
- Cannot inherit from other structs (but can implement interfaces)
- Cannot have a parameterless constructor (zero-initialized by default)
- No ARC overhead

### 4.4 Class Declaration

```csharp
public class Window {
    // Fields (initializers allowed)
    private string _title = "";
    private int _width;
    private int _height;

    // Constructor (overloads, `: this(...)` / `: base(...)` chaining supported)
    public Window(string title, int width, int height) {
        _title = title;
        _width = width;
        _height = height;
    }

    // Properties
    public string Title {
        get { return _title; }
        set {
            _title = value;     // `value` is the implicit setter parameter
            Invalidate();
        }
    }

    // Methods
    public virtual void Show() { ... }

    // Static method
    public static Window CreateDefault() {
        return new Window("Untitled", 800, 600);
    }
}
```

Classes:
- Allocated on the heap
- Passed by reference (pointer)
- ARC managed (automatic retain/release)
- Support single inheritance + multiple interfaces
- Support virtual methods and override
- **声明的语言差异（静态构造器与静态初始化）**：宿主 `zanc` 采用 AOT 启动初始化：只对程序实际可达的类型执行静态初始化，全部在进入 `Main` 前完成，不采用首次访问触发的惰性初始化。类型的方法、静态字段读写、对象构造，以及实际可调用的反射构造/方法、特性回调与设计稿事件处理器可使类型可达；仅载入声明、引用类型布局、`typeof`、`sizeof` 或查询反射元数据不触发初始化。已可达类型的初始化器继续传播方法、字段、构造与闭合泛型类型需求，直至收敛；需求收集与依赖排序采用相同的可执行调用关系，包括反射 getter/setter、Invoke 与 CreateInstance 的间接调用。无法静态确定的动态反射目标按既有可调用契约保守纳入候选；仅保留元数据或调用桩本身不产生执行根。不可达类型之间互相引用的初始化器不能使自身成为根。因此，不可达类型的静态初始化副作用不会执行，这取代此前“载入类型全量初始化”的行为。
- 需要初始化的类型按依赖拓扑序执行，同一类型内按声明顺序执行静态字段/自动属性初始化器，再执行静态构造器（`static ClassName()`）。静态构造器与实例无参构造器可同时声明，与声明先后无关；重复静态构造器或同参数类型的重复实例构造器仍报 E1004。闭合泛型类型分别拥有静态存储与初始化。循环依赖沿声明顺序开始的深度优先遍历跳过回边，每个类型只执行一次；循环中读取尚未初始化的字段可以得到零值，不保证环内能读到对方的最终值。库构建保守保留导出调用需求，并将启动协调器注册到模块加载入口。
- 普通/调试编译仍为不可达普通方法生成代码以完成代码生成诊断，但该补发阶段不改变已确定的启动初始化集合；普通（非 `-g`）可执行构建随后丢弃这些方法体，与 `--publish` 产出同一组可执行方法。
- **反射可调用面**：非 `-g` 的可执行构建（含 `--publish`）为属性访问器、带特性的方法、设计稿事件处理器、框架钩子，以及名字被 `Invoke` 以字符串字面量直接点到的方法生成反射调用能力。若程序中存在以计算值作名字的 `Invoke`，名字在程序中以字符串字面量出现过的方法也可被调用；完全在运行期拼接或从外部数据读入、程序中从未以字面量出现的名字不受支持，这类方法需加特性保留。成员枚举与签名元数据不受影响。`-g` 构建与库构建保留每个方法的反射调用能力。自举编译器（纯 Zan 主干 `src/compiler/`）的对应实现见其反射代码生成路径；宿主的反射构造/回调及库加载规则仅适用于自举已实现的相应能力。

### 4.5 Interface Declaration

```csharp
public interface ISerializable {
    byte[] Serialize();
}

public interface IComparable<T> {
    int CompareTo(T other);
}
```

### 4.6 Enum Declaration

```csharp
// Simple enum (integer backed)
public enum Color {
    Red,        // 0
    Green,      // 1
    Blue        // 2
}

// Explicit values
public enum HttpStatus : int {
    OK = 200,
    NotFound = 404,
    ServerError = 500
}
```

枚举是纯整数常量集合，**不支持** tagged union（代数数据类型）语法。

### 4.7 Delegate Declaration

```csharp
public delegate int Comparison<T>(T x, T y);
public delegate void Action<T>(T item);
public delegate TResult Func<T, TResult>(T arg);
```

支持捕获的 lambda（闭包）与无捕获 lambda。

委托值是**一个指针两种形态**：静态方法组与无捕获 lambda 是裸函数指针
（可直接交给 C 当回调）；实例方法组与捕获 lambda 是带 tag 的堆闭包记录，
调用形式为 `fn(record, args...)`。捕获语义：被捕获的局部变量**提升为共享
单元**，闭包内外的修改互相可见——无论闭包内是否对它赋值（实测
`_scratch/csaudit/objectmodel/p06_for_capture.zan` 的 plain:9）。`for` 头
声明的循环变量**每次迭代新建**（各迭代闭包各拿各的）；`foreach` 迭代变量
同样每迭代新建，与 C# 5+ 一致。runtime 若要把委托留存到下一次调用之后，必须
retain。实例方法组同样强持有接收者；将
`this.Method`（或裸实例方法名）存回自身直接或间接持有的委托字段会形成强环，
应在生命周期结束时解除订阅或清空委托。W2009 会警告直接回挂，返回当前实例的
方法组或捕获 `this` 的闭包会触发 W2072；宿主与自举同形同数，
`--deny-warnings` 下两者都拒绝编译。这些警告不替代对任意对象图的生命周期管理。
宿主与自举的方法组转换均按目标委托的签名与接收者形态选择候选，各自的检查与
发码共用决议：类型接收者选择 static 方法，显式对象接收者选择实例方法；无兼容
候选或存在歧义时拒绝转换（E2098）。同名 static/instance 混合重载与 `this.Method`
遵守同一规则。目标类型传播到委托字段与对象初始化器、三元表达式的两臂；外层
重载探测不提交方法组绑定，胜出后才传播目标。
闭合泛型类上的普通方法组按具体类型实例发码，虚方法保留动态分派；方法自身带
类型参数的转换仍不支持。目标委托含 `ref` / `out` 参数的方法组转换当前拒绝
（E2098），不会按值参数接受。

lambda 不得捕获方法或构造器的 `ref` / `out` 形参（E3043），同步与异步路径
遵守同一限制。普通局部变量即使在调用处被用作 `out` 实参，仍按上述共享单元
规则捕获；需要在回调中累计结果时，先累计到普通局部，再在回调完成后写回
`out` 形参。

### 4.8 Access Control

Class/struct members（字段、属性、方法、构造器）可以标记四种访问修饰符；
检查器在编译期强制执行。**未加修饰符的成员完全公开**——这是默认，整个
标准库都依赖它：

| 修饰符       | 可访问范围                                                     |
|--------------|----------------------------------------------------------------|
| （无）       | 任何代码                                                       |
| `private`    | 仅声明该成员的类型自身的方法体                                  |
| `protected`  | 声明类型自身 + 派生类型的方法体                                 |
| `internal`   | 同一"模块"内的所有类型的代码                                    |

模块以命名空间前缀界定：取命名空间第二个 `.` 之前的前缀
（`System.Data.SqlServer` 与 `System.Data.MySql` 同属模块
`System.Data`；单点命名空间如 `Acc.Inner` 自成一个模块）。这与物理布局
一致——`stdlib/` 下一个目录就是一个封装边界。

```csharp
public class Base {
    private int seed = 1;         // 只有 Base 的方法体能碰
    protected int guard = 2;      // Base 及其派生类可碰
    internal int tag = 3;         // 同模块内的类型可碰
}

public class Child : Base {
    public int Read() { return guard; }      // OK：派生类
    public int Fail(Sibling s) {
        // return s.otherPrivate;             // error: '...' is private
        return tag;                            // OK：internal 同模块
    }
}
```

访问被拒绝时编译器报告：
`'Owner.member' is private and cannot be accessed from 'Ctx'`
（protected/internal 类似，internal 会指出所属模块）。构造器同样受控，
`private` 构造器阻止在类型之外 `new`（工厂模式）。顶级类型本身的修饰符
目前解析后不参与限制。

---

## 5. Statements

### 5.1 Variable Declaration

```csharp
int x = 42;
var name = "hello";         // type inferred
let pi = 3.14;              // inferred; let 是声明语法（见下）
const int MAX = 100;        // compile-time constant
```

- `var` — type inferred, mutable
- `let` — type inferred；目前仅是声明语法（AST 带只读标记），**尚无可变性强制检查**
- `const` — compile-time constant (must be computable at compile time)

### 5.2 Control Flow

```csharp
// If-else
if (condition) {
    ...
} else if (other) {
    ...
} else {
    ...
}

// While
while (condition) {
    ...
}

// Do-while
do {
    ...
} while (condition);

// For
for (int i = 0; i < 10; i++) {
    ...
}

// Foreach（List<T> 产出 T；数组产出元素；Dictionary<K,V> 产出键 K）
foreach (var item in collection) {
    ...
}

// Switch
switch (value) {
    case 0:
        ...
        break;
    case 1:
    case 2:
        ...                 // fallthrough is explicit
        break;
    default:
        ...
        break;
}
```

switch 有语句与表达式两种形态：语句形态支持常量 case、`case null:`、类型模式 `case T x:`
与 `when` 守卫；表达式形态 `value switch { <模式> when <守卫> => <结果>, ... }`
支持常量/类型模式、`_` discard、`default`，无匹配时取零值
（`cs_b06_switch_expr.zan`、`cs_b05_pattern_var.zan`、`pattern_value_types.zan`）。
值类型的类型模式按静态类型判定（`case int n:` 对 int 判别式成立）。

**声明的语言差异（相对 C#）**：语句 switch 的非空 case **隐式 break**
（Go 风格）——不写 `break` 不会落入下一个 case；只有空 case 标签显式
贯穿（上面的 `case 1: case 2:`）。C# 直觉下漏写 `break` 的代码在 Zan 里
是"每个 case 独立"，不是贯穿。

**声明的语言差异（相对 C#）**：`finally` 块内允许 `return`（C# CS0157
拒绝）——finally 的 return **覆盖** try/catch 已确定的返回值，语义以
conformance `async_finally_branch_capacity.zan`、
`async_finally_scope_transfers.zan` 钉定。迁移 C# 代码时，finally 里的
return 是 Zan 的合法扩展，不是笔误。

`if` / `while` / `do-while` / `for` 的条件必须是 bool；条件位置出现赋值
（`if (x = 1)`）是编译错误（C# CS0029 同口径）。

### 5.3 Exception Handling

```csharp
try {
    var data = File.ReadAllText("input.txt");
    Process(data);
} catch (FileNotFoundException e) {
    Console.WriteLine("File not found");
} catch (Exception e) {
    Console.WriteLine("Error: " + e.Message);
} finally {
    Cleanup();
}

// Throw
throw new ArgumentException("invalid value");
```

`Console.Error` 不存在；向标准错误流输出一行文本用
`Console.ErrorWriteLine(string)`，普通标准输出用 `Console.WriteLine`。

---

## 6. Memory Model

### 6.1 Value Types — Stack Allocation

Value types (primitives, structs, enums) are allocated on the stack. They are copied by value on assignment and parameter passing. No heap allocation, no reference counting.

```csharp
struct Point { public float X; public float Y; }

var a = new Point { X = 1, Y = 2 };  // stack allocated
var b = a;                           // copied (independent)
b.X = 99;                            // a.X is still 1
```

### 6.2 Reference Types — ARC

Reference types (classes) are heap-allocated and managed by ARC. The compiler automatically inserts `retain` (increment refcount) and `release` (decrement refcount) calls. Destructors (`~X()`) are **not supported**: the ARC release path has no destructor hook, so declarations are rejected at compile time — do deterministic cleanup explicitly (a `using` statement or a `Close()`/`Dispose()` method).

```csharp
class Buffer {
    private byte[] data;
    public Buffer(int size) { data = new byte[size]; }
}

void Example() {
    var buf = new Buffer(1024);     // refcount = 1
    var alias = buf;                 // refcount = 2
    // alias goes out of scope       // refcount = 1
    // buf goes out of scope         // refcount = 0 → object released
}
```


Collection types (`List<T>`, `Dictionary<K,V>`, arrays) are reference types as
well: assignment aliases the same storage, so adds, removes and element writes
through one variable are visible through every alias -- identical to C#. There
is no copy-on-write collection mode (locked by `cs_list_aliasing`).

### 6.2.1 Formal ARC Ownership & Runtime Rules (S30)

- **`[rule:SPEC-ARC-01]` Parameter ownership (borrow vs callee-retain):** Arguments are passed borrowed at the call boundary. The callee retains ARC-managed by-value parameters into its local slot and releases them on scope exit (unless elided by borrow analysis for read-only non-escaping parameters); `ref`/`out`/`in` parameters and `ref`/`ref readonly` returns and locals alias the underlying storage directly without an extra retain/release pair (`in`, `ref readonly`, and `readonly` struct instance methods enforce read-only access—forbidding mutation, moving out of `~Copyable`, mutable `ref` rebinding/escape, or lambda capture of by-ref slots—while `in` materializes rvalues/widened conversions onto a stack temporary cleaned up after the call). *(Anchors: `tests/conformance/arc_local_alias_borrow.zan`, `tests/conformance/arc_lookup_owned_arg.zan`, `tests/conformance/borrow_in_param.zan`, `tests/conformance/borrow_readonly_method_ref.zan`)*
- **`[rule:SPEC-ARC-02]` Return ownership & temporary lifetime:** Functions returning an ARC-managed reference transfer a `+1` owned reference to the caller. Discarded return values and intermediate expression temporaries are retained/armed for cleanup and released deterministically at the enclosing statement boundary. *(Anchors: `tests/conformance/arc_chained_temp.zan`)*
- **`[rule:SPEC-ARC-03]` Closure capture ownership:** Lambdas retain captured reference values in their closure environment and box mutated captured locals into ARC-managed heap cells. For `+=` event subscriptions whose target is rooted at `this`, a lambda referencing `this` captures `this` weakly so the subscriber's release is not blocked by the subscription. *(Anchors: `tests/conformance/event_weak_this.zan`)*
- **`[rule:SPEC-ARC-04]` Refcount atomicity & immortal sentinel:** `retain` performs an atomic `monotonic` check against the `ZAN_RC_IMMORTAL` sentinel (skipping writes on static/literal strings and constants) followed by `atomicrmw add monotonic`. `release` performs `atomicrmw sub release` and issues an `acquire` fence when the count transitions `1 -> 0` before teardown (when no debug guard or trace is active and the global weak table is empty, an observed `rc == 1` takes a direct unique-owner teardown fast path). *(Anchors: `tests/conformance/arc_immortal_object_slot.zan`)*
- **`[rule:SPEC-ARC-05]` Weak zeroing timing, teardown order & no destructors:** On `rc == 0` after the `acquire` fence, `zan_rt_weak_destroy_begin` atomically zeroes all weak slots referencing the object (and aborts teardown if a concurrent weak load revived `rc`) **before** any instance fields are released. Fields are then released in declaration order (`weak` fields unregister; strong fields decrement), with a thread-local deferred release depth (`__zan_arc_rel_depth`) draining deep object graphs iteratively to prevent stack overflow. User destructors (`~X()`) are rejected at compile time with `E1016`. *(Anchors: `tests/conformance/weak_field_lifecycle.zan`, `tests/conformance/arc_deep_tree_drop.zan`, `tests/conformance/arc_deferred_stack.zan`, `tests/diag/destructor_declaration.zan`)*
- **`[rule:SPEC-ARC-06]` Exception unwind & `using` cleanup:** When an exception unwinds a frame, all armed local variables, temporaries, `finally` blocks, and `using` `Dispose()` hooks execute deterministically in reverse lexical order before control transfers to the matching handler. *(Anchors: `tests/conformance/arc_eh_concat_throw.zan`, `tests/conformance/cs_b02_using.zan`)*
- **`[rule:SPEC-ARC-07]` Cycle lint & exit leak diagnostics:** Strong class-to-class reference cycles in user code emit compile-time warning `W2111` with a `weak` fix-it; runtime `--check-leaks` reports surviving allocations and traces orphan reference cycles at exit (`GC.CollectCycles` is an explicit fallback API, not a background collector). *(Anchors: `tests/conformance/closure_cycle_warning.zan`, `tests/conformance/gc_cycle_detector.zan`)*

### 6.3 ARC Optimizations

The compiler applies several optimizations to minimize ARC overhead:

1. **Elision** — retain/release pairs that cancel out are removed
2. **Move semantics** — last use of a variable transfers ownership instead of retain+release
3. **Inline refcount** — small objects embed refcount in the object header
4. **Immortal objects** — string literals and constants skip refcounting

### 6.4 Weak References

To break reference cycles, use `weak`:

```csharp
class Parent {
    public Child? Child;
}

class Child {
    public weak Parent? Parent;     // weak — won't prevent Parent deallocation
}
```

**The compiler finds the cycles you declare (W2111).** When one class holds
another through a non-`weak` field — directly (`Tree Owner`) or through a
collection or array (`List<TreeNode> Nodes`) — and the chain leads back to the
first class, the compiler warns with the cycle and a fix-it that inserts `weak`
before the back reference (owner-like names such as `Parent`/`Owner` are
preferred). A cycle made only of collections gets the warning without a fix-it.
Self-references (`Node Next`, `List<Node> Children`) are not reported: linked
lists and trees are fine until they actually close a loop, which the
`--check-leaks` exit report catches. Interfaces, type parameters and delegates
are not followed. Only your own code is checked.

```
warning: [W2111] strong reference cycle between classes:
  Tree.Nodes[] -> TreeNode.Owner -> Tree; ... mark 'TreeNode.Owner' 'weak'
```

**Event subscriptions are bound to the subscriber's lifetime.** When the target
of `+=` is rooted at `this` — `Click`, `this.saveBtn.Click`, `saveBtn.Click`
with `saveBtn` an instance field, `items[i].Changed` — and the right-hand side
is a lambda that uses `this`, the lambda captures `this` **weakly**. The usual
owner → publisher → handler → owner cycle never forms; once the subscriber is
released the handler does nothing (a non-void untyped handler returns zero).
Nothing changes in how you write it:

```csharp
class EditorForm : Form {
    Button saveBtn = new Button();
    public EditorForm() {
        saveBtn.Click += () => Save();   // no cycle, no unsubscribe needed
    }
    void Save() { ... }
}
```

Subscriptions on anything else — a parameter, a local, a static member — keep
the C# strong capture, so an object kept alive only by the event it subscribed
to still receives it (`public Logger(Button b) { b.Click += () => Log(); }`).
Handlers with a typed non-void return and lambdas in struct methods are also
captured strongly. Method groups (`b.Click += OnClick;`) are unchanged.

### 6.5 Native Memory (no raw pointers)

Zan 没有 `T*` 指针类型。低层内存操作经 `nint` 与 `NativeMemory` 完成：

```csharp
nint ptr = NativeMemory.Alloc(1024);
NativeMemory.Fill(ptr, 0, 1024);
NativeMemory.Free(ptr);
```

`unsafe { }` 块与 `fixed (T name = expr)` 语句是合法语法（`fixed` 仅作作用域别名，无 GC 需要固定），但原生访问仍走 `nint`。

### 6.6 Async / Await & Coroutine Semantics (S30)

An `async` method returning `Task` / `Task<T>` (or `ValueTask` / `ValueTask<T>`, desugared to `Task`) compiles to a heap-allocated state-machine coroutine frame driven by a resume function and cooperative scheduler.

- **`[rule:SPEC-ASYNC-01]` Coroutine frame layout & ANF suspension:** Parameters and local variables live across an `await` boundary are stored in the coroutine heap frame. Sub-expressions and computed receivers evaluated before an `await` are normalized (ANF-hoisted) into frame slots so evaluation order and ARC liveness survive suspension; boxed closure cells reload their cell address after each resume, and return values write to the frame's typed `RVAL` slot. *(Anchors: `tests/conformance/async_frame_storage.zan`, `tests/conformance/async_var_locals_across_await.zan`, `tests/conformance/async_boxed_local_release.zan`, `tests/conformance/async_receiver_temp.zan`)*
- **`[rule:SPEC-ASYNC-02]` Pre-/post-`await` ownership & completion release:** The coroutine frame owns its retained parameter/local slots across all suspension points and releases every armed slot upon normal completion, fault, or cancellation. Completing an `await` transfers the awaited task's `+1` owned result to the awaiter. *(Anchors: `tests/conformance/async_spawn_result_release.zan`, `tests/conformance/async_frame_storage.zan`)*
- **`[rule:SPEC-ASYNC-03]` Exception propagation & `finally` across `await`:** Each resume arms its exception handler and unarms it on suspension. Unhandled exceptions store the fault on the task and rethrow when awaited; `try`/`catch`/`finally` blocks enclosing an `await` run cleanup deterministically before completing or rethrowing. *(Anchors: `tests/conformance/async_await_exception_finally.zan`, `tests/conformance/async_throw_across_frames.zan`)*
- **`[rule:SPEC-ASYNC-04]` Cancellation semantics:** The coroutine frame's cancellation flag is loaded with atomic `acquire` at suspension/check points and deferred while executing inside a `finally` or catch-cleanup region so cleanup completes before exiting. `CancellationToken` provides cooperative cancellation via `IsCancellationRequested`, `ThrowIfCancellationRequested()`, and non-blocking multi-waiter `WaitHandle()`. *(Anchors: `tests/conformance/async_cancel.zan`, `tests/conformance/cancellation_token_lifecycle.zan`)*

### 6.7 Cross-Platform Consistency & Fail-Closed Capabilities (S33)

- **`[rule:SPEC-PLAT-01]` Cross-OS byte-identical conformance & link-time capability failure:** Every case in `tests/cross_platform_matrix.txt` (covering all standalone SPEC-anchored conformance tests plus IEEE-754/numeric/LINQ invariants) must produce byte-identical LF-normalized stdout across Windows, Linux, and macOS (verified by `scripts/run_cross_platform_matrix.py` and the CI `cross-platform-parity` join job). When a target platform lacks a required native `[DllImport]` or runtime capability, linking fails closed with a linker/driver error rather than silently degrading at runtime. *(Anchors: `tests/conformance/generic_dual_path_matrix.zan`, `tests/conformance/double_format.zan`, `tests/conformance/float_nan_compare.zan`)*

---

## 7. FFI (Foreign Function Interface)

### 7.1 DllImport

```csharp
[DllImport("user32.dll", EntryPoint = "MessageBoxA")]
static extern int MessageBox(nint hwnd, string text, string caption, uint type);

[DllImport("kernel32.dll", EntryPoint = "GetTickCount64")]
static extern long GetTickCount();
```

### 7.2 Struct Layout for Interop

```csharp
[StructLayout]
struct POINT {
    public int X;
    public int Y;
}
```

`[StructLayout]` 使结构体按 C 顺序布局（默认已是 sequential；无显式 `[StructLayout]` 的 struct 编译器也可能按需重排）。

### 7.3 Function Pointers

原生函数指针经 delegate 与 `nint` 互转（`System.Interop` 提供 `LoadLibrary`/`GetProcAddress`/`dlopen`/`dlsym` 封装）：

```csharp
delegate int CompareFunc(nint a, nint b);

// Load a native function by name, cast the nint to the delegate type, and call it
```

### 7.4 String Marshaling

| Zan Type | Native Type | Marshaling |
|----------|-------------|------------|
| `string` | `const char*` | UTF-8, null-terminated, temporary |

### 7.5 Marshal（值类型 ↔ 原生内存）

`System.Marshal`（`stdlib/System/Interop/Marshal.zan`）+ 语言原语 `sizeof(T)`：
值类型与离堆原生内存的互操作面。指针是普通 `nint`，不进 ARC，缓冲区的
分配/释放配对由调用方负责（`NativeMemory.Alloc` / `Free`）。

- `sizeof(T)`：T 在 Zan 内存形态中的字节数，编译期常量。T 必须是值类型
  （结构体、基元类型、枚举、可空值类型）；string、类、委托、数组是引用
  形态，编译报错 `[E4002]`（对齐 C# 对引用类型抛 `ArgumentException`）。
  注意 Zan 的 char 是 8 字节码位、枚举底座是 long——尺寸按 Zan 的内存
  形态计，不是 C# 的位数。
- `Marshal.SizeOf<T>()`：`sizeof(T)` 的 C# 熟悉名包装（泛型方法体内的
  `sizeof(T)` 在实例化点定型）。
- `Marshal.PtrToStructure<T>(p)` / `Marshal.StructureToPtr<T>(v, p)`：
  结构体与原生内存的按值往返（`Span<T>` 胖指针语义）。

```csharp
struct P { public int X; public long Y; }

nint m = NativeMemory.Alloc(Marshal.SizeOf<P>());
Marshal.StructureToPtr(new P { X = 1, Y = 2 }, m);
P v = Marshal.PtrToStructure<P>(m);
NativeMemory.Free(m);
```


`[CImport]` 不存在；C 头文件不能直接导入，通过 `[DllImport]` + `System.Interop` 加载。

---

## 8. Standard Library Structure

标准库是 Zan 源码（`stdlib/`），与编译器一同发布；`--auto-stdlib` 让编译器自动定位。

```
stdlib/
└── System/        # 语言核心：集合、IO、文本、网络、线程、JSON 等
packages/
├── Zan.Gui/       # 纯 Zan GUI 框架
└── Zan.Game/      # 游戏/图形库
```

`System/` 下按子命名空间组织：`Collections`、`Compiler`（Zan 脚本化代码生成器）、`Data`、`Diagnostics`、`Drawing`、`Globalization`、`IO`、`Input`、`Json`、`Linq`、`Management`、`Net`、`Resources`、`Scripting`（Python/Lua 嵌入）、`Security`、`ServiceProcess`、`Text`（正则等）、`Threading`、`Web`、`Windows`。

以下类型由编译器内建（`src/compiler/Driver/Prelude/BuiltinPrelude.zan` 与 `src/compiler/Sema/TypeCheck/TypeChecker.Builtins.zan`），不必写实现即可用：

| 类型 | 说明 |
|------|------|
| `string` | 不可变 UTF-8 字符串 |
| `List<T>` / `Dictionary<K,V>` | 动态数组 / 哈希表 |
| `StringBuilder` | 可变字符串构造器 |
| `Console` | `WriteLine`/`Write`/`PrintLine`/`ReadLine`/`Read`/`ReadKey`/`Clear`/`ResetColor` + `ForegroundColor`/`BackgroundColor`/`Title` 属性 |
| `Math` | `Abs`/`Max`/`Min`/`Pow`/`Sqrt`/`Round`/`Floor`/`Ceiling` |
| `Convert` | `ToDouble`/`ToInt32`/`ToInt64` |
| `String` | `Format`/`Join`/`IsNullOrEmpty`/`CompareOrdinal` |
| `File` / `Directory` / `Path` | 文件系统 |
| `Environment` | `ArgCount`/`ArgAt`/`ExeDir` |
| `NativeMemory` | `Alloc`/`Free`/`Copy`/`Fill`/`Compare`/`GetString`/`PutString` |
| `Task` | 协程：`Spawn`/`Run`/`Delay`/`WhenAll`/`WhenAny`/`IsDone`/`Cancel` |

原生依赖（如 `libcrypto`、平台驱动 DLL/SO）以 driver bundle 形式随各模块发布，`--publish` 时按 `--link-mode shared|static` 链接到可执行文件旁或并入 exe。

### 8.1 Import Resolution

`using System.Collections.Generic;` 按命名空间路径解析到 `stdlib/` 下的目录或文件。编译器选项 `--stdlib-path <dir>` 指定根目录，`--auto-stdlib` 自动查找。包（第三方命名空间）经 `--package-install` / `--package-scope` 安装到项目作用域或全局作用域。

一个 `using` 命中一个**目录**；目录内的 `.zan` 文件按需编译（demand-driven pull-in）：编译器只 parse 声明名被程序实际拼写的文件（用户代码遮蔽的简单名除外，如自带的 `class App` 不会拉入 stdlib 的同名文件；限定名 `Gui.App` 与扩展方法宿主仍会拉入）。未被引用的文件不参与 parse——其中的语法错误不会拖垮无关程序。实现位于 `src/compiler/Driver/Packages/PackageDiscovery.zan` 的按需拉入逻辑；`ZAN_NO_PULLIN_FILTER=1` 可回退全量 glob 行为，`--emit-symbols` 恒用全量（IDE 索引需要完整 stdlib）。

### 8.2 Non-Intrusive Design

- Standard library modules are loaded **only when imported** (not preloaded)
- Each module is self-contained — its driver bundle holds all required DLLs/SOs
- User code and stdlib use the same module system — no special treatment

---

## 9. Building Projects

没有 `project.zan` 项目文件——项目就是一组 `.zan` 源文件，用 `zanc` 直接编译：

```bash
zanc main.zan --auto-stdlib -o app.exe          # build and link
zanc main.zan --auto-stdlib --publish -o app.exe # optimized release
zanc main.zan --auto-stdlib -o lib.dll --emit-lib # shared library
```

常用选项（完整见 `zanc --help`）：

- `-o <output>` — 输出文件
- `--publish` — 发布构建（`-Os`、剥离调试信息、链接原生驱动，默认开启字符串混淆 `--obfuscate-strings`、隐藏诊断 `--hide-diagnostics`、`[Protected]` 零明文内存保护 `--protect-fields=attr` 与反篡改守卫 `--anti-tamper=throttle`，均可用 `--no-*` / `=off` 关闭）
- `--link-mode shared|static` — 驱动链接方式
- `--target <name>` — 交叉编译（`--list-targets` 列出）
- `-O0..-O3/-Os/-Oz` — 优化级别
- `-g` — DWARF 调试信息
- `--check-leaks` — 退出时报告未释放对象
- `--package-*` — 包管理（安装/清单/API 地址）

配套工具：统一入口 `zan` CLI（封装 `build`/`publish`/`run`/`test`/`bench`/`new`/`pkg`/`check`/`fmt`/`doc`/`lsp`/`dap`/`mcp`/`symbolicate`/`upgrade`），以及底层独立二进制 `zanc`、`zan-pm`、`zanfmt`、`zan-check`、`zandoc`、`zan-lsp`、`zan-dap`、`zan-mcp`。

---

## 10. Grammar Summary (EBNF)

```ebnf
program         = { using_decl } namespace_decl { type_decl } ;
using_decl      = "using" [ "static" ] qualified_name [ "=" type ] ";" ;
namespace_decl  = "namespace" qualified_name ( ";" | "{" { type_decl } "}" ) ;

type_decl       = { attribute } { modifier } ( class_decl | struct_decl
                | interface_decl | enum_decl | delegate_decl ) ;

class_decl      = "class" IDENT [ type_params ] [ ":" type_list ]
                  "{" { member_decl } "}" ;
struct_decl     = "struct" IDENT [ type_params ] [ ":" type_list ]
                  "{" { member_decl } "}" ;
interface_decl  = "interface" IDENT [ type_params ] [ ":" type_list ]
                  "{" { member_decl } "}" ;
enum_decl       = "enum" IDENT [ ":" type ] "{" enum_members "}" ;
delegate_decl   = "delegate" type IDENT [ type_params ] "(" param_list ")" ";" ;

member_decl     = field_decl | method_decl | constructor_decl
                | destructor_decl | property_decl | indexer_decl
                | operator_decl ;

field_decl      = { modifier } type IDENT [ "=" expr ] ";" ;
method_decl     = { modifier } type IDENT [ type_params ] "(" param_list ")"
                  [ where_clauses ] ( block | "=>" expr ";" ) ;
constructor_decl = { modifier } IDENT "(" param_list ")"
                   [ ":" ( "base" | "this" ) "(" arg_list ")" ] block ;
destructor_decl = "~" IDENT "(" ")" block ;
property_decl   = { modifier } type IDENT "{" accessors "}" ;

type            = qualified_name [ type_args ] [ "?" ] [ "[]" ] ;
type_params     = "<" IDENT { "," IDENT } ">" ;
type_args       = "<" type { "," type } ">" ;
type_list       = type { "," type } ;

param_list      = [ param { "," param } ] ;
param           = [ "params" ] { "ref" | "out" | "in" } type IDENT [ "=" expr ] ;
// `params` 只能修饰尾参数组；尾参之前的形参可带 `=` 默认值，缺省调用按
// 默认填充、params 数组收剩余实参（0 个收空数组）——组合已验证
// （`tests/conformance/params_optional_combination.zan`）。

modifier        = "public" | "private" | "protected" | "internal"
                | "static" | "virtual" | "override" | "abstract"
                | "sealed" | "readonly" | "extern" | "async"
                | "unsafe" | "weak" ;

block           = "{" { statement } "}" ;
statement       = var_decl | expr_stmt | if_stmt | while_stmt | for_stmt
                | foreach_stmt | switch_stmt | return_stmt | break_stmt
                | continue_stmt | throw_stmt | try_stmt | block ;

expr            = assignment | conditional | binary | unary | postfix
                | primary | lambda ;
primary         = literal | IDENT | "this" | "base" | "(" expr ")"
                | "new" type [ "(" arg_list ")" ] [ "{" init_list "}" ]
                | "typeof" "(" type ")" | "sizeof" "(" type ")"
                | "default" "(" type ")" ;

literal         = INT_LIT | FLOAT_LIT | STRING_LIT | CHAR_LIT
                | "true" | "false" | "null" ;

qualified_name  = IDENT { "." IDENT } ;
```

集合成员初始化 `Children = { a, b }` 只允许出现在附着于 `new` 或工厂调用的对象初始化器内；
独立语句 `obj.Children = { a, b };` 报 E3022。修改已有对象的集合使用 `obj.Children.Add(a)`。

---

## Appendix A: 已实现与保留

以下特性已实现（有 conformance 用例）：`yield return` / `yield break`（急切降级为隐藏 `List<T>` 累加器，非惰性迭代器）、`fixed`、`lock`、`goto`、`record`、属性 `get`/`set`、运算符重载、可空值类型（`int?` 的 `.HasValue`/`.Value`）、命名空间限定调用、`--check-leaks`。

以下曾列为未实现、当前已实现并有 conformance 用例：

- lazy iterators（`IEnumerable<T>` 协议 + 状态机）：`IEnumerable<T>` 返回 +
  `yield return`/`yield break` 编译为合成迭代器类（`__Iter_*` 实现
  `IEnumerator<T>` + `IEnumerable<T>`，goto/label 状态机），调用不执行体、
  MoveNext 逐个推进，foreach 直接驱动（接口分发）。`List<T>` 返回 + yield
  维持急切物化（与旧语义一致）。v1 限制（违者报 [E0059]/[E0060]）：迭代器
  方法须 static、局部须显式类型（不支持 `var`）、不支持 foreach/lock/catch
  体内 yield、体内局部名全方法唯一、体内局部不得与外层类成员同名
  （外层成员引用自动限定为 `Enclosing.member`）。
  锁形：`yield_iterators.zan`、`iterator_lazy_semantics.zan`。

- `$@"..."` 与 `@$"..."` 逐字插值字符串（双引号 `""` 转义、反斜杠无转义、`{{`/`}}` 转义、支持换行与格式化说明符，`verbatim_interpolated_string.zan`）
- `using (res) { }` 确定性释放（`cs_b02_using.zan`）
- `init` 只写访问器（`cs_b18_init.zan`）
- 元组 `(int, string)` 与 `var (a, b) = ...` 解构（`cs_b03_tuple.zan`；嵌套解构仍未实现）
- `?.` null-conditional（`nullable_reference_types.zan`；见 §2.6 的更正）
- LINQ 查询语法 `from x in xs where ... select`（`linq_query.zan`）；`orderby ... descending`、`let`、三种 `join` 形态（裸 / join+orderby / join…into）（`linq_query_clauses.zan`，TASKS.md **A54** 关闭）
- 命名实参 `F(b: 2)`（`cs_b04_named_args.zan`）、索引器 `this[int i]`（`cs_b09_indexer.zan`）
- switch 表达式 `x switch { ... }` 与 `when` 守卫、值类型的类型模式（`cs_b06_switch_expr.zan`、`pattern_value_types.zan`）
- `\x`（贪婪 1-4 位 hex）与 `\u`（固定 4 位 hex）字符转义，UTF-8 编码写入字符串/插值/char 三路径，代理区独立出现即编译错误（`string_escapes.zan`；`\U` 8 位形式仍不支持）
