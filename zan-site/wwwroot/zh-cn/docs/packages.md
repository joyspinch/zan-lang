# 扩展包完整目录

本目录由 103 份包清单生成。核对日期：2026-12-09。包的存在、版本号和源码可用，不等于该版本 SDK 已随附，也不代表所有目标平台均通过验收。

包名用于安装与分发；代码中的 `using` 使用文件实际声明的命名空间。查询包时先用 `pkg_search` / `pkg_info`，核对版本、依赖与平台，再查具体 API。学习各层边界见[标准库与应用开发](libraries.md)。

清单中的状态来自显式标记；未标记的项目记为“源码可用”，不据版本号推断成熟度。

各包简介保留清单原文，描述可能沿用历史拆包名称。例如 Zan.DataFrame 清单中的 Zan.Csv 已归并到 Zan.Formats；当前安装名称以本目录标题为准，代码接口以实际命名空间与 SDK 查询为准。机器可读清单也保留原始描述，不能把描述中提到的旧名称当作现存包。

## Zan.Ai

**大模型客户端、RAG 与 Agent**

导览：大模型客户端、流式对话、Embeddings、检索增强（RAG，隔离于 Ai.Rag）、重排与 MCP/工具调用管线。

清单原文：Official full-stack AI runtime, LLM clients, RAG vector pipelines, MCP protocol client, and knowledge indexing for Zan

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Ai`、`Zan.Ai.Mcp`、`Zan.Ai.Rag`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-ai/zan.pkg`

## Zan.AppUpdate

**增量更新与发布打包**

导览：应用更新与发布打包工具，提供原子替换、ZIP 压缩、进度跟踪，以及基于校验和的文件修复。

清单原文：Universal application updater, release packager, zip compression, progress tracking and MD5 tamper-detection self-healing for Zan

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.AppUpdate`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-appupdate/zan.pkg`

## Zan.Barcode

**二维码与条码识别**

导览：纯 Zan 实现的二维码编码与图像识别，支持版本选择、纠错级别、旋转与透视校正。

清单原文：Barcode and QR for Zan: the full QR Code model 1-40 codec (ISO/IEC 18004 - numeric/alphanumeric/byte segments, automatic version selection, Reed-Solomon over GF(256), mask penalty scoring) plus a scanner that reads QR codes back out of images (finder and alignment pattern detection, rotation and perspective correction, format-info BCH recovery, block de-interleaving and error correction) - pure Zan, no reflection, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Barcode`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-barcode/zan.pkg`

## Zan.Bench

**微基准测量与基准工具**

导览：微基准测量工具，提供预热、重复采样、分位统计与基线比较，输出文本或 JSON 报告。

清单原文：Micro-benchmarking for Zan: warmup plus repeated measurement on a monotonic clock, median-led statistics (median/mean/min/max/stddev/ops-per-second), parameterized cases with type-preserving generics, text and JSON reports, and baseline comparison with a noise threshold - pure Zan, no reflection, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Bench`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-bench/zan.pkg`

## Zan.Bitable.Core

**无头多维表格引擎**

导览：零 GUI 依赖的多维表格引擎：强类型字段模式、关联/查找/汇总、跨字段公式、筛选分组、自动化规则与 .zbit/.xlsx 桥接。

清单原文：Headless multidimensional table (Bitable) engine for Zan: typed schema fields, relations/lookup/rollup, cross-field formulas, query/filter/sort/group, automation rules, .zbit JSON codec, and .xlsx bridge — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Bitable.Core`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-bitable-core/zan.pkg`

## Zan.Bluetooth

**蓝牙与低功耗蓝牙**

导览：使用蓝牙和低功耗蓝牙（BLE）接口连接设备。

清单原文：Cross-platform Bluetooth Low Energy (BLE) and Bluetooth core library for Zan across macOS, iOS, Windows, Linux, and Android

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Bluetooth`、`Zan.Bluetooth.Ble`、`Zan.Bluetooth.Ble.Peripheral`、`Zan.Bluetooth.Classic`、`Zan.Bluetooth.Native`、`Zan.Bluetooth.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-bluetooth/zan.pkg`

## Zan.Caching

**LRU / TTL 多级缓存**

导览：进程内 LRU、TTL 与双层缓存，支持过期淘汰、容量上限与线程安全访问。

清单原文：Caching for Zan: in-process LRU + TTL MemoryCache<T> (O(1) fixed-TTL hits, indexed expiration, slot reuse, optional sliding expiration, opt-in locking), a minimal IStringCache backend contract, and a two-layer read-through/write-through LayeredCache over it - pure Zan, monotonic-clock TTL, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Caching`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-caching/zan.pkg`

## Zan.Can

**CAN 总线与车载诊断**

导览：处理 CAN 和 CAN FD 帧，按 DBC 定义编解码信号，支持 SLCAN 和 OBD-II。

清单原文：Cross-platform CAN / CAN-FD bus protocol, DBC signal bit-field codec, SLCAN, and OBD-II helpers for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Can`、`Zan.Can.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-can/zan.pkg`

## Zan.Capture

**音视频与屏幕采集**

导览：从摄像头、麦克风和屏幕采集视频帧与 PCM 音频。

清单原文：Cross-platform camera, microphone, and screen capture with video frame and PCM audio buffers for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Capture`、`Zan.Capture.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-capture/zan.pkg`

## Zan.Cli

**终端表格、进度条与交互**

导览：终端交互与输出工具，提供 ANSI 样式、考虑中日韩显示宽度的表格、进度条与提示输入。

清单原文：Terminal output toolkit for Zan: ANSI styling (16/256/truecolor), width-aware tables, progress bars and interactive prompts — pure Zan, rendering is pure functions

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Cli`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-cli/zan.pkg`

## Zan.Com

**Windows COM 自动化**

导览：在 64 位 Windows 上调用 COM 对象的方法、读写属性、订阅事件和读取类型库，无需 GUI。

清单原文：Windows COM Automation and ActiveX integration for Zan

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Com`、`Zan.Com.Events`、`Zan.Com.Events.Named`、`Zan.Com.TypeLib`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-com/zan.pkg`

## Zan.Commercial

**商业软件授权客户端**

导览：实验性商业软件授权客户端模块，采用 MIT 许可证。

清单原文：[experimental] Commercial licensing client module for Zan

- 状态：实验性
- 版本：1.0.0
- 命名空间：`Zan.Commercial`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-commercial/zan.pkg`

## Zan.Companion

**桌面伴侣与习惯提醒模块**

导览：桌面伴侣业务领域模块（番茄钟、健康提醒、习惯追踪、桌宠状态、对话与换装），与操作系统原语解耦。

清单原文：Desktop companion domain modules (pomodoro, wellness, habits, pet state, dialogue, wardrobe) — separated from System.Windows OS primitives per Rule 18

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Companion`、`Zan.Companion.Appearance`、`Zan.Companion.Gameplay`、`Zan.Companion.Platform`、`Zan.Companion.Storage`、`Zan.Companion.Wellness`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-companion/zan.pkg`

## Zan.Configuration

**多源配置提供器**

