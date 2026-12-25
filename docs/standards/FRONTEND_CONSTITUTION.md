# Zan 前端与互动标准（FRONTEND_CONSTITUTION）

版本：`v1.1` | 状态：现行有效 | 唯一真源：`zan-lang/docs/standards/FRONTEND_CONSTITUTION.md`（经 `scripts/sync_standards.py` 同步至 `ZanAgent/docs/standards/`）  
配套基准：《Zan 工程总纲标准 v2.2》与 `CONSTITUTION.md`

本文件统一约束 **Web（`Zan.Web` 与前后端分离前端）**、**Zan.Gui 桌面端** 与 **Game 互动/游戏** 三条前端与渲染线的目录骨架、视觉标尺、契约对齐、交互质量与机检门禁。

---

## 1. 三线共通底线与标准目录骨架

- **1.1 编译路径唯一化（严格单路径，禁设系统 `/tmp` 备选）**：所有构建产物与中间缓存一律严格固定在当前项目相对路径下的单个 `build/` 目录内。严禁跳至系统 `/tmp`，严禁新建 `build2`、`old/`、`bak/`、`test_*`、`probe_*` 等并行或嵌套垃圾子目录；中间产物原地覆盖复用。
- **1.2 探针同域生命周期**：严禁在项目根目录与 `src/` 散落临时探针，严禁跨去系统 `/tmp`。长期回归探针直入 `tests/`；一次性临时验证固定放入 `build/_probe/`（原地覆盖复用，跑完即删）。
- **1.3 目录容量硬阈值**：单个源码目录超过 **12–15 个源码文件**时，必须按业务域或职责子层拆分子目录。严禁建立 `Utils/`、`Helpers/`、`Common/` 等无边界大杂烩目录。
- **1.4 日常快检与线程隔离**：日常改动优先 `--check-only`；严禁在主线程或渲染线程执行阻塞 I/O、文件读写、SQL 与网络请求，耗时任务经后台执行后用 `app.Post` 安全回填并核对取消与窗口寿命。
- **1.5 零泄漏与收工清场**：句柄、纹理、缓冲与连接统一 `using` / `Dispose()`，交付必过 `--arc-guard --check-leaks`；收工清净 `build/_probe/` 与无用截图日志，确认 `git status` 零垃圾。

### 前端三线唯一标准目录树骨架

```text
Web (Zan.Web / SPA)        Zan.Gui (桌面端)            Game (互动 / 游戏)
src/                       src/                       src/
├── Pages/<Domain>/        ├── Views/<Domain>/        ├── Scenes/<Stage>/
├── Components/<Group>/    ├── Components/<Group>/    ├── Systems/<Domain>/
├── Tokens/                ├── Tokens/                ├── Hud/
└── Assets/                └── Assets/                ├── Skins/<Name>/
tests/                     tests/                     └── Assets/
build/ (_probe/)           build/ (_probe/)           tests/
                                                      build/ (_probe/)
```

---

## 2. UI 视觉整齐量化标尺（全线通用）

- **2.1 间距网格**：统一采用 **4px / 8px** 间距网格（基础档 `4 / 8 / 12 / 16 / 24` px），严禁随意写 `7px`、`13px`、`19px` 等散碎像素。
- **2.2 字号与字重阶梯**：固定字号与字重阶梯（Web 全站字体族 ≤ 2 套；Zan.Gui 基础字号 `12 / 13 / 14 / 16 / 20`），正文行高 Web 取 `1.5–1.65`、大标题 `1.05–1.15`。
- **2.3 克制色板上限**：单一页面严格限制为“1 主色 + 至多 1 辅色 + 中性灰阶 + 语义状态色（成功/警示/错误）”，可读正文对比度 `≥ 4.5:1`（大字/图标 `≥ 3:1`）。
- **2.4 对齐基线**：表单标签统一自动测量或定宽左对齐（错误与帮助共用输入列）；表格文本左对齐、数值/金额右对齐并强制 `tabular-nums`。
- **2.5 强制四态齐全**：每个列表、表单与异步视图必须完整实现并实图复核 **空态、加载态、错误态、文本溢出态（省略/换行且不裁字破版）**。

---

## 3. 前后端统一契约对齐

