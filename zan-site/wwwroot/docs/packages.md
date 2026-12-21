# Package catalog

This catalog covers 103 manifests reviewed on 2026-12-09. A listing, version or source release does not imply inclusion in your SDK or validation on every target.

Install by package name, but use the declared namespace in `using`. Check `pkg_search` and `pkg_info` for versions, dependencies and platforms. See [Libraries and applications](libraries.md).

Only explicit manifest markers set maturity. Unmarked packages are listed as source available.

Descriptions preserve the original manifest and can mention old names. For example, Zan.Csv in the Zan.DataFrame description is now part of Zan.Formats. Use the heading for installation and verify the namespace and API in the SDK.

## Zan.Ai

**LLM clients, RAG and agents**

Guide: Connect to language models, stream tool calls and build retrieval pipelines with vector search and MCP.

Manifest: Official full-stack AI runtime, LLM clients, RAG vector pipelines, MCP protocol client, and knowledge indexing for Zan

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Ai`, `Zan.Ai.Mcp`, `Zan.Ai.Rag`
- License: MIT
- Source: `github:joyspinch/zan-ai/zan.pkg`

## Zan.AppUpdate

**Updates and packaging**

Guide: Package releases and apply incremental updates with integrity checks and resumable downloads.

Manifest: Universal application updater, release packager, zip compression, progress tracking and MD5 tamper-detection self-healing for Zan

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.AppUpdate`
- License: MIT
- Source: `github:joyspinch/zan-appupdate/zan.pkg`

## Zan.Barcode

**QR and barcode recognition**

Guide: Generate and recognize QR codes and barcodes for documents, products and native apps.

Manifest: Barcode and QR for Zan: the full QR Code model 1-40 codec (ISO/IEC 18004 - numeric/alphanumeric/byte segments, automatic version selection, Reed-Solomon over GF(256), mask penalty scoring) plus a scanner that reads QR codes back out of images (finder and alignment pattern detection, rotation and perspective correction, format-info BCH recovery, block de-interleaving and error correction) - pure Zan, no reflection, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Barcode`
- License: MIT
- Source: `github:joyspinch/zan-barcode/zan.pkg`

## Zan.Bench

**Microbenchmarks**

Guide: Warm up and measure small operations repeatedly, then compare the timing statistics.

Manifest: Micro-benchmarking for Zan: warmup plus repeated measurement on a monotonic clock, median-led statistics (median/mean/min/max/stddev/ops-per-second), parameterized cases with type-preserving generics, text and JSON reports, and baseline comparison with a noise threshold - pure Zan, no reflection, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Bench`
- License: MIT
- Source: `github:joyspinch/zan-bench/zan.pkg`

## Zan.Bitable.Core

**Multidimensional tables**

Guide: Build multidimensional tables with typed fields, records and views without a graphical environment.

Manifest: Headless multidimensional table (Bitable) engine for Zan: typed schema fields, relations/lookup/rollup, cross-field formulas, query/filter/sort/group, automation rules, .zbit JSON codec, and .xlsx bridge — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Bitable.Core`
- License: MIT
- Source: `github:joyspinch/zan-bitable-core/zan.pkg`

## Zan.Bluetooth

**Bluetooth and BLE**

Guide: Connect to Bluetooth and Bluetooth Low Energy devices.

Manifest: Cross-platform Bluetooth Low Energy (BLE) and Bluetooth core library for Zan across macOS, iOS, Windows, Linux, and Android

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Bluetooth`, `Zan.Bluetooth.Ble`, `Zan.Bluetooth.Ble.Peripheral`, `Zan.Bluetooth.Classic`, `Zan.Bluetooth.Native`, `Zan.Bluetooth.Testing`
- License: MIT
- Source: `github:joyspinch/zan-bluetooth/zan.pkg`

## Zan.Caching

**Multi-level LRU and TTL caching**

Guide: Cache values in memory with LRU eviction and expiration, or combine multiple cache levels.

Manifest: Caching for Zan: in-process LRU + TTL MemoryCache<T> (O(1) fixed-TTL hits, indexed expiration, slot reuse, optional sliding expiration, opt-in locking), a minimal IStringCache backend contract, and a two-layer read-through/write-through LayeredCache over it - pure Zan, monotonic-clock TTL, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Caching`
- License: MIT
- Source: `github:joyspinch/zan-caching/zan.pkg`

## Zan.Can

**CAN bus and diagnostics**

Guide: Process CAN and CAN FD frames, decode DBC signals and work with SLCAN and OBD-II.

Manifest: Cross-platform CAN / CAN-FD bus protocol, DBC signal bit-field codec, SLCAN, and OBD-II helpers for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Can`, `Zan.Can.Testing`
- License: MIT
- Source: `github:joyspinch/zan-can/zan.pkg`

## Zan.Capture

**Media and screen capture**

Guide: Capture video frames and PCM audio from cameras, microphones and screens.

Manifest: Cross-platform camera, microphone, and screen capture with video frame and PCM audio buffers for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Capture`, `Zan.Capture.Testing`
- License: MIT
- Source: `github:joyspinch/zan-capture/zan.pkg`

## Zan.Cli

**Terminal tables, progress and input**

Guide: Format terminal tables, progress indicators, colors and interactive prompts.

Manifest: Terminal output toolkit for Zan: ANSI styling (16/256/truecolor), width-aware tables, progress bars and interactive prompts — pure Zan, rendering is pure functions

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Cli`
- License: MIT
- Source: `github:joyspinch/zan-cli/zan.pkg`

## Zan.Com

**Windows COM automation**

Guide: Call COM methods, read and write properties, subscribe to events and inspect type libraries on 64-bit Windows without a GUI.

Manifest: Windows COM Automation and ActiveX integration for Zan

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Com`, `Zan.Com.Events`, `Zan.Com.Events.Named`, `Zan.Com.TypeLib`
- License: MIT
- Source: `github:joyspinch/zan-com/zan.pkg`

## Zan.Commercial

**Software licensing client**

Guide: Experimental client for commercial software licensing. Available under the MIT license.

Manifest: [experimental] Commercial licensing client module for Zan

- Status: Experimental
- Version: 1.0.0
- Namespaces: `Zan.Commercial`
- License: MIT
- Source: `github:joyspinch/zan-commercial/zan.pkg`

## Zan.Companion

**Desktop companion and reminders**

Guide: Build desktop companions with focus timers, habit reminders and wellness features.

Manifest: Desktop companion domain modules (pomodoro, wellness, habits, pet state, dialogue, wardrobe) — separated from System.Windows OS primitives per Rule 18

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Companion`, `Zan.Companion.Appearance`, `Zan.Companion.Gameplay`, `Zan.Companion.Platform`, `Zan.Companion.Storage`, `Zan.Companion.Wellness`
- License: MIT
- Source: `github:joyspinch/zan-companion/zan.pkg`

## Zan.Configuration

**Configuration providers**

Guide: Combine configuration from memory, files and environment variables through a provider chain.