导览：统一读取内存、环境变量、dotenv 与 JSON 配置，提供类型化读取与热重载回调。

清单原文：Configuration provider chain for Zan: memory, environment-variable, dotenv and JSON-file sources over one canonical key space (':' and '__' as equivalent separators, PascalCase segments), with typed reads and reload callbacks

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Configuration`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-configuration/zan.pkg`

## Zan.Data

**多数据库、ORM 与嵌入式 ZanDb**

导览：多数据库连接器（SQLite/MySQL/PostgreSQL/SQL Server/ODBC）、连接池、ORM、Redis 客户端、BM25 全文检索（Zan.Data.Search）与嵌入式 ZanDb（WAL+快照）。

清单原文：Data access for Zan: the Zan.Data connection/pool core, the Zan.Data.ORM (ZanSql codegen ORM with bidirectional navigation — Include for parent joins, Children/ChildrenOf for the derived reverse relation — and transaction savepoints), native-wire drivers for MySql/Postgres/SqlServer/Sqlite/Firebird/TDengine/ODBC, Redis client, BM25 full-text search and tokenizer (Zan.Data.Search), the embedded ZanDb document store, and Xlsx reading

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Data`、`Zan.Data.Excel`、`Zan.Data.Firebird`、`Zan.Data.MySql`、`Zan.Data.Odbc`、`Zan.Data.Orm`、`Zan.Data.Postgres`、`Zan.Data.Redis`、`Zan.Data.Search`、`Zan.Data.SqlServer`、`Zan.Data.Sqlite`、`Zan.Data.TDengine`、`Zan.Data.ZanDb`、`Zan.Data.ZanDb.Server`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-data/zan.pkg`

## Zan.DataFrame

**列式数据帧分析**

导览：列式数据帧：类型推断、筛选、排序、分组聚合与表关联；CSV 等交换格式由 Zan.Formats 提供。

清单原文：Pure-Zan tabular data core: columnar DataFrame with type inference, filter/sort/groupby-agg/hash-join; CSV IO via Zan.Csv

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.DataFrame`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-dataframe/zan.pkg`

## Zan.Desktop

**剪贴板、托盘与桌面集成**

导览：剪贴板、系统托盘、全局热键与音频等桌面集成，以及 UI 自动化、系统信息与注册表接口。

清单原文：OS desktop and system integration for Zan: clipboard/tray icon/screen/message box (Zan.Desktop.Windows), input hooks/hotkeys/mouse/keyboard (Zan.Desktop.Input), audio playback (Zan.Desktop.Media + the System.Audio compat entry), UI automation (Zan.Desktop.Automation), and system information/registry/scheduler (Zan.Desktop.Management)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Desktop.Automation`、`Zan.Desktop.Input`、`Zan.Desktop.Management`、`Zan.Desktop.Media`、`Zan.Desktop.Media.AudioEngine`、`Zan.Desktop.Windows`、`Zan.Desktop.Windows.Clipboard`、`Zan.Desktop.Windows.Clipboard.Native`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-desktop/zan.pkg`

## Zan.Diagnostics

**结构化日志、进程与指标**

导览：进程控制、Windows 服务集成、结构化日志，以及请求、SQL 与慢路径可观测性指标。

清单原文：Process control, Windows service integration and server observability for Zan: spawn/control/list child processes, SCM service snapshots, privilege checks, structured logging, and request/SQL/slow-path metrics — no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Diagnostics`、`Zan.Diagnostics.ServiceProcess`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-diagnostics/zan.pkg`

## Zan.Discovery

**局域网服务发现**

导览：通过 mDNS、DNS-SD 和 SSDP 在局域网内发现服务。

清单原文：Cross-platform LAN service discovery (mDNS/DNS-SD RFC 6762/6763 and SSDP/UPnP) for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Discovery`、`Zan.Discovery.Mdns`、`Zan.Discovery.Ssdp`、`Zan.Discovery.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-discovery/zan.pkg`

## Zan.Dmx

**舞台灯光控制**

导览：编解码 Art-Net 4 数据包，控制 DMX512 灯光和场景渐变。

清单原文：Cross-platform DMX512 lighting control and Art-Net 4 UDP protocol (ArtDmx/ArtPoll codec, scene fade, mock transport) for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Dmx`、`Zan.Dmx.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-dmx/zan.pkg`

## Zan.Docx

**无头 Word 与富文本引擎**

导览：零 GUI 依赖的 OOXML WordprocessingML（.docx）及 Markdown/RTF 读写引擎，支持段落、表格、三级样式、页眉页脚、批注与公式（OMML）。

清单原文：Headless OOXML WordprocessingML (.docx) + Markdown/RTF reader/writer (body blocks, runs, tables, three-level styles, headers/footers, footnotes, comments, OMML) — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Docx`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-docx/zan.pkg`

## Zan.Drawing

**二维绘图与图像解码**

导览：二维绘图、图像缓冲与像素操作，提供主流图像格式解码、缓存与原始文档打印能力。

清单原文：2D drawing primitives, image buffer, pixel operations, raw document printing (Zan.Drawing), and image decoding/caching (Zan.Drawing.Imaging.ImageCodec)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Drawing`、`Zan.Drawing.Imaging`、`Zan.Drawing.Imaging.Codecs`、`Zan.Drawing.Printing`、`Zan.Drawing.Printing.EscPos`、`Zan.Drawing.Printing.Label`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-drawing/zan.pkg`

## Zan.Formats

**CSV、YAML、TOML 与二进制格式**

导览：CSV、YAML、TOML 等文本格式与 BSON、CBOR、MessagePack、Protobuf wire 等二进制序列化工具。

清单原文：Unified multi-format serialization suite for Zan: BSON, CBOR, MessagePack, Protobuf wire, TOML, YAML, and RFC 4180 CSV

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Formats.Bson`、`Zan.Formats.Cbor`、`Zan.Formats.Csv`、`Zan.Formats.MsgPack`、`Zan.Formats.Protobuf`、`Zan.Formats.Toml`、`Zan.Formats.Yaml`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-formats/zan.pkg`

## Zan.Game

**游戏帧循环与场景基础**

导览：固定步长帧循环、可复现随机数、输入、计时器与场景生命周期等游戏基础，逻辑与 GUI 宿主分层解耦。

