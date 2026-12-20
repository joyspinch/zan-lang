# 类型系统

当前实现说明，按仓库源码与测试核实于 **2026-12-09**。已安装 SDK 可能与此仓库状态不同。本文描述语言层的类型与组合方式；集合与扩展库 API 见[标准库与包](libraries.md)。

Zan 是静态类型语言。表达式在编译时具有明确类型，`var` 只推断局部声明的类型，不会启用动态分派或允许随意改变变量类型。

## 基础类型与数值宽度

| 类型 | 当前表示与用途 |
| --- | --- |
| `bool` | 布尔值，存储通常占 1 字节 |
| `byte` / `sbyte` | 8 位无符号 / 有符号整数 |
| `ushort` / `short` | 16 位无符号 / 有符号整数 |
| `uint` / `int` | 32 位无符号 / 有符号整数 |
| `ulong` / `long` | 64 位无符号 / 有符号整数 |
| `float` | 32 位 IEEE 754 二进制浮点 |
| `double` | 64 位 IEEE 754 二进制浮点 |
| `decimal` | 128 位十进制表示，96 位整数尾数与符号、精度信息，适合金融与精确账务 |
| `char` | Unicode 码点，当前编译器存储为 8 字节 |
| `nint` | 原生地址和句柄使用的整数，在 64 位目标上降级为 64 位整数 |
| `void` | 没有返回值 |

`int` 和 `long`、`float` 和 `double` 是不同类型。浮点字面量默认是 `double`，`f` 后缀产生 `float`；`m` 后缀产生 `decimal`。

`decimal` 不是 `double` 的别名。当前实现有独立布局与算术运行时，标准库 `System.Decimal` 提供相应转换与数值操作。

## 文本、对象与可空值

`string` 是不可变 UTF-8 文本，头部紧凑（12 字节串头 + 串页分配）。`Length` 和下标按字节计算，`"中文".Length` 为 6。`char` 是 Unicode 码点；字节、码点、字素簇和显示宽度分别回答不同的问题。

引用类型本身允许 `null`，同时编译器对可能为空的链式访问提供空安全检查与运行期空接收者守卫（`try` 内抛出 `NullReferenceException`）。使用可能为空的对象前，建议显式判空或使用 `?.` 和 `??`。

值类型可写成 `T?`，例如 `int?`、`Point?`。常用操作包括 `HasValue`、`Value`、`GetValueOrDefault()` 与 `??`。先确认有值，再读取 `Value`。

```zan-fragment
int? missing = null;
int value = missing ?? 7;
int? present = 5;
if (present.HasValue) {
    Console.WriteLine(present.Value);
}
```

## 结构体与类

结构体具有值语义：赋值与普通参数传递复制结构体值。它可以位于局部栈帧中，也可以内嵌在对象、数组或集合元素中；紧凑的无引用结构体完全免去堆分配与 ARC 计数。

结构体也可以包含引用字段（如 `string` 或类引用），复制结构体会正确维护这些字段的 ARC 引用关系。

```zan-fragment
struct Point {
    public int X;
    public int Y;
}

class Counter {
    public int Value;
}
```

类具有引用语义，支持单继承和多个接口。`abstract`、`virtual`、`override`、`sealed` 用于表达继承和重写关系。构造器可使用 `: base(...)` 或 `: this(...)` 进行构造链调用。

类型可以有字段、属性、索引器（`this[...]`）、方法、构造器和静态成员。未指定访问修饰符的成员默认公开，详见[语言基础](language.md)。

## 枚举、带载荷代数数据类型（ADT）与记录

Zan 的 `enum` 同时支持**传统命名整数枚举**与**带载荷的标签联合体（Tagged Union / ADT）**，并原生支持泛型 ADT（如 `Option<T>`、`Result<T, E>`）与穷尽 `switch` 模式匹配及 `when` 守卫。

下面是与 `tests/conformance/adt_tagged_union_exhaustive.zan` 一致的声明与匹配片段：

```zan-fragment
enum Shape {
    Circle(double radius),
    Rect(double w, double h),
    Point
}

enum Result<T, E> {
    Ok(T value),
    Err(E error)
}

static int AreaInt(Shape s) {
    double a = s switch {
        Shape.Circle(var r) when r > 10.0 => r * r * 3.0,
        Shape.Circle(var r) => r * r * 3.14,
        Shape.Rect(var w, var h) => w * h,
        Shape.Point => 0.0
    };
    return (int)a;
}
```

当 ADT 载荷包含 ARC 引用类型（如 `string`、类或嵌套集合）时，纯 Zan 编译器自动为每个变体生成对应的载荷析构逻辑，无需手动管理标签内存。对于无载荷的传统整数枚举，编译器按 64 位整数映射，跨 C ABI 时需显式核对宽度。

`record` 的位置参数形式已有实现，可自动产生字段访问、值相等比较与字符串表示；`with` 表达式支持基于现有记录派生新值：

```zan-fragment
record Point(int x, int y);

Point first = new Point(1, 2);
Point second = first with { x = 3 };
```

## 编译器级双向数据绑定：`Binding<T>`