Manifest: Configuration provider chain for Zan: memory, environment-variable, dotenv and JSON-file sources over one canonical key space (':' and '__' as equivalent separators, PascalCase segments), with typed reads and reload callbacks

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Configuration`
- License: MIT
- Source: `github:joyspinch/zan-configuration/zan.pkg`

## Zan.Data

**Databases, ORM and ZanDb**

Guide: Connect to SQL databases and Redis, use connection pools and ORM mapping, or embed ZanDb. Includes BM25 text search.

Manifest: Data access for Zan: the Zan.Data connection/pool core, the Zan.Data.ORM (ZanSql codegen ORM with bidirectional navigation — Include for parent joins, Children/ChildrenOf for the derived reverse relation — and transaction savepoints), native-wire drivers for MySql/Postgres/SqlServer/Sqlite/Firebird/TDengine/ODBC, Redis client, BM25 full-text search and tokenizer (Zan.Data.Search), the embedded ZanDb document store, and Xlsx reading

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Data`, `Zan.Data.Excel`, `Zan.Data.Firebird`, `Zan.Data.MySql`, `Zan.Data.Odbc`, `Zan.Data.Orm`, `Zan.Data.Postgres`, `Zan.Data.Redis`, `Zan.Data.Search`, `Zan.Data.SqlServer`, `Zan.Data.Sqlite`, `Zan.Data.TDengine`, `Zan.Data.ZanDb`, `Zan.Data.ZanDb.Server`
- License: MIT
- Source: `github:joyspinch/zan-data/zan.pkg`

## Zan.DataFrame

**Columnar data frames**

Guide: Analyze typed columns with data frames. Use Zan.Formats for CSV files.

Manifest: Pure-Zan tabular data core: columnar DataFrame with type inference, filter/sort/groupby-agg/hash-join; CSV IO via Zan.Csv

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.DataFrame`
- License: MIT
- Source: `github:joyspinch/zan-dataframe/zan.pkg`

## Zan.Desktop

**Clipboard, tray and desktop integration**

Guide: Integrate clipboard operations, tray icons and other operating system features.

Manifest: OS desktop and system integration for Zan: clipboard/tray icon/screen/message box (Zan.Desktop.Windows), input hooks/hotkeys/mouse/keyboard (Zan.Desktop.Input), audio playback (Zan.Desktop.Media + the System.Audio compat entry), UI automation (Zan.Desktop.Automation), and system information/registry/scheduler (Zan.Desktop.Management)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Desktop.Automation`, `Zan.Desktop.Input`, `Zan.Desktop.Management`, `Zan.Desktop.Media`, `Zan.Desktop.Media.AudioEngine`, `Zan.Desktop.Windows`, `Zan.Desktop.Windows.Clipboard`, `Zan.Desktop.Windows.Clipboard.Native`
- License: MIT
- Source: `github:joyspinch/zan-desktop/zan.pkg`

## Zan.Diagnostics

**Logging, processes and metrics**

Guide: Collect structured logs and metrics, manage processes and integrate Windows services.

Manifest: Process control, Windows service integration and server observability for Zan: spawn/control/list child processes, SCM service snapshots, privilege checks, structured logging, and request/SQL/slow-path metrics — no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Diagnostics`, `Zan.Diagnostics.ServiceProcess`
- License: MIT
- Source: `github:joyspinch/zan-diagnostics/zan.pkg`

## Zan.Discovery

**Local service discovery**

Guide: Find services on a local network using mDNS, DNS-SD and SSDP.

Manifest: Cross-platform LAN service discovery (mDNS/DNS-SD RFC 6762/6763 and SSDP/UPnP) for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Discovery`, `Zan.Discovery.Mdns`, `Zan.Discovery.Ssdp`, `Zan.Discovery.Testing`
- License: MIT
- Source: `github:joyspinch/zan-discovery/zan.pkg`

## Zan.Dmx

**Stage lighting**

Guide: Encode and decode Art-Net 4 packets and control DMX512 lighting and scene fades.

Manifest: Cross-platform DMX512 lighting control and Art-Net 4 UDP protocol (ArtDmx/ArtPoll codec, scene fade, mock transport) for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Dmx`, `Zan.Dmx.Testing`
- License: MIT
- Source: `github:joyspinch/zan-dmx/zan.pkg`

## Zan.Docx

**Word files and rich text**

Guide: Read and write Word documents and work with Markdown, RTF and rich text without a GUI.

Manifest: Headless OOXML WordprocessingML (.docx) + Markdown/RTF reader/writer (body blocks, runs, tables, three-level styles, headers/footers, footnotes, comments, OMML) — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Docx`
- License: MIT
- Source: `github:joyspinch/zan-docx/zan.pkg`

## Zan.Drawing

**2D drawing and image decoding**

Guide: Draw shapes, manipulate pixel buffers and decode images.

Manifest: 2D drawing primitives, image buffer, pixel operations, raw document printing (Zan.Drawing), and image decoding/caching (Zan.Drawing.Imaging.ImageCodec)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Drawing`, `Zan.Drawing.Imaging`, `Zan.Drawing.Imaging.Codecs`, `Zan.Drawing.Printing`, `Zan.Drawing.Printing.EscPos`, `Zan.Drawing.Printing.Label`
- License: MIT
- Source: `github:joyspinch/zan-drawing/zan.pkg`

## Zan.Formats

**CSV, YAML, TOML and binary formats**

Guide: Read and write CSV, YAML, TOML and binary formats through one serialization toolkit.

Manifest: Unified multi-format serialization suite for Zan: BSON, CBOR, MessagePack, Protobuf wire, TOML, YAML, and RFC 4180 CSV

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Formats.Bson`, `Zan.Formats.Cbor`, `Zan.Formats.Csv`, `Zan.Formats.MsgPack`, `Zan.Formats.Protobuf`, `Zan.Formats.Toml`, `Zan.Formats.Yaml`
- License: MIT
- Source: `github:joyspinch/zan-formats/zan.pkg`

## Zan.Game

**Game loop and scenes**

Guide: Run a fixed-step game loop with reusable scenes and separate simulation from rendering.

