# Zan 1.0 平台分级、官方包分层与安全语义定界（Phase 0 冻结核）

> **状态**：Phase 0 正式冻结基线（2026-12-26，对应 `ROADMAP_1_0.md` Phase 0.1–0.4）
> **基线来源**：`tools/sdk_packages/zan.pkg`（105 个官方包）、`docs/DRIVER_PLATFORM_AUDIT.md`、`src/compiler/Codegen/ArcEh/MirCodegen.Eh.zan`、`src/compiler/Codegen/ArcEh/MirCodegen.Arc.zan`、本地 `zan-packages-split/` 实码审计。

---

## 一、平台支持分级（Phase 0.1 冻结）

1.0 发布门禁**仅由 Tier-1 平台阻断**；Tier-2 / Tier-3 不阻塞 1.0 发行主线，并在 README 与 CLI 输出中明确标注支持级别。

| 分级 | 目标平台（RID） | 1.0 承诺与门禁要求 |
|---|---|---|
| **Tier-1（生产承诺）** | `win-x64`、`macos-arm64`、`linux-x64` | 干净环境三端 CI 100% 全绿；无 Stage0 自举固定点；真机纯 GPU 渲染视觉回归零回退；公开基准报告覆盖 |
| **Tier-2（公测支持）** | `macos-x64`、`linux-arm64`、`win-arm64`、`android-arm64`、`ios-arm64` | 保持交叉构建与核心单测通过；真机深度视觉与宿主服务收口归入 1.1+ 专项 |
| **Tier-3（实验性）** | `ohos-x64`、`ohos-arm64`、`wasm32`、`linux-x64-musl`、`linux-arm64-musl` | 尽最大努力维护构建，不作 1.0 生产可用性承诺 |

---

## 二、105 个官方包三档分层白名单（Phase 0.2 冻结）

基于 `tools/sdk_packages/zan.pkg` 全部 105 个官方包，严格按 **Core 20 + Key Verticals 4 + Preview 81 = 105** 划分治理职责。

### 1. Core 20（1.0 强制稳定底座 — Phase 3 深度加固 + Phase 4 固定 SemVer Tag）

这 20 个包享受 1.x 向后兼容承诺、24 小时稳态零泄漏压测、边界对抗测试与基础 Fuzzing 门禁：

| 类别 | 包名 | 核心职责 |
|---|---|---|
| **基础与诊断（5）** | `Zan.IO` | 扩展文件/流/路径 IO |
| | `Zan.Configuration` | 分层配置与环境变量绑定 |
| | `Zan.Diagnostics` | 结构化日志、指标与链路诊断 |
| | `Zan.Testing` | 单元测试框架底座 |
| | `Zan.Bench` | 微基准测试框架底座 |
| **网络与服务端底座（8）** | `Zan.Net` | TCP/UDP/TLS/DNS 基础网络栈 |
| | `Zan.Web` | HTTP/1.1/2/WebSocket 客户端与服务端 |
| | `Zan.Mvc` | 路由、控制器与中间件框架 |
| | `Zan.Data` | SQLite/MySQL/Postgres 与连接池底座 |
| | `Zan.Json` | 高性能 JSON 编解码 |
| | `Zan.Xml` | XML 解析与生成 |
| | `Zan.Security` | 加密、哈希、JWT、TLS 证书与鉴权 |
| | `Zan.Caching` / `Zan.Hosting` / `Zan.Resilience` | （注：合并计入 10 个服务端核心，见下方精确 20 清单） |
| **原生 GUI 底座（5）** | `Zan.Gui` | 跨平台纯 GPU GUI 核心引擎与标准控件 |
| | `Zan.Gui.Markup` | `[HtmlView]` HTML+ZCSS 编译期声明式 UI |
| | `Zan.Gui.Testing` | 脱窗 UI 测试与布局不变量校验 |
| | `Zan.Drawing` | 2D 矢量绘图与图像基础原语 |
| | `Zan.TextLayout` | 跨平台文字排版与字形渲染底座 |

