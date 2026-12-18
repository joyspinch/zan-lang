# The Zan language

Reviewed **2026-12-09**. Check the compiler, standard library and package versions in your installed SDK before relying on a particular feature.

Zan is a statically typed language for native applications and systems software. It uses LLVM for ahead-of-time compilation and automatic reference counting (ARC) for object lifetimes. The compiler, small runtime, native drivers, language server and debugger adapter are written in Zan.

## Why Zan?

1. **Native delivery with familiar syntax.** Write classes, generic types and async methods. The compiler emits machine code without requiring a managed VM or explicit lifetime annotations.
2. **Desktop UI without a bundled browser.** Map HTML and CSS to 138 retained controls. Use `@layer`, `light-dark()`, `env()`, `<include>`, `Nav` and `GuiDevTools` within the supported markup subset. Add a browser engine only when the application needs one.
3. **Source you can inspect.** The standard library and 88 first-party packages ship as `.zan` source. An exact `using` import selects the requested namespace. The offline index, editor tools and MCP server help developers and coding assistants check the same definitions.
4. **Libraries beyond the core.** Build 2D and 3D interfaces, automate documents without a GUI, run network services, work with databases or integrate commercial APIs.

## Comparing toolchains

| Stack | Build and runtime | Memory | Desktop UI |
| --- | --- | --- | --- |
| Zan | LLVM AOT with whole-program pruning | ARC and cycle reports | Markup, native controls and GPU rendering |
| C# / .NET | Usually CLR; NativeAOT has compatibility constraints | Generational GC | WinForms, WPF, MAUI or Avalonia |
| Rust / C++ | Native build and link toolchains | Borrow checking, RAII or explicit management | Frameworks and native bindings |
| Go | Often a single executable | Concurrent tracing GC | Additional libraries |
| Electron | Chromium and Node | V8 GC and renderer processes | Web application in a browser engine |

> Zan uses C#-style syntax but is not a .NET implementation. It does not run on the CLR or load NuGet assemblies directly.

## Where to start

Follow the [quickstart](quickstart.md), then read [syntax](language.md) and [types](types.md). For ownership and execution, see [memory](memory.md), [async](async.md) and [native interop](interop.md). For a project, check [libraries](libraries.md), [tools](tooling.md), [platforms](platforms.md) and the [AI workflow](ai.md).

## Inside the self-hosted toolchain

The main compiler is self-hosted. The C11 bootstrap archive under `src/*_c/` is historical, not the active implementation.

| Layer | Responsibility |
| --- | --- |
| Compiler | Parse, expand macros, check types, analyze ARC cycles and lower to MIR |
| MIR and LLVM | Optimize reference operations and bounds checks, emit target code and link |
| Runtime | Object lifetimes, scheduling and runtime checks |
| Drivers | Target-specific windows, rendering, I/O and library integration |
| Library and packages | Source modules selected by namespace |
| Developer tools | LSP, DAP, MCP, API lookup and project support |

## Program execution and exact imports

Pass all application sources to `zanc`. Automatic library discovery finds the standard library and visible packages, not arbitrary neighboring application files. `using X;` selects files declaring `namespace X;`. Import `X.Y` separately if you need it. A package name is not a namespace.

Publishing can remove unused code, fold identical functions and collect active native drivers. A native executable still contains runtime support and may need external libraries. Verify on the actual target.

## Language features

Combine value structs and reference classes with generics, payload enums and exhaustive patterns. `Binding<T>` connects models to controls through compiler-generated accessors. Async methods lower to state machines. `DllImport` and explicit layout connect to C libraries.

## Coming from C#

| Familiar feature | What to check in Zan |
| --- | --- |
| Strings | UTF-8 byte length and byte indexing |
| Collections | Assignment can share the same container |
| Objects | ARC releases at zero; break strong cycles explicitly |
| Async | Check the declared result and how the call is scheduled |
| Libraries | Inspect source namespaces and available overloads rather than assuming .NET APIs |
| UI binding | Use the compiler’s `Binding<T>` assignment syntax |

## Licensing and distribution

The repository uses the **Zan Community Source License 1.0 with a Runtime & Output Exception**, not MIT. It permits personal, educational, research, internal and commercial production use, including internal modifications.

The terms restrict public redistribution of modified toolchains and rebranding or repackaging the toolchain as a separate product. Preserve license and copyright notices when redistributing an unmodified copy.

The exception lets developers choose licenses for their own applications and distribute or sell closed-source binaries and libraries that include or link the runtime, standard library and drivers. Check each package’s `zan.pkg` and `LICENSE` separately. The full repository `LICENSE` governs.

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `AGENTS.md`, `docs/ZANC_CLI.md`, `docs/SPEC.md`
- `src/compiler/`, `Sema/`, `Mir/`, `Codegen/`, `Packaging/`, `Driver/`
- `tests/conformance/adt_tagged_union_exhaustive.zan`, `binding_sugar.zan`
- `tests/conformance/main_args.zan`, `cs_list_aliasing.zan`
- `LICENSE`