Manifest: Comprehensive 2D/3D real-time game engine, physics, audio, ECS, scene graph, server, and gameplay kits for Zan

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Animation`, `Zan.Game.Animation.Rigging`, `Zan.Game.Animation.Rigging.Humanoid`, `Zan.Game.Animation.Rigging.Humanoid.Seating`, `Zan.Game.Arcade2D`, `Zan.Game.Assets`, `Zan.Game.Audio`, `Zan.Game.Audio.Spatial`, `Zan.Game.AutoChess`, `Zan.Game.Combat3D`, `Zan.Game.Common`, `Zan.Game.Core`, `Zan.Game.Data`, `Zan.Game.Debug`, `Zan.Game.Ecs`, `Zan.Game.Foundation`, `Zan.Game.Graphics`, `Zan.Game.Graphics.Gpu`, `Zan.Game.HardcoreCombat`, `Zan.Game.Input`, `Zan.Game.Kit`, `Zan.Game.Lighting2D`, `Zan.Game.Match3`, `Zan.Game.Mobile`, `Zan.Game.Net`, `Zan.Game.Netcode`, `Zan.Game.Particles`, `Zan.Game.Pathfinding`, `Zan.Game.Physics2D`, `Zan.Game.Physics2D.Constraints`, `Zan.Game.Physics3D`, `Zan.Game.Procgen`, `Zan.Game.Profiler`, `Zan.Game.Render3D`, `Zan.Game.Render3D.Characters`, `Zan.Game.Render3D.Characters.Reference`, `Zan.Game.Render3D.Characters.Universal`, `Zan.Game.Render3D.Characters.Wardrobe`, `Zan.Game.Render3D.Modeling`, `Zan.Game.Render3D.Modeling.Strands`, `Zan.Game.Render3D.Software`, `Zan.Game.Render3D.Streaming`, `Zan.Game.Server.Aoi`, `Zan.Game.Server.Cluster`, `Zan.Game.Server.Core`, `Zan.Game.Server.Network`, `Zan.Game.Server.Room`, `Zan.Game.Server.Storage`, `Zan.Game.Tilemap`, `Zan.Game.Tools`, `Zan.Game.Tycoon`
- License: MIT
- Source: `github:joyspinch/zan-game/zan.pkg`

## Zan.Game.Arpg

**Action RPG components**

Guide: Model action RPG characters, inventory and equipment.

Manifest: ARPG gameplay, Diablo/Legend-style combat, equipment affixes, inventory, and skills

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Arpg`, `Zan.Game.Arpg.Data`
- License: MIT
- Source: `github:joyspinch/zan-game-arpg/zan.pkg`

## Zan.Game.Board

**Board games**

Guide: Manage grid tiles, board geometry and turn progression.

Manifest: Grid board games, tile states, turn steps, and board game mechanics

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Board`
- License: MIT
- Source: `github:joyspinch/zan-game-board/zan.pkg`

## Zan.Game.Cards

**Turn-based card games**

Guide: Model decks, discard piles and turn-based card play.

Manifest: Turn-based card battles, deck management, discard piles, and card effects

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Cards`
- License: MIT
- Source: `github:joyspinch/zan-game-cards/zan.pkg`

## Zan.Game.Extraction

**Extraction game mechanics**

Guide: Organize item catalogs, inventory and extraction rules for game simulations.

Manifest: Extraction-shooter gameplay: data-driven item catalog, grid inventory and loadout, loot tables, armor penetration, extract points, ballistics

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Extraction`
- License: MIT
- Source: `github:joyspinch/zan-game-extraction/zan.pkg`

## Zan.Game.Factory

**Factory automation**

Guide: Simulate production lines, conveyor belts and automated factories.

Manifest: Automation and simulation systems including conveyor belts, recipes, and logistics networks

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Factory`
- License: MIT
- Source: `github:joyspinch/zan-game-factory/zan.pkg`

## Zan.Game.Gui

**Game windows and 3D rendering**

Guide: Host Zan.Game scenes in a native window, render 3D views and overlay a heads-up display.

Manifest: GUI, RHI/GPU 3D renderer, Canvas HUD, Kit drawing, and Markup host bindings for Zan.Game (decoupled from deterministic Zan.Game core for S25 isolation)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Assets`, `Zan.Game.Core`, `Zan.Game.Debug`, `Zan.Game.Foundation.Gui`, `Zan.Game.Graphics`, `Zan.Game.Graphics.Gpu`, `Zan.Game.Gui.Graphics.Streaming`, `Zan.Game.Kit`, `Zan.Game.Mobile.Gui`, `Zan.Game.Render3D`, `Zan.Game.Render3D.Software`
- License: MIT
- Source: `github:joyspinch/zan-game-gui/zan.pkg`

## Zan.Game.Idle

**Idle game components**

Guide: Implement incremental progression and offline rewards.

Manifest: Idle and incremental game systems, offline progression, and production multipliers

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Idle`
- License: MIT
- Source: `github:joyspinch/zan-game-idle/zan.pkg`

## Zan.Game.Net

**Game networking and synchronization**

Guide: Connect Zan.Game simulations using UDP lockstep and rollback, framed TCP messages or authoritative server and client adapters.

Manifest: UDP/TCP socket transport bridges and authoritative network host/client adapters for Zan.Game (decoupled from deterministic Zan.Game core for S25 isolation)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Net`
- License: MIT
- Source: `github:joyspinch/zan-game-net/zan.pkg`

## Zan.Game.Tactics

**Real-time tactics and tower defense**

Guide: Build real-time strategy simulations with pathfinding and tower-defense mechanics.

Manifest: Real-time tactics and tower-defense systems: flow-field pathfinding, RVO/ORCA crowd avoidance, tower targeting, wave spawning, and bullet pooling

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Game.Tactics`
- License: MIT
- Source: `github:joyspinch/zan-game-tactics/zan.pkg`

## Zan.Gamepad

**Game controllers**

Guide: Read gamepad and joystick input, normalize dead zones and control rumble.

Manifest: Cross-platform game controller and joystick input, deadzone normalization, and rumble haptics for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Gamepad`, `Zan.Gamepad.Testing`
- License: MIT
- Source: `github:joyspinch/zan-gamepad/zan.pkg`

## Zan.Globalization

**Localization and lunar calendars**

Guide: Load localized strings by key and work with calendars and language resources.

Manifest: Key-based localization (Lang, Apple .strings-style), Lunar calendar with ganzhi/zodiac, and lenient date parsing with pattern formatting for Zan — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Globalization`
- License: MIT
- Source: `github:joyspinch/zan-globalization/zan.pkg`

## Zan.Gpio

**Embedded device I/O**

Guide: Control GPIO pins and interact with peripherals using I2C, SPI and PWM.

