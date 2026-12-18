---
name: gui-design
description: 用 Zan.Gui 标准控件设计、实现和评审桌面窗口、表单、抽屉、主题、HUD 与 HTML + CSS 窗口。用于自动排版、配色与质感、控件反馈、背景动画、缩放和键盘可用性检查。
---

# Zan GUI 设计与交付

默认采用现代工作台或古典东方美学。用标准库控件组合界面，禁止给 GUI 应用或组件添加自绘路径。先确定用户任务、信息次序和主操作，再排版、选色和补状态。开始设计和交付前都用 `references/design-review.md` 核对实际场景。

## 从画面问题定位改动位置

| 看到的现象 | 先查哪里 | 怎么证明修好 |
|---|---|---|
| 标签长短导致输入框错位，缩放后裁字 | 同组字段是否共享测量，滚动条、单位和尾部动作是否已扣宽 | 用长短混排内容比较字段左右边缘，展开错误、缩窄、恢复再比 |
| 界面像一排排按钮，找不到当前选项 | 区分导航、选择、执行。先减弱常态边框，再检查选中、悬停、焦点能否同时表达 | 去色看层级，再用键盘移到另一项，确认当前选择仍可识别 |
| 同一控件跨皮肤失真或文字发灰 | 同类控件都错就查基础规则，个别皮肤查角色令牌，单页问题查局部覆盖 | 对实际合成背景测前景，比较相同数据的明暗截图 |
| 进出浮层、改设置后无反馈或跳动 | 核对控件身份、应用值、实际生效条件、页面滚动和焦点归属 | 连点、点空白、取消、关闭重开，检查最终值与静止画面 |

## 按任务选择附册

| 场景 | 先读附册 |
|---|---|
| 开工前规划、表单自动列宽、组件嵌套与插槽验收、对比度与交付检查 | `references/design-review.md` |
| 设置抽屉、选择网格、背景与操作动画、减少动效 | `references/settings-motion.md` |
| 现代交互体验（任务流/Undo/键盘/微文案/Critique） | `references/interaction-ux.md` |
| 光学几何 / 排版降噪 / 弹簧微交互 / 空状态 | `references/aesthetic-craft.md` |
| 选风格方向 / 现代工作台与东方美学 / 场景节奏 | `references/style-directions.md` |
| 12 套内置皮肤 / 正交色系 / 两阶段级联红线 | `references/skin-materials.md` |
| 页面搭配模式与审美反模式 | `references/composition.md` |
| 按截图严格还原界面 / 交互闭环基线 | `references/screenshot-restore.md` |
| CSS 方言支持矩阵与解析坑 | `references/css-dialect.md` |
| HTML 声明式窗口开发与逐坑 | `references/html-window.md` / `references/html-window-pitfalls.md` |
| 复杂窗口迭代纪律 / 布局原语防重叠 | `references/layout-iteration.md` / `references/layout-primitives.md` |
| 组件封装反哺 / 浮层防穿透 / 抗锯齿与 DPI / Chart | `references/component-recipes.md` / `references/overlay-modal.md` / `references/render-anim.md` / `references/chart-engine.md` |
| 截图与实机像素验证定式 | `references/gui-verification.md` |

> 迁移/复刻旧程序同时读 `app-migration`；实时帧循环游戏同时读 `game-dev`；**浏览器网页/Zan.Web 前端页面读 `web-design`（不与本规范混用）**。**图形游戏使用 Gui 必须配游戏专属皮肤与 UI 素材，禁止以默认桌面外观交付。**

---

## 一、尺寸与节奏

下表为 `Theme` 的基础值，皮肤、密度和 DPI 会改变实际结果。样式读取 `var(--*)`，不要把表中的数字抄成固定坐标。按内容测量文字，给长文案和多语言留空间。

| 用途 | 令牌后缀顺序 | 基础值 | 选择方法 |
|---|---|---|---|
| 字号 | `--font-size-tiny/small/medium/large/huge` | 12 / 13 / 14 / 16 / 20 | 正文 medium，辅文 small，分组 large，页面标题 huge。`display/hero/mega` 留给明确的展示场景 |
| 控件高 | `--height-tiny/small/medium/large` | 20 / 24 / 28 / 32 | 常规 medium，密集工具栏 small。`--height-micro-tiny/small` 为 16 / 20，仅用于内部小控件 |
| 圆角 | `--radius-small/medium/large/full` | 2 / 4 / 6 / 9999 | 同类控件同档。外壳与内嵌面按边距检查同心关系，胶囊形留给适合的控件 |
| 内衬 | `--padding-tiny/small/medium/large` | 2 / 4 / 8 / 12 | 内衬给容器边缘，兄弟间距交给 gap |
| 间隔 | `--gap-small/medium/large` | 4 / 8 / 12 | 图文小间距，字段中间距，分组大间距 |
| 留白 | `--space-xs/s/sm/m/l/xl` | 4 / 6 / 8 / 12 / 16 / 24 | 区块内紧凑，区块间舒展，主内容共用页面边距 |
| 图标 | `--icon-size-small/medium/large` | 16 / 20 / 24 | 单图标钮用正方形热区，图形光学居中，交互名称可读 |
| 时长 | `--anim-fast/medium/slow` | 150 / 200 / 300 ms | 短反馈、面板展开、场景变化。尊重减少动效设置 |

## 二、排版与任务流