清单原文：Comprehensive 2D/3D real-time game engine, physics, audio, ECS, scene graph, server, and gameplay kits for Zan

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Animation`、`Zan.Game.Animation.Rigging`、`Zan.Game.Animation.Rigging.Humanoid`、`Zan.Game.Animation.Rigging.Humanoid.Seating`、`Zan.Game.Arcade2D`、`Zan.Game.Assets`、`Zan.Game.Audio`、`Zan.Game.Audio.Spatial`、`Zan.Game.AutoChess`、`Zan.Game.Combat3D`、`Zan.Game.Common`、`Zan.Game.Core`、`Zan.Game.Data`、`Zan.Game.Debug`、`Zan.Game.Ecs`、`Zan.Game.Foundation`、`Zan.Game.Graphics`、`Zan.Game.Graphics.Gpu`、`Zan.Game.HardcoreCombat`、`Zan.Game.Input`、`Zan.Game.Kit`、`Zan.Game.Lighting2D`、`Zan.Game.Match3`、`Zan.Game.Mobile`、`Zan.Game.Net`、`Zan.Game.Netcode`、`Zan.Game.Particles`、`Zan.Game.Pathfinding`、`Zan.Game.Physics2D`、`Zan.Game.Physics2D.Constraints`、`Zan.Game.Physics3D`、`Zan.Game.Procgen`、`Zan.Game.Profiler`、`Zan.Game.Render3D`、`Zan.Game.Render3D.Characters`、`Zan.Game.Render3D.Characters.Reference`、`Zan.Game.Render3D.Characters.Universal`、`Zan.Game.Render3D.Characters.Wardrobe`、`Zan.Game.Render3D.Modeling`、`Zan.Game.Render3D.Modeling.Strands`、`Zan.Game.Render3D.Software`、`Zan.Game.Render3D.Streaming`、`Zan.Game.Server.Aoi`、`Zan.Game.Server.Cluster`、`Zan.Game.Server.Core`、`Zan.Game.Server.Network`、`Zan.Game.Server.Room`、`Zan.Game.Server.Storage`、`Zan.Game.Tilemap`、`Zan.Game.Tools`、`Zan.Game.Tycoon`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game/zan.pkg`

## Zan.Game.Arpg

**动作角色扮演玩法组件**

导览：动作角色扮演玩法组件，包含战斗、装备词缀、背包与技能系统，供游戏项目组合使用。

清单原文：ARPG gameplay, Diablo/Legend-style combat, equipment affixes, inventory, and skills

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Arpg`、`Zan.Game.Arpg.Data`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-arpg/zan.pkg`

## Zan.Game.Board

**网格棋盘玩法组件**

导览：网格棋盘玩法组件，提供格子状态、回合步骤与规则钩子，供棋类与战棋项目组合。

清单原文：Grid board games, tile states, turn steps, and board game mechanics

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Board`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-board/zan.pkg`

## Zan.Game.Cards

**回合制卡牌玩法组件**

导览：回合制卡牌战斗组件，包含牌组管理、弃牌堆、手牌与卡牌效果管线。

清单原文：Turn-based card battles, deck management, discard piles, and card effects

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Cards`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-cards/zan.pkg`

## Zan.Game.Extraction

**撤离射击玩法组件**

导览：撤离射击玩法组件：数据驱动物品目录、网格背包与配装、战利品表、护甲穿透、弹道与撤离点机制。

清单原文：Extraction-shooter gameplay: data-driven item catalog, grid inventory and loadout, loot tables, armor penetration, extract points, ballistics

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Extraction`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-extraction/zan.pkg`

## Zan.Game.Factory

**工厂自动化生产玩法**

导览：工厂自动化与生产模拟组件，包含传送带、配方与物流网络机制。

清单原文：Automation and simulation systems including conveyor belts, recipes, and logistics networks

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Factory`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-factory/zan.pkg`

## Zan.Game.Gui

**游戏窗口与 3D 渲染**

导览：将 Zan.Game 场景接入原生窗口，渲染 3D 场景并在画面上叠加 HUD。

清单原文：GUI, RHI/GPU 3D renderer, Canvas HUD, Kit drawing, and Markup host bindings for Zan.Game (decoupled from deterministic Zan.Game core for S25 isolation)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Assets`、`Zan.Game.Core`、`Zan.Game.Debug`、`Zan.Game.Foundation.Gui`、`Zan.Game.Graphics`、`Zan.Game.Graphics.Gpu`、`Zan.Game.Gui.Graphics.Streaming`、`Zan.Game.Kit`、`Zan.Game.Mobile.Gui`、`Zan.Game.Render3D`、`Zan.Game.Render3D.Software`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-gui/zan.pkg`

## Zan.Game.Idle

**放置与增量玩法组件**

导览：放置与增量玩法组件，提供离线收益结算与产量倍率增长机制。

清单原文：Idle and incremental game systems, offline progression, and production multipliers

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Idle`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-idle/zan.pkg`

## Zan.Game.Net

**游戏联机与状态同步**

导览：为 Zan.Game 提供 UDP 帧同步与回滚、TCP 分帧传输，以及权威服务器和客户端适配器。

清单原文：UDP/TCP socket transport bridges and authoritative network host/client adapters for Zan.Game (decoupled from deterministic Zan.Game core for S25 isolation)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Net`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-net/zan.pkg`

## Zan.Game.Tactics

**即时战术与塔防组件**

导览：即时战术与塔防组件：流场寻路、RVO 集群避障、防御塔索敌、波次调度与子弹池。

清单原文：Real-time tactics and tower-defense systems: flow-field pathfinding, RVO/ORCA crowd avoidance, tower targeting, wave spawning, and bullet pooling

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Game.Tactics`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-game-tactics/zan.pkg`

## Zan.Gamepad

**手柄与摇杆**

导览：读取手柄和摇杆输入，调整死区并控制振动反馈。

清单原文：Cross-platform game controller and joystick input, deadzone normalization, and rumble haptics for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Gamepad`、`Zan.Gamepad.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gamepad/zan.pkg`

## Zan.Globalization

**多语言本地化与农历工具**

导览：按键名组织多语言文案（可接标题栏多语言切换），并提供农历、干支生肖、日期解析与格式化。

清单原文：Key-based localization (Lang, Apple .strings-style), Lunar calendar with ganzhi/zodiac, and lenient date parsing with pattern formatting for Zan — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Globalization`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-globalization/zan.pkg`

## Zan.Gpio

**嵌入式设备接口**

导览：控制 GPIO 引脚，通过 I2C、SPI 和 PWM 与外设交互。

清单原文：Cross-platform embedded GPIO, I2C, SPI, and PWM hardware control for Zan (Linux sysfs/devfs + mock testing)

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Gpio`、`Zan.Gpio.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gpio/zan.pkg`

## Zan.Gui

**原生窗口与控件核心**

导览：原生窗口宿主与 138 个标准控件、双向 Binding<T>、现代 CSS（@layer / light-dark() / env()）、GuiDevTools 审查浮层、D3D12/OpenGL/Vulkan/Metal 硬件加速与七平台原生文件对话框。

