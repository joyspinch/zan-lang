---
name: gui-design
description: Zan GUI（Zan.Gui 包）审美与排版规范——统一尺寸阶梯、高密度工作台契约、轻表面层级、对齐铁律与验收门禁。用 Zan.Gui 写界面/做皮肤/做 HUD 菜单面板，或排查控件大小不一/排版粗糙/控件重叠/尺寸异常/毛边锯齿、HTML+CSS 写窗口时使用。
---

# Zan GUI 界面审美与排版规范

**排版第一条：整齐、统一。** 精致 = 整齐统一 + 克制 + 轻表面。整齐统一靠唯一真源的尺寸/对齐网格与同排同档；克制靠全屏单一视觉重心；轻表面靠灰阶与留白分层，而非满屏 1px 硬边框堆砌。

## 参考附册索引（按需直达，正文只留硬约束）

| 场景 | 先读附册 |
|---|---|
| 现代交互体验（任务流/Undo/键盘/微文案/Critique） | `references/interaction-ux.md` |
| 光学几何 / 排版降噪 / 弹簧微交互 / 空状态 | `references/aesthetic-craft.md` |
| 选风格方向 / 13 张视觉配方卡 / 场景节奏 | `references/style-directions.md` |
| 11 套内置皮肤 / 正交色系 / 两阶段级联红线 | `references/skin-materials.md` |
| 页面搭配模式与审美反模式 | `references/composition.md` |
| 按截图严格还原界面 / 交互闭环基线 | `references/screenshot-restore.md` |
| CSS 方言支持矩阵与解析坑 | `references/css-dialect.md` |
| HTML 声明式窗口开发与逐坑 | `references/html-window.md` / `references/html-window-pitfalls.md` |
| 复杂窗口迭代纪律 / 布局原语防重叠 | `references/layout-iteration.md` / `references/layout-primitives.md` |
| 组件封装反哺 / 浮层防穿透 / 抗锯齿与 DPI / Chart | `references/component-recipes.md` / `references/overlay-modal.md` / `references/render-anim.md` / `references/chart-engine.md` |
| 截图与实机像素验证定式 | `references/gui-verification.md` |

> 迁移/复刻旧程序同时读 `app-migration`；实时帧循环游戏同时读 `game-dev`；**浏览器网页/Zan.Web 前端页面读 `web-design`（不与本规范混用）**。**图形游戏使用 Gui 必须配游戏专属皮肤与 UI 素材，禁止以默认桌面外观交付。**

---

## 一、尺寸与动效令牌（唯一真源，禁写裸像素）

唯一真源：`Gui/Core/Styling/{Space,Radius,WidgetSize,Motion}.zan` → `Theme` → `:root` 变量。留白/圆角/字号/动效时长**一律走 `var(--*)`**（仅控件独立几何尺寸如 12px 指示器、300×220 图片例外）。

| 维度 | 令牌 | 阶梯值 | 用法边界 |
|---|---|---|---|
| **字号** | `--font-size-tiny/small/medium/large/huge` | `12 / 13 / 14 / 16 / 20` | 正文 medium，辅文 small/tiny，区块标题 large，页头 huge；展示级 `--font-size-display/hero/mega`（24/32/56）全屏 ≤ 1 处；卡片墙组头 ≥ large(16) |
| **控件高度** | `--height-tiny/small/medium/large` | `24 / 28 / 32 / 40` | 微件 `--height-micro-tiny/small`（16/20）。**同排控件必须同档**；工具栏统一 `.small`，常规主操作 `.medium` |
| **圆角** | `--radius-small/medium/large/full` | `4 / 8 / 12 / 9999` | 全屏圆角档位 ≤ 2 种；工具栏/紧凑控件统一 `--radius-small` |
| **间距/内衬** | `--padding-tiny/small/medium/large`<br>`--gap-small/medium/large`<br>`--space-xs/s/sm/m/l/xl` | `4 / 8 / 12 / 16`<br>`4 / 8 / 12`<br>`4 / 8 / 12 / 16 / 24 / 32` | 严格 4pt 网格；禁止 7/13/17 等即兴像素 |
| **图标** | `--icon-size-small/medium/large` | `16 / 20 / 24` | Ribbon 小命令 14px，大命令 24px，拉出主次体量差 |
| **动效时长** | `--anim-fast/medium/slow` | `100 / 200 / 300ms` | `transition` 禁写裸毫秒（氛围循环动画除外） |

---