Manifest: Cross-platform embedded GPIO, I2C, SPI, and PWM hardware control for Zan (Linux sysfs/devfs + mock testing)

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Gpio`, `Zan.Gpio.Testing`
- License: MIT
- Source: `github:joyspinch/zan-gpio/zan.pkg`

## Zan.Gui

**Native windows and controls**

Guide: Build retained native interfaces with 138 controls, GPU rendering and platform input. Add Zan.Gui.Markup for HTML and CSS.

Manifest: The Zan GUI toolkit: HTML+CSS markup grown into a retained control tree, CSS styling/skins, two-way data binding, App/window shell, control library (inputs, tabs, menus, ...), text shaping, and platform backend shells, with skins/icons/native driver bundles riding in src/Zan/Gui. Charts, DataTable, CodeEditor, Browser/WebView/Cef/Firefox, Testing, Media, and Workplace are sibling Zan.Gui.* packages

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui`, `Zan.Gui.Accessibility`, `Zan.Gui.Animation`, `Zan.Gui.Backend`, `Zan.Gui.Backend.Platform.Abstractions`, `Zan.Gui.Backend.Platform.Desktop`, `Zan.Gui.Backend.Platform.Mobile`, `Zan.Gui.Core`, `Zan.Gui.Core.App`, `Zan.Gui.Core.Binding`, `Zan.Gui.Core.Control`, `Zan.Gui.Core.Input`, `Zan.Gui.Core.Styling`, `Zan.Gui.Core.Styling.Models`, `Zan.Gui.Core.Styling.StyleSheet`, `Zan.Gui.Diagnostics`, `Zan.Gui.Dialogs`, `Zan.Gui.Engine`, `Zan.Gui.Engine.Core`, `Zan.Gui.Engine.Font`, `Zan.Gui.Frames`, `Zan.Gui.Graphics`, `Zan.Gui.Graphics.Cpu`, `Zan.Gui.Graphics.D3D12`, `Zan.Gui.Graphics.Font`, `Zan.Gui.Graphics.Gl`, `Zan.Gui.Graphics.Gpu`, `Zan.Gui.Graphics.Icons`, `Zan.Gui.Graphics.Metal`, `Zan.Gui.Graphics.Vector`, `Zan.Gui.Keymap`, `Zan.Gui.Math`, `Zan.Gui.Platform.Abstractions`, `Zan.Gui.Platform.Android`, `Zan.Gui.Platform.Common`, `Zan.Gui.Platform.Gles`, `Zan.Gui.Platform.Headless`, `Zan.Gui.Platform.Ios`, `Zan.Gui.Platform.Linux`, `Zan.Gui.Platform.MacOS`, `Zan.Gui.Platform.Ohos`, `Zan.Gui.Platform.Wasm`, `Zan.Gui.Platform.Wayland`, `Zan.Gui.Platform.Windows`, `Zan.Gui.Platform.Windows.Uia`, `Zan.Gui.Platform.X11`, `Zan.Gui.Tasks`, `Zan.Gui.Theme`, `Zan.Gui.Widget`, `Zan.Gui.Widget.Layer`
- License: MIT
- Source: `github:joyspinch/zan-gui/zan.pkg`

## Zan.Gui.ActiveX

**Windows ActiveX control host**

Guide: Embed registered Windows ActiveX or OCX controls that match the application architecture in a Zan.Gui window.

Manifest: Windows ActiveX and OCX controls hosted by Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.ActiveX`
- License: MIT
- Source: `github:joyspinch/zan-gui-activex/zan.pkg`

## Zan.Gui.Barcode

**QR and barcode controls**

Guide: Display QR codes and barcodes in native Zan windows.

Manifest: QR/Barcode UI widgets for Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Barcode`
- License: MIT
- Source: `github:joyspinch/zan-gui-barcode/zan.pkg`

## Zan.Gui.Browser

**Browser embedding interface**

Guide: Use a shared interface to host different embedded browser engines.

Manifest: Shared browser view contract and host base (IBrowserView, BrowserBoxBase) for Zan.Gui browser engine packages

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Browser`
- License: MIT
- Source: `github:joyspinch/zan-gui-browser/zan.pkg`

## Zan.Gui.Cad

**GPU 2D and 3D CAD**

Guide: Create hardware-accelerated 2D drawings and 3D engineering views.

Manifest: Cross-platform GPU-accelerated 2D engineering drafting & 3D B-Rep solid/assembly CAD engine for Zan GUI (OpenGL 3.3 / GLES 3.0 / WebGL 2.0 + CPU fallback)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Cad`, `Zan.Gui.Cad.CanvasBridge`, `Zan.Gui.Cad.Gpu`
- License: MIT
- Source: `github:joyspinch/zan-gui-cad/zan.pkg`

## Zan.Gui.Cef

**CEF controls**

Guide: Embed a Chromium browser using the Chromium Embedded Framework.

Manifest: Chromium Embedded Framework (CEF) browser component for Zan.Gui with cookie, automation, and fingerprinting support

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Cef`
- License: MIT
- Source: `github:joyspinch/zan-gui-cef/zan.pkg`

## Zan.Gui.Charts

**Business charts**

Guide: Visualize business data with interactive 2D and 3D charts.

Manifest: Rich 2D/3D business charts & data visualization suite for Zan GUI (Line, Bar, Pie, Scatter, Heatmap, Radar, Polar)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Charts`
- License: MIT
- Source: `github:joyspinch/zan-gui-charts/zan.pkg`

## Zan.Gui.DataTable

**High-performance data grids**

Guide: Display and edit large datasets with native grid and table controls.

Manifest: Enterprise data grid for Zan Gui: DataGrid/DataTable with column model, sorting/filtering (incl. filter builder and filter tree), computed cells, pivot/transpose, master-detail, transactions, HTTP/local data sources, xlsx export and multi-language UI

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.DataTable`
- License: MIT
- Source: `github:joyspinch/zan-gui-datatable/zan.pkg`

## Zan.Gui.DataTable.Office

**Workbook integration and reports**

Guide: Bind Zan.Gui.DataTable to workbooks, edit sheets collaboratively, export XLSX reports and print to PDF.

Manifest: DataTable adapters for Office workbooks, collaborative editing, XLSX reports and PDF printing

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.DataTable.Office`, `Zan.Gui.DataTable.Office.Collab`, `Zan.Gui.DataTable.Office.Paging`, `Zan.Gui.DataTable.Office.Pivot`, `Zan.Gui.DataTable.Office.Pivot.Drill`, `Zan.Gui.DataTable.Office.Pivot.Fields`, `Zan.Gui.DataTable.Office.Pivot.Slicers`, `Zan.Gui.DataTable.Office.Printing`, `Zan.Gui.DataTable.Office.Sources`
- License: MIT
- Source: `github:joyspinch/zan-gui-datatable-office/zan.pkg`

## Zan.Gui.Firefox

**Firefox controls**

Guide: Embed a Firefox view backed by Gecko.

Manifest: Embedded Firefox (Gecko) browser component for Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Firefox`
- License: MIT
- Source: `github:joyspinch/zan-gui-firefox/zan.pkg`

## Zan.Gui.Markup

**Declarative HTML/CSS and navigation**

Guide: Map declarative HTML and CSS to native controls, forms and navigation.

Manifest: Declarative HTML/CSS document parser, Form shell, and Navigation router for Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Markup`, `Zan.Gui.Markup.Forms`, `Zan.Gui.Markup.Navigation`
- License: MIT
- Source: `github:joyspinch/zan-gui-markup/zan.pkg`

## Zan.Gui.Media

**Video and animated images**

Guide: Add video and animated image controls to a Zan GUI.

Manifest: GUI media playback controls for Zan (VideoPlayer and AnimatedImageBox) backed by Zan.Media and Zan.Drawing

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Media`
- License: MIT
- Source: `github:joyspinch/zan-gui-media/zan.pkg`

## Zan.Gui.Testing

**Headless GUI testing**

Guide: Run headless UI tests and verify interactions with UiDriver and assertions.

Manifest: Headless UI testing, assertion, and UiDriver automation harness for Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Testing`
- License: MIT
- Source: `github:joyspinch/zan-gui-testing/zan.pkg`