清单原文：The Zan GUI toolkit: HTML+CSS markup grown into a retained control tree, CSS styling/skins, two-way data binding, App/window shell, control library (inputs, tabs, menus, ...), text shaping, and platform backend shells, with skins/icons/native driver bundles riding in src/Zan/Gui. Charts, DataTable, CodeEditor, Browser/WebView/Cef/Firefox, Testing, Media, and Workplace are sibling Zan.Gui.* packages

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui`、`Zan.Gui.Accessibility`、`Zan.Gui.Animation`、`Zan.Gui.Backend`、`Zan.Gui.Backend.Platform.Abstractions`、`Zan.Gui.Backend.Platform.Desktop`、`Zan.Gui.Backend.Platform.Mobile`、`Zan.Gui.Core`、`Zan.Gui.Core.App`、`Zan.Gui.Core.Binding`、`Zan.Gui.Core.Control`、`Zan.Gui.Core.Input`、`Zan.Gui.Core.Styling`、`Zan.Gui.Core.Styling.Models`、`Zan.Gui.Core.Styling.StyleSheet`、`Zan.Gui.Diagnostics`、`Zan.Gui.Dialogs`、`Zan.Gui.Engine`、`Zan.Gui.Engine.Core`、`Zan.Gui.Engine.Font`、`Zan.Gui.Frames`、`Zan.Gui.Graphics`、`Zan.Gui.Graphics.Cpu`、`Zan.Gui.Graphics.D3D12`、`Zan.Gui.Graphics.Font`、`Zan.Gui.Graphics.Gl`、`Zan.Gui.Graphics.Gpu`、`Zan.Gui.Graphics.Icons`、`Zan.Gui.Graphics.Metal`、`Zan.Gui.Graphics.Vector`、`Zan.Gui.Keymap`、`Zan.Gui.Math`、`Zan.Gui.Platform.Abstractions`、`Zan.Gui.Platform.Android`、`Zan.Gui.Platform.Common`、`Zan.Gui.Platform.Gles`、`Zan.Gui.Platform.Headless`、`Zan.Gui.Platform.Ios`、`Zan.Gui.Platform.Linux`、`Zan.Gui.Platform.MacOS`、`Zan.Gui.Platform.Ohos`、`Zan.Gui.Platform.Wasm`、`Zan.Gui.Platform.Wayland`、`Zan.Gui.Platform.Windows`、`Zan.Gui.Platform.Windows.Uia`、`Zan.Gui.Platform.X11`、`Zan.Gui.Tasks`、`Zan.Gui.Theme`、`Zan.Gui.Widget`、`Zan.Gui.Widget.Layer`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui/zan.pkg`

## Zan.Gui.ActiveX

**Windows ActiveX 控件宿主**

导览：在 Zan.Gui 窗口中嵌入已注册且与应用架构匹配的 Windows ActiveX 或 OCX 控件。

清单原文：Windows ActiveX and OCX controls hosted by Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.ActiveX`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-activex/zan.pkg`

## Zan.Gui.Barcode

**GUI 二维码与条码控件**

导览：面向 Zan.Gui 的二维码与条码展示控件，直接嵌入原生窗口界面。

清单原文：QR/Barcode UI widgets for Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Barcode`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-barcode/zan.pkg`

## Zan.Gui.Browser

**浏览器嵌入统一门面**

导览：在 Zan.Gui 中按需嵌入系统 WebView、CEF 或 Firefox 的统一门面；各内核实现已按需拆分为独立包。

清单原文：Shared browser view contract and host base (IBrowserView, BrowserBoxBase) for Zan.Gui browser engine packages

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Browser`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-browser/zan.pkg`

## Zan.Gui.Cad

**GPU 2D/3D CAD 引擎**

导览：跨平台 GPU 加速 2D 工程制图与 3D B-Rep 实体/装配 CAD 引擎（OpenGL/GLES/WebGL + CPU 回退）。

清单原文：Cross-platform GPU-accelerated 2D engineering drafting & 3D B-Rep solid/assembly CAD engine for Zan GUI (OpenGL 3.3 / GLES 3.0 / WebGL 2.0 + CPU fallback)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Cad`、`Zan.Gui.Cad.CanvasBridge`、`Zan.Gui.Cad.Gpu`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-cad/zan.pkg`

## Zan.Gui.Cef

**CEF 浏览器组件**

导览：面向 Zan.Gui 的 Chromium Embedded Framework（CEF）浏览器控件，支持 Cookie、自动化与指纹配置。

清单原文：Chromium Embedded Framework (CEF) browser component for Zan.Gui with cookie, automation, and fingerprinting support

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Cef`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-cef/zan.pkg`

## Zan.Gui.Charts

**业务图表控件**

导览：折线、柱状、饼图、散点、热力、雷达与极坐标等原生业务图表控件，面向高密度数据可视化。

清单原文：Rich 2D/3D business charts & data visualization suite for Zan GUI (Line, Bar, Pie, Scatter, Heatmap, Radar, Polar)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Charts`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-charts/zan.pkg`

## Zan.Gui.DataTable

**高性能数据表格控件**

导览：高性能原生数据表格控件，支持排序筛选、计算列、透视、主从展开与 XLSX 导出。

清单原文：Enterprise data grid for Zan Gui: DataGrid/DataTable with column model, sorting/filtering (incl. filter builder and filter tree), computed cells, pivot/transpose, master-detail, transactions, HTTP/local data sources, xlsx export and multi-language UI

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.DataTable`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-datatable/zan.pkg`

## Zan.Gui.DataTable.Office

**表格协作与 Office 报表**

导览：将 Zan.Gui.DataTable 绑定到工作簿，支持协同编辑、导出 XLSX 报表和打印 PDF。

清单原文：DataTable adapters for Office workbooks, collaborative editing, XLSX reports and PDF printing

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.DataTable.Office`、`Zan.Gui.DataTable.Office.Collab`、`Zan.Gui.DataTable.Office.Paging`、`Zan.Gui.DataTable.Office.Pivot`、`Zan.Gui.DataTable.Office.Pivot.Drill`、`Zan.Gui.DataTable.Office.Pivot.Fields`、`Zan.Gui.DataTable.Office.Pivot.Slicers`、`Zan.Gui.DataTable.Office.Printing`、`Zan.Gui.DataTable.Office.Sources`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-datatable-office/zan.pkg`

## Zan.Gui.Firefox

**Firefox 浏览器组件**

导览：面向 Zan.Gui 的嵌入式 Firefox（Gecko）浏览器控件组件。

清单原文：Embedded Firefox (Gecko) browser component for Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Firefox`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-firefox/zan.pkg`

## Zan.Gui.Markup

**HTML/CSS 声明式界面与导航**

导览：Zan.Gui 声明式 HTML/CSS 解析器（Gui.Html.Load）、<include> 片段组合、Form 壳、多语言/皮肤入口与嵌套 Nav 导航路由守卫。

清单原文：Declarative HTML/CSS document parser, Form shell, and Navigation router for Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Markup`、`Zan.Gui.Markup.Forms`、`Zan.Gui.Markup.Navigation`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-markup/zan.pkg`

## Zan.Gui.Media

**GUI 视频与动图播放控件**

导览：面向 Zan.Gui 的视频与动图播放控件（VideoPlayer / AnimatedImageBox），由 Zan.Media 与 Zan.Drawing 驱动。

清单原文：GUI media playback controls for Zan (VideoPlayer and AnimatedImageBox) backed by Zan.Media and Zan.Drawing

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Media`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-media/zan.pkg`

## Zan.Gui.Testing

**无头 GUI 自动化测试**

导览：面向 Zan.Gui 的无头 UI 测试、断言与 UiDriver 自动化交互测试框架。

