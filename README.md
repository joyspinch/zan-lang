# Zan Programming Language

<p align="left">
  <b>English</b> | <a href="README.zh-CN.md">简体中文</a>
</p>

Modern systems programming language with **C# syntax**, **LLVM backend**, and **ARC memory management**.

## Features

- **Familiar syntax** — C#/Java style, no cryptic symbols or lifetime annotations
- **AOT compilation** — compiles directly to native machine code via LLVM
- **ARC memory** — automatic reference counting with deterministic destruction and no GC pauses
- **Value semantics & shared collections** — structs are stack-allocated and copied by value; classes and collections (`List<T>`, `Dictionary<K,V>`, arrays) are ARC-managed shared references (see [`docs/SPEC.md`](docs/SPEC.md))
- **Easy FFI** — direct `DllImport` for system APIs and native libraries
- **Unified CLI & tooling** — unified `zan` CLI (`build`/`run`/`test`/`bench`/`publish`/`pkg`/`check`/`fmt`/`doc`/`upgrade`), language server (`zan-lsp`), and debug adapter (`zan-dap`)
- **Source-based stdlib** — standard library distributed as `.zan` source files

## Quick Example

```csharp
using System;

namespace HelloWorld;

struct Point {
    public double X;
    public double Y;

    public double Length() => Math.Sqrt(X * X + Y * Y);
}

class Program {
    static void Main(string[] args) {
        var p = new Point { X = 3.0, Y = 4.0 };
        Console.WriteLine($"Point: ({p.X}, {p.Y}), Length: {p.Length()}");
    }
}
```

## Building

The compiler is self-hosted in pure Zan (the Stage0 C compiler is retired), so a first-time build requires an existing pure-Zan bootstrap seed (`-DZAN_BOOTSTRAP_SEED=<path>` or the `ZAN_BOOTSTRAP_SEED` environment variable). Subsequent builds in an existing `build/` directory reuse `build/zanc` automatically.

The default build and core tests require no SDK package downloads. Use
`pwsh -File scripts/build.ps1 -Sdk` on Windows or configure CMake with
`-DZAN_BUILD_SDK=ON` to restore the [SDK lockfile](tools/sdk_packages/zan.lock)
and build the SDK companion tools. Package tests run in their own repositories.
See [package migration](docs/PACKAGE_MIGRATION.md), [using GitHub packages](docs/PM_GITHUB.md), and [build toolchain guide](docs/BUILD_TOOLCHAIN.md).

```bash
# Download a per-platform bootstrap seed for a fresh checkout:
gh release download bootstrap-seed -p 'zanc-<os>-<arch>*'

cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DZAN_BOOTSTRAP_SEED=/path/to/zanc
cmake --build build
```

Requires LLVM 17+ with development libraries.

## Project Structure

```
src/
├── compiler/          # Self-hosted compiler front/back end (Zan: lexer, parser, sema, MIR, LLVM C-API)
├── runtime/           # Pure-Zan core micro-runtime (ARC, async reactor, scheduler, IO, sync)
├── drivers/           # Pure-Zan platform/media driver bridges (Audio, Image, Video)
├── cli/               # Unified CLI facade (zan)
├── lsp/               # Language server (zan-lsp)
├── dap/               # Debug adapter (zan-dap)
├── pm/                # Package manager (zan-pm)
└── fmt/ doc/ check/   # Formatter (zanfmt), doc generator (zandoc), unified checker (zan-check)
stdlib/                # Standard library (.zan source)
tools/sdk_packages/    # SDK package manifest and pinned commits
packages/              # Restored package sources, ignored by Git
templates/             # Project templates (console, gui, game, server, library)
examples/              # Curated, runnable example programs (each with its own README)
tests/                 # Comprehensive test suite (conformance, abi, runtime, gui, lsp, dap)
docs/                  # Language specifications, 1.0 compatibility contract & quickstart guides
```

## Documentation (1.0)

- [Language Specification (`docs/SPEC.md`)](docs/SPEC.md) · [CLI Reference (`docs/ZANC_CLI.md`)](docs/ZANC_CLI.md)
- [1.x Compatibility & ZCSL FAQ (`docs/COMPATIBILITY_1_0.md`)](docs/COMPATIBILITY_1_0.md) · [Platform Tiers & Core 20 Packages (`docs/TIER_AND_PACKAGES_1_0.md`)](docs/TIER_AND_PACKAGES_1_0.md)
- [1.0 Benchmarks (`docs/BENCHMARKS_1_0_MACOS_ARM64.md`)](docs/BENCHMARKS_1_0_MACOS_ARM64.md)
- Quickstarts: [5-Min GUI](docs/guides/QUICKSTART_GUI_5MIN.md) · [5-Min HTTP](docs/guides/QUICKSTART_HTTP_5MIN.md) · [Migrating from C#](docs/guides/MIGRATING_FROM_CSHARP.md)

## License

Zan Programming Language is distributed under the [Zan Community Source License (ZCSL)](./LICENSE):

- ✅ **免费商用 (Free for Commercial Use)**：允许个人及企业免费用于商业开发与生产部署。
- ✅ **产物自由 (Output Exception)**：用 Zan 编译出来的任何程序（可执行文件/库）完全归开发者所有，分发与售卖不受任何限制。
- ❌ **禁止二开分发 (No Derivative Redistribution)**：禁止修改 Zan 编译器/运行时/工具链后对外二次打包分发、换皮发布或转售。
- ❌ **严禁 Anthropic / Claude 访问与训练 (Strict Anthropic & Claude Prohibition)**：明确禁止 Anthropic 及其所有关联公司与全部关联模型（含 Claude）访问、抓取或将 Zan 本体及任何使用 Zan 开发的代码用于任何形式的模型训练或评测。