## Zan.Gui.WebView

**System WebView**

Guide: Embed the system web engine, such as WebView2 or WKWebView.

Manifest: System WebView browser component (Windows WebView2, macOS WKWebView, Linux WebKitGTK, Android WebView) for Zan.Gui

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.WebView`
- License: MIT
- Source: `github:joyspinch/zan-gui-webview/zan.pkg`

## Zan.Gui.Workflow

**Workflow canvas editor**

Guide: Design node graphs on a zoomable canvas and edit workflow connections.

Manifest: Zero-dependency infinite workflow canvas, WorkflowStudio shell, and ZanWorkflowGraph v1 IR engine for Zan GUI (AI pipelines, video editing, agent orchestration, approval/ETL/IoT flows)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Workflow`
- License: MIT
- Source: `github:joyspinch/zan-gui-workflow/zan.pkg`

## Zan.Gui.Workplace

**IDE and multi-panel workspace**

Guide: Build multi-panel workspaces with selection tools and an AI chat view.

Manifest: Workplace UI components including AI chat view and selectable log view

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Gui.Workplace`
- License: MIT
- Source: `github:joyspinch/zan-gui-workplace/zan.pkg`

## Zan.Hardware

**Sensors, notifications and power**

Guide: Read sensors and access system notifications and power information.

Manifest: Hardware sensors and system perception services for Zan: Gyroscope, Accelerometer, Compass (Zan.Hardware), system notification services (Notification), and power management

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Hardware`
- License: MIT
- Source: `github:joyspinch/zan-hardware/zan.pkg`

## Zan.Hosting

**Application and service hosting**

Guide: Manage application startup, service registration and background service lifetimes.

Manifest: Application hosting for Zan: IHostedService lifecycle contract, BackgroundService periodic-loop base class (exception-tolerant loop, per-tick timing, cancellation on stop, bounded join), and AppHost ordered start / reverse-order stop with per-service stop timeout, failure accounting and a typed status snapshot - no reflection, no codegen, pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Hosting`
- License: MIT
- Source: `github:joyspinch/zan-hosting/zan.pkg`

## Zan.Industrial

**Industrial HMI and SCADA**

Guide: Experimental industrial dashboard controls for gauges, trends and alarms.

Manifest: [experimental] Industrial HMI & SCADA components for Zan GUI (Gauges, Trends, Alarms, Equipment Panels)

- Status: Experimental
- Version: 1.0.0
- Namespaces: `Zan.Industrial`, `Zan.Industrial.Hmi`
- License: MIT
- Source: `github:joyspinch/zan-industrial/zan.pkg`

## Zan.IO

**File watching, mapping and compression**

Guide: Watch directories, map files into memory, compress archives and work with streams.

Manifest: Extended I/O for Zan: Path helpers, text streams, memory/mapped streams, INI, known folders, shortcuts, directory trees, file watching, and the compression family (Zip/GZip/Deflate/BZip2/Tar/Crc32) — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.IO`, `Zan.IO.Compression`, `Zan.IO.Compression.BZip2`, `Zan.IO.Compression.Lz4`, `Zan.IO.Compression.Zstd`, `Zan.IO.Watch`
- License: MIT
- Source: `github:joyspinch/zan-io/zan.pkg`

## Zan.Jobs

**Persistent job queues**

Guide: Queue durable background jobs, manage retries and track execution state.

Manifest: Background job queue for Zan: durable task store with an append-only event log and restart replay, explicit handler registration (no reflection), retry with exponential backoff and jitter, delayed and recurring schedules, dead-letter handling, and observable job state - pure Zan, single-process writer, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Jobs`
- License: MIT
- Source: `github:joyspinch/zan-jobs/zan.pkg`

## Zan.Json

**JSON contracts, schema and queries**

Guide: Validate JSON schemas, apply patches and query structured documents.

Manifest: JSON contract layer for Zan: JSON Schema validation (draft 2020-12 subset), JSONPath queries and RFC 6902 JSON Patch application over Zan.Json.JsonValue - pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Json`, `Zan.Json.Patch`, `Zan.Json.Path`, `Zan.Json.Schema`
- License: MIT
- Source: `github:joyspinch/zan-json/zan.pkg`

## Zan.Kafka

**Async Kafka client**

Guide: Send and receive Kafka messages with a native asynchronous protocol client.

Manifest: Pure Zan asynchronous Apache Kafka wire protocol client — zero external dependencies, high-performance binary framing, CRC32C hardware-accelerated integrity, topic metadata resolution, multiplexed connection pooling, RecordBatch v2 streaming producer and consumer

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Kafka`
- License: MIT
- Source: `github:joyspinch/zan-kafka/zan.pkg`

## Zan.Keychain

**Credential storage**

Guide: Store application credentials in macOS Keychain, Windows Credential Manager or Linux Secret Service.

Manifest: Cross-platform OS credential and secret storage (macOS Keychain, Windows Credential Manager, Linux Secret Service) for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Keychain`, `Zan.Keychain.Testing`
- License: MIT
- Source: `github:joyspinch/zan-keychain/zan.pkg`

## Zan.Linq

**LINQ-style queries**

Guide: Filter, project, order and aggregate sequences with LINQ-style operators.

Manifest: LINQ-style sequence operators for Zan: Enumerable query extensions, expression trees (Expr/ExprNode), grouping and stream pipelines — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Linq`
- License: MIT
- Source: `github:joyspinch/zan-linq/zan.pkg`

## Zan.Mapping

**Object mapping**

Guide: Define typed conversion profiles and map objects explicitly or at compile time.

Manifest: Explicit object mapping for Zan: typed mapping profiles with named member rules and per-member error attribution, reusable value converters, and a code generator that turns compile-time entity metadata into plain mapping functions - pure Zan, no reflection, no boxing

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Mapping`
- License: MIT
- Source: `github:joyspinch/zan-mapping/zan.pkg`

## Zan.Media

**Hardware media decoding**

Guide: Decode audio and video with native platform APIs and hardware acceleration without FFmpeg.

Manifest: Cross-platform zero-FFmpeg native OS hardware video/audio decoding (Windows Media Foundation, Apple AVFoundation/VideoToolbox, Android MediaCodec, Linux GStreamer), pure-Zan RTSP H.264 & Y4M decoding, optional FFmpeg fallback, and A/V-synced playback engine

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Media`, `Zan.Media.Engine`
- License: MIT
- Source: `github:joyspinch/zan-media/zan.pkg`

## Zan.Messaging

**Typed in-process messaging**

Guide: Publish and subscribe to typed messages within one process.

Manifest: In-process messaging for Zan: typed channels with publish/subscribe and command semantics, request-response endpoints that keep the result type intact, and a middleware pipeline with explicit error routing - pure Zan, no reflection, no runtime type names required

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Messaging`
- License: MIT
- Source: `github:joyspinch/zan-messaging/zan.pkg`