为了让原生 GUI 控件和业务模型之间彻底告别繁琐的事件胶水与反射样板，Zan 在语言与编译器层面内建了 `Binding<T>` 绑定语法糖：

```zan-fragment
class User {
    public string name;
}

class Input {
    public Binding<string> data;
}

User u = new User();
u.name = "alice";
Input input = new Input();
input.data = u.name;      // 编译器降级为双向访问器绑定
input.data.Set("bob");    // 自动写回 u.name == "bob"
```

所有绑定类型均在编译期静态检查，零运行时反射开销，可直接与 `Zan.Gui` / `Zan.Gui.Markup` 的声明式 `data-bind` 配合工作。

## 接口

接口声明调用契约，类和结构体均可实现接口，接口之间支持继承。Zan 支持**默认接口方法**：接口可以提供默认方法体，实现类型可继承或按需重写。

```zan-fragment
interface Named {
    string Name();
    string Label() { return "[" + this.Name() + "]"; }
}
```

接口参数也支持 `ref` 与 `out`。

## 泛型与约束

泛型类型和泛型方法允许以类型参数表达可复用算法，实参可为值类型或引用类型，由编译器在 MIR/LLVM 阶段特化生成高效本地代码（无值类型装箱惩罚）。

```zan-fragment
class Factory {
    public static T Produce<T>() where T : new() {
        return new T();
    }
}
```

- 基类约束、接口约束及 `new()` 约束均有编译期检查与回归测试。
- 泛型接口与委托支持 `out` 协变与 `in` 逆变。
- `where T : class` 与 `where T : struct` 语法会被解析，但不应单独依赖它们替代显式命名约束。

## 委托、lambda 与事件

委托描述可调用对象的参数与返回类型，支持具名委托以及 `Action`、`Action<T...>`、`Func<T..., TResult>`。

```zan-fragment
delegate int Comparison<T>(T left, T right);
Func<int, int> twice = (int value) => value * 2;
```

静态方法组、实例方法组、表达式 lambda、块体 lambda 和匿名 `delegate` 均有完整路径。捕获局部变量的闭包共享捕获盒状态并由 ARC 管理；在 MIR/Codegen 阶段，小闭包支持内联优化（`ClosureInliner`）以减少间接调用和分配开销。事件订阅与防环实践见[内存与资源](memory.md)。

## 数组、集合与零拷贝视图

数组支持一维 `T[]`、交错数组 `T[][]` 和矩形多维数组 `T[,]`、`T[,,]`（支持 `GetLength(dimension)`）。`List<T>` 与 `Dictionary<K,V>` 为引用语义容器，变量赋值共享同一份底层存储。

`Span<T>` 与 `ReadOnlySpan<T>` 是带地址和长度的零拷贝视图，可在栈数组、托管缓冲与 `NativeMemory` 上统一高效切片，配合 MIR 层的 `BoundsCheckOptPass` / `StaticBoundsPass` 消除热循环中的冗余越界检查。

## 元组与解构

元组用 `(T1, T2)` 组合多个返回值，支持 `Item1`/`Item2` 读取、解构赋值与嵌套元组形状。元组中的 ARC 引用元素由编译器按形状生成对应析构项自动释放。

```zan-fragment
var pair = (42, "answer");
var (number, text) = pair;
Console.WriteLine(number);
Console.WriteLine(text);
```

## 类型判断、转换与装箱

`is` 进行类型测试并可同时绑定模式变量；`as` 尝试引用转换，失败返回 `null`。显式引用下转或结构体拆箱 `(T)value` 失败会抛出 `InvalidCastException`。

支持用户结构体向 `object` 及所实现接口的装箱与拆箱；类型还可声明运算符重载（含用户 `++`/`--`）与自定义转换。

## 模式匹配与类型信息

已核实的模式包括常量、`null`、`is not null`、类型模式与绑定变量、**ADT 变体解构模式**、`when` 守卫以及 `switch` 表达式 `_` 兜底。

`typeof`、`nameof` 与运行期紧凑反射元表（`ReflectCodegen.Compact`）提供类型查询与元数据能力。

## 核实来源

- `src/compiler/Codegen/LlvmTypeMapper.zan`、`src/compiler/Mir/MirLowerer.Adt.zan`：类型映射与 ADT 降级。
- `tests/conformance/adt_tagged_union_exhaustive.zan`、`binding_sugar.zan`：泛型 ADT、穷尽 `switch` 与 `Binding<T>`。
- `stdlib/System/Decimal.zan`、`tests/conformance/decimal_arithmetic.zan`、`nullable_value_types.zan`：十进制与可空类型。
- `tests/conformance/record_types.zan`、`record_with_expr.zan`、`interface_default_methods.zan`：记录类型与默认接口方法。
- `tests/conformance/generic_constraints.zan`、`generic_new_constraint.zan`、`cs_b13_variance_upcast.zan`：泛型与协变/逆变。
- `tests/conformance/cs_b01_func_action.zan`、`closure_capture_by_ref.zan`、`cs_b03_tuple.zan`、`span_intrinsic.zan`：委托、元组与视图。
- `tests/conformance/as_semantics.zan`、`cast_invalid_catch.zan`、`struct_boxing_implicit.zan`、`operator_overload.zan`：转换、装箱与运算符。
