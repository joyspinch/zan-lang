# Types and abstractions

Reviewed **2026-12-09**. Zan is statically typed. `var` infers a local type; it does not enable dynamic dispatch. Check [libraries](libraries.md) for package APIs.

## Primitive types and widths

| Type | Representation |
| --- | --- |
| `bool` | Boolean, usually one byte |
| `byte`, `sbyte` | Unsigned and signed 8-bit integers |
| `ushort`, `short` | Unsigned and signed 16-bit integers |
| `uint`, `int` | Unsigned and signed 32-bit integers |
| `ulong`, `long` | Unsigned and signed 64-bit integers |
| `float`, `double` | IEEE 754 binary32 and binary64 |
| `decimal` | 128 bits with a 96-bit significand, sign and scale |
| `char` | Unicode code point, currently stored in eight bytes |
| `nint` | Native address or handle, 64 bits on 64-bit targets |
| `void` | No return value |

Floating literals default to `double`. Use `f` for `float` and `m` for `decimal`. `System.Decimal` has its own arithmetic and conversions.

## Text, objects and nullable values

Strings are immutable UTF-8 with a compact 12-byte header. `Length` and indexing use bytes. Two three-byte characters have length six. Bytes, code points, grapheme clusters and display width are different units.

References can be `null`. Use explicit checks, `?.` or `??`. A null receiver inside `try` can raise `NullReferenceException`. For `T?`, use `HasValue` before `Value`, or choose `GetValueOrDefault()` or a fallback:

```zan-fragment
int? missing = null;
int value = missing ?? 7;
int? present = 5;
if (present.HasValue) {
    Console.WriteLine(present.Value);
}
```

## Structs and classes

Struct assignment copies the value. Reference fields inside that copy still refer to shared objects.

```zan-fragment
struct Point {
    public int X;
    public int Y;
}

class Counter {
    public int Value;
}
```

Classes are references with single inheritance and multiple interfaces. Use `abstract`, `virtual`, `override` and `sealed` to control inheritance. Constructors can chain with `: base(...)` and `: this(...)`. Types may have fields, properties, `this[...]` indexers, methods, constructors and static members. Members default to public; see [visibility](language.md).

## Enums, tagged unions and records

An `enum` can represent named integers or variants with payloads. Generic ADTs such as `Option<T>` and `Result<T, E>` support exhaustive `switch` patterns and `when` guards.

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

The compiler releases reference payloads according to the active variant. Plain integer enums map to 64 bits, so verify widths at a C boundary. Positional records provide field access, value equality and text representation. Derive a new value with `with`:

```zan-fragment
record Point(int x, int y);

Point first = new Point(1, 2);
Point second = first with { x = 3 };
```

## Two-way binding with Binding<T>

The compiler turns assignment to a binding into typed accessors. Changes can flow back to the model without reflection.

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
input.data = u.name;      // Compiler generates a two-way accessor binding
input.data.Set("bob");    // Writes back: u.name == "bob"
```

Use these bindings with `data-bind` in `Zan.Gui.Markup`.

## Interfaces

Classes and structs can implement interfaces. Interfaces support inheritance, default method bodies and `ref` or `out` parameters. An implementation can keep or override a default.

```zan-fragment
interface Named {
    string Name();
    string Label() { return "[" + this.Name() + "]"; }
}
```

## Generics and constraints

The compiler specializes generic types and methods in MIR and LLVM for value or reference arguments. Base class, interface and `new()` constraints are checked at compile time. Generic interfaces and delegates support `out` covariance and `in` contravariance. The parser accepts `where T : class` and `where T : struct`; do not rely on those alone in place of named constraints.

```zan-fragment
class Factory {
    public static T Produce<T>() where T : new() {
        return new T();
    }
}
```

## Delegates, lambdas and events

Use named delegates, `Action`, `Action<T>` and `Func<T, TResult>` for callable values.

```zan-fragment
delegate int Comparison<T>(T left, T right);
Func<int, int> twice = (int value) => value * 2;
```

Method groups, expression or block lambdas and anonymous delegates can capture state. Captured locals share ARC-managed boxes. The compiler can inline small closures. See [memory](memory.md) for event cycles.

## Arrays, collections and zero-copy views

Use `T[]`, jagged `T[][]` or rectangular `T[,]` and `T[,,]` arrays. Query dimensions with `GetLength(dimension)`. Assignments of `List<T>` and `Dictionary<K,V>` share storage. `Span<T>` and `ReadOnlySpan<T>` view an address and length without copying or extending ownership. Bounds passes can remove redundant checks in loops.

## Tuples and deconstruction

Tuples combine return values, support `Item1` and `Item2`, nested shapes and deconstruction. Reference elements are released according to the tuple shape.

```zan-fragment
var pair = (42, "answer");
var (number, text) = pair;
Console.WriteLine(number);
Console.WriteLine(text);
```

## Type tests, casts and boxing

`is` tests a type and can bind a variable. `as` returns `null` on a failed reference conversion. Failed explicit downcasts and unboxing throw `InvalidCastException`. User structs support boxing to `object` and implemented interfaces. Types can declare custom conversions and operators, including `++` and `--`.

## Pattern matching and type information

Match constants, `null`, `is not null`, types and ADT payloads. Add `when` guards and a `_` fallback to a switch expression. Use `typeof`, `nameof` and compact reflection metadata for type information.

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `src/compiler/Codegen/LlvmTypeMapper.zan`, `src/compiler/Mir/MirLowerer.Adt.zan`
- `tests/conformance/adt_tagged_union_exhaustive.zan`, `binding_sugar.zan`, `switch`, `Binding<T>`
- `stdlib/System/Decimal.zan`, `tests/conformance/decimal_arithmetic.zan`, `nullable_value_types.zan`
- `tests/conformance/record_types.zan`, `record_with_expr.zan`, `interface_default_methods.zan`
- `tests/conformance/generic_constraints.zan`, `generic_new_constraint.zan`, `cs_b13_variance_upcast.zan`
- `tests/conformance/cs_b01_func_action.zan`, `closure_capture_by_ref.zan`, `cs_b03_tuple.zan`, `span_intrinsic.zan`
- `tests/conformance/as_semantics.zan`, `cast_invalid_catch.zan`, `struct_boxing_implicit.zan`, `operator_overload.zan`
