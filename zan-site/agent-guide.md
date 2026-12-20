# Zan: a practical entry point for AI agents

Zan is an independent language with C#-style syntax, LLVM AOT compilation, and ARC. It is not a .NET runtime and does not directly consume NuGet assemblies. This document describes a local SDK workflow; the showcase website does not compile code or connect to a user's MCP server.

Reviewed against repository sources: **2026-12-09**. Installed SDKs may lag behind the repository. This page is also included in the generated full-text bundle.

## Read the language before generating code

- [Documentation index](./docs/index.md) and [llms.txt](./llms.txt) list the recommended reading order.
- [Full text](./llms-full.txt) contains every chapter and the complete current package catalog. Read individual chapters when the context window is limited.
- Start with [overview](./docs/overview.md), [syntax](./docs/language.md) and [types](./docs/types.md), then [memory](./docs/memory.md), [async](./docs/async.md) and [interop](./docs/interop.md).
- For implementation, consult [libraries](./docs/libraries.md), [package metadata](./docs/packages.json), [tooling](./docs/tooling.md) and [platform boundaries](./docs/platforms.md).
- [Document manifest](./docs/manifest.json) provides URLs, provenance and Markdown content hashes. The HTML pages contain full text without requiring JavaScript.

These files provide retrievable context; publishing them does not automatically train an AI model or make every client read them.

## Essential differences from C# and .NET

| Topic | Zan behavior to account for |
| --- | --- |
| Runtime | Self-hosted pure-Zan compiler + LLVM AOT + minimal runtime, not CLR or JVM. Native libraries and system dependencies still vary by application. |
| Memory | ARC releases objects when strong references reach zero; MIR optimization eliminates redundant retain/release, and `--check-leaks` prints full orphan cycle paths (fields, indices, closures). Strong cycles still require ownership design or `weak` references. User destructors are rejected; resources use explicit Close/Dispose or supported `using` scopes. |
| Strings | Immutable UTF-8 (12-byte header); Length and indexing operate on bytes, not C# UTF-16 character positions. Use encoding APIs for code points. |
| Collections | Assignment aliases the same array/list/dictionary storage. It does not provide copy-on-write isolation. |
| Types | Classes, structs, records, generics, **generic tagged-union ADTs** (`Option<T>` / `Result<T, E>`) with exhaustive `switch` patterns, and compiler-level `Binding<T>` sugar. Do not infer all boxing, generic constraints or nullable behavior from C#. Read the current type reference. |
| Namespaces | Exact namespace pruning: `using X;` loads only files declaring `namespace X;` and never cascades into `X.Y` sub-namespaces. |
| Async | Direct async calls and Task.Run/Task.Spawn have distinct result and scheduling contracts. Await is also supported in certain synchronous contexts; genuinely suspending I/O primitives have stricter requirements. |
| I/O | An Async suffix is not evidence of nonblocking kernel I/O. Some file helpers yield and then invoke synchronous disk operations. |
| Libraries | Compiler builtins, core standard library and extension packages (GUI, 3D, headless Office/Collab, Net/Web, Data/ZanDb, AI, Games, commercial SDKs) are separate layers. A System.* namespace can come from a package. Do not invent a NuGet dependency or infer a namespace from a directory. |
| GUI | `Zan.Gui` + `Zan.Gui.Markup` project declarative HTML/CSS (`@layer`, `light-dark()`, `env()`, `<include>`, `Nav`) into 138 native controls accelerated by D3D12/OpenGL/Vulkan/Metal — not a full browser DOM/JS engine. Use `Zan.Gui.WebView` / `Cef` / `Firefox` when full web browsing is needed. |
| Mobile | Pure-Zan packaging supports `--emit-apk` (native ECDSA P-256 v2 debug signing), `--emit-ipa`, and `--emit-hap` (OpenHarmony). |
| License | The root toolchain uses ZCSL with a runtime/output exception (developer outputs are completely free for commercial distribution). Package metadata declares individual licenses; do not describe the whole language as MIT. |

## Get the SDK and packages

The official distribution repository is https://github.com/joyspinch/zanlang. It contains the packaged Windows SDK, including the compiler, DLLs and standard library. Its documented download path is GitHub's **Code → Download ZIP**; extract the whole archive and run `toolchain/zanc.exe --version` from a terminal. Keep `toolchain/`, `stdlib/` and the bundled DLLs together. Ordinary use does not require installing LLVM / clang separately or building the compiler.

