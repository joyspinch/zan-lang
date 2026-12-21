# Install the SDK and run your first Zan program

Reviewed **2026-12-09** for the Windows SDK and self-hosted compiler. Check `zanc --version` and the help shipped with your release. See the [overview](overview.md) for the language model.

## 1. Get the complete SDK

Read the README and [AI setup notes](https://github.com/joyspinch/zanlang/blob/main/AI_README.md) in the [binary distribution repository](https://github.com/joyspinch/zanlang). Follow its download instructions. For a ZIP download, extract the entire archive, preserving `toolchain/`, `stdlib/`, DLLs and their relative paths. Copying only `zanc.exe` is not enough. The packaged Windows SDK does not require a separate LLVM or Clang installation.

Replace `D:\Zan` with your SDK path and `D:\work\hello-zan` with a project location outside the SDK. A cross-compilation sysroot is not a host SDK. Check [platform support](platforms.md) separately.

## 2. Check the compiler and create a project

In Windows PowerShell:

```powershell
& "D:\Zan\toolchain\zanc.exe" --version
& "D:\Zan\toolchain\zanc.exe" --help
New-Item -ItemType Directory -Force "D:\work\hello-zan\src" | Out-Null
New-Item -ItemType Directory -Force "D:\work\hello-zan\build" | Out-Null
Set-Location "D:\work\hello-zan"
```

The minimum directory layout is:

```text
hello-zan/
  src/
    main.zan
  build/
```

You can add `zan.proj`, resources and template settings later.

## 3. Save and run Hello, Zan

Save this complete program as UTF-8 in `src/main.zan`:

```zan
using System;

public class Program {
    static void Main() {
        Console.WriteLine("Hello, Zan!");
    }
}
```

`using System;` makes names available, `Program.Main` is the entry point and `Console.WriteLine` prints a line. Keep the entry inside a class.

```powershell
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan --auto-stdlib -o .\build\hello.exe
if ($LASTEXITCODE -eq 0) { & .\build\hello.exe }
```

Expected output:

```text
Hello, Zan!
```

If compilation fails, do not run a stale executable from an earlier build.

## 4. Supply application sources and libraries

`--auto-stdlib` is on by default. It discovers libraries and imports source for the namespaces you use. It does not include `Utils.zan` simply because it sits next to `main.zan`. For multiple files, pass an explicit list. This PowerShell example handles spaces in paths:

```powershell
$zanSources = @(Get-ChildItem .\src -Recurse -File -Filter *.zan |
    Sort-Object FullName | Select-Object -ExpandProperty FullName)
if ($zanSources.Count -eq 0) { throw "No .zan files under src" }
& "D:\Zan\toolchain\zanc.exe" @zanSources --auto-stdlib -o .\build\app.exe
if ($LASTEXITCODE -eq 0) { & .\build\app.exe }
```

You can also pass `zanc .\src --auto-stdlib -o .\build\app.exe`. Directory input skips designated output and cache folders. Use explicit files or a response file for finer control. Keep other entry points out of the input set. Package HTML, images and configuration separately. See [tooling](tooling.md).

## 5. Choose a build profile

| Goal | Option | Behavior |
| --- | --- | --- |
| Development | Default | `-O2` with normal runtime guards |
| Debugging | `-g` | Forces `-O0`, enables leak reports and ARC quarantine outside publish builds |
| Fail fast | `--strict-runtime` | Guard failures exit with code 70; not implied by `-g` |
| Distribution | `--publish` | Defaults to `-Os`, strips symbols and applies release driver and diagnostic policies |

Debug build:

```powershell
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan --auto-stdlib -g --strict-runtime -o .\build\hello-debug.exe
if ($LASTEXITCODE -eq 0) { & .\build\hello-debug.exe }
```

Release build:

```powershell
& "D:\Zan\toolchain\zanc.exe" .\src\main.zan --auto-stdlib --publish -o .\build\hello-release.exe
```

Avoid combining `-g` and `--publish`: debugging disables optimization while publishing still strips symbols. Quarantine retains freed blocks for diagnosis. GUI, database and browser apps may need matching native libraries. Keep the accompanying files and test on a target machine.

## 6. Choose a library

`using` neither downloads nor installs a package. For example, `HttpClient` comes from `Zan.Net` but is declared in `Zan.Net.Http.Client`. The GUI core is `Zan.Gui` and a common namespace is `Gui`. Check installation, namespace and signature independently. Start with [libraries](libraries.md) and the [package catalog](packages.md).

## 7. Troubleshoot one layer at a time

| Symptom | First check |
| --- | --- |
| Compiler missing | Path and complete SDK extraction |
| Project class missing | All necessary `.zan` inputs |
| Unknown namespace | Package discovery and actual declarations |
| Method or argument mismatch | Installed API index and source |
| Build succeeds but startup fails | Architecture, CPU, native dependencies and process output |
| Unexpected result | Executable timestamp, inputs and runtime diagnostics |

Look up a symbol offline without MCP:

```powershell
& "D:\Zan\toolchain\zanc.exe" --api WriteLine
```

An empty result can indicate a missing, stale or incomplete index. Some `Console`, string and `List<T>` operations are compiler builtins, so searching `stdlib/` alone is not conclusive.

## 8. Next steps

Read [syntax](language.md), [types](types.md), [resource ownership](memory.md), [concurrency](async.md) and [native interop](interop.md). To work with an assistant, see [AI development](ai.md) and the [agent guide](../agent-guide.md).

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `zan-site/agent-guide.md`, `zan-site/src/onboarding.js`
- `docs/ZANC_CLI.md`, `src/compiler/Driver/CompileOptions.zan`
- `templates/console/console/src/main.zan`, `src/compiler/Sema/TypeChecker.Builtins.zan`
- `docs/STDLIB.md`, `github:joyspinch/zan-net/src/Zan/Net/Http/Client/HttpClient.zan`
