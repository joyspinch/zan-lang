# Native interop, ABI and platform boundaries

Reviewed **2026-12-09**. A declaration can compile yet still disagree with a library’s symbol, parameter widths, result type, calling convention, layout or ownership rules. Check all six against the installed headers and target.

## DllImport and extern

Declare external methods without a Zan body. This Windows-only fragment belongs inside a type:

```zan-fragment
[DllImport("kernel32.dll", EntryPoint = "GetTickCount64")]
static extern long GetTickCount();
```

The library identifies where to look. `EntryPoint` names the native symbol, which can differ from the Zan method name. `"crt"` is a special convention for the C runtime and bridges, not automatic third-party linking. There is no general `[CImport]` header converter. Preserve the header version used to write the declaration.

## Integers, pointers and strings

| Zan declaration | Native contract to verify |
| --- | --- |
| `byte` / `sbyte` | Unsigned / signed 8-bit integer |
| `ushort` / `short` | Unsigned / signed 16-bit integer |
| `uint` / `int` | Unsigned / signed 32-bit integer |
| `ulong` / `long` | Unsigned / signed 64-bit integer |
| `float` / `double` | 32-bit / 64-bit floating point |
| `nint` | Address or handle; check actual lowering |
| `string` input | NUL-terminated UTF-8 character pointer |
| `struct` | Matching layout and ABI classification |
| `delegate` | Compatible representation and signature |

C `long`, `size_t`, `BOOL` and `wchar_t` vary. Windows `BOOL` is usually a 32-bit integer, not Zan’s byte-sized boolean. Zan `char` is an eight-byte code point. Plain enums and the current main compiler’s `nint` lower to 64-bit integers. Verify 32-bit targets separately.

## Native addresses and unsafe scopes

Use `nint` rather than a general `T*` pointer. Access memory through `NativeMemory`, views or external functions. `unsafe { ... }` and `fixed (T name = expression) { ... }` are valid. Here `fixed` primarily introduces a scoped alias, not pinning for a moving GC. Neither construct validates an address or buffer extent.

```zan-fragment
nint address = NativeMemory.Alloc(4096);
Span<byte> bytes = new Span<byte>(address, 4096);
bytes[0] = 1;
bytes[4095] = 255;
NativeMemory.Free(address);
```

This fragment shows the API shape. Use `try` and `finally` when intervening work can fail.

## NativeMemory and ownership

Pair `Alloc` and `Free` exactly once. `Copy`, `Fill` and `Compare` require valid ranges. Check the size computation, byte count and buffer lifetime. A view is not an owner. For memory returned by a library, use that library’s release contract instead of assuming `NativeMemory.Free` is correct. See [resource lifetimes](memory.md).

## Struct layout

Padding can separate a `byte` and an `int`. For explicit offsets:

```zan-fragment
[StructLayout(LayoutKind.Explicit)]
struct Word {
    [FieldOffset(0)] int All;
    [FieldOffset(0)] byte B0;
    [FieldOffset(1)] byte B1;
    [FieldOffset(2)] byte B2;
    [FieldOffset(3)] byte B3;
}
```

Overlapping offsets describe shared storage. Verify alignment, packing and byte order. Do not overwrite managed reference fields like raw C union bytes. Explicit layout alone does not establish compatibility with native bit fields or special packing rules.

## sizeof and Marshal

`sizeof(T)` is evaluated at compile time for Zan value representations, including primitives, enums, structs and nullable values. It rejects reference shapes such as classes, strings, arrays and delegates. It is not a graph size or text length. `sizeof(char)` is not a C byte count.

`System.Marshal` provides `SizeOf<T>()`, `PtrToStructure<T>` and `StructureToPtr<T>`. Assuming `struct P { public int X; public long Y; }`:

```zan-fragment
nint address = NativeMemory.Alloc(sizeof(P));
NativeMemory.Fill(address, 0, sizeof(P));
Marshal.StructureToPtr(new P { X = 91, Y = 92 }, address);
P value = Marshal.PtrToStructure<P>(address);
NativeMemory.Free(address);
```

This round trip requires valid, sufficiently large, aligned storage with the same layout. It is not a general C serializer.

## Calling conventions and struct arguments

Windows x64, System V AMD64 and AArch64 classify aggregates differently. A value may travel in registers, a caller copy or via a hidden result pointer. There is no universal size threshold. Compare sizes, offsets and alignment on both sides, then test a real native round trip.

## Strings and buffer boundaries

Convert explicitly when the API expects UTF-16. Passing a string does not transfer ownership. If native code keeps a pointer, arrange a copy or a guaranteed lifetime. Model a borrowed return pointer as `nint` and copy while valid. A returned `string` does not guarantee a deep copy. For binary payloads, use buffers with explicit lengths; NUL ends a C string.

## Dynamic loading and callbacks

`System.Interop` exposes `Load`, `Symbol`, `Unload`, `LastError` and `LoadLibrarySafe`. A failed `Load` or `Symbol` returns zero. Keep the library alive longer than every address and call that depends on it.

On native 64-bit targets a static method or noncapturing lambda may be a raw function pointer. Instance methods and capturing lambdas can require hidden context. Use a matching static callback or an explicit thunk and context. Retain the callback and state until deregistration. Verify WebAssembly function tables separately.

## Variadic calls and conditional compilation

`[DllImport("crt", Variadic = true)]` declares a fixed prefix followed by C variadic arguments. Check C promotions and the exact format string. Avoid assuming managed objects or structs can be passed in the variable tail.

Select code with `#if`, `#elif`, `#else` and `#endif`. Symbols include `WINDOWS`, `WIN32`, `LINUX`, `MACOS`, `APPLE`, `ARM64`, `X86_64`, `RISCV64`, `WASM32`, `WASI`, `MUSL` and `ZAN`. See [platforms](platforms.md).

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `docs/SPEC.md`
- `docs/ABI.md`
- `src/compiler/Codegen/LlvmTypeMapper.zan`, `src/compiler/Codegen/MirCodegen.CAbi.zan`, `nint`
- `stdlib/System/Interop/NativeMemory.zan`, `Interop.zan`
- `tests/conformance/ffi_widths.zan`, `ffi_nint_handle.zan`
- `tests/conformance/explicit_layout.zan`, `marshal_struct_roundtrip.zan`
- `tests/conformance/lock_goto_unsafe_fixed.zan`, `dllimport_variadic.zan`, `unsafe`, `fixed`
- `src/common/`, `src/common_c/zan_abi.h`, `docs/ABI.md`
- `docs/STDLIB.md`
