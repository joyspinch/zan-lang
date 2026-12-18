# Standard library and application development

Reviewed **2026-12-09**. Package availability, maturity and native dependencies vary by release and target. Start with the [package catalog](packages.md) and verify the installed version.

## Three layers and exact namespace imports

1. **Compiler builtins.** Some operations on `string`, `Console`, `List<T>`, `Dictionary<K,V>`, `StringBuilder`, `Task` and `Span<T>` live in the compiler. A missing file in `stdlib/` does not mean a feature is absent.
2. **Core source library.** The SDK supplies `.zan` sources for I/O, threading, diagnostics, interop and Vector128/256 operations.
3. **Packages.** Install optional functionality separately. A `System.*` declaration can come from a package. `using X;` selects files declaring exactly `namespace X;`, not `X.Y`. The WeChat SDK uses this separation to isolate business domains.

## Package and namespace reference

| Package or source | Example namespaces | Use |
| --- | --- | --- |
| Standard library | `System.IO`, `System.Threading` | Files, channels and synchronization |
| `Zan.Gui`, `Zan.Gui.Markup` | `Gui`, `Gui.Widget`, `Gui.Markup` | Controls and declarative layouts |
| `Zan.Render3D`, `Zan.Gui.Cad` | `Render3D`, `Gui.Cad` | GPU rendering and CAD |
| `Zan.Xlsx`, `Zan.Docx`, `Zan.Pptx` | See [catalog](packages.md) | Documents and spreadsheets |
| `Zan.Net` | `Zan.Net.Http.Client`, `Zan.Net.Mqtt` | HTTP, TLS, WebSocket, MQTT and other protocols |
| `Zan.Web` | `System.Web` | Routing, controllers and profiling |
| `Zan.Data` | `Zan.Data.Search` | Databases, ORM, ZanDb and BM25 |
| `Zan.Json`, `Zan.Xml`, `Zan.Formats` | `Zan.Json`, `Zan.Xml`, `Zan.Formats.Csv` | Structured data |
| `Zan.Ai` | `Ai`, `Ai.Rag` | Model clients and retrieval |
| `Zan.Game` and add-ons | Individual namespaces under `Game` | Simulation and gameplay |

```zan-fragment
using System.IO;
using Zan.Net.Http.Client;
using Zan.Json;
using Gui;
using Gui.Widget;
```

## Native GUI, graphics and media

### 1. Desktop and cross-platform controls

`Zan.Gui` provides 138 retained controls. `Zan.Gui.Markup` maps a supported HTML/CSS subset directly to native controls, not to a general browser DOM. Load a layout through the markup API:

```zan-fragment
// Source: packages/Zan.Gui.Markup/src/Gui/Markup/Html/Html.zan
Control root = Html.Load(app, html, handlers, baseDir);
```

Look for `<include>`, `@layer`, `light-dark()`, `env()`, `Binding<T>`, `<template data-for>`, `data-if` and `Nav`. Use `GuiDevTools` for inspection and `Zan.Gui.Testing` with `UiDriver` for headless tests. Check the installed package set for charts, data tables, workspaces and workflow canvases. For full web content, select a system WebView, CEF or Firefox package and account for its native dependencies.

### 2. Rendering, CAD and media

`Zan.Render3D` targets D3D12, Vulkan and Metal 3. Check the device and driver before relying on hardware ray tracing. `Zan.Gui.Cad` adds 2D and 3D CAD. `Zan.Media` and `Zan.Gui.Media` use platform decoding without requiring FFmpeg. Validate codec support on the deployment target.

## Headless Office and real-time collaboration

`Zan.Office.Core` and `Zan.Office.Format` supply shared models and number formats. `Zan.Xlsx` reads and writes spreadsheets and evaluates formulas. `Zan.Docx` and `Zan.Pptx` cover word-processing files and slides. `Zan.Bitable.Core` handles multidimensional tables. For PDF output, check `Zan.Office.Pdf`, `Zan.TextLayout` and font availability.

Combine `Zan.Office.Collab` with `Zan.Office.Collab.Net` for real-time collaboration. Use `Zan.Workflow` and `Zan.Office.Workflow` for headless document workflows. Check actual files for round-trip fidelity.

## Networking, web services and workflows

`Zan.Net` includes HTTP/1.1, HTTP/2, TLS, WebSocket, SSE, MQTT, SIP, CoAP and Modbus. Separate packages support SSH, Kafka and RabbitMQ. `Zan.Web` provides `HttpContext`, routing and `RequestProfiler`. Add hosting, persistent jobs, caching, resilience, validation, mapping, messaging and MVC as needed.

## Databases, storage and formats

`Zan.Data` covers SQLite, MySQL, PostgreSQL, SQL Server, Redis, ORM and embedded ZanDb. Find BM25 in `Zan.Data.Search`. Use `Zan.Json` for schema, path and patch operations, `Zan.Xml` for tape-based parsing and `Zan.Formats` for CSV, YAML, TOML and binary formats. `Zan.DataFrame` and `Zan.Tensor` add columnar and numerical computation.

## AI, games and commercial SDKs

`Zan.Ai` supplies model clients, tools and retrieval. It is distinct from the [coding assistant workflow](ai.md). `Zan.Game` separates fixed-step simulation from rendering. Add the relevant gameplay module or `Zan.Resources` for asset bundles.

`Zan.Sdk.Core` supplies shared transport for integrations such as WeChat, Taobao, Ocean Engine, JD, Jushuitan, Hikvision and Steam. Other packages cover cryptography, object storage, Web3, updates and Lua scripting.

## How to select a package

1. Search `pkg_search(query)` and check what is installed.
2. Read `zan.pkg`, the README, license and native requirements. For example, `Zan.Commercial` is experimental and proprietary.
3. Check the actual `namespace` in `.zan` source and query signatures.
4. Compile a small complete program, then test the real application on its [target platform](platforms.md).

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `packages/*/zan.pkg`, `packages/*/README.md`
- `packages/Zan.Gui/README.md`, `packages/Zan.Gui.Markup/src/Gui/Markup/Html/Html.zan`
- `packages/Zan.Render3D/`, `packages/Zan.Xlsx/`, `packages/Zan.Office.Collab/`, `packages/Zan.Media/`, `packages/Zan.Workflow/`
- `packages/Zan.Web/README.md`, `packages/Zan.Mvc/README.md`, `packages/Zan.Data/README.md`, `packages/Zan.Ai/README.md`
- `AGENTS.md`