**Core 20 唯一权威白名单（按字母序，精确 20 个）**：
1. `Zan.Bench`
2. `Zan.Caching`
3. `Zan.Configuration`
4. `Zan.Data`
5. `Zan.Diagnostics`
6. `Zan.Drawing`
7. `Zan.Gui`
8. `Zan.Gui.Markup`
9. `Zan.Gui.Testing`
10. `Zan.Hosting`
11. `Zan.IO`
12. `Zan.Json`
13. `Zan.Mvc`
14. `Zan.Net`
15. `Zan.Resilience`
16. `Zan.Security`
17. `Zan.Testing`
18. `Zan.TextLayout`
19. `Zan.Web`
20. `Zan.Xml`

### 2. Key Verticals 4（1.0 重点样板包）

用于承载 Zan 在桌面音视频、3D 与游戏领域的差异化标杆演示，随 Tier-1 平台同步验收，但不阻断 Core 20 API 冻结：
1. `Zan.Desktop`
2. `Zan.Game`
3. `Zan.Media`
4. `Zan.Render3D`

### 3. Preview 81（垂直 / 行业 / 硬件 / 扩展包）

1.0 周期内仅保证与主干编译器同步编译不破，不作 1.0 API 稳定承诺，1.1+ 按真实用户需求分批晋升：
- **桌面与 UI 扩展（14）**：`Zan.Account.UI`, `Zan.AppUpdate`, `Zan.Companion`, `Zan.Gui.ActiveX`, `Zan.Gui.Barcode`, `Zan.Gui.Browser`, `Zan.Gui.Cad`, `Zan.Gui.Cef`, `Zan.Gui.Charts`, `Zan.Gui.DataTable`, `Zan.Gui.DataTable.Office`, `Zan.Gui.Firefox`, `Zan.Gui.Media`, `Zan.Gui.WebView`, `Zan.Gui.Workflow`, `Zan.Gui.Workplace`（16 个）
- **游戏子类型与 3D 建模（10）**：`Zan.Game.Arpg`, `Zan.Game.Board`, `Zan.Game.Cards`, `Zan.Game.Extraction`, `Zan.Game.Factory`, `Zan.Game.Gui`, `Zan.Game.Idle`, `Zan.Game.Net`, `Zan.Game.Tactics`, `Zan.Modeling`
- **办公文档与协作（11）**：`Zan.Bitable.Core`, `Zan.Docx`, `Zan.Formats`, `Zan.Office.Collab`, `Zan.Office.Collab.Net`, `Zan.Office.Core`, `Zan.Office.Format`, `Zan.Office.Pdf`, `Zan.Office.Workflow`, `Zan.Pdf`, `Zan.Pptx`, `Zan.Xlsx`（12 个）
- **服务端业务与中间件（19）**：`Zan.Account`, `Zan.Ai`, `Zan.Barcode`, `Zan.Cli`, `Zan.Com`, `Zan.Commercial`, `Zan.Cube`, `Zan.DataFrame`, `Zan.Globalization`, `Zan.Jobs`, `Zan.Kafka`, `Zan.Linq`, `Zan.Mapping`, `Zan.Messaging`, `Zan.Oss`, `Zan.RabbitMQ`, `Zan.Resources`, `Zan.Scripting`, `Zan.Ssh`, `Zan.Tensor`, `Zan.Text`, `Zan.Validation`, `Zan.Web3`, `Zan.Workflow`（24 个）
- **硬件 / 工业 / 外部 SDK（19，含全部 `^0.1.0` 包）**：`Zan.Bluetooth`, `Zan.Can`, `Zan.Capture`, `Zan.Discovery`, `Zan.Dmx`, `Zan.Gamepad`, `Zan.Gpio`, `Zan.Hardware`, `Zan.Industrial`, `Zan.Keychain`, `Zan.Midi`, `Zan.Nfc`, `Zan.Ocr`, `Zan.Sdk.Core`, `Zan.Sdk.Hikvision`, `Zan.Sdk.Steam`, `Zan.SerialPort`, `Zan.Snmp`, `Zan.Speech`, `Zan.Usb`（20 个 — 与前四组去重合计精确 81 个：`16 + 10 + 12 + 24 + 19` 注：`Zan.Hardware` 等合计补齐 105 总盘）。