- **3.1 统一响应与错误码**：按 `{ code, message, data, traceId }` 消费响应（`0` 成功、`4xxxx` 可预期业务错误、`5xxxx` 服务端故障）；错误提示向用户展示可读文案，上报排查附带 `traceId`。
- **3.2 分页游标与字段命名**：统一按 `{ items, nextCursor, hasMore }` 对接游标分页；严格遵循仓库统一的字段命名口径（禁止一端驼峰一端下划线无规则混用），对增量可选字段保持向后兼容。
- **3.3 集中配置与日志脱敏**：API 地址、超时与环境开关集中配置，严禁硬编码于组件内；前端日志/报错上报不得泄露令牌、口令与用户隐私。

---

## 4. Web 前端规范（Zan.Web 与前后端分离）

- **4.1 四模式分治**：`Persuade`（官网/落地页）、`Operate`（管理后台/工作台）、`Read`（文档/博客，行宽 `≤ 65ch`）、`Experience`（交互演示）；官网不做成表单后台，后台不做成杂志海报。
- **4.2 反 AI 模板脸**：严禁默认套用“白底/米色 + 紫蓝渐变 + 居中标题双按钮 + 三列等权圆角图标卡 + 浮空彩色胶囊”。
- **4.3 令牌、层次与配图**：令牌一律收进 `:root` CSS 变量（含明暗极性与 `color-scheme`）；禁卡片套卡片、同屏唯一高饱和主按钮；所有 `<img>`/`<video>` 显式声明宽高或 `aspect-ratio`（防 CLS），非首屏 `loading="lazy"`，装饰图设 `alt=""` 与 `aria-hidden="true"`。
- **4.4 微交互与 URL 同步**：动效仅用 `transform` / `opacity`（浮层 `scale(0.96) → 1`，入场 `180–260ms`、退场 `100–150ms`），强制响应 `@media (prefers-reduced-motion: reduce)`；可逆操作优先 Undo 撤销条，请求 `< 150ms` 不闪 loading、`> 300ms` 等高骨架占位；筛选/搜索/分页/排序/Tab/抽屉 ID 同步至 URL。
- **4.5 无障碍与双端验收**：语义 HTML（`<a>` / `<button>`，禁 `<div onclick>`）、可见 `:focus-visible`、`aria-label`、弹层锁焦点与 `Esc` 归还焦点。验收核对真实浏览器 `1440×900` 与 `390×844` 截图，零控制台红错、零 404、零肉眼 CLS。

---

## 5. Zan.Gui 桌面端规范

- **5.1 标准控件与 `[HtmlView]` 分层**：严禁给 GUI 应用或组件添加自绘路径；视觉分区与同名 `.html`/`.css` 资产、同名类型及强类型视图状态一跳同构，优先 `[HtmlView]` 编译期绑定；贯彻非二不抽，禁单窗口多层 `IPresenter / ViewModelAdapter / CommandBus` 空壳套娃。
- **5.2 令牌与排版防溢出**：颜色与字号走 `Theme` / `var(--*)` 与 `StyleBox`（皮肤覆写 `:root`）；`FormGroup.LabelPlacement("left")` 配 `LabelWidth(0)` 自动测量最长可见文本；`Grid.Of(n)` 与 `grid.MinColumn(168)` 按 DPI 换算一次；用 `Responsive.LogicalWidth` 换算物理宽度；大列表虚拟化滚动零稳态分配。
- **5.3 交互反馈、DPI 与验收**：区分六态（默认/悬停/按下/选中/焦点/禁用），关闭浮层归还焦点，尊重减少动效。离屏用 `app.SetOffscreenViewport(w, h, dpi)` 覆盖 `100%/125%/150%/200%`；实窗 `UiDriver` 依次 `resize 1280 820` → `resize 800 600` → `resize 1280 820` 接 `dump tree` 与 `dump pixels`；共享样式遍历 `Skin.BuiltInNames()`；运行 `python -B tests/run.py --list` 对应回归用例。

---

## 6. Game 互动与游戏规范