清单原文：Headless UI testing, assertion, and UiDriver automation harness for Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-testing/zan.pkg`

## Zan.Gui.WebView

**系统 WebView 组件**

导览：面向 Zan.Gui 的系统级轻量 WebView 控件（Windows WebView2、macOS WKWebView、Linux WebKitGTK、Android WebView）。

清单原文：System WebView browser component (Windows WebView2, macOS WKWebView, Linux WebKitGTK, Android WebView) for Zan.Gui

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.WebView`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-webview/zan.pkg`

## Zan.Gui.Workflow

**无限画布工作流编辑器**

导览：零第三方依赖的无限画布工作流编辑器与 WorkflowStudio 壳，支持 AI 管线、视频剪辑、Agent 编排与审批/ETL/IoT 流程。

清单原文：Zero-dependency infinite workflow canvas, WorkflowStudio shell, and ZanWorkflowGraph v1 IR engine for Zan GUI (AI pipelines, video editing, agent orchestration, approval/ETL/IoT flows)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Workflow`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-workflow/zan.pkg`

## Zan.Gui.Workplace

**IDE 与多面板工作台**

导览：面向 IDE 与专业桌面工作台的界面套件，包含多面板停靠、AI 对话、控制台、文件树与检查器。

清单原文：Workplace UI components including AI chat view and selectable log view

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Gui.Workplace`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-gui-workplace/zan.pkg`

## Zan.Hardware

**传感器、通知与电源接口**

导览：陀螺仪、加速度计、罗盘等硬件传感器接口，以及系统通知与电源管理，能力随目标平台而异。

清单原文：Hardware sensors and system perception services for Zan: Gyroscope, Accelerometer, Compass (Zan.Hardware), system notification services (Notification), and power management

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Hardware`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-hardware/zan.pkg`

## Zan.Hosting

**应用与后台服务宿主**

导览：管理应用与后台服务的完整生命周期，提供顺序启动、逆序停止、取消传播、超时控制与状态快照。

清单原文：Application hosting for Zan: IHostedService lifecycle contract, BackgroundService periodic-loop base class (exception-tolerant loop, per-tick timing, cancellation on stop, bounded join), and AppHost ordered start / reverse-order stop with per-service stop timeout, failure accounting and a typed status snapshot - no reflection, no codegen, pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Hosting`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-hosting/zan.pkg`

## Zan.Industrial

**工业 HMI / SCADA 界面**

导览：实验性工业监控界面套件，提供仪表盘、实时趋势、O(1) 环形告警缓冲与设备面板，面向 HMI/SCADA。

清单原文：[experimental] Industrial HMI & SCADA components for Zan GUI (Gauges, Trends, Alarms, Equipment Panels)

- 状态：实验性
- 版本：1.0.0
- 命名空间：`Zan.Industrial`、`Zan.Industrial.Hmi`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-industrial/zan.pkg`

## Zan.IO

**目录监视、内存映射与压缩**

导览：扩展文件与流工具，包含目录监视、内存映射、INI 配置、路径辅助及 ZIP 等压缩格式。

清单原文：Extended I/O for Zan: Path helpers, text streams, memory/mapped streams, INI, known folders, shortcuts, directory trees, file watching, and the compression family (Zip/GZip/Deflate/BZip2/Tar/Crc32) — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.IO`、`Zan.IO.Compression`、`Zan.IO.Compression.BZip2`、`Zan.IO.Compression.Lz4`、`Zan.IO.Compression.Zstd`、`Zan.IO.Watch`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-io/zan.pkg`

## Zan.Jobs

**持久化后台作业队列**

导览：持久化后台作业队列，支持重启回放、失败重试、延迟与周期调度及死信处理。

清单原文：Background job queue for Zan: durable task store with an append-only event log and restart replay, explicit handler registration (no reflection), retry with exponential backoff and jitter, delayed and recurring schedules, dead-letter handling, and observable job state - pure Zan, single-process writer, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Jobs`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-jobs/zan.pkg`

## Zan.Json

**JSON 契约、Schema 与查询**

导览：基于 JsonValue 的契约与查询工具，提供 JSON Schema 2020-12 子集校验、JSONPath 查询与 JSON Patch 变换。

清单原文：JSON contract layer for Zan: JSON Schema validation (draft 2020-12 subset), JSONPath queries and RFC 6902 JSON Patch application over Zan.Json.JsonValue - pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Json`、`Zan.Json.Patch`、`Zan.Json.Path`、`Zan.Json.Schema`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-json/zan.pkg`

## Zan.Kafka

**Kafka 异步消息客户端**

导览：异步 Kafka 协议客户端，提供主题元数据查询、连接池及 RecordBatch v2 生产与消费。

清单原文：Pure Zan asynchronous Apache Kafka wire protocol client — zero external dependencies, high-performance binary framing, CRC32C hardware-accelerated integrity, topic metadata resolution, multiplexed connection pooling, RecordBatch v2 streaming producer and consumer

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Kafka`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-kafka/zan.pkg`

## Zan.Keychain

**系统凭据存储**

导览：通过系统钥匙串、凭据管理器或 Secret Service 存储应用凭据。

清单原文：Cross-platform OS credential and secret storage (macOS Keychain, Windows Credential Manager, Linux Secret Service) for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Keychain`、`Zan.Keychain.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-keychain/zan.pkg`

## Zan.Linq

**LINQ 风格序列查询**

导览：LINQ 风格强类型序列查询工具，提供值语义优化查询、表达式树、分组聚合与流式管线。

清单原文：LINQ-style sequence operators for Zan: Enumerable query extensions, expression trees (Expr/ExprNode), grouping and stream pipelines — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Linq`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-linq/zan.pkg`

## Zan.Mapping

**编译期与显式对象映射**

导览：显式对象映射工具，提供类型化成员规则、值转换、成员级错误定位与基于元数据的代码生成。

清单原文：Explicit object mapping for Zan: typed mapping profiles with named member rules and per-member error attribution, reusable value converters, and a code generator that turns compile-time entity metadata into plain mapping functions - pure Zan, no reflection, no boxing

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Mapping`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-mapping/zan.pkg`

## Zan.Media

**免 FFmpeg 硬件音视频解码**

导览：免 FFmpeg 跨平台原生硬件音视频解码（Media Foundation / AVFoundation / MediaCodec / GStreamer）、纯 Zan RTSP H.264 解码与音画同步引擎。

清单原文：Cross-platform zero-FFmpeg native OS hardware video/audio decoding (Windows Media Foundation, Apple AVFoundation/VideoToolbox, Android MediaCodec, Linux GStreamer), pure-Zan RTSP H.264 & Y4M decoding, optional FFmpeg fallback, and A/V-synced playback engine

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Media`、`Zan.Media.Engine`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-media/zan.pkg`

## Zan.Messaging

**进程内类型化消息总线**

导览：进程内类型化消息总线，提供发布订阅、命令与请求响应，以及带错误路由的中间件管线。

清单原文：In-process messaging for Zan: typed channels with publish/subscribe and command semantics, request-response endpoints that keep the result type intact, and a middleware pipeline with explicit error routing - pure Zan, no reflection, no runtime type names required

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Messaging`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-messaging/zan.pkg`

## Zan.Midi

**MIDI 设备与文件**

导览：读写 MIDI 1.0 设备消息和标准 MIDI 文件。

清单原文：Cross-platform MIDI 1.0 device I/O and Standard MIDI File (SMF) codec for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Midi`、`Zan.Midi.File`、`Zan.Midi.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-midi/zan.pkg`

