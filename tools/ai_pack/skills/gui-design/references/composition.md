# 页面搭配模式与反模式

SKILL.md 是规则主干;这里是可以直接照抄的组合模式(全部用 Zan.Gui
真实 API)与历史上真实翻过车的反模式。

## 页面解剖(从外到内)

```text
┌─ RenderChrome(标题栏,App 负责)──────────────┐
│ ToolStrip(工具条,small 档,水平内边距 small) │
│ ┌──────────────────────────────────────────┐ │
│ │ 内容区:一行一节,节间 gap-large(12)      │ │
│ └──────────────────────────────────────────┘ │
│ StatusBar(状态栏,tiny 字号,text-secondary)  │
└──────────────────────────────────────────────┘
```

- 工具条/状态栏用现成外壳(`Widget/ToolStrip.zan`、`Widget/StatusBar.zan`),
  不要用裸 Panel 拼一个像的。
- 内容区自上而下:区块标题(text-secondary、small、可全大写加字距)→
  内容 → 节间空隙。标题与内容的左边界共线。

## 常用模式

### 表单(标签列固定宽)

```zan
Panel form = Panel.Column();
Flex row1 = Flex.Row().Gap(8).AlignCenter();
Label lbl1 = new Label("名称:");
lbl1.Prefer(90, 0);  // 全表同一列宽
Input input1 = new Input();
input1.Grow();       // 输入列吃剩余空间
row1.Add(lbl1);
row1.Add(input1);
form.Add(row1);
```

或使用 HTML 模板声明（推荐）：

```html
<div style="display: flex; flex-direction: column; gap: var(--gap-medium);">
  <div style="display: flex; flex-direction: row; align-items: center; gap: var(--gap-medium);">
    <label style="width: 90px; color: var(--text-secondary);">名称:</label>
    <input style="flex-grow: 1;" placeholder="请输入..." />
  </div>
</div>
```

多行表单:所有标签列同宽、所有输入框同高(默认 medium),主操作按钮
放在表单末行右对齐,与输入列右缘共线。

### 工具条(左功能右动作)

左组放导航/视图工具(ghost 变体),右组放动作;主按钮唯一、最右、
primary 变体,次动作 secondary/ghost。全部 small 档 + `padding: 0 var(--padding-small)`。

### 卡片网格

```zan
Grid g = Grid.Of(3).Gap(12);
g.Add(new Card("卡片1"));
g.Add(new Card("卡片2"));
g.Add(new Card("卡片3"));
```

卡片内边距统一 `var(--padding-medium)`(12),标题 `var(--font-size-large)` 或 `var(--text-secondary)`,正文 medium,
底部动作行右对齐。卡片高度由网格拉齐,不要逐卡 Prefer。

### 明细布局(上列表下详情)

`SplitPanel` 竖切;列表侧密度紧凑(small/tiny),详情侧标准密度。
两侧 padding 同值,切换选中项时只重画详情侧(损伤矩形)。

### 弹窗脚部

右侧按钮组:取消(ghost)在左,主按钮(primary)在右;与正文之间
`var(--gap-large)`,脚部自身 `padding: var(--padding-medium)`。弹层底色不透明(`select::popup` 先例),
不要在弹层里再垫一层不透明底。

### 高密度工作台三区式(左导航 / 中画布 / 右 Inspector)

- 导航侧栏与工具条全部用 `.text`/`.ghost` 无框动作,选中态走 `--primary-soft-bg`,把高对比度留给中间主画布;
- 右侧属性面板(Inspector)用**两列对齐表单 + `Collapse` 渐进披露**:高频属性置顶,低频高级参数折叠收纳,禁止把几十个带框小按钮或裸文本框一口气摊满全栏。

### 指标卡(Eyebrow + 核心数 + 弱化趋势)

```html
<card style="display: flex; flex-direction: column; gap: var(--gap-small); padding: var(--padding-medium);">
  <label style="font-size: var(--font-size-tiny); color: var(--text-tertiary);">ACTIVE NODES</label>
  <div style="display: flex; flex-direction: row; align-items: baseline; gap: var(--gap-small);">
    <label style="font-size: var(--font-size-huge); font-weight: 600; color: var(--text-primary);">1,284</label>
    <label style="font-size: var(--font-size-small); color: var(--text-tertiary);">/ 1,500</label>
  </div>
</card>
```