1. **先定伸缩关系。** 相邻区块共用边线。编辑区或列表承担伸缩，工具和提交区保留可用热区。用 `Panel`、Flex、Grid 或 `ScrollColumn` 组织结构。同一行按钮和输入框同档，开关与勾选标记按中心对齐，保留自身比例。
2. **表单整组对齐。** `FormGroup.LabelPlacement("left")` 配 `LabelWidth(0)` 自动量最长可见文本。标题可插入组内，必填星号和单位计入列宽。字段、帮助和错误共用输入列，标签对齐首行。窄窗转上标签，错误和帮助完整换行。编辑中跨断点保留焦点，隐藏整行后复查校验，删除字段后复查提交值。避免每行独立拼标签和输入框。表格用统一列定义，数字右对齐，单位与负号完整显示。
3. **主次有序。** 每个当前任务突出一个主动作，工具栏、Ribbon 和状态栏常态轻量。工具按钮用 `.text`、`.tertiary` 或 `.icon-only`。同类 Tab 共享选中标记。树节点用常规字重，计数与元信息降一级。高密度状态用短文案加小标志，避免彩色胶囊占满整列。
4. **设置即时反馈。** 导航固定，长内容独立滚动。选项名称、预览、当前值和实际效果要一致。没有前置条件的附属项按需出现。选择型设置保留可返回的默认项。
5. **为异常留空间。** 空状态解释原因并给下一步。错误靠近问题字段，重试保留已填信息。危险操作写明对象和后果，可逆操作提供撤销。加载保持尺寸并阻止重复提交。长表单滚动时确保提交、取消和关闭入口可达。

## 三、配色、质感和交互

- 界面颜色和字号走主题令牌与 `StyleBox`。在真实背景上测可读小字对比度，目标至少 4.5∶1。柔和选中底用 `--primary-soft-bg` 配 `--primary-soft-fg`。透明按钮和语义标签用同角色 `--*-ink`，按下时也要测对比度。错误和成功配图标或文字。角色、变体和禁用样式由基础层处理，皮肤优先覆写 `:root`。
- 用灰阶、色温、细线和留白分层。普通控件表面平整，投影留给浮层。避开浮雕、亮白顶边、塑料渐变、黑色硬影和常驻光晕。纸、瓷、漆的细节集中在大面积表面或边缘，正文区保持安静。
- **轮廓与清晰度。** 贴边的图片、滚动内容和选中底沿容器内缘裁剪，投影留在外缘。带正文的浮层用短距离平移配合淡入，避免整层文字随位图缩放。变化前、中、后各看一帧，按 `references/render-anim.md` 检查分数缩放、透明边和缓存恢复。
- 区分默认、悬停、按下、选中、焦点和禁用。键盘焦点在选中项上仍可见。文字输入保留文本光标，拖动和调整尺寸使用对应光标，禁用项不响应。按下不挪动布局，拖动直接跟手。浮层关闭后焦点回到触发处。
- 操作反馈、面板过渡、背景循环各自表达不同信息。设置名写明影响范围。减少动效时立即落到可识别的终态，背景可静止。快速反向操作应响应最后一次输入。
- UI 线程只做轻量输入与显示。网络、文件、SQL 和重计算交给任务或工作线程，使用 `app.Post` 回填并核对取消和窗口寿命。避免阻塞等待。

## 四、交付验证

1. 走通主任务、失败恢复和取消。用真实点击、移出释放、Tab、Shift+Tab、回车、空格和 Esc 检查行为。长表单从首项正反向走到屏外字段，确认焦点跟随滚动，下一次输入落到正确字段。避免只调用回调验证。
2. 按容器扣除边距和侧栏后的可用宽度排版。`Grid.Of(n)` 限制最多列数，`grid.MinColumn(168)` 按内容指定单列最小逻辑宽度，框架按 DPI 换算一次。窄窗优先减列、换行、收窄导航，保留字号和操作入口。用 `Responsive.LogicalWidth` 换算物理宽度，避免按开发机分辨率选布局。
   - 离屏用 `app.SetOffscreenViewport(w, h, dpi)` 传逻辑尺寸和缩放百分比，布局矩形用 `app.Scale(w)`、`app.Scale(h)`。覆盖 100%、125%、150%、200%，在同一控件树测试断点两侧、最窄和最矮支持尺寸及恢复。相同逻辑空间应有一致的列数。
   - 实窗用 `UiDriver` 依次执行 `resize 1280 820`、`resize 800 600`、`resize 1280 820`，尺寸按应用支持范围调整，每次后接 `dump tree` 和 `dump pixels`。`resize` 沿用当前显示器 DPI，`client-dev` 仅在启动时指定物理尺寸。检查文本末字、按钮热区、滚动末项、焦点与输入值。表单展开错误提示后复测。分别报告模拟和实机范围。
3. 页面核对浅色、深色和目标皮肤。共享样式按 `Skin.BuiltInNames()` 遍历，组合样式后验证 `StyleBox` 与实际控件。交付说明列出实测范围和仍需实机确认的项目。
4. 动画改动分别检查起始、中间、稳定画面和减少动效。背景循环另测关闭、重新开启与切换皮肤。用真实操作或冻结时间复现，静态截图只能验证单帧。

## 五、仓库内维护

- 基础尺寸见 `packages/Zan.Gui/src/Zan/Gui/Core/Styling/` 下的 `Space.zan`、`Radius.zan`、`WidgetSize.zan`、`Motion.zan` 与 `Theme.zan`。令牌入口是 `Style/Style.Defaults.zan`。基础规则在 `packages/Zan.Gui/skins/base.css`。
- 改基础样式或皮肤后运行 `python scripts/style_audit.py --all`。按仓库规则选取受影响的定向测试，覆盖禁止自绘、颜色与字号预算。图表相关改动用 `scripts/build_charts.ps1` 验证。
- 表单回归见 `tests/gui/formgroup_test.zan`，皮肤注册和状态验证见 `references/skin-materials.md`。应用示例见 `examples/gui_gallery/src/DemoInputs.zan` 与 `DemoOverview.zan`。