## Zan.Modeling

**程序化 3D 建模与预览**

导览：用代码生成 Mesh3D 几何体，检查网格并离线渲染模型预览图。

清单原文：Procedural Mesh3D shapes, mesh inspection and offline model previews

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Modeling`、`Zan.Modeling.Industrial`、`Zan.Modeling.Inspection`、`Zan.Modeling.Preview`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-modeling/zan.pkg`

## Zan.Mvc

**Web MVC 与管理后台框架**

导览：迁移中的企业级 Web MVC 与管理后台框架（含编译期路由生成、RBAC、请求/接口诊断与 ORM 集成），迁移完成前新项目建议先用 Zan.Web。

清单原文：[migration-in-progress] Enterprise Web MVC framework and admin console for Zan: controllers, ORM + cache, RBAC auth, job host, metrics, in-memory views

- 状态：迁移中
- 版本：1.1.0
- 命名空间：`Zan.Mvc`、`Zan.Mvc.Account`、`Zan.Mvc.Admin`、`Zan.Mvc.Admin.Dev`、`Zan.Mvc.Admin.Media`、`Zan.Mvc.Admin.Monitor`、`Zan.Mvc.Admin.System`、`Zan.Mvc.Admin.Wiki`、`Zan.Mvc.AdminUi`、`Zan.Mvc.Ai`、`Zan.Mvc.Api`、`Zan.Mvc.Core`、`Zan.Mvc.Dao`、`Zan.Mvc.Health`、`Zan.Mvc.Index`、`Zan.Mvc.Live`、`Zan.Mvc.Model`、`Zan.Mvc.Model.Dev`、`Zan.Mvc.Modules.Crud.Controller.Admin.Dev`、`Zan.Mvc.Modules.Crud.Engine`、`Zan.Mvc.Modules.Sys.Controller.Admin.Monitor`、`Zan.Mvc.Odbc`、`Zan.Mvc.Security`、`Zan.Mvc.Services`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-mvc/zan.pkg`

## Zan.Net

**全栈网络与通信协议**

导览：纯 Zan 全栈网络协议：TCP/UDP、托管 TLS、HTTP/1.1 & HTTP/2（含零分配快速路径）、反向代理、WebSocket、SSE、MQTT、SIP、CoAP、Modbus、NTP 与 WebDAV。

清单原文：Pure-Zan networking for Zan: TCP/UDP sockets, the managed TLS stack, HTTP/1.1 and HTTP/2 client and server, reverse proxy and forwarder, WebSocket/WSS, SSE, MQTT, CoAP, Modbus, NTP, SIP, WebDAV, ping and NIC enumeration — no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Net`、`Zan.Net.Buffers`、`Zan.Net.Coap`、`Zan.Net.Dns`、`Zan.Net.External`、`Zan.Net.Http`、`Zan.Net.Http.Client`、`Zan.Net.Http.Download`、`Zan.Net.Http.Hpack`、`Zan.Net.Http.Http2`、`Zan.Net.Http.Proxy`、`Zan.Net.Http.Simple`、`Zan.Net.Http.Typed`、`Zan.Net.Https`、`Zan.Net.Mail`、`Zan.Net.Modbus`、`Zan.Net.Mqtt`、`Zan.Net.Ntp`、`Zan.Net.Sip`、`Zan.Net.Sockets`、`Zan.Net.Sse`、`Zan.Net.Tls`、`Zan.Net.WebDav`、`Zan.Net.WebSocket`、`Zan.Net.WebSocket.Secure`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-net/zan.pkg`

## Zan.Nfc

**近场通信与智能卡**

导览：编解码 NDEF 消息，通过 PC/SC 读卡器操作智能卡。

清单原文：Cross-platform NFC NDEF codec and ISO 7816-4 / PC/SC smart card reader for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Nfc`、`Zan.Nfc.Ndef`、`Zan.Nfc.SmartCard`、`Zan.Nfc.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-nfc/zan.pkg`

## Zan.Ocr

**文字识别**

导览：解析 Tesseract TSV 识别结果，提取文本及其边界框。