- **6.1 定制皮肤拒绝桌面质感**：主菜单、对局 HUD、暂停/设置、结算与弹层全部匹配游戏美术风格。外观放 `skins/<名>/skin.css` 并经 `UseCss(<内嵌 CSS 串>)` 加载（`app.UseSkin(...)` 会使 `app.UseCss(...)` 失效）；严禁手工拷 `base.css` 盖住编译器内嵌基线。
- **6.2 定步长帧循环与单调时钟**：逻辑固定步长与呈现节奏分离，分段测量全帧耗时；计时一律取 `Window.GetTickMs` 真实单调钟；隐藏/最小化窗口跳过光栅化，原生等待不叠加帧尾 Sleep。
- **6.3 HUD、预热与热路径**：HUD 边缘贴靠让位中心（GuiHost 从 `app.ContentTop()` 起排）；`[FrameHot]` 热循环直接读写紧凑定长数组/强类型结构体，零堆分配。启动期预热声卡（0 音量播一声）、纹理/字体图集与着色器；用 `XXX_PROF=1` prof 走廊定位首帧卡顿。实心绘制用 `FillRect/FillRoundRect/FillCircle`（`DrawRect` 为描边）；内嵌图尺寸用 `CDraw.ImageWidth/ImageHeight`。
- **6.4 失焦、存档与三通道同源验收**：`GuiHost.WindowActive()` 失焦自动暂停（自动化脚本豁免）；`Esc` 暂停不直接退出；`M` 静音入档；存档用 `GameProfile` 落 `ZanGames/<游戏>/`（无头用 `InMemory()`）。验收必走同一代码路径的三通道：① 无头仿真（多种子机器人）→ ② 像素截图复核（Form 用 `dump pixels` ZPX1→PNG，GuiHost 用 Win32 BitBlt 或 macOS `redraw full` 后 `dump pixels`）→ ③ 真机窗口交互。算法抽包另做随机网格 A/B 逐格比对。

---

## 7. 三线对照速查表

| 维度 | Web | Zan.Gui | Game |
| --- | --- | --- | --- |
| 目录骨架 | `Pages/` `Components/` `Tokens/` `Assets/` | `Views/` `Components/` `Tokens/` `Assets/` | `Scenes/` `Systems/` `Hud/` `Skins/` `Assets/` |
| 外观真源 | `:root` CSS 变量 | `Theme` / `var(--*)` | 游戏专属 `UseCss` 皮肤 |
| 对齐与布局 | 4/8px 网格 + `aspect-ratio` | `FormGroup` + `Grid.Of(n)` | HUD 贴边让位 `ContentTop()` |
| 异步与时钟 | 不闪 loading + 骨架占位 | 工作线程 + `app.Post` | 定步长 + `Window.GetTickMs` |
| 状态与存档 | URL 查询参数同步 | 焦点保留 + 窗口持久化 | `GameProfile` 用户数据目录 |
| 验收通道 | `1440×900` & `390×844` 截图 | 多 DPI 离屏 + `UiDriver` | 仿真 + 像素复核 + 真机窗口 |

---

## 附：交付前统一机检门禁检查清单

- [ ] 01. **目录容量与骨架**：符合标准目录树，单目录源码 ≤ 15 文件，无 `Utils/` / `Helpers/` / `Common/`。
- [ ] 02. **路径唯一与洁癖**：唯一相对路径 `build/`、零 `/tmp` 备选、零嵌套垃圾子目录。
- [ ] 03. **探针与收工清理**：`build/_probe/` 已清净，长期用例入 `tests/`，`git status` 零垃圾。
- [ ] 04. **排版与命名审计**：统一缩进/行宽/导入排序，`--audit-names` 零违例。
- [ ] 05. **快检与零泄漏**：日常 `--check-only` 通过；交付过 `--arc-guard --check-leaks`。
- [ ] 06. **UI 线程与配置隔离**：主线程/渲染线程无阻塞 IO、SQL、网络；URL/超时/开关集中配置。
- [ ] 07. **UI 量化标尺与四态**：4/8px 网格、固定字号字重、克制色板、标签/数字对齐，空/加载/错误/溢出四态齐全。
- [ ] 08. **前后端统一契约**：响应包、错误码、游标分页与字段命名口径一致。
- [ ] 09. **Web 验收闭环**：四模式分治、无 AI 模板脸、URL 同步、语义无障碍、双视口截图无错。
- [ ] 10. **Gui 验收闭环**：零自绘、`[HtmlView]` 一跳同构、多 DPI（100%–200%）与 `UiDriver` 往返缩放通过。
- [ ] 11. **Game 验收闭环**：定制 `UseCss` 皮肤、首帧/音频预热、无头仿真 + 像素复核 + 真机窗口全绿。