## Zan.Midi

**MIDI devices and files**

Guide: Read and write MIDI 1.0 device messages and Standard MIDI Files.

Manifest: Cross-platform MIDI 1.0 device I/O and Standard MIDI File (SMF) codec for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Midi`, `Zan.Midi.File`, `Zan.Midi.Testing`
- License: MIT
- Source: `github:joyspinch/zan-midi/zan.pkg`

## Zan.Modeling

**Procedural 3D modeling and previews**

Guide: Generate Mesh3D shapes in code, inspect their meshes and render model previews offline.

Manifest: Procedural Mesh3D shapes, mesh inspection and offline model previews

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Modeling`, `Zan.Modeling.Industrial`, `Zan.Modeling.Inspection`, `Zan.Modeling.Preview`
- License: MIT
- Source: `github:joyspinch/zan-modeling/zan.pkg`

## Zan.Mvc

**MVC and administration**

Guide: MVC and admin tools for enterprise web applications. Migration is in progress.

Manifest: [migration-in-progress] Enterprise Web MVC framework and admin console for Zan: controllers, ORM + cache, RBAC auth, job host, metrics, in-memory views

- Status: Migration in progress
- Version: 1.1.0
- Namespaces: `Zan.Mvc`, `Zan.Mvc.Account`, `Zan.Mvc.Admin`, `Zan.Mvc.Admin.Dev`, `Zan.Mvc.Admin.Media`, `Zan.Mvc.Admin.Monitor`, `Zan.Mvc.Admin.System`, `Zan.Mvc.Admin.Wiki`, `Zan.Mvc.AdminUi`, `Zan.Mvc.Ai`, `Zan.Mvc.Api`, `Zan.Mvc.Core`, `Zan.Mvc.Dao`, `Zan.Mvc.Health`, `Zan.Mvc.Index`, `Zan.Mvc.Live`, `Zan.Mvc.Model`, `Zan.Mvc.Model.Dev`, `Zan.Mvc.Modules.Crud.Controller.Admin.Dev`, `Zan.Mvc.Modules.Crud.Engine`, `Zan.Mvc.Modules.Sys.Controller.Admin.Monitor`, `Zan.Mvc.Odbc`, `Zan.Mvc.Security`, `Zan.Mvc.Services`
- License: MIT
- Source: `github:joyspinch/zan-mvc/zan.pkg`

## Zan.Net

**Networking and protocols**

Guide: Build network clients and servers with TCP, UDP, TLS, HTTP, WebSocket, MQTT and other protocols.

Manifest: Pure-Zan networking for Zan: TCP/UDP sockets, the managed TLS stack, HTTP/1.1 and HTTP/2 client and server, reverse proxy and forwarder, WebSocket/WSS, SSE, MQTT, CoAP, Modbus, NTP, SIP, WebDAV, ping and NIC enumeration — no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Net`, `Zan.Net.Buffers`, `Zan.Net.Coap`, `Zan.Net.Dns`, `Zan.Net.External`, `Zan.Net.Http`, `Zan.Net.Http.Client`, `Zan.Net.Http.Download`, `Zan.Net.Http.Hpack`, `Zan.Net.Http.Http2`, `Zan.Net.Http.Proxy`, `Zan.Net.Http.Simple`, `Zan.Net.Http.Typed`, `Zan.Net.Https`, `Zan.Net.Mail`, `Zan.Net.Modbus`, `Zan.Net.Mqtt`, `Zan.Net.Ntp`, `Zan.Net.Sip`, `Zan.Net.Sockets`, `Zan.Net.Sse`, `Zan.Net.Tls`, `Zan.Net.WebDav`, `Zan.Net.WebSocket`, `Zan.Net.WebSocket.Secure`
- License: MIT
- Source: `github:joyspinch/zan-net/zan.pkg`

## Zan.Nfc

**NFC and smart cards**

Guide: Encode and decode NDEF messages and access smart cards through PC/SC readers.

Manifest: Cross-platform NFC NDEF codec and ISO 7816-4 / PC/SC smart card reader for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Nfc`, `Zan.Nfc.Ndef`, `Zan.Nfc.SmartCard`, `Zan.Nfc.Testing`
- License: MIT
- Source: `github:joyspinch/zan-nfc/zan.pkg`

## Zan.Ocr

**Optical character recognition**

Guide: Extract recognized text and bounding boxes from Tesseract TSV output.

Manifest: Cross-platform OCR text recognition (Tesseract TSV parser, macOS Vision probe, bounding boxes, and mock engine) for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Ocr`, `Zan.Ocr.Testing`
- License: MIT
- Source: `github:joyspinch/zan-ocr/zan.pkg`

## Zan.Office.Collab

**Real-time document collaboration**

Guide: Synchronize edits to shared documents across multiple users without a GUI.

Manifest: Headless multi-user real-time collaboration engine for Zan (Xlsx/Bitable/Docx/Pptx): transport-agnostic envelopes, optimistic client sync, authoritative OT/LWW rooms, and 4-tier RBAC/ABAC redaction — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Collab`, `Zan.Office.Collab.Persistence`
- License: MIT
- Source: `github:joyspinch/zan-office-collab/zan.pkg`

## Zan.Office.Collab.Net

**Collaboration WebSocket server**

Guide: Host collaborative sessions over WebSocket with separate rooms for shared documents.

Manifest: Production WebSocket transport, multi-room collaboration server, and WAL+Snapshot persistence store for Zan.Office.Collab — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Collab.Net`
- License: MIT
- Source: `github:joyspinch/zan-office-collab-net/zan.pkg`

## Zan.Office.Core

**Office document model**

Guide: Share headless workbook and document models across Office packages.

Manifest: Headless Office document core for Zan: sparse workbook/sheet/cell model with pooled strings and deduped styles, undo/redo command layer, OOXML Agile Crypto/CFBF, atomic versioned file save, and shared units/colors — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Core`, `Zan.Office.Core.Commands`
- License: MIT
- Source: `github:joyspinch/zan-office-core/zan.pkg`

## Zan.Office.Format

**Excel number formats**

Guide: Parse and render Excel number formats for spreadsheet values.

