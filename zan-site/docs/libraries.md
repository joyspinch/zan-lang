# 标准库与扩展库：全栈源码生态导览

核实日期：**2026-12-09**。本文依据当前标准库、**88 个第一方扩展包**清单、README 与关键源码整理。完整包名、版本、实际命名空间与许可证请检索[扩展包完整目录](packages.md)。

## 三层能力体系与精确命名空间裁剪

| 层次 | 提供方式 | 典型内容 |
| --- | --- | --- |
| 编译器内建 | 编译器与微运行时 | 基础类型、`string` 成员、`Console`、`List<T>`、`Dictionary<K,V>`、`StringBuilder`、`Task`、`Span<T>` |
| 核心标准库（`stdlib/`） | SDK 随附 `.zan` 源码 | 文件与路径、编码、基础集合、协程/线程同步、`Vector128/256` SIMD、依赖注入与原生互操作 |
| 扩展包生态（`packages/`） | 88 个源码包 + 按需原生驱动 | 138 控件原生 GUI、GPU 3D/CAD、无头 Office 套件与协同、全栈网络/Web、多数据库与 ZanDb、AI/RAG、游戏与商业 SDK |

**按 `using` 精确裁剪（零级联吞并）**：`using X;` 只加载声明精确 `namespace X;` 的文件，**绝不隐式拉入 `X.Y` 后代命名空间或无关模块**。标准库与扩展包全部按功能细分子命名空间，用到哪块才编哪块——例如微信 SDK（`Zan.Sdk.Wechat`）将 213 个 API 与 5326 个模型隔离到 131 个子域，仅引用所需接口时不会把全包拖进构建。

> 注意：部分扩展包沿用 `System.*` 命名空间（如 `Zan.Net` 的 `System.Net.Http.Client`、`Zan.Data` 的 `System.Data.Search`），以 `System` 开头不表示它属于 .NET，也不必都在 `stdlib/` 目录里；包名与源码 `namespace` 声明需分别核对。

## 常见包与命名空间速查

| 包或来源 | 核对后的典型命名空间 | 核心用途 |
| --- | --- | --- |
| 标准库 | `System.IO`、`System.Threading` | 文件读写、协程/通道、同步与 SIMD |
| `Zan.Gui` / `Zan.Gui.Markup` | `Gui`、`Gui.Widget`、`Gui.Markup` | 138 个原生控件、HTML/CSS 声明式界面、Form 与 Nav 路由 |
| `Zan.Render3D` / `Zan.Gui.Cad` | `Render3D`、`Gui.Cad` | D3D12/Vulkan/Metal 3 3D 渲染（含光追）与 2D/3D CAD |
| `Zan.Xlsx` / `Zan.Docx` / `Zan.Pptx` | 见[包目录](packages.md) | 零 GUI 无头 Excel 公式引擎、Word、PPT、多维表与 PDF 导出 |
| `Zan.Net` | `System.Net.Http.Client`、`System.Net.Mqtt` 等 | HTTP/1.1+2、TLS、WS、SSE、MQTT、SIP、CoAP、Modbus |
| `Zan.Web` | `System.Web` | 原生 Web 内核、路由、控制器、GEO 与 `RequestProfiler` |
| `Zan.Data` | `System.Data.*`、`System.Data.Search` | SQLite/MySQL/PG/MSSQL/Redis、ORM、ZanDb 与 BM25 检索 |
| `Zan.Json` / `Zan.Xml` / `Zan.Formats` | `System.Json`、`Zan.Xml`、`Zan.Formats.Csv` | JSON Schema/Path/Patch、零 DOM 磁带 XML、CSV/YAML/TOML/Protobuf |
| `Zan.Ai` | `Ai`、`Ai.Rag` | 模型客户端、流式工具调用、向量与 RAG 检索 |
| `Zan.Game` + 玩法包 | `Game.*` | 固定步长帧循环、ARPG/卡牌/棋盘/撤离射击/塔防/工厂/放置 |

```zan-fragment
using System.IO;
using System.Net.Http.Client;
using System.Json;
using Gui;
using Gui.Widget;
```

## 原生 GUI、2D/3D 图形与媒体

### 1. 原生桌面与跨端 GUI（`Zan.Gui` + `Zan.Gui.Markup`）

