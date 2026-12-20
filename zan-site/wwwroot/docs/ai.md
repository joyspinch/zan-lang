# AI development with the installed SDK

Reviewed **2026-12-09**. Use local signatures, source and build output to check what your installed version supports.

## Three different capabilities

- Website Markdown and the text bundles provide reference material. Reading them does not train a model or connect this site to your computer.
- The SDK’s `zan-mcp` exposes local development tools subject to client permissions. The website’s interactive walkthrough is not a live compiler.
- `Zan.Ai` is an application package for model clients, tools and retrieval. It is not the editor’s MCP server.

## Recommended reading order

1. Read the project’s `AGENTS.md` and applicable rules.
2. Check the [overview](overview.md) and [quickstart](quickstart.md).
3. Consult [syntax](language.md), [types](types.md), [memory](memory.md) and [async](async.md) as needed.
4. Use [llms.txt](../llms.txt) to locate a chapter. Download [llms-full.txt](../llms-full.txt) for offline search rather than resending the entire reference each time.
5. Check the SDK’s `AI_README.md`, `docs/AI_ONBOARDING.md` and relevant skills. Read the [agent guide](../agent-guide.md).
6. Resolve conflicting information against versioned source and a reproducible build.

## Installation and workspace setup

Follow the [distribution README](https://github.com/joyspinch/zanlang) and [AI instructions](https://github.com/joyspinch/zanlang/blob/main/AI_README.md). Replace the example Windows paths:

```powershell
New-Item -ItemType Directory -Force "D:\work\hello-zan" | Out-Null
& "D:\Zan\tools\zan-mcp.exe" --init-agent "D:\work\hello-zan"
```

The target directory must exist. Initialization installs rules, skills and editor configuration for Claude Code, Cursor and VS Code. Existing files are normally skipped rather than merged. Review existing MCP settings and merge the Zan entry manually as needed. This does not create or build an app.

Open the project folder and enable the local server. The editor normally launches the stdio process:

```powershell
& "D:\Zan\tools\zan-mcp.exe" --stdio "D:\work\hello-zan"
```

## Confirm the environment and choose tools

Inspect the available tools first. Names and permissions vary by client and SDK.

| Goal | Tools and checks |
| --- | --- |
| Locate the project | `zan_start_here`; verify the actual entry, especially for GUI projects |
| Inspect signatures | `zan_api_search`, `zan_lookup_symbol`, `zan_example` |
| Read implementation | `zan_read_context`, `search_text`, `find_files`, `read_file` |
| Estimate impact | `zan_find_refs`, `zan_change_impact` return candidates, not complete semantic analysis |
| Inspect packages | `pkg_search`, `pkg_info`, `pkg_list_installed` |
| Add a dependency | Confirm scope before `pkg_install` and check the result |
| Compile | `zan_compile` for a complete probe; `zan_build_project` for an entry |
| Run and inspect | `run_command` if permitted; `zan_gui_snapshot` for layout and controls |

## Without MCP

Query the compiler directly:

```powershell
& "D:\Zan\toolchain\zanc.exe" --version
& "D:\Zan\toolchain\zanc.exe" --api WriteLine
& "D:\Zan\toolchain\zanc.exe" --api File.ReadAllText
```

Build the complete project source set, not just a convenient file:

```powershell
Set-Location "D:\work\hello-zan"
New-Item -ItemType Directory -Force .\build | Out-Null
$zanSources = @(Get-ChildItem .\src -Recurse -File -Filter *.zan |
    Sort-Object FullName | Select-Object -ExpandProperty FullName)
if ($zanSources.Count -eq 0) { throw "No project sources found" }
& "D:\Zan\toolchain\zanc.exe" @zanSources --auto-stdlib -o .\build\app.exe
if ($LASTEXITCODE -eq 0) { & .\build\app.exe }
```

An empty index can mean version drift, an absent index or a builtin. Check the implementation and a minimal example.

## Avoid .NET assumptions

Zan does not load NuGet assemblies. Check constructors, overloads, properties, exception types and static versus instance members. Separate package installation from namespace imports. Some string, collection and `Console` operations are builtins. Design ARC ownership and explicit cleanup. Check async results and scheduling rather than assuming an `Async` suffix means nonblocking I/O. Verify [GUI libraries](libraries.md), [native ABI](interop.md) and [targets](platforms.md) separately.

## Verify each behavior

1. Specify one observable requirement, input and expected output. For a saved task, reopen the app and confirm it persists.
2. Find a working example and the current API signatures.
3. Implement a small change with explicit error and lifetime handling.
4. Build the real inputs. Inspect `ok`, `exitCode`, `diagnostics` and `raw`. Resolve the first error first.
5. Check the diagnostic code against the installed reference and isolate failures with a small probe.
6. Run the app, interact with the GUI or inspect the actual response and persisted data.
7. Report files changed, commands run, results and gaps. Separate compilation, execution and target-device verification.

## Prompt for your coding assistant

```text
Use Zan for the feature below. Confirm my SDK, project folder and version, then read the project rules and official setup notes.
With MCP, use zan_start_here and inspect the actual APIs, examples and relevant source. Otherwise use local docs and zanc --api.
Do not guess from C# or .NET. Include every project source and distinguish installed packages, imported namespaces and native dependencies.
Build and run after each behavior. Report commands, observations and anything not verified.
Requirements and acceptance criteria: [fill in here].
```

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `zan-site/agent-guide.md`, `zan-site/src/onboarding.js`
- `tools/ai_pack/docs/AI_README.md`, `tools/ai_pack/docs/AI_ONBOARDING.md`
- `tools/mcp_server/McpServer.zan`
- `src/compiler/Driver/ApiGraphEmitter.zan`, `src/compiler/Sema/TypeChecker.Builtins.zan`
- `docs/ZANC_CLI.md`, `docs/DIAGNOSTIC_CODES.md`