清单原文：Cross-platform OCR text recognition (Tesseract TSV parser, macOS Vision probe, bounding boxes, and mock engine) for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Ocr`、`Zan.Ocr.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-ocr/zan.pkg`

## Zan.Office.Collab

**无头多文档实时协同引擎**

导览：零 GUI 依赖的多人实时协同编辑引擎（覆盖 Xlsx/Bitable/Docx/Pptx）：传输无关信封、客户端乐观同步、服务端权威 OT/LWW 房间与四级 RBAC/ABAC 脱敏。

清单原文：Headless multi-user real-time collaboration engine for Zan (Xlsx/Bitable/Docx/Pptx): transport-agnostic envelopes, optimistic client sync, authoritative OT/LWW rooms, and 4-tier RBAC/ABAC redaction — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Collab`、`Zan.Office.Collab.Persistence`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-collab/zan.pkg`

## Zan.Office.Collab.Net

**实时协同 WebSocket 服务端**

导览：零 GUI 依赖的生产级协同 WebSocket 传输层、多房间协同服务端与 WAL+快照持久化存储。

清单原文：Production WebSocket transport, multi-room collaboration server, and WAL+Snapshot persistence store for Zan.Office.Collab — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Collab.Net`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-collab-net/zan.pkg`

## Zan.Office.Core

**无头 Office 文档核心模型**

导览：零 GUI 依赖的 Office 文档核心模型：稀疏单元格/工作簿、字符串池与样式去重、撤销重做命令栈、OOXML 加密与原子版本化保存。

清单原文：Headless Office document core for Zan: sparse workbook/sheet/cell model with pooled strings and deduped styles, undo/redo command layer, OOXML Agile Crypto/CFBF, atomic versioned file save, and shared units/colors — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Core`、`Zan.Office.Core.Commands`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-core/zan.pkg`

## Zan.Office.Format

**Excel 数值格式引擎**

导览：零 GUI 依赖的 Excel 数值格式代码引擎（货币、日期时间、科学计数、分数与条件格式段）。

清单原文：Headless Excel number format code engine for Zan (0.00, #,##0, yyyy-mm-dd, [h]:mm:ss, fractions, scientific, conditional sections) — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Format`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-format/zan.pkg`

## Zan.Office.Pdf

**无头 Office 转 PDF 导出**

导览：零 GUI 依赖的 Office 转 PDF 1.4 导出器（Xlsx/Docx/Pptx → PDF），支持标准 14 字体与中日韩 CJK 字体、图片与超链接。

清单原文：Headless Office-to-PDF exporter for Zan (Xlsx/Docx/Pptx -> PDF 1.4 with Standard 14 + CJK Type0 UniGB-UCS2-H + embedded images/links) — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Pdf`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-pdf/zan.pkg`

## Zan.Office.Workflow

**办公文档自动化工作流**

导览：基于 Zan.Workflow 的无头办公自动化引擎，内置 XLSX/CSV/DOCX/PPTX/Bitable/PDF 节点执行器与预设编排模板。

清单原文：Headless office automation workflow engine on Zan.Workflow: XLSX/CSV/DOCX/PPTX/Bitable/PDF node runners, preset catalog, and Bitable automation/schema DAG bridges — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Office.Workflow`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-office-workflow/zan.pkg`

## Zan.Oss

**OSS / COS / S3 对象存储**

导览：阿里云 OSS、腾讯云 COS 与 S3 兼容对象存储接口，提供上传、下载、分片、查询与删除。

清单原文：Object storage for Zan: Aliyun OSS (V1 signature), Tencent COS (XML API signature) and S3-compatible (AWS SigV4) — put/get/head/delete, streaming get-to-file, public URL and credential check, pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Oss`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-oss/zan.pkg`

## Zan.Pdf

**PDF 文档生成**

导览：组合线条、矩形、文本与表格生成 PDF 1.4 文档，提供标准字体度量与文档元数据。

清单原文：PDF generation for Zan: composable pages with lines, rectangles and text, standard-14 font metrics for measurement and layout, tables with column widths and padding, and a PDF 1.4 writer with cross-reference table and document metadata - pure Zan, no native dependencies, no font embedding

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Pdf`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-pdf/zan.pkg`

## Zan.Pptx

**无头 PowerPoint 读写引擎**

导览：零 GUI 依赖的 OOXML PresentationML（.pptx）读写引擎，支持幻灯片、母版继承、形状、表格、图表、动画与备注。

清单原文：Headless OOXML PresentationML (.pptx) reader/writer (slides, master/layout inheritance, shapes, native tables, charts, animations, custom paths, notes) — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Pptx`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-pptx/zan.pkg`

## Zan.RabbitMQ

**RabbitMQ AMQP 客户端**

导览：异步 AMQP 0-9-1 客户端，提供交换机与队列声明、通道复用、发布确认与消息消费。

清单原文：Pure Zan asynchronous AMQP 0-9-1 client for RabbitMQ — zero external dependencies, connection tuning, channel multiplexing, exchange/queue declarations, publisher confirms, and high-throughput async consumers

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.RabbitMQ`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-rabbitmq/zan.pkg`

## Zan.Render3D

**跨平台 3D 渲染基础**

导览：跨平台 3D 渲染管线基础（D3D12 / Vulkan / Metal 3 / OpenGL）：块池显存分配、瞬态纹理别名堆、glTF 动画、Hi-Z 剔除、硬件光追（DXR 1.1/Vulkan RT）与 SVGF 降噪。

清单原文：Standalone cross-platform 3D rendering foundation for Zan (GPU viewport hook, mesh/material/camera/lighting/FBO abstractions)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Render3D.Abstractions`、`Zan.Render3D.Assets`、`Zan.Render3D.Embedding`、`Zan.Render3D.Quality`、`Zan.Render3D.Rhi`、`Zan.Render3D.Rhi.D3D12`、`Zan.Render3D.Rhi.Metal`、`Zan.Render3D.Rhi.OpenGl`、`Zan.Render3D.Rhi.Universal`、`Zan.Render3D.Rhi.Vulkan`、`Zan.Render3D.Rhi.WebGpu`、`Zan.Render3D.Software`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-render3d/zan.pkg`

## Zan.Resilience

**熔断、限流与重试韧性**

导览：调用容错与韧性工具，提供断路器状态机、令牌桶限流与可配置退避重试策略。

清单原文：Resilience and fault-tolerance policies for Zan: CircuitBreaker state machine, TokenBucketRateLimiter, and RetryStrategy — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Resilience`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-resilience/zan.pkg`

## Zan.Resources

**应用与游戏资源打包**

导览：应用与游戏资源包构建与只读加载工具，支持统一资源索引与发布打包。

清单原文：Resource packs for Zan: build and read bundled asset packs (ResourcePack/ResourcePackWriter) — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Resources`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-resources/zan.pkg`

## Zan.Scripting

**进程内 Lua 5.3/5.4 脚本**

导览：在进程内嵌入 Lua 5.3/5.4 脚本引擎，提供强类型值互操作封装与按需发布驱动。

清单原文：In-process Lua 5.3/5.4 embedding for Zan (Lua/LuaValue) with the cross-platform native driver bundle — drivers auto-bundle on --publish

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Scripting`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-scripting/zan.pkg`

## Zan.Sdk.Core

**商业 SDK 公共传输基座**

导览：全系列商业 SDK 共享传输基座：池化 HTTP 传输、二进制安全 multipart、RFC 3986 表单编解码与容错 JSON 转换。

清单原文：Shared foundation for Zan ecosystem SDK packages: binary-safe multipart builder, RFC 3986 form/query codec, and tolerant JSON coercion helpers

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Sdk.Core`、`Zan.Sdk.Core.Http`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-sdk-core/zan.pkg`

## Zan.Sdk.Hikvision

**海康威视安防与工业视觉 SDK**

导览：海康威视安防与工业视觉 SDK：零 DLL 纯 Zan ISAPI/AlertStream、Artemis、SADP、RTSP/H.264、GigE Vision 及 HCNetSDK/MVS 绑定。

清单原文：Hikvision SDK for Zan (Zero-DLL ISAPI/AlertStream, Artemis, SADP, RTSP/H264, GigE Vision GVCP/GVSP, plus HCNetSDK & MVS bindings)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Sdk.Hikvision`、`Zan.Sdk.Hikvision.Artemis`、`Zan.Sdk.Hikvision.Discovery`、`Zan.Sdk.Hikvision.GigEVision`、`Zan.Sdk.Hikvision.HCNet`、`Zan.Sdk.Hikvision.Isapi`、`Zan.Sdk.Hikvision.Mvs`、`Zan.Sdk.Hikvision.Rtsp`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-sdk-hikvision/zan.pkg`

## Zan.Sdk.Steam

**Steam 网页接口 SDK**

导览：Steam Web API 的 Zan 接入 SDK，供游戏服务端与工具链调用平台能力。

清单原文：Steam API SDK for Zan

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Sdk.Steam`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-sdk-steam/zan.pkg`

## Zan.Security

**国密 SM2/3/4、JWT 与加密**

导览：现代密码算法、AES-GCM 融合加速、国密 SM2/SM3/SM4、X.509 证书、JWT 与一次性口令（TOTP）。

清单原文：Pure-Zan cryptography for Zan: AES/SHA/MD5/HMAC/HKDF/PBKDF2/Keccak256, RSA/ECDSA/Secp256k1/Curve25519/BigInt, the Chinese national SM2/SM3/SM4 suites, X.509 certificates, JWT and OTP — no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Security`、`Zan.Security.Cryptography`、`Zan.Security.Permissions`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-security/zan.pkg`

## Zan.SerialPort

**串口通信**

导览：通过 RS-232 或 USB 转 TTL 串口与设备通信。

清单原文：Cross-platform serial port (RS-232 / USB-TTL) communication for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.SerialPort`、`Zan.SerialPort.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-serialport/zan.pkg`