Read https://github.com/joyspinch/zanlang/blob/main/AI_README.md and the repository's current README before setup. Check its current files and download instructions; do not assume a Releases asset exists or invent filenames. Runtime/sysroot directories for other targets do not establish the availability of native SDK downloads for those systems. Additional packages and platform downloads depend on what the distribution repository actually provides.

For a beginner, inspect their operating system and existing tools, then guide one setup step at a time in plain language. Prefer the packaged SDK and its documentation; the user does not need to browse the language's source repository or build the compiler. If the available SDK does not match the user's system, explain what is missing before proceeding.

## Find the actual environment

Ask the project environment for the SDK and project paths. Do not assume the example paths below exist. A Windows SDK root contains `toolchain/zanc.exe`, `tools/zan-mcp.exe`, `stdlib/`, `knowledge/`, and onboarding documentation. Create applications outside the SDK directory.

Read the project's `AGENTS.md` and applicable `.agents/skills/`. SDK guidance is in `AI_README.md`, `llms.txt`, and `docs/AI_ONBOARDING.md`.

## Initialize a new project's AI configuration

Example Windows PowerShell commands, assuming the SDK is at `D:\Zan`:

```powershell
New-Item -ItemType Directory -Force "D:\work\hello-zan" | Out-Null
& "D:\Zan\tools\zan-mcp.exe" --init-agent "D:\work\hello-zan"
```

The target directory must exist. The initializer installs project rules, skills, and configuration for ZCode / MCP clients (`.mcp.json`), Cursor (`.cursor/mcp.json`), and VS Code (`.vscode/mcp.json`). It skips existing files instead of merging their JSON. Inspect and merge existing configuration explicitly; `--force` overwrites it and is not a routine setup step.

This command does not create application source, compile the project, or install an AI editor. Open the project directory in the client and enable its local MCP server. The client launches the stdio process using `--stdio <project>`. Client support and approval UI depend on the editor version.

## Work from evidence

1. Call `zan_start_here` when MCP is available. Verify the project root and actual entry point.
2. Use `zan_example` to inspect an appropriate example, and `zan_api_search` / `zan_lookup_symbol` / `zan_list_members` to obtain real API signatures. Read focused source through `zan_read_context` when needed.
3. Implement one small, testable application behavior using existing packages and components.
4. Compile all project sources using the project's actual build command. The current `zan_build_project` tool passes a single entry file to zanc; it does not enumerate sibling application files. For multi-file projects, use the project's build command or explicitly enumerate the source inputs. `zan_compile` is useful for snippets. Read `ok`, `exitCode`, `diagnostics`, and raw output rather than assuming success.
5. Run the affected program and verify the requested behavior. Compiler success is not a runtime test. For a GUI, inspect the actual window and interaction.
6. Report changed files, commands executed, observed results, and remaining limitations. Never report an unexecuted check as passing.

MCP entry detection only covers common paths such as `src/main.zan` and `src/App.zan`; GUI entry filenames can differ. Check the project's actual files. Reference/impact queries can return text candidates and do not substitute for compiler semantic analysis.

## If MCP is unavailable

Use the SDK's local documentation and API index:

```powershell
& "D:\Zan\toolchain\zanc.exe" --api WriteLine
```

For a console application whose actual entry is `src/main.zan`:

```powershell
Set-Location "D:\work\hello-zan"
New-Item -ItemType Directory -Force .\build | Out-Null
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan --auto-stdlib -o .\build\app.exe
if ($LASTEXITCODE -eq 0) { & .\build\app.exe }
```

Add `--publish` for a release build. Native dependencies must match the target. Platform compiler support, GUI implementation, packaging and actual device validation are distinct capabilities.

## Official entry points

- SDK and package distribution: https://github.com/joyspinch/zanlang
- Online AI onboarding: https://github.com/joyspinch/zanlang/blob/main/AI_README.md
- Feedback: https://github.com/joyspinch/zanlang/issues
- AI onboarding: the installed SDK's `AI_README.md`, `llms.txt`, and `docs/AI_ONBOARDING.md`.
- API and CLI reference: the documentation and API index bundled with the installed version.
- Platform and package availability: the distribution repository's current README, packaged contents and version notes.

The showcase's AI tool calls and ARC animation are conceptual demonstrations, not live compiler results. The website's package catalog describes capabilities, not a guarantee that every package is downloadable in every release. Use the installed SDK's APIs and actual diagnostics when documentation and SDK versions differ.