- **138 个保留式原生控件**：覆盖表单、布局、树、数据表、图表、代码编辑器、工作台停靠、可视化设计器与工业 HMI/SCADA，全控件带有编译期静态 `Kind()`。
- **硬件加速 2D 管线**：Windows 新增原生 **D3D12 2D 后端**（双源 ClearType 抗锯齿、DXBC 缓存、`Present1` 脏矩形局部提交），配合 2D MSDF 矢量字形、彩色字形图集按需分配、损伤帧服务 `DamageTracker` 与动画追踪 `AnimTracker`，大幅压降 CPU/GPU 与显存占用。
- **现代 HTML/CSS 声明式界面**：由独立包 `Zan.Gui.Markup` 提供 `Gui.Html.Load`、`<include>` 片段组合、现代 CSS（`@layer`、`light-dark()`、`env()`）、双向 `Binding<T>`、声明式列表 `<template data-for>` 与条件显示 `data-if`、嵌套 `Nav` 路由守卫、`UiBackgroundScope`、标题栏皮肤与多语言切换，以及七平台统一异步原生文件对话框。
- **内置调试与测试**：自带独立服务化 **`GuiDevTools`** 审查浮层（支持 CSS 级联命中追踪）与无头自动化测试框架 **`Zan.Gui.Testing`**（`UiDriver`）。
- **模块化浏览器与专业控件**：按需引入 `Zan.Gui.WebView`（WebView2/WKWebView/WebKitGTK）、`Zan.Gui.Cef`、`Zan.Gui.Firefox`，以及 `Zan.Gui.Charts`、`Zan.Gui.DataTable`、`Zan.Gui.CodeEditor`、`Zan.Gui.Designer`、`Zan.Gui.Workplace`、`Zan.Gui.Workflow`（无限画布工作流编辑器）。

```zan-fragment
// 来自 packages/Zan.Gui.Markup/src/Gui/Markup/Html/Html.zan
Control root = Html.Load(app, html, handlers, baseDir);
```

> `Gui.Html.Load` 是运行期将声明式 HTML/CSS 投影为原生控件树的轻量引擎（非完整浏览器 JS 引擎），发布时可用 `--embed` 将模板嵌入二进制。需要运行任意网页与 JS 时请引入 `Zan.Gui.WebView` / `Cef` / `Firefox`。

### 2. 跨平台 3D 渲染、CAD 与免 FFmpeg 媒体

- **`Zan.Render3D`**：跨平台 3D 渲染管线（**D3D12 / Vulkan / Metal 3 / OpenGL**），具备单帧统一命令列表合批、磁盘着色器与管线缓存、块池显存子分配器与瞬态纹理别名堆（SSAO/SSR/Post 显存减半）、持久映射零每帧堆分配、BC1–BC7/DDS 纹理池 + 16x 各向异性过滤、glTF 动画与三帧并行环、GPU Hi-Z 深度金字塔遮挡剔除 + Multi-Draw-Indirect、Async Compute 队列、Froxel 体积光 + WBOIT，以及 **DXR 1.1 / Vulkan 硬件光追 + SVGF 时空降噪**。
- **`Zan.Gui.Cad`**：跨平台 GPU 加速 2D 工程制图与 3D B-Rep 实体/装配 CAD 引擎。
- **`Zan.Media` + `Zan.Gui.Media`**：免 FFmpeg 原生操作系统硬件音视频解码（Media Foundation / AVFoundation / MediaCodec / GStreamer）、纯 Zan RTSP H.264 解码与音画同步播放控件。

## 无头 Office 套件与多人实时协同（Zero-GUI）

Zan 提供一整套**零 GUI 依赖、纯 Zan 实现**的办公文档处理与协同引擎，可在 Linux 服务端容器、CLI 批处理或桌面应用中直接运行，无需安装微软 Office 或无头浏览器：

| 包 | 核心能力 |
| --- | --- |
| `Zan.Office.Core` / `Zan.Office.Format` | 稀疏工作簿/单元格模型、字符串池与样式去重、撤销重做、OOXML 加密、Excel 数值格式引擎 |
| `Zan.Xlsx` | `.xlsx` 读写 + 完整公式引擎（解析、求值、依赖图、动态数组、表格、数据透视表） |
| `Zan.Docx` / `Zan.Pptx` | `.docx`（含 Markdown/RTF、三级样式、页眉页脚、批注、OMML 公式）与 `.pptx`（母版继承、形状、图表、动画） |
| `Zan.Bitable.Core` | 多维表格引擎：强类型模式、关联/查找/汇总、跨字段公式、筛选分组与 `.zbit`/`.xlsx` 桥接 |
| `Zan.Office.Pdf` / `Zan.TextLayout` | 无头 Xlsx/Docx/Pptx → PDF 1.4 导出（支持 CJK 中日韩字体与图片链接）与流式 CJK 避头尾排版 |
| `Zan.Office.Collab` + `Zan.Office.Collab.Net` | 多人实时协同引擎（OT/LWW 权威房间、四级 RBAC/ABAC 脱敏、WebSocket 服务端 + WAL 快照） |
| `Zan.Workflow` / `Zan.Office.Workflow` | 零 GUI DAG 工作流运行时（哈希缓存断点续跑、拓扑调度、SSE 流式事件）与办公文档自动化节点 |

