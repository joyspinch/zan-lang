# Compiler, diagnostics and delivery

Reviewed **2026-12-09**. These examples use the Windows SDK. Confirm `zanc --version` and `zanc --help`. For a first build, follow the [quickstart](quickstart.md).

## Toolchain overview

| Tool | Role | Typical path |
| --- | --- | --- |
| `zanc` | Type checks, ARC analysis, MIR optimization, LLVM code generation, linking, API search and packaging | `toolchain/zanc.exe` |
| `zan-lsp` | Completion, symbols, references, rename, formatting and semantic tokens | `toolchain/zan-lsp.exe` |
| `zan-dap` | Breakpoints, stepping, stack inspection and evaluation | `toolchain/zan-dap.exe` |
| `zan-mcp` | Project discovery, API and source lookup, build diagnostics and GUI snapshots | `tools/zan-mcp.exe` |

## Compile, prune and link

Point `zanc` at a file, a source directory or a response file. Use `--auto-stdlib` to make library discovery explicit. A namespace import is not an application file list.

```powershell
# Single file
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan -o .\build\app.exe

# Directory input: recursively collect *.zan files in path order, skipping build, dist and node_modules
& "D:\Zan\toolchain\zanc.exe" .\src -o .\build\app.exe

# Response file for large projects
& "D:\Zan\toolchain\zanc.exe" '@build/sources.rsp' -o .\build\app.exe
```

Directory input expands `.zan` files recursively in path order, skipping selected build and cache folders. Keep unrelated entry points out of the source set. Windows GUI builds can select the windowed subsystem automatically.

## Debug and publish profiles

| Mode | Optimization and checks |
| --- | --- |
| Default | `-O2` with runtime guards |
| `-g` or `--debug` | `-O0`, DWARF, `--check-leaks` and `--arc-guard` outside publish builds |
| `--strict-runtime` | Independent switch. Exit 70 on a runtime guard failure |
| `--publish` | `-Os`, size optimization, identical code folding, whole-program pruning, stripped symbols and active drivers |

For throughput, explicitly test `-O2` or `-O3` in release builds. Do not combine `-g` and `--publish` expecting optimized debugging. The former disables optimization; the latter strips symbols. Check `zanc --help-internal` for internal options.

## CLI reference

| Option | Purpose |
| --- | --- |
| `--api <symbol>` | Offline signatures and source locations |
| `--list-targets`, `--target <name>` | List or select targets |
| `--emit-apk <file>` | Android APK with built-in v2 debug signing; configure `ZAN_ANDROID_KEYSTORE` for release |
| `--emit-ipa <file>` | iOS ARM64 packaging with `--ipa-bundle-id` and `--ipa-name` |
| `--emit-hap <file>` | OpenHarmony HAP with `libentry.so`, NAPI registration and `ld.lld` |
| `--emit-lib` | Shared library for the target |
| `--embed <path[=alias]>` | Embed a resource |
| `--cpu-profile` | Select `baseline` or `avx2` |
| `--link-mode` | Choose shared or static linking |
| `--emit-ir`, `--dump-ast`, `--time` | Inspect intermediate output or timings |
| `--deny-warnings` | Treat warnings as errors |

See [platforms](platforms.md) for signing and distribution constraints.

## Memory and server diagnostics

Follow `--check-leaks` reports through fields, indices, dictionary entries and closure captures. `ZAN_ARC_TRACE=1` adds allocation and reference-count events. See [memory](memory.md).

For `Zan.Web`, review `app.UseRequestProfiler(...)` and `ZAN_REQUEST_PROFILE_CAPACITY`. Inspect stage timings and waits with `scripts/analyze_request_profile.ps1`. Compare with process-level measurements from `scripts/profile_process.ps1`.

## Offline API lookup and build errors

```powershell
& "D:\Zan\toolchain\zanc.exe" --api File.ReadAllText
& "D:\Zan\toolchain\zanc.exe" --api WriteLine
```

Record the first error code and location. Consult `docs/DIAGNOSTIC_CODES.md` in the matching SDK. Check the source input set, package discovery and exact namespace. `using X;` does not import `X.Y`. A missing index result does not rule out a compiler builtin.

## Editor integration

Use `zan-lsp` for language services and `zan-dap` for native debugging. Verify debug symbols and `gdb` or `ZAN_GDB` configuration. For local assistant integration with `zan-mcp`, follow the [AI guide](ai.md).

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `docs/ZANC_CLI.md`, `src/compiler/Driver/CompileOptions.zan`, `src/compiler/Driver/CompilerPipeline.zan`, `RequestProfiler`
- `src/compiler/Packaging/`, `ApkBuilder.zan`, `ApkSigner.zan`, `IpaBuilder.zan`, `HapBuilder.zan`
- `docs/DIAGNOSTIC_CODES.md`, `src/lsp/`, `src/dap/`, `tools/mcp_server/McpServer.zan`
- `src/runtime/`, `stdlib/System/Threading/AsyncRuntime.zan`