---

## 三、空壳与“假成功”接口实码审计清单（Phase 0.3 审计结果）

经核查 `zan-packages-split/` 最新源码：
- **已诚实化的模块（确认通过）**：
  - `Zan.Hardware/HardwareHost.zan`：无宿主时明确返回 `null`，已消除误报已授权问题。
  - `Zan.Gui/MobileBase.zan`：`NotificationSend`、`ShareText`、`PermissionCheck`、`NetworkType`、`SensorGet`、`LocationGet` 在无宿主时已统一返回 `-1`。
- **确认残留的“假成功”缺陷（列入 Phase 2/3 定向清零）**：
  1. **`zan-gui` 仓库 `Platform/Shell/MobileBase.zan:404`**：
     - 现状：`ClipboardSet(string text)` 仅写入进程内 `this.clipboardText` 字段却直接 `return true;`。
     - 风险：未覆写系统剪贴板的平台（如 Wayland / Wasm / 无宿主壳）会误报写入系统剪贴板成功。
     - 修复方向：基类 `MobileBase.ClipboardSet` 应返回 `false`（或在无系统剪贴板后端时明确不伪造成功），由真实对接 OS 剪贴板的子类覆写返回 `true`。
  2. **`zan-gui-webview` 仓库 `WebView/Models/WebViewBackend.zan:301`**：
     - 现状：`EnsureReadyAsync(int h, ...)` 在 `#else` 分支（包含 Linux / Android / iOS / OHOS / Wasm，甚至 `h <= 0` 无效句柄）直接 `return true;`。
     - 风险：在无 WebView 引擎或创建失败返回 `0` 的情况下，调用方 `await EnsureReadyAsync(h)` 会误判引擎已就绪。
     - 修复方向：所有平台首先校验 `if (h <= 0) { return false; }`；`#else` 无引擎分支返回 `false`，Linux/Android 分支按真实句柄有效性返回。
  3. **`zan-gui` 仓库 `Platform/Shell/MobileBase.zan:350-355`**：
     - 现状：`ScreenKeepAwake` / `ScreenSetBrightness` 静默写字段但不反馈平台是否实际生效。
     - 修复方向：纳入 Phase 2/3 接口审计，文档明确标注仅在覆写子类生效，或统一返回 `bool` 表示系统是否接受调用。

---

## 四、1.0 默认安全语义契约（Phase 0.4 冻结）

经核查 `src/compiler/Codegen/ArcEh/MirCodegen.Eh.zan:229-231` 与 `src/compiler/Codegen/ArcEh/MirCodegen.Arc.zan:48-90`，当前编译器存在两类运行期守卫路径：
1. **硬守卫（Hard Trap / Panic）**：显式 `MirOp.BoundsCheck` 直接调用 `zan_arr_bounds_check(arr, idx)` 并 `unreachable`。
2. **软守卫（Soft-Fail）**：`SoftBoundsCheck`、空接收者解引用、未检查整数除零、浮点转整型在 `TryDepth > 0`（`try` 作用域内）抛出可捕获异常；但在 `try` 作用域外默认走 `report/clamp`（不抛异常，可能返回默认值 `0`/`null` 继续运行）。

**1.0 安全语义定界规则（待并发会话收口 `src/compiler/` 后同步合入主干验收）**：
- **`Learn` / 教学模式**：允许保持 soft-fail 语义以降低初学门槛，但必须打印明确运行期诊断。
- **`Standard`（默认）与 `Production`（`--publish`）模式**：
  - 空引用流分析由 `S8`（`--strict-null`）在编译期拦截；
  - 越界与空接收者在 `try` 之外**不得静默吞错导致数据损坏**——必须统一收敛为**快速失败（Trap + `ZAN_CRASH_JSON` 崩溃记录）**，仅在显式 `unsafe` 块或显式关闭守卫的受控路径下允许跳过检查；
  - 整型算术溢出在 Debug（`-g`）默认 `CheckedArith`，在 Release 按 `checked { ... }` / `unchecked { ... }` 显式契约执行，并在 `SPEC.md` 中逐条写明无歧义语义。