表格与列表中的数值列统一右对齐,避免小数点左右漂移。

### 空状态与就近引导

列表或搜索无结果时使用标准 `Empty` 组件(`empty-icon` + 明确原因 `empty-title` + 限宽 1 行引导 `empty-desc` + `extra` 槽至多 1 个主动作按钮);狭小侧栏或卡片内使用 `empty.small` / `empty.tiny`。

## 密度三档(同画面取一档)

| 档   | 卡片内边距 | 区块间隙     | 控件档  | 适用               |
| ---- | ---------- | ------------ | ------- | ------------------ |
| 舒适 | `--padding-large`(16)  | `--gap-large`+16 | medium  | 展示页/设置页      |
| 标准 | `--padding-medium`(12) | `--gap-large`    | medium  | 常规业务页         |
| 紧凑 | `--padding-small`(8)   | `--gap-medium`   | small   | 工具条/表格/IDE    |

密度混用只允许发生在"主从"结构(紧凑列表 + 标准详情),不允许发生在
同级卡片之间。

## 审美反模式(精致感头号杀手)

- **同心圆角打架**:`padding: var(--padding-medium)` 的大圆角卡片里又放 `--radius-large` 子框,角落挤出月牙黑隙 → 遵循 `外圆角 = 内圆角 + padding`,内层退回 `--radius-small` 或直角。
- **彩色胶囊海(Pill Soup)**:每行列表挂 3–5 个高饱和实底 `Tag` 抢走主按钮焦点 → 常规状态改用 `6–8px` 语义小圆点 + 中性文字,每行保留 ≤ 1–2 个高价值标签。
- **全屏等权重卡片墙**:所有卡片同色同框同投影同字号,看不出先看哪 → 全屏只留 1 处主焦点,次级块退到明度阶梯或无框列表。
- **超宽正文单行扫视**:在 1200px 宽弹窗/空状态里不限行宽直接铺说明文本 → 引导与说明正文加 `max-width: 520` 保持舒适扫视节奏。

## 反模式(每条都是真实修过的 bug)

- **每帧 new 交互控件** → WidgetId 漂移,拖拽/点击落不回控件。交互控件
  静态字段持有、初始化一次;纯静态展示行每帧重建无所谓
  (`gui_gallery.zan` Gallery.demo* 先例)。
- **覆盖层(水印/角标)在内容撑高的宿主里 0 高不显示** → 宿主必须
  `Prefer(0, 高度)` 定高(stack 面板不吃 CSS height);`Panel.Column`
  的样式类型是 `stack`,皮肤选择器写 `stack.xxx` 不是 `panel.xxx`。
- **OnMeasure 量得比 OnPaint 画的少** → 内容被裁/整批消失(Calendar
  300→340 的教训)。两条路径必须走同一 StyleBox/字号解析。
- **全局覆盖层(toast/Layer/photos)挂进某个页面分支** → 切页消失、
  隐形开态吞点击。全局状态每帧在页面之上渲染一次。
- **CellStyler/回调里硬编码浅色主题色** → 深色皮肤下不可读。回调
  `Bind(app)` 每帧从主题派生色。
- **动画帧里调 RequestRedraw** → 整窗重绘打满 CPU。用
  `TakeDueFrame` 保住控件自己声明的损伤矩形;损伤矩形要覆盖整行区
  (行头/表头/合计随滚动的教训)。
- **自定义事件循环把 `PollEvent` 当"有事件"** → 队列空时它立即返回,
  100% CPU 空转。空事件回退 `WaitEventTimeout(16)`;要用 UiDriver
  自动化就记得每帧 `UiDriver.Tick`。

## 验证捷径

gallery 支持深链直达任一演示页 + 指定皮肤/语言/玻璃:

```bash
./gui_gallery Slider liquid zh          # 组件名 皮肤(如 porcelain/obsidian/liquid) 语言
```

构建与启动注意本机环境差异(Linux 的显示/依赖坑)。改完先过自查清单,
再换三个皮肤各截图看一眼。