## 网络协议、Web 服务与工作流

- **`Zan.Net`**：纯 Zan 实现的全栈网络通信库，覆盖 TCP/UDP、托管 TLS、HTTP/1.1 & HTTP/2（含零分配快速路径）、反向代理与连接池、WebSocket、SSE、MQTT、SIP 语音呼叫、CoAP、Modbus、NTP 与 WebDAV；另配 `Zan.Ssh`、`Zan.Kafka`、`Zan.RabbitMQ`。
- **`Zan.Web`**：原生 Web 服务内核（路由、控制器、`HttpContext`、视图、静态文件、权限限流、GEO 协议件与阶段级 **`RequestProfiler`** 请求耗时/CPU/分配/await 追踪），可搭配 `Zan.Hosting`、`Zan.Jobs`、`Zan.Caching`、`Zan.Resilience`、`Zan.Validation`、`Zan.Mapping`、`Zan.Messaging`。
- **`Zan.Mvc`**：建立在 `Zan.Web` 之上的企业级 MVC 与管理后台框架（含编译期路由生成、RBAC、监控与接口诊断）；其当前 README 仍标为“迁移中”，新项目建议优先评估 `Zan.Web` 直连方案。

## 数据库、存储与高性能格式

- **`Zan.Data`**：统一连接与池化接口，涵盖 **SQLite、MySQL、PostgreSQL、SQL Server、ODBC、Redis**（强类型自动池化）、**ORM**、**BM25 全文检索（`System.Data.Search`）** 以及纯 Zan 嵌入式持久化引擎 **`ZanDb`**（WAL + 快照 + 崩溃恢复）。
- **高性能数据格式**：`Zan.Json`（Schema 2020-12 / JSONPath / JSON Patch）、`Zan.Xml`（零 DOM 磁带模型 + Vector128 SIMD 扫描）、`Zan.Formats`（CSV / YAML / TOML / BSON / CBOR / MessagePack / Protobuf wire）、`Zan.DataFrame`（列式分析）、`Zan.Tensor`（多维张量）。

## AI 应用、游戏与商业 SDK

- **`Zan.Ai`**：大模型客户端、流式事件、Embeddings、文档分块、RAG（独立隔离于 `Ai.Rag`）、重排、记忆与工具调用/MCP 客户端，无需依赖外部 Web 服务框架，桌面、CLI 或服务端直接集成。
- **游戏生态**：`Zan.Game` 固定步长帧循环与无头逻辑架构，搭配 7 大玩法组件包（`Arpg` / `Board` / `Cards` / `Extraction` / `Factory` / `Idle` / `Tactics`）与 `Zan.Resources`。
- **商业、安防与系统集成**：共享池化传输基座 `Zan.Sdk.Core`，上承 `Zan.Sdk.Wechat`（微信全场景，131 子域隔离）、`Taobao`、`Alimama`、`OceanEngine`（巨量引擎）、`Jd`、`Jushuitan`（聚水潭）、`Hikvision`（海康威视 ISAPI/RTSP/GigE Vision）、`Steam`，外加国密 `Zan.Security`（SM2/3/4、AES-GCM 融合加速）、`Zan.Oss`、`Zan.Web3`、`Zan.AppUpdate` 与 `Zan.Scripting`（嵌入式 Lua）。

## 查找与选用流程

1. 在[完整包目录](packages.md)或通过 MCP `pkg_search(query)` 定位候选包。
2. 核对包的 `zan.pkg`、README、许可证（例如 `Zan.Commercial` 为实验性专有许可）与目标平台原生依赖。
3. 写入精确的 `using` 命名空间，并把应用自身全部 `.zan` 源文件（或 `src/` 目录）交给 `zanc` 编译。
4. 在目标平台实际运行验收。

## 核实来源

- `packages/*/zan.pkg`、`packages/*/README.md`：88 个第一方包清单、命名空间与成熟度。
- `packages/Zan.Gui/README.md`、`packages/Zan.Gui.Markup/src/Gui/Markup/Html/Html.zan`：138 控件 GUI 与声明式标记装载。
- `packages/Zan.Render3D/`、`packages/Zan.Xlsx/`、`packages/Zan.Office.Collab/`、`packages/Zan.Media/`、`packages/Zan.Workflow/`：3D、无头 Office、媒体与工作流实现。
- `packages/Zan.Web/README.md`、`packages/Zan.Mvc/README.md`、`packages/Zan.Data/README.md`、`packages/Zan.Ai/README.md`：服务端、数据库与 AI 能力。
- `AGENTS.md` §18：按导入精确裁剪规则。