Manifest: Headless Excel number format code engine for Zan (0.00, #,##0, yyyy-mm-dd, [h]:mm:ss, fractions, scientific, conditional sections) — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Format`
- License: MIT
- Source: `github:joyspinch/zan-office-format/zan.pkg`

## Zan.Office.Pdf

**Office to PDF export**

Guide: Export spreadsheets, documents and presentations to PDF without a desktop application.

Manifest: Headless Office-to-PDF exporter for Zan (Xlsx/Docx/Pptx -> PDF 1.4 with Standard 14 + CJK Type0 UniGB-UCS2-H + embedded images/links) — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Pdf`
- License: MIT
- Source: `github:joyspinch/zan-office-pdf/zan.pkg`

## Zan.Office.Workflow

**Office automation workflows**

Guide: Automate document processing with reusable nodes on the Zan.Workflow runtime.

Manifest: Headless office automation workflow engine on Zan.Workflow: XLSX/CSV/DOCX/PPTX/Bitable/PDF node runners, preset catalog, and Bitable automation/schema DAG bridges — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Office.Workflow`
- License: MIT
- Source: `github:joyspinch/zan-office-workflow/zan.pkg`

## Zan.Oss

**OSS, COS and S3 storage**

Guide: Store and retrieve objects using Aliyun OSS, Tencent COS and S3 APIs.

Manifest: Object storage for Zan: Aliyun OSS (V1 signature), Tencent COS (XML API signature) and S3-compatible (AWS SigV4) — put/get/head/delete, streaming get-to-file, public URL and credential check, pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Oss`
- License: MIT
- Source: `github:joyspinch/zan-oss/zan.pkg`

## Zan.Pdf

**PDF generation**

Guide: Compose PDF pages from text, lines, shapes and images.

Manifest: PDF generation for Zan: composable pages with lines, rectangles and text, standard-14 font metrics for measurement and layout, tables with column widths and padding, and a PDF 1.4 writer with cross-reference table and document metadata - pure Zan, no native dependencies, no font embedding

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Pdf`
- License: MIT
- Source: `github:joyspinch/zan-pdf/zan.pkg`

## Zan.Pptx

**PowerPoint files**

Guide: Read and write PowerPoint slides in OOXML PresentationML without a GUI.

Manifest: Headless OOXML PresentationML (.pptx) reader/writer (slides, master/layout inheritance, shapes, native tables, charts, animations, custom paths, notes) — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Pptx`
- License: MIT
- Source: `github:joyspinch/zan-pptx/zan.pkg`

## Zan.RabbitMQ

**RabbitMQ AMQP client**

Guide: Publish and consume RabbitMQ messages through an asynchronous AMQP 0-9-1 client.

Manifest: Pure Zan asynchronous AMQP 0-9-1 client for RabbitMQ — zero external dependencies, connection tuning, channel multiplexing, exchange/queue declarations, publisher confirms, and high-throughput async consumers

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.RabbitMQ`
- License: MIT
- Source: `github:joyspinch/zan-rabbitmq/zan.pkg`

## Zan.Render3D

**Cross-platform 3D rendering**

Guide: Render 3D scenes with D3D12, Vulkan or Metal, including glTF animation and supported ray-tracing paths.

Manifest: Standalone cross-platform 3D rendering foundation for Zan (GPU viewport hook, mesh/material/camera/lighting/FBO abstractions)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Render3D.Abstractions`, `Zan.Render3D.Assets`, `Zan.Render3D.Embedding`, `Zan.Render3D.Quality`, `Zan.Render3D.Rhi`, `Zan.Render3D.Rhi.D3D12`, `Zan.Render3D.Rhi.Metal`, `Zan.Render3D.Rhi.OpenGl`, `Zan.Render3D.Rhi.Universal`, `Zan.Render3D.Rhi.Vulkan`, `Zan.Render3D.Rhi.WebGpu`, `Zan.Render3D.Software`
- License: MIT
- Source: `github:joyspinch/zan-render3d/zan.pkg`

## Zan.Resilience

**Circuit breakers, limits and retries**

Guide: Protect service calls with circuit breakers, rate limits and configurable retry delays.

Manifest: Resilience and fault-tolerance policies for Zan: CircuitBreaker state machine, TokenBucketRateLimiter, and RetryStrategy — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Resilience`
- License: MIT
- Source: `github:joyspinch/zan-resilience/zan.pkg`

## Zan.Resources

**Resource bundles**

Guide: Build, index and load read-only bundles of application and game assets.

Manifest: Resource packs for Zan: build and read bundled asset packs (ResourcePack/ResourcePackWriter) — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Resources`
- License: MIT
- Source: `github:joyspinch/zan-resources/zan.pkg`

## Zan.Scripting

**Embedded Lua 5.3 and 5.4**

Guide: Embed Lua 5.3 or 5.4 with typed value conversion and optional runtime drivers.

Manifest: In-process Lua 5.3/5.4 embedding for Zan (Lua/LuaValue) with the cross-platform native driver bundle — drivers auto-bundle on --publish

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Scripting`
- License: MIT
- Source: `github:joyspinch/zan-scripting/zan.pkg`

## Zan.Sdk.Core

**Shared SDK transport**

Guide: Share pooled HTTP connections, multipart uploads, form encoding and JSON conversion across SDKs.

Manifest: Shared foundation for Zan ecosystem SDK packages: binary-safe multipart builder, RFC 3986 form/query codec, and tolerant JSON coercion helpers

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Sdk.Core`, `Zan.Sdk.Core.Http`
- License: MIT
- Source: `github:joyspinch/zan-sdk-core/zan.pkg`

## Zan.Sdk.Hikvision

**Hikvision industrial vision SDK**

Guide: Connect to Hikvision industrial imaging and device APIs through native protocols and SDK bindings.

Manifest: Hikvision SDK for Zan (Zero-DLL ISAPI/AlertStream, Artemis, SADP, RTSP/H264, GigE Vision GVCP/GVSP, plus HCNetSDK & MVS bindings)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Sdk.Hikvision`, `Zan.Sdk.Hikvision.Artemis`, `Zan.Sdk.Hikvision.Discovery`, `Zan.Sdk.Hikvision.GigEVision`, `Zan.Sdk.Hikvision.HCNet`, `Zan.Sdk.Hikvision.Isapi`, `Zan.Sdk.Hikvision.Mvs`, `Zan.Sdk.Hikvision.Rtsp`
- License: MIT
- Source: `github:joyspinch/zan-sdk-hikvision/zan.pkg`

## Zan.Sdk.Steam

**Steam Web API SDK**

Guide: Access Steam Web API services from game servers and developer tools.

Manifest: Steam API SDK for Zan

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Sdk.Steam`
- License: MIT
- Source: `github:joyspinch/zan-sdk-steam/zan.pkg`

## Zan.Security

**SM cryptography, JWT and encryption**

Guide: Work with AES-GCM, SM2, SM3, SM4, certificates, JWT and time-based one-time codes.

Manifest: Pure-Zan cryptography for Zan: AES/SHA/MD5/HMAC/HKDF/PBKDF2/Keccak256, RSA/ECDSA/Secp256k1/Curve25519/BigInt, the Chinese national SM2/SM3/SM4 suites, X.509 certificates, JWT and OTP — no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Security`, `Zan.Security.Cryptography`, `Zan.Security.Permissions`
- License: MIT
- Source: `github:joyspinch/zan-security/zan.pkg`

## Zan.SerialPort

**Serial communication**

Guide: Exchange data with devices over RS-232 and USB-to-TTL serial ports.

Manifest: Cross-platform serial port (RS-232 / USB-TTL) communication for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.SerialPort`, `Zan.SerialPort.Testing`
- License: MIT
- Source: `github:joyspinch/zan-serialport/zan.pkg`

## Zan.Snmp

**SNMP management**

Guide: Read, update and walk management information using SNMP v1 and v2c.

Manifest: Pure-Zan SNMP v1/v2c ASN.1 BER codec, MIB client (GET/GETNEXT/SET/WALK), UDP transport, and mock agent

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Snmp`, `Zan.Snmp.Testing`
- License: MIT
- Source: `github:joyspinch/zan-snmp/zan.pkg`

## Zan.Speech

**Speech synthesis**

Guide: Read text aloud with the operating system’s speech synthesis service.

Manifest: Cross-platform system Text-to-Speech (TTS) synthesis for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Speech`, `Zan.Speech.Testing`
- License: MIT
- Source: `github:joyspinch/zan-speech/zan.pkg`

## Zan.Ssh

**SSH client**

Guide: Use a native SSH client with host key verification and authenticated sessions.

Manifest: SSH for Zan: RFC 4251 wire codec, RFC 4253 binary packet protocol with AES-GCM, version exchange, algorithm negotiation, curve25519-sha256 key exchange (RFC 8731), host key fingerprints and known_hosts verification, password/publickey authentication and exec channels - pure Zan, reuses Zan.Security crypto primitives

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Ssh`
- License: MIT
- Source: `github:joyspinch/zan-ssh/zan.pkg`

## Zan.Tensor

**Tensor operations**

Guide: Compute with multidimensional tensors, element-wise operations, matrices and activation functions.

Manifest: Tensor primitives for Zan: multi-dimensional row-major tensors, element-wise and matrix operations, normalization/activation kernels, and a pluggable compute-backend seam for GPU acceleration — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Tensor`
- License: MIT
- Source: `github:joyspinch/zan-tensor/zan.pkg`

## Zan.Testing

**Unit tests, fixtures and mocks**

Guide: Discover and run tests with assertions, fixtures and mocks.

Manifest: Comprehensive unit testing framework for Zan: assertions, test runner, data fixtures and mock stubs

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Testing`, `Zan.Testing.Fixtures`, `Zan.Testing.Mocks`
- License: MIT
- Source: `github:joyspinch/zan-testing/zan.pkg`

## Zan.Text

**Regular expressions, Markdown and Chinese text**

Guide: Render Markdown and work with regular expressions, pinyin, GBK and fuzzy matching. BM25 belongs to Zan.Data.

Manifest: Text processing for Zan: Markdown renderer, pinyin conversion with bundled data table, CP936/GBK codec, fuzzy matching, text templates and tables, and the regex engine — no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Text`, `Zan.Text.CodePage`, `Zan.Text.Html`, `Zan.Text.RegularExpressions`
- License: MIT
- Source: `github:joyspinch/zan-text/zan.pkg`

## Zan.TextLayout

**Headless text layout**

Guide: Lay out multilingual text with font metrics, CJK wrapping and pagination without a GUI.

Manifest: Headless stream text layout engine for Zan: injected font metrics, greedy word wrap + CJK kinsoku breaking, paragraph alignment/indents/tabs, widow/orphan & keep-with-next pagination — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.TextLayout`
- License: MIT
- Source: `github:joyspinch/zan-textlayout/zan.pkg`

## Zan.Usb

**USB HID devices**

Guide: Enumerate USB HID devices, parse descriptors and exchange reports.

Manifest: Cross-platform USB HID device enumeration, report I/O, and HID descriptor parsing for Zan

- Status: Source available
- Version: 0.1.0
- Namespaces: `Zan.Usb`, `Zan.Usb.Hid`, `Zan.Usb.Testing`
- License: MIT
- Source: `github:joyspinch/zan-usb/zan.pkg`

## Zan.Validation

**Declarative validation**

Guide: Compose validation rules for nested objects and aggregate failures as JSON or text.

Manifest: Declarative validation for Zan: rule chains, error aggregation, nested validation and JSON/text error views — compile-time bound property getters, zero runtime reflection

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Validation`
- License: MIT
- Source: `github:joyspinch/zan-validation/zan.pkg`

## Zan.Web

**Native web server**

Guide: Build native HTTP services with routing, controllers, views, static files, rate limits and RequestProfiler.

Manifest: Server web framework for Zan: WebApp/WebHost, Router, Controller and HTTP attributes, HttpContext, view rendering, validation, static files, API docs, menus, CSRF/rate-limit/permission plumbing, and WebSocket sessions — pure Zan, no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Web`, `Zan.Web.Docs`
- License: MIT
- Source: `github:joyspinch/zan-web/zan.pkg`

## Zan.Web3

**Ethereum signing, ABI and RPC**

Guide: Work with Ethereum addresses, transaction signing, RLP, ABI encoding and JSON-RPC.

Manifest: Pure-Zan Web3 & Ethereum application protocol suite: EIP-55 Address, EIP-1559 Transactions, Account/Wallet signing, RLP serialization, ABI contract codec, and JSON-RPC 2.0 client tooling (built on Zan.Security)

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Web3.AccountAbstraction`, `Zan.Web3.Chains`, `Zan.Web3.Contracts`, `Zan.Web3.Dex`, `Zan.Web3.Encoding`, `Zan.Web3.Rpc`, `Zan.Web3.Types`
- License: MIT
- Source: `github:joyspinch/zan-web3/zan.pkg`

## Zan.Workflow

**Headless DAG workflows**

Guide: Schedule DAG nodes, cache results, resume workflows and stream events over SSE.

Manifest: Headless zero-GUI DAG workflow runtime for ZanWorkflowGraph v1 IR: pluggable node runners, deterministic hash cache resume, topological scheduling, and SSE event streaming

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Workflow`
- License: MIT
- Source: `github:joyspinch/zan-workflow/zan.pkg`

## Zan.Xlsx

**Excel files and formulas**

Guide: Read and write Excel files and recalculate formulas with dependency graphs, dynamic arrays and pivot tables.

Manifest: Headless OOXML SpreadsheetML (.xlsx) reader/writer + formula engine (parser, evaluator, dependency graph, dynamic arrays, tables, pivots) over Zan.Office.Core — zero GUI dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Xlsx`, `Zan.Xlsx.Formula`, `Zan.Xlsx.Paging`
- License: MIT
- Source: `github:joyspinch/zan-xlsx/zan.pkg`

## Zan.Xml

**Tape-based XML engine**

Guide: Parse XML with tape or tree navigation, SIMD scanning and configurable output formatting.

Manifest: XML DOM for Zan: recursive-descent parser (entities, CDATA, comments, PI, DOCTYPE), tree navigation with prefix-tolerant name lookup, and a compact/pretty writer with full round-trip — no native dependencies

- Status: Source available
- Version: 1.0.0
- Namespaces: `Zan.Xml`
- License: MIT
- Source: `github:joyspinch/zan-xml/zan.pkg`

## Sources

`packages/*/zan.pkg`. Check each package’s `README.md` and source for usage and limitations.

[Documentation](index.md) · [AI development](ai.md)