## Zan.Snmp

**SNMP 网络管理**

导览：通过 SNMP v1/v2c 读取、设置和遍历设备管理信息。

清单原文：Pure-Zan SNMP v1/v2c ASN.1 BER codec, MIB client (GET/GETNEXT/SET/WALK), UDP transport, and mock agent

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Snmp`、`Zan.Snmp.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-snmp/zan.pkg`

## Zan.Speech

**语音合成**

导览：调用操作系统的语音合成服务朗读文本。

清单原文：Cross-platform system Text-to-Speech (TTS) synthesis for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Speech`、`Zan.Speech.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-speech/zan.pkg`

## Zan.Ssh

**SSH 协议客户端**

导览：纯 Zan SSH 协议客户端，提供主机密钥核验、密码与公钥认证及远程命令执行通道。

清单原文：SSH for Zan: RFC 4251 wire codec, RFC 4253 binary packet protocol with AES-GCM, version exchange, algorithm negotiation, curve25519-sha256 key exchange (RFC 8731), host key fingerprints and known_hosts verification, password/publickey authentication and exec channels - pure Zan, reuses Zan.Security crypto primitives

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Ssh`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-ssh/zan.pkg`

## Zan.Tensor

**多维张量计算**

导览：多维张量、逐元素与矩阵运算，以及归一化与激活函数，预留可插拔计算后端接口。

清单原文：Tensor primitives for Zan: multi-dimensional row-major tensors, element-wise and matrix operations, normalization/activation kernels, and a pluggable compute-backend seam for GPU acceleration — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Tensor`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-tensor/zan.pkg`

## Zan.Testing

**单元测试、夹具与模拟桩**

导览：单元测试框架，提供断言、测试发现与运行器、数据夹具与模拟桩。

清单原文：Comprehensive unit testing framework for Zan: assertions, test runner, data fixtures and mock stubs

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Testing`、`Zan.Testing.Fixtures`、`Zan.Testing.Mocks`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-testing/zan.pkg`

## Zan.Text

**正则、Markdown 与中文文本处理**

导览：Markdown 渲染、拼音与 GBK 编码、正则表达式及模糊匹配等文本处理工具（BM25 检索位于 Zan.Data）。

清单原文：Text processing for Zan: Markdown renderer, pinyin conversion with bundled data table, CP936/GBK codec, fuzzy matching, text templates and tables, and the regex engine — no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Text`、`Zan.Text.CodePage`、`Zan.Text.Html`、`Zan.Text.RegularExpressions`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-text/zan.pkg`

## Zan.TextLayout

**无头流式排版引擎**

导览：零 GUI 依赖的流式文本排版引擎：外部字体度量注入、CJK 避头尾折行、段落缩进制表与防孤寡分页。

清单原文：Headless stream text layout engine for Zan: injected font metrics, greedy word wrap + CJK kinsoku breaking, paragraph alignment/indents/tabs, widow/orphan & keep-with-next pagination — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.TextLayout`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-textlayout/zan.pkg`

## Zan.Usb

**USB HID 设备**

导览：枚举 USB HID 设备，解析描述符并读写报告。

清单原文：Cross-platform USB HID device enumeration, report I/O, and HID descriptor parsing for Zan

- 状态：源码可用
- 版本：0.1.0
- 命名空间：`Zan.Usb`、`Zan.Usb.Hid`、`Zan.Usb.Testing`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-usb/zan.pkg`

## Zan.Validation

**声明式数据校验**

导览：声明式校验工具，提供规则链、嵌套对象校验与错误聚合，支持 JSON 或文本错误输出。

清单原文：Declarative validation for Zan: rule chains, error aggregation, nested validation and JSON/text error views — compile-time bound property getters, zero runtime reflection

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Validation`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-validation/zan.pkg`

## Zan.Web

**原生 Web 服务内核**

导览：高性能原生 Web 服务框架：路由、控制器、请求上下文、视图、静态文件、权限限流、GEO 协议件与阶段级 RequestProfiler 请求诊断。

清单原文：Server web framework for Zan: WebApp/WebHost, Router, Controller and HTTP attributes, HttpContext, view rendering, validation, static files, API docs, menus, CSRF/rate-limit/permission plumbing, and WebSocket sessions — pure Zan, no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Web`、`Zan.Web.Docs`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-web/zan.pkg`

## Zan.Web3

**以太坊签名、ABI 与 RPC**

导览：以太坊应用协议工具：地址、交易与账户签名、RLP 序列化、合约 ABI 编解码与 JSON-RPC 客户端。

清单原文：Pure-Zan Web3 & Ethereum application protocol suite: EIP-55 Address, EIP-1559 Transactions, Account/Wallet signing, RLP serialization, ABI contract codec, and JSON-RPC 2.0 client tooling (built on Zan.Security)

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Web3.AccountAbstraction`、`Zan.Web3.Chains`、`Zan.Web3.Contracts`、`Zan.Web3.Dex`、`Zan.Web3.Encoding`、`Zan.Web3.Rpc`、`Zan.Web3.Types`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-web3/zan.pkg`

## Zan.Workflow

**无头 DAG 工作流运行时**

导览：零 GUI 依赖的 DAG 工作流运行时（ZanWorkflowGraph v1 IR）：可插拔节点执行器、哈希缓存断点续跑、拓扑调度与 SSE 流式事件。

清单原文：Headless zero-GUI DAG workflow runtime for ZanWorkflowGraph v1 IR: pluggable node runners, deterministic hash cache resume, topological scheduling, and SSE event streaming

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Workflow`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-workflow/zan.pkg`

## Zan.Xlsx

**无头 Excel 读写与公式引擎**

导览：零 GUI 依赖的 OOXML SpreadsheetML（.xlsx）读写与完整公式引擎（词法/求值/依赖图/动态数组/表/透视表）。

清单原文：Headless OOXML SpreadsheetML (.xlsx) reader/writer + formula engine (parser, evaluator, dependency graph, dynamic arrays, tables, pivots) over Zan.Office.Core — zero GUI dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Xlsx`、`Zan.Xlsx.Formula`、`Zan.Xlsx.Paging`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-xlsx/zan.pkg`

## Zan.Xml

**零 DOM 磁带 XML 引擎**

导览：高性能零 DOM 磁带模型（Tape）与树导航 XML 引擎，结合 Vector128 SIMD 扫描实现紧凑与格式化输出。

清单原文：XML DOM for Zan: recursive-descent parser (entities, CDATA, comments, PI, DOCTYPE), tree navigation with prefix-tolerant name lookup, and a compact/pretty writer with full round-trip — no native dependencies

- 状态：源码可用
- 版本：1.0.0
- 命名空间：`Zan.Xml`
- 许可：MIT
- 清单来源：`github:joyspinch/zan-xml/zan.pkg`

## 核实来源

`packages/*/zan.pkg`（构建时读取）；详细使用方式和限制以同包 `README.md` 与源码为准。

返回[文档目录](index.md) · [AI 使用说明](ai.md)