## 二、排版与交互硬契约（整齐、统一优先）

1. **整齐统一、同排同高同圆角、单图标钮必正方形居中**：
   - 任何同一行内的按钮、输入框、下拉框、开关必须同高度档、同圆角档、同基线居中对齐；相邻面板/分区左边界共线、内边距同值。
   - 仅含单个图标的按钮（无论 `Icon = "..."` 还是单 `IconView` 子节点）自动进入 `.icon-only`：**宽高严格相等的正方形热区 + 图标水平垂直居中**，图标尺寸跟随按钮档位，禁止窄条矩形或图标偏置。
2. **全组件交互反馈闭环（鼠标经过 / 按压 / 聚焦 / 光标 / 禁用）**：
   - 所有可点击/可勾选/可拖拽组件（Button、Checkbox、Radio、Switch、Slider、Rate、Tabs、Collapse 头部、可勾选 Tag、FloatButton、可点 Breadcrumb 等）必须有清晰可辨的 `:hover` / `:active` / `:focus` 视觉响应与手型光标；
   - 禁用态（`Disabled`）一律归默认箭头光标、阻断交互并回落 `--disabled-*` 灰阶，严禁禁用态仍亮手型或触发悬停高亮。
3. **轻表面优先，严禁“框套框”**：
   - 工具条、Ribbon、状态栏、侧栏辅助动作常态无边框无阴影（`.text` / `.tertiary` / `.icon-only`），悬停才浮现 `--bg-hover`。
   - 属性面板（Inspector）禁止堆砌默认带框按钮矩阵；多字段列表（图层/选项/列配置）必须做表头对齐的结构化列表，禁止拼接裸字符串或裸 `-` 分隔符。
4. **全屏单一强调重心与信号降噪**：
   - 全屏实心 `.primary` 按钮 ≤ 1（仅给当前主提交动作；未修改文档的“保存”不常亮主色）。
   - 所有开关/切换态（状态栏 `栅格/捕捉`、Ribbon `.on`、Toggle `.checked`）统一用**浅底 `--primary-soft-bg` + 主色字 `--primary`**，严禁满屏高饱和实心蓝块抢焦点。
   - 列表/表格常规状态优先用 `6–8px` 语义圆点 + 中性文案，每行/每卡实底彩色 `Tag` ≤ 1–2 个；复杂设置用 `Collapse` / `Drawer` 渐进披露。
5. **同心圆角与光学细节**：
   - 嵌套面板/卡片遵循 **`外圆角 = 内圆角 + padding`**（对齐 `--radius-*` 阶梯），禁止内外同取 `--radius-large` 挤出月牙隙；按钮保持水平舒展比例（`--button-pad-*`），不对称字形优先光学居中。
6. **物理微交互与非对称节奏**：
   - 交互触发用 `--anim-fast` + `spring-snappy`/轻按压微缩；浮层入场用 `--anim-medium spring-smooth`、退场切回 `--anim-fast` 快速让路；菜单项、列表行、禁用态禁缩放，高频工具栏禁多余位移弹跳。
7. **单一 Tab 语法**：
   - 文档 Tab、Dock Tab、Ribbon Tab 激活态统一为“**亮面与内容区衔接 + 2px 主色指示线**”，未激活退回次级色；禁止同屏出现 3+ 种 Tab 样式、激活态反相变暗，或鼠标点击后残留硬焦点框。
8. **Ribbon 与状态栏呼吸留白**：
   - Ribbon 大按钮与三行小按钮上下对齐，组内列宽有最小槽宽约束，组间用等高淡分隔线切分，单组跨度克制；
   - `StatusBar` 默认高 `--height-medium`（28px），内部按钮自动带 `.statusbar-btn`、高 `--height-micro-small`（20px），上下保留 4px 呼吸空间，跨内置皮肤不被皮肤按钮规则覆盖。
9. **大纲树、空状态与表单排版克制**：
   - 树节点正文用 Regular（400），禁止全树加粗或单节点双图标挤排；计数/副文案用 `--text-tertiary`。
   - 同类行高严格一致（常规 28px / 紧凑 24px / 舒适 34px），Y 轴步进必含标准间隙，严禁 0px 挤压；行内右侧小操作按钮统一 22×22px 且左侧文本预留宽度并 `Ellipsis.Fit`，杜绝穿透重叠。
   - 表单标签列固定同宽、输入列吃剩余空间；数字右对齐、标题左对齐、弹窗脚部主按钮在最右；空状态用标准 `Empty`（原因 + 限宽引导 + 至多 1 个出口动作）。

