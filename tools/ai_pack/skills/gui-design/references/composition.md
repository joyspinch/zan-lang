# 页面组合与布局排查

## 窗口骨架

标题栏使用宿主提供的窗口外壳。高频命令放在 `ToolStrip`，状态信息放在 `StatusBar`。内容区承担伸缩，区块标题与主体共用边线。仅在有相应任务时添加这些区域。

## 表单共用列宽

```zan
FormGroup fields = new FormGroup();
fields.LabelPlacement("left");
fields.LabelWidth(0);
fields.Add("名称", new Input("输入名称"));
fields.Add("负责人邮箱", new Input("输入邮箱"));
```

```html
<form-group placement="left" label-width="0">
  <form-item label="名称"><input placeholder="输入名称" /></form-item>
  <form-item label="负责人邮箱"><input placeholder="输入邮箱" /></form-item>
</form-group>
```

同一组字段共享输入起点。明确需要跨组定宽时统一设置组宽，避免逐行估算标签宽度。窄窗转上标签，测试最长项隐藏、校验错误和字号变化。细节见 `design-review.md`。设置抽屉、预览选择器与背景选项见 `settings-motion.md`。

## 常用模式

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

卡片内边距统一 `var(--padding-medium)`,标题 `var(--font-size-large)` 或 `var(--text-secondary)`,正文 medium,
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

## 密度和表面

| 用途 | 内边距 | 区块间隙 | 控件档 |
|---|---|---|---|
| 阅读或展示 | `--padding-large` | `--space-l` | medium 或 large |
| 常规业务 | `--padding-medium` | `--gap-large` | medium |
| 密集工具 | `--padding-small` | `--gap-medium` | small |

同级区域使用相同节奏。主从结构可以让导航紧凑而详情舒展。令牌会随主题、密度和缩放变化，实际尺寸以应用后的布局为准。

- 嵌套面板先看留白和内外轮廓。普通内容组优先使用同一底板，避免重复边框和阴影。
- 颜色优先表达主要动作、当前选择与异常。密集状态使用简短文字和小标记，必要数据保留可读对比。
- 说明性文字限制行长，表格、代码与画布利用剩余宽度。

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
