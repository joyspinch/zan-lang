# Syntax and program structure

Reviewed **2026-12-09**. See also [types](types.md), [memory](memory.md) and [async](async.md). Check behavior against your installed SDK.

## Source files and entry points

Save `.zan` files as UTF-8. Identifiers are case-sensitive. End statements with semicolons and use braces for blocks and scopes.

Define a static `Main` in a type. It can return `void` or an `int` exit status and can accept `string[] args` without the executable name. This complete program prints `16`:

```zan
using System;

class Program {
    static void Main() {
        int[] nums = new int[] { 3, 5, 8 };
        int total = 0;
        foreach (int n in nums) {
            total = total + n;
        }
        Console.WriteLine(total);
    }
}
```

See the [quickstart](quickstart.md) for commands. Include all required application files in a multi-file build.

## Comments and literals

Use `//` for line comments, `/* ... */` for blocks and `///` for documentation. An embedded `*/` ends a block early.

| Example | Meaning |
| --- | --- |
| `42`, `0xFF`, `0b1010`, `0o77` | Decimal, hexadecimal, binary and octal integers |
| `1_000_000` | Digit separators |
| `42L`, `42U` | Long and unsigned integers |
| `3.14`, `3.14f`, `1.0e10` | Double, float and exponential notation |
| `12.50m` | Decimal |
| `'A'` | Character code point |
| `"text"`, `@"C:\data\file"`, `$"value={value}"` | Ordinary, verbatim and interpolated strings |

Ordinary strings support newline, carriage return, tab, backslash, quotes, `\0`, one to four hex digits after `\x`, and four after `\u`. Eight-digit `\U` and isolated surrogate code points are not supported. Verbatim interpolation supports `$@` and `@$`. Triple-quoted raw strings can span lines. Check closing-line indentation and interpolation on your SDK. String length and indexing count UTF-8 bytes.

## Locals, constants and assignment

Inside a method:

```zan-fragment
int count = 3;
var label = "items";
let ratio = 0.5;
const int Limit = 100;
count += 1;
```

`var` infers a static local type. Declare parameter and return types explicitly. Use `=` or compound operators such as `+=`, `-=`, `*=`, `&=` and shift assignments. Assigning a class or collection shares a reference. Assigning a struct copies its value.

## Methods, parameters and construction

Methods belong to types. Use a block or `=>` expression body. Qualify static calls with a type name. Overload resolution uses signatures and argument types; avoid overloads that depend on ambiguous lambda inference.

- Ordinary parameters copy values. A copied reference still points to the same object.
- `ref` and `out` explicitly allow a call to update the caller’s location.
- Use `Method(name: value)` for named arguments, declaration defaults for optional parameters and a final `params T[]` for variable arguments.

```zan-fragment
static int Add(int a, int b = 10) {
    return a + b;
}

static int Sum(params int[] values) {
    int total = 0;
    foreach (int value in values) {
        total += value;
    }
    return total;
}
```

Constructors use the type name without a return type. Chain with `: this(...)` or `: base(...)`. Local functions can capture state; account for the lifetime of that state.

## Conditions, loops and branches

`if` and loop conditions require `bool`. An integer or `if (x = 1)` is not a valid condition. Use `while` to check first, `do` / `while` to execute once before checking, `for` for explicit iteration and `foreach` for arrays, collections and enumeration protocols.

`break` exits the current loop or statement switch, `continue` advances a loop and `return` exits a method. Be careful crossing cleanup scopes with `goto`.

A statement `switch` supports constants, `null`, type patterns and `when` guards. Nonempty branches exit implicitly rather than falling through. Empty case labels can share a body. Use `&&` and `||` for short-circuit logic, `??` for null fallback and `?:` for a conditional expression.

## Namespaces and visibility

Declare `namespace App.Core;` at file scope or use `namespace App.Core { ... }`. The declaration, not the directory, defines the namespace. `using X;` imports exactly `X`, not `X.Y` or sibling packages.

```zan-fragment
using System;
namespace Sample.Core;
```

| Member modifier | Access |
| --- | --- |
| Omitted or `public` | Public |
| `private` | Declaring type |
| `protected` | Declaring and derived types |
| `internal` | Same namespace module |

Modules use the first two namespace segments: `Zan.Data.SqlServer` and `Zan.Data.MySql` share `Zan.Data`. This is not an assembly boundary. Top-level types do not enforce the same restrictions. Static field initializers run before the corresponding static constructor, before `Main`. Prefer explicit startup when initialization can fail.

## Exceptions and cleanup

Use `throw`, typed `catch` and `finally`. Verify available exception types rather than assuming .NET names.

```zan-fragment
try {
    throw new Exception("oops");
} catch (Exception e) {
    Console.WriteLine(e.Message);
} finally {
    Console.WriteLine("finished");
}
```

Use `throw;` inside a handler to rethrow. A `return` in `finally` can override an earlier result; avoid hiding an error or return value. Directly awaited failures and detached tasks have different contracts.

Runtime diagnostics are not always exceptions. In checked integer arithmetic, overflow can report a soft failure and continue with a wrapped value. `ZAN_RT_HARD=1` changes this to a hard failure. Do not assume a catchable `OverflowException`.

## Resource scopes and iterators

`using (resource) { ... }` performs deterministic cleanup and differs from a namespace import. Use `lock` for shared state. See [interop](interop.md) for `unsafe` and `fixed`.

`yield return` and `yield break` in an `IEnumerable<T>` method produce a lazy iterator; advancing it runs the body. Returning `List<T>` instead eagerly materializes a hidden list. Current lazy iterators must be static, use explicitly typed locals with unique names distinct from enclosing members, and cannot yield inside `foreach`, `lock` or `catch`. These restrictions are specific to iterator lowering.

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `docs/SPEC.md`
- `tests/conformance/array_init_foreach.zan`
- `tests/conformance/main_args.zan`, `var_call_initializer.zan`
- `tests/conformance/raw_string.zan`, `interpolated_raw_string.zan`, `verbatim_interpolated_string.zan`, `string_escapes.zan`, `lexer_char_multibyte.zan`
- `tests/conformance/default_parameters.zan`, `params_variadic.zan`, `cs_b04_named_args.zan`, `constructor_chaining.zan`, `cs_b11_local_func.zan`
- `tests/conformance/cs_b05_pattern_var.zan`, `cs_b06_switch_expr.zan`, `pattern_value_types.zan`
- `tests/conformance/cs_b02_using.zan`, `async_finally_scope_transfers.zan`, `cs_b14_checked.zan`
- `tests/conformance/yield_iterators.zan`, `iterator_lazy_semantics.zan`