---

## 三、颜色、材质与线程铁律

- **颜色零硬编码**：控件代码禁直读主题色/字号字段与裸 `0xAARRGGBB`，一律走 `StyleBox` 与 `var(--*)`；层级靠 `--text-primary/secondary/tertiary/disabled` 中性色阶，不靠彩色/加粗冒充层级。
- **皮肤两阶段级联红线**：`skin.css` 优先用 `:root` 令牌覆写（如 `--btn-bg-end`、`--shadow-soft`、`--border-primary`），禁写后代/兄弟等关系选择器（保证 `Skin.Load(name).sheet.Lint() == 0`），并避免高特异性 `button`/`input`/`label:not(...)` 污染状态栏/禁用态/图标钮/紧凑通道框或压死单类 `.text-secondary`/`.text-tertiary`（基础元素默认色保持特异性 `1`，子标题用 `color: inherit` 恢复父级继承）；明暗极性差异（如暗色 Switch 轨道/滑块防反相）统一在 `Style.Defaults.zan` 按 `IsLightBg()` 派生语义令牌、由 `base.css` 消费，不向多份暗色皮肤复制粘贴规则。
- **UI 线程异步解耦**：UI 线程仅负责输入分发与渲染，单次回调耗时 **< 2ms**；严禁在 UI 线程同步执行网络、文件 IO、SQL、重度计算或 `Thread.Sleep/WaitForExit`。统一走「UI 立即反馈 → `Task.Run`/Worker 隔离计算 → `app.Post` 安全回填」并配取消标记。
- **游戏素材硬判据**：图片必须人眼验收（防绿幕抠图畸形）；HTML/CSS 不支持 `url()` 背景图，美术底图走画布层 `CDraw.BlitImageSrc` + 半透明 HTML 叠层；共享资源拷进项目 `assets/`，禁引用仓库外部路径。

---

## 四、交付验收底线（逐条过）

1. **整齐统一**：全屏无即兴字号/间距；同排控件等高同圆角同基线；单图标钮均为正方形且水平垂直居中；相邻区块左边界共线。
2. **交互闭环**：所有可交互组件具备 `:hover`/`:active`/`:focus` 与手型光标；禁用态归箭头且不触发悬停高亮。
3. **轻重克制与信息降噪**：全屏实心 `.primary` ≤ 1；工具栏/状态栏无厚重硬边框堆砌；开关态走柔和浅底；状态点代彩色胶囊海；正文/辅文/元信息灰度拉开三档。
4. **光学细节与手感**：嵌套容器满足同心圆角；不对称图标光学居中；入场有弹簧呼吸感、退场干脆利落；空状态/错误态端正完整。
5. **单一语言**：全屏 Tab 激活态一致、无点击残框；树与列表无全员加粗、无文本/按钮重叠。
6. **多皮肤验证**：浅色/深色/特色皮肤至少各看一眼无写死色与特异性污染；正文对比度 ≥ 4.5:1；改动皮肤时 `composed.Lint() == 0` 且人眼看图验收。
7. **体验与 Critique 过关**：按 `references/interaction-ux.md` 完成 P0–P2 挑刺精修（可逆操作走 Undo、防连点与九态齐全、键盘焦点归位、按钮用明确动宾文案）。
8. **引擎机检清零**：`ZAN_GUI_OVERLAP=1`（`gui-overlap` 为 0）+ `ZAN_GUI_LAYOUTLINT=1`（`gui-lint` 为 0）。

---

## 五、在 zan-lang 仓库内工作（仅仓内有效）

- **样式审计守门**：改 `packages/Zan.Gui/skins/base.css` 后必跑 `python scripts/style_audit.py`（留白/圆角/字号/动效裸值硬拦截；皮肤包可加 `--all` 巡检）。
- **守门测试与构建**：`policy_no_widget_drawing`、颜色/字号预算棘轮、`scripts\build_charts.ps1` 须过；像素级改动参考 `tests/gui/chart_symbol_test.zan` 加离屏回归。
- **新增内置皮肤四处同步**：`packages/Zan.Gui/skins/<name>/skin.css` → `Skin.zan`（`BuiltInNames`）→ `packages/Zan.Gui/zan.pkg`（`baseline=`）→ `tests/conformance/gui_skin_theme_vars.zan` & `tests/gui/theme_drawer_retained_input_test.zan`。
