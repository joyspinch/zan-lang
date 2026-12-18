# Zan.Gui

The Zan GUI toolkit, extracted from the standard library. HTML + CSS and
code-built retained controls share one Control tree, property and binding
protocol, layout, and routed input. ModelBinder consumes model-path metadata
from either authoring mode; code can also use typed `Binding<T>` fields.
The layering rules are enforced by `scripts/gui_layer_rules.py` (shrink-only
baseline in `scripts/gui_layers_baseline.json`); current migration gaps are
tracked as B-ID171..179 in `TASKS.md`.

Programs compile as-is once the package is visible to zanc (project
`packages/`, `.zan-packages/`, or a toolchain-relative `packages/` store).
Namespaces today (the per-layer split is phase P7 of the architecture plan):

- `Gui` — shared by `src/Gui/{Core,Layout,Styling,Rendering,Text,Media}`:
  `App`, window shell, frame pump, hit testing, overlays, `Control`/`Form`,
  the `ControlExtra` sparse property container, `VirtualScrollHost` viewport
  primitives, CSS styling/skins, layout, canvas, text shaping and media.
- `Gui.Widget`, `Gui.Component` — the control library (buttons, inputs, tabs,
  VirtualList, ChatView, ConsoleView, Ribbon, Wizard, ...).
- `Gui.Markup` — HTML parsing and markup-to-control-tree building.
- `Gui` in `src/Gui/Forms/` — HTML document assembly for `Form`.
- `Gui.Animation` — tweens and transitions.
- `Gui.Backend` — the Zan-side half of the native window shells (Win32/X11/
  Cocoa) whose native halves live in the compiler's `zan_gui` runtime driver.
- `Gui.Diagnostics` — `UiWatchdog`, the "is it stuck, and where" tool for
  GUI programs: `Enter(name)` / `Exit()` bracket the code you suspect
  (it reports `UIWATCHDOG stall stage=<name> blocked=<ms>ms` only when the
  bracket exceeds the threshold, so idle time is never misreported), and
  `FrameBegin()` / `FrameEnd()` count slow frames (>16.7ms) and the worst
  frame. Opt-in: nothing happens until you call it.

Charts, DataTable, CodeEditor, Browser (WebView / CEF / Firefox) and the visual
Designer live in the sibling `Zan.Gui.*` packages; industrial HMI controls live
in `Zan.Industrial`.

## 皮肤背景与交互反馈

普通窗口默认显示皮肤 `--fx` 的静态首帧，保留材质和透明度。离屏窗口默认不绘制该层。
按钮、导航、页签和表格的交互反馈独立于背景播放开关。自定义皮肤可通过
`--interactive-selection-material` 设置当前导航和页签的材质，缺省沿用 `--card-material`。
`--interactive-spotlight` 控制悬停时的跟随光，默认关闭，减少动效时自动停用。

- `app.Backdrop.PlayFx(-1)` 开启跟随皮肤播放。传入具体效果编号可独立选择效果。
- `app.Backdrop.SetStaticSkinFx()` 恢复皮肤静态首帧并清除效果覆盖。
- `app.SetBackdropFx(false)` 隐藏效果层并保留当前选择。传入 `true` 可恢复播放。
- `app.Backdrop.FxEnabled()` 查询播放开关。`app.FxActive()` 表示有可绘制的效果，包含静态首帧。

## 弹层和反馈

`Layer` 的入口、配置、句柄、动画与消息栈位于 [Widget/Layer](src/Zan/Gui/Widget/Layer/)。直接使用 `Layer` 的项目请增加 `using Zan.Gui.Widget.Layer;`，原有 `Message`、`Toast`、`Notification` 和 `FeedbackHandle` 仍由 `Zan.Gui.Widget` 提供。

在 UI 线程操作当前窗口。`Modal.Show(app)` 和 `Drawer.Show(app)` 直接委托给 `Layer.Open`，通过 `LayerSurface` 共用开关绑定、遮罩、动画和输入处理。嵌入页面的实例仍可用无参 `Show()` 或 `Opened` 绑定控制显隐。`AlertBox` 和 `Prompt` 是可嵌入的页面控件，弹窗使用 `Layer.Alert` 和 `Layer.Prompt`。

已有的 `Drawer` 和 `Modal` 可直接调用 `Layer.Open(app, control)`，保留其绑定和关闭策略。`Layer.Slide` 接受 `left`、`right`、`top`、`bottom`，尺寸使用逻辑像素。`Layer.CloseTop(app)` 优先关闭最上层交互弹层，当前没有交互弹层时清空提示。

```zan
Drawer settings = Layer.Right(app, "设置", new Input("工作区名称"), 360);
Message.Success(app, "已保存");
Toast.Show(app, "链接已复制");
FeedbackHandle job = Notification.Show(app, "正在导出", "12 月销售报表", 0);
// 后台任务结束后，在 UI 线程关闭指定通知。
job.Close();
```

- 内置弹层展开后的内容区使用不透明底色，包括玻璃皮肤、壁纸模式、表格筛选菜单和工具提示。遮罩、阴影、圆角和开合动效保留透明度。自定义浮层可使用 `Card` 加 `popover-card` 类复用同一规则。

启动 `build/GuiGalleryDev.exe layer porcelain` 可直达「反馈与浮层 → Layer 弹层」。可试用九宫格定位、四边抽屉、锚点提示、分层编辑和按 ID 管理通知。九宫格上方的选项控制遮罩、Esc 和自动关闭。「本地相册」通过系统选择器读取所选图片。

### 统一打开和管理

`Layer.Open(app, options)` 返回 `LayerHandle`。同一窗口内非空 `Id` 重复时返回已有句柄，保留当前输入和回调。传入的 `Content` 须为尚未挂载的控件。窗口已停止、内容已有父级或提示锚点失效时，返回的句柄 `IsOpen()` 为 `false`。同一抽屉或对话框实例关闭后才能换窗打开。

```zan
LayerHandle detail = Layer.Open(app, new LayerOptions {
    Id = "report", Kind = LayerKind.Page, Title = "报表详情",
    Content = new Label("12 月销售报表"), Width = 480, Offset = "rt",
    MaxMin = true, Movable = true, Shade = true, ShadeClose = false, Escape = true
});
if (detail.IsOpen()) {
    detail.SetTitle("报表已生成");
    detail.Resize(560, 320);
    detail.MoveTo(48, 32);
}
// 稍后在 UI 线程按 ID 关闭，也可直接调用 detail.Close()。
Layer.Close(app, "report");
```

| 使用场景 | 入口与行为 |
| --- | --- |
| 自定义内容 | `Layer.Page` 接收标准控件，`Layer.Tab` 接收 `Tabs`，`Layer.Photos` 接收图片路径列表和从 0 开始的索引。三者按 `LayerKind.Page` 管理。 |
| 确认与输入 | `Layer.Confirm` 使用确定和取消回调。`Layer.Prompt` 的 `Submit` 返回 `false` 时保留输入并继续编辑。`Password` 使用单行密码框，`Multiline` 使用多行文本框，`MaxLength` 设置输入上限。 |
| 加载 | `Layer.Load(app, text, timeoutMs)` 每窗只显示一个，重复调用沿用原有文字和截止时间。传 0 表示由调用者关闭，后台任务成功、失败或取消后都应在 UI 线程关闭。关闭提示本身不会取消任务。 |
| 锚点提示 | `Layer.Tips(app, anchor, text, side)` 支持四边，靠近窗口边缘时自动避让，锚点隐藏或移除后关闭。 |
| 窗口与位置 | `Offset` 可选 `center`、`t`、`b`、`l`、`r`、`lt`、`rt`、`lb`、`rb`。对话框支持 `Full()` 和 `Restore()`。抽屉由 `Side` 决定方向，左右使用 `Width`，上下使用 `Height`。 |

### 页面弹窗的标题栏

`LayerKind.Page` 默认允许拖动标题栏。设置 `Movable = false` 可禁用拖动。设置 `MaxMin = true` 显示最小化和最大化按钮，双击标题栏可在最大化与普通尺寸间切换。标题栏操作区不触发拖动。图库的「报表详情」和「全屏打开」演示了这两种初始状态。

- `MoveTo(x, y)` 按内容区左上角定位，单位为逻辑像素。移动范围限制在窗口内，最大化和最小化期间忽略移动请求。
- `Maximize()` 与 `Full()` 等价。`Restore()` 回到普通尺寸，保留此前移动到的位置。`IsFull()` 和 `IsMinimized()` 查询当前显示状态。
- `Minimize()` 将页面收到底部，释放遮罩和键盘焦点，保留编辑内容、句柄和计时。点击底部标题或再次打开相同 `Id` 可恢复之前的窗口状态。有模态框或菜单时先关闭该层。F6 优先处理带操作的通知，其次恢复最近最小化的窗口。

### 多窗口模式

```zan
LayerHandle draft = Layer.Open(app, new LayerOptions {
    Id = "draft", Title = "草稿", Content = new Input(), MultiWindow = true, MaxMin = true
});
Layer.Open(app, new LayerOptions {
    Title = "预览", Text = "草稿预览", MultiWindow = true, MaxMin = true
});
draft.BringToFront();
```

`MultiWindow = true` 仅用于 `LayerKind.Page`，在当前应用窗口内打开独立浮窗。此模式关闭遮罩和外点关闭，页面仍可操作。默认按六个位置循环错开，指定边角 `Offset` 或调用 `MoveTo` 可自定位置。点击露出的窗口、调用 `BringToFront()` 或重新打开相同 `Id` 都会将该窗口移到最前面。菜单和模态框优先，浮窗不能越过它们。

按 Esc 关闭最上面一层。若该层设置了 `Escape = false`，它和下层窗口都会保留。图库「多窗口模式」一次打开三个窗口，可继续追加、拖动、置顶和逐个关闭。

### 会话管理

- `Layer.Find(app, id)` 和 `Layer.Last(app, kind)` 查无结果时返回 `null`。`CloseLast(app, kind)`、`CloseAll(app, kind)` 和 `CloseAll(app)` 只管理相应窗口的 Layer 实例。关闭下层句柄时保留后来独立打开的对话框。重复关闭旧句柄不会影响新实例。
- `LayerOptions` 默认开启遮罩、关闭按钮和 Esc，点击遮罩默认保留弹层。`Shade`、`ShowClose`、`Escape` 和 `ShadeClose` 可分别配置。`Skin` 为附加样式类。`DurationMs` 为毫秒，负值沿用各类型默认值，0 保持打开，正值最多一天。
- `Opened` 在成功挂载后调用，`End` 在关闭时调用。内置确认和取消按钮分别执行 `Yes`、`Cancel`，执行时窗口已经关闭。Esc、遮罩和关闭按钮不会触发 `Cancel`。`Buttons` 可传任意数量的标准控件覆盖默认按钮，点击行为和关闭时机由调用方绑定。通知操作可用 `AcceptText` 和 `Yes` 配置。

### 锚点提示 Tips

`Layer.Tips(app, anchor, text)` 默认在右侧显示 3 秒。第四个参数可以是 `top`、`right`、`bottom`、`left`，也可以依次传 `1`、`2`、`3`、`4`。提示会跟随锚点移动，遇到边界或已有提示时依次尝试对侧和另外两侧。四边均放不下时，提示移入普通消息队列并隐藏箭头。`LayerHandle.TipSide` 返回实际方向，未附着时为空字符串。

```zan
Layer.Tips(app, nameInput, "请输入姓名", 1);
LayerHandle hint = Layer.Open(app, new LayerOptions {
    Kind = LayerKind.Tips, Anchor = saveButton, Side = "bottom", TipsMore = true,
    Text = "修改将自动保存", TipColor = 0xff087866, TipGap = 4, Width = 220,
    DurationMs = 0, AcceptText = "知道了", Yes = () => { }
});
```

- 新提示默认替换本窗口已有的 Tips。设置 `TipsMore = true` 保留旧提示，所有轻量反馈共用每窗最多 5 条的队列。`Layer.CloseAll(app, LayerKind.Tips)` 仅清理锚点提示。
- `TipColor` 为 0 时随主题切换。指定颜色时背景保持不透明，文字按对比度选用黑色或白色。`Width` 限制最大宽度，默认 280 逻辑像素。`TipArrow = false` 隐藏箭头，`TipGap` 指定箭头尖端到锚点的距离，默认 4 逻辑像素。
- `DurationMs = 0` 时提示常驻并显示关闭按钮，可用 `ShowClose = false` 隐藏。用 `Title` 增加标题，`AcceptText` 与 `Yes` 增加操作。按 F6 可进入可操作的提示。

### 加载进度与关闭倒计时

`LayerKind.Loading` 默认使用 `LayerLoadingStyle.Spinner`。知道任务总量时可选择 `Bar`、`Ring` 或 `Dashboard`。设置 `Content` 可以使用自己的标准控件，此时由调用方更新内容。以下调用在 UI 线程执行。

```zan
LayerHandle task = Layer.Open(app, new LayerOptions {
    Kind = LayerKind.Loading, LoadingStyle = LayerLoadingStyle.Bar,
    Text = "正在读取报表…", Width = 320, ShowClose = false
});
task.SetProgress(45, "正在写入文件…");
task.SetProgress(100);
task.Close();
```

`Percent` 为初始百分比，`SetProgress` 将数值限制在 0 到 100 之间。省略文字时保留原文，传空串可隐藏文字。旋转指示只更新文字。进度到达 100 后由业务决定何时关闭，已关闭的句柄忽略后续更新。图库里的进度为模拟值，点击「取消加载」或按 Esc 会停止模拟。

`Alert` 和 `Confirm` 可以同时设置 `Countdown = true` 和正数 `DurationMs`。内置确认按钮每秒更新剩余时间，超时仅关闭弹层并触发 `End`。使用自定义 `Buttons` 时，按钮文案由业务维护。

### 弹出动画

`LayerOptions.Animation` 对弹窗、抽屉和提示生效。图库的「入场动画」一栏可以逐个预览。按「重播动画」会调用 `LayerHandle.Replay()`，只重播内容区，保留焦点、输入、截止时间和已有句柄，不再次调用 `Opened`。

```zan
LayerHandle preview = Layer.Open(app, new LayerOptions {
    Title = "报表已生成", Text = "共 2,480 行。", Width = 400,
    Animation = LayerAnimation.Bounce, ShadeClose = true
});
```

- `Default` 沿用控件原有的 CSS 动画，`None` 跳过入场和遮罩淡入，提示到期立即移除。系统启用减弱动效时直接显示终态。
- `Zoom`、`Drop`、`Rise`、`Turn`、`Shake`、`Bounce` 分别对应缩放、顶部落下、底部弹起、旋转、轻晃和回弹。`FromLeft`、`FromRight`、`FromTop`、`FromBottom` 表示滑入的起点。四向滑入、顶部落下、底部弹起和默认抽屉都从窗口内容区边界外开始。位移按实际位置、尺寸和阴影计算，重播时采用最新布局。以上变换保留实底。`Fade` 单独提供淡入效果。
- 对话框和抽屉关闭时立即释放焦点和输入拦截。定时轻提示沿用退出动画，主动关闭立即移除。`DurationMs` 控制显示时长，动画速度由样式表控制。

### 页面提示和轻量反馈

- `AlertBox` 是页面内的提示条，支持自定义正文和操作插槽。需要用户确认时用 `Layer.Alert(app, title, text)`，按 Enter 确认或 Esc 返回。
- `Message` 居上，`Toast` 居下，`Notification` 位于右上角。`Layer.Msg`、`Layer.Toast` 和 `Layer.Notify` 提供快捷调用。通知只在应用窗口中显示。普通消息默认停留 2.6 秒，带动作的轻提示停留 4.2 秒，通知默认 6 秒。`Notification.Action` 和时长为 0 的通知保留到关闭或被挤出。
- 同一窗口最多显示五条，窗口过小时优先保留新消息。提示不会替换菜单或对话框。悬停或聚焦时暂停计时，按 F6 进入操作区，Tab 切换，Enter 或空格执行，Esc 或 F6 返回。`Layer.ClearFeedback(app)` 只清理当前窗口的提示。`OverlayHost.Depth()` 只统计交互弹层，`FeedbackRoot()` 单独返回提示容器。

`tests/gui/overlay_motion_test.zan` 覆盖时间推进、焦点与跨窗清理。直接运行测试程序时可设置 `ZAN_FEEDBACK_BENCH=1`，输出六轮各 300 条消息的创建、布局和淘汰耗时，单位为微秒，不含呈现。

## 选择器和输入控件

- `SelectBox.Filterable(true)` 在普通下拉列表中挂载标准 `Input`。`FilterHint` 和 `EmptyText` 可替换搜索提示和空结果文案，对应标记属性 `filterHint` 和 `empty`。输入后按上下键浏览，回车选择首个可用匹配项，Esc 取消。重新打开会清除用户上次输入的搜索词。预设筛选用 `SetFilterText`。分组、禁用和过滤均保留原选项索引。
- 超过 64 个候选项或开启搜索时，普通下拉复用 `VirtualList`。自定义行样式需遵循主题小号行高。通过 `Selected()` 和 `Choose()` 读写逻辑选项，视口外的按钮可能已释放。过滤仍逐项匹配本地数据。树形、级联和自定义弹层使用各自的内容。
- `VirtualList` 字符串行支持方向键、Home、End 和翻页键移动焦点。移动焦点不会自动提交选择。
- `Slider` 用方向键微调，Home 和 End 跳到两端。步长不能整除量程时，最后一步缩短到上限。`StepOnMarks` 限定在量程内的有效刻度。`AddMark` 和 `MarksSpec` 提供文字，最多显示 24 个标签，空间不够时优先显示首尾。双端滑杆用空格切换操作端点。重合时向数值增大的方向拖动上限，反向拖动下限。按 Esc 取消拖动，保留最近一次 `Change` 的值，不触发 `DragEnd`。
- `Rate` 用方向键调整星级，Home 和 End 跳到两端。开启 `IsClearable` 后，重复点击同一星级或按 Delete、Backspace 可以清空。悬停只预览，切为只读或禁用会清除预览。
- `ColorPicker` 聚焦时按 F4、Alt+↓、Enter 或空格打开。默认面板用 F2 切换允许的颜色格式，Enter 提交通道值，Esc 关闭并返回触发点。无效输入保留在当前输入框并标红。HSL 和 HSB 只输入三个通道时保留原透明度。`AlphaText()` 输出可还原原始字节的透明度，最多三位小数。
- `DatePicker` 在输入框按 F4、↓ 或 Alt+↓ 打开默认日历。确认或按 Esc 取消后回到原输入框或按钮。日期区间在第二次点选时写入绑定，可连续选同一天。关闭或外部修改值会丢弃未完成选择。清空后 `GetDate()`、`GetStart()` 和 `GetEnd()` 返回 `null`，`FormatText()` 返回空串。非法日期和越界时分保留输入文本与上次有效值。`readonly` 或 `editor.ReadOnly(true)` 阻止编辑和弹层选取。
- `Calendar` 用左右键移动一天，上下键移动一周，Home / End 定位月初和月末，PageUp / PageDown 翻月，按住 Shift 翻年。`CursorDate()` 是当前浏览日，Enter 或空格确认。`Change` 只报告值变化，`Confirmed` 也报告重复确认同一日期，清除已有日期时两者都触发。日期按钮和星期文案跟随 `Lang`，绑定仍使用 `YYYY-MM-DD`。
- `Input.ReadOnly(true)` 和 `TextArea.ReadOnly(true)` 允许选取文字并阻止编辑。`InputNumber` 对输入中的负号等中间文本暂不报错，提交无法解析的文本会触发 `Invalid` 并保留已提交数值。`TryParseScaled` 可区分解析失败与合法的零。
- `Input` 和 `TextArea` 的 `Insert`、`DeleteSel`、`DeleteCandidate`、`Clear`、`Undo` 和 `Redo` 遵守只读、禁用和加载状态。`SetText` 可用于程序赋值。更换绑定对象或从模型读到不同的值时会清除旧选区和历史。过滤或限长拒绝输入时保留原选区。剪切时先检查过滤结果并写入剪贴板，写入失败会保留原文、选区与撤销历史。撤销和重做分别保留至多 64 步、8 MiB 的 UTF-8 文本快照，单份超过预算时仍保留最近一步。
- `TextArea` 在源文本中保留 CRLF，光标跨行和删除时把 CRLF 当成一个换行。`InputOtp` 的 `length` 最小为 1。将 `Filter` 设为 `Input.OnlyDigits` 后可直接粘贴 `12-34 56`。整次粘贴只通知一次 `Change`，从未填满变为填满时再通知 `Complete`。

### 回归和基准

窗口回归依赖 `Zan.Gui.Testing` 的 `resize` 驱动命令。用 `scripts/build_gallery.ps1` 构建开发示例后，执行 `python -B tests/gui/widget_gallery_regression.py`。该脚本通过窗口驱动注入输入，在浅色和深色皮肤下逐页切换分区，验证中文替换、撤销重做、多行计数和验证码改位，检查页签布局和激活项，对比下拉框悬停、移出及筛选的像素，并验证窄窗恢复后的选中值。运行时避免移动实体指针干扰测试。

`tests/gui/selectbox_routed_input_test.zan` 在设置环境变量 `ZAN_SELECT_BENCH=1` 时额外输出 2,000 项和 100,000 项的首次打开耗时、100 次重复打开的平均和最大耗时、弹层节点峰值。直接运行编译好的测试程序采样，常规 CTest 保持该变量未设置。时间以微秒为单位，只计 `SetOpen(true)`，不计建模、绘制和屏幕合成。`tests/gui/style_context_cache_test.zan` 用 6,000 个临时名称检查缓存容量、ID 规则和主题更新。

## 自定义字体图标

在 UI 线程创建控件前，为应用的单色轮廓字体注册一个前缀。以下片段需要
`using Zan.Gui;`、`using Zan.Gui.Widget;` 和 `using Zan.Gui.Graphics.Icons;`。
把 `0xE600` 换成字体中实际的码点。

```zan
if (IconFont.Register("my", "assets/fonts/iconfont.ttf")
    && IconFont.Add("my:home", 0xE600)) {
    IconView icon = new IconView("my:home", 24);
    Button home = new Button("首页");
    home.Icon = "my:home";
}
```

使用阿里 Iconfont 下载包时，可在 `Register` 成功后用下面一行批量替代 `Add`。
`File` 需要 `using System.IO;`。`AddJson` 接受 JSON 文本，返回成功绑定的条数。

```zan
int count = IconFont.AddJson("my", File.ReadAllText("assets/fonts/iconfont.json"));
```

- `glyphs` 数组中 `font_class` 为 `home` 的条目对应 `my:home`。优先读取十六进制
  `unicode`，缺省时读取整数 `unicode_decimal`。无效条目和缺失的字形会被跳过。
- 路径相对进程工作目录。发布时带上字体文件，或用 `IconFont.RegisterBytes("my", data)`
  从 `byte[]` 注册。图标只查询指定字体，保持原始宽高比并在图标框内居中。
  `IconView` 的尺寸、颜色、旋转以及 `Button.Icon` 的主题样式沿用现有控件行为。
- 前缀和名称区分大小写，用单个 `:` 分隔。相同码点可在不同字体中独立使用。
  `Add` 可覆盖同名映射。注册和添加失败返回 `false`，保留旧值。成功重新注册
  同一前缀会清空该前缀的映射。`IconFont.Unregister("my")` 可移除整组图标。
- 不带前缀的内置图标（如 `home`）和内联 SVG 保持原有行为。字体图标无需加入
  `iconlist`，也不会改变 `Label` 等正文控件的字体回退顺序。

## 架构要点

1. **保留式控件树与路由事件（Retained Control Tree & Routed Events）**
   - **适用场景**：所有业务界面与扩展组件（Form、Card、Tabs、Button、Input、VirtualList、ChatView 等），由 HTML 标签或声明式代码长成长生命周期的 `Control` 树。
   - **输入根与绘制**：`SetRootControl` 选择输入树；`RenderTree` 绘制已有树，不自动登记输入根，也不代替 Measure/Arrange。嵌入树通过真实父树或现有输入根适配器接入。
   - **Visual Tree 路由分发（Tunneling & Bubbling）**：自 Root 向叶子的隧道阶段与自叶子向 Root 的冒泡阶段，`e.Handle()` 终止冒泡。`CapturePointer(control)` 用于普通按压，拖动使用二参 `true`，触摸越过阈值后仍继续；主键 Up 提交最终坐标后释放，Cancel 清理状态。
   - **长按**：`OnLongPress` 订阅接入共同手势状态机，保留原始 Down 的叶节点来源，静止达到500ms触发一次；越过12px阈值或退出输入树时取消。组件固有长按可覆写 `AcceptsRetainedLongPress()` 明确认领，普通命中或泛路由订阅不会自动认领。绘制不驱动长按计时。
   - **锚定弹层生命周期**：换根与摘除输入子树会关闭失去输入归属的旧锚定弹层，即使锚点没有焦点或捕获。聚合输入根仍包含锚点时保留；点坐标菜单仍由调用方显式关闭。取消或关闭回调可以创建新输入与弹层，共享宿主按各自身份和登记代次保护新状态。
   - **稀疏属性容器（`ControlExtra`）**：将数据绑定、浮动布局、动画过渡、事件槽位与无障碍语义（`a11yRole`, `a11yLabel`）等 38 个低频字段收拢于按需分配的 `ControlExtra` 容器，使基础 `Control` 节点体积缩减 62%（约 280 字节），支撑上万节点无GC停顿。
   - **无障碍与自动化测试（A11y Semantic Tagging）**：核心控件原生支持角色与标签标注，`UiDriver` 可直接通过 `@role:label` 进行语义化断言与点击，免受像素坐标漂移影响。

2. **两大创作范式（Two-Paradigm Standard）**
   - **范式一：HTML + CSS**：Markup 标签由底座解析为现代盒模型，外观完全由 CSS 级联与 Theme token 决定，排版纯走 CSS（Flex/Grid/Flow）。
   - **范式二：保留模式声明式对象树**：代码侧使用 `Children = { ... }`、`ClassName = "..."` 或 Add/With 建树，排版纯走 CSS（Flex/Grid/Flow）；集合入口必须收养子节点并继承宿主。两种模式共用 PropSpec、ModelBinder 与 GetProp/SetProp，代码也可配置 `Binding<T>` 字段。
   - **组件开发约定**：图表、HMI、代码高亮等 UI 的像素绘制封装在标准控件内部 OnPaint，对外暴露属性与数据绑定。此约定不代表全部遗留组件与调用方已迁移，当前缺口和验收结果见架构文档。

3. **数据驱动虚拟化视口（Data-Driven Viewports）**
   - **适用场景**：高吞吐数据流、海量数据报表与动态图表（`DataTable`、`ChartView`）。
   - **虚拟化原语（`VirtualScrollHost`）**：行切片、视口裁剪、分页与点击判定抽离为纯计算基元，状态外置，供控件在自己的绘制里实现零堆分配的帧绘制。

Resources ride inside the package and zanc discovers them from package source
roots (stdlib copies win if present):

- `src/Gui/skins/`, `src/Gui/icons/` — embedded at compile time, resolved at
  run time.
- `src/Gui/drivers/<target>/` — per-target `zan_gui` driver import libraries
  and `driver.manifest`; zanc bundles the driver when the image emits
  `zan_gui_*` imports.

Browser components live in separate sibling packages (`Zan.Gui.Browser` shared
contract/base + `Zan.Gui.WebView` / `Zan.Gui.Cef` / `Zan.Gui.Firefox`); `App`
has no build-time dependency on any of them.

`Form.Create` / `Run` provide the base window and system caption buttons.
Optional services are installed by the application before `Run` or `App.Show`:

```zan
using Gui.Theme;
using Gui.Diagnostics;
App app = form.GetApp();
ThemeSettings.Enable(app);                   // caption button and retained settings drawer
GuiDevTools.Enable(app);                     // F12 live inspector drawer (box model, CSS cascade trace, frame stats)
Gui.Backend.UiDriver.Enable(app);            // ZAN_UI_SCRIPT, started after Show settles client metrics
GuiFrameProfiler.EnableFromEnvironment(app); // ZAN_FRAME_PROF=1 frame log
```

Skin selection through `EnableSkins` / `ApplySkinName` works independently of
the settings drawer. `ThemeSettings.Show(app)` and `ThemeSettings.Toggle(app)`
open/toggle that drawer directly (`using Gui.Theme;`).
Setting `ZAN_UI_SCRIPT` or `ZAN_FRAME_PROF` alone no longer installs an optional
service into every window. `UiDriver.Begin(app)` remains the explicit start
entry for automation clients whose window is already shown. Enabling UiDriver
also opts into the frame profiler when `ZAN_FRAME_PROF=1` is set.

The default log is `zan_frame_perf.log` in the working directory. Every 60 frames
`render_ms` and `present_ms` report mean CPU time in the two frame phases.
`interval_p95_ms` and `interval_p99_ms` use the nearest rank of consecutive
frame start intervals, including simulation, idle waits and pacing. The first
window has one fewer interval. Each window keeps at most 4096 intervals.
For interactive latency comparisons use a continuously animated workload.

`backend` identifies the active device API. `batches`, `snapshot_blits`,
`readbacks` and `readback_pixels` are shared GUI device counter deltas across
all windows. A snapshot blit copies a destination region on the GPU. A readback
transfers pixels to the CPU. These counters exclude game draw calls issued
through direct 3D interop. `Canvas.Backend()` retains its legacy GPU flag.

Desktop GL 4.1+ and OpenGL ES 3+ can reuse linked program binaries across
launches. The automatic cache covers programs with at least 8 KiB of combined
GLSL. It requires a driver binary format, native SHA-256 support and a private
cache location. WebGL continues to compile source. The default subdirectory is
`Zan/gl_programs` under `%LOCALAPPDATA%`, `$XDG_CACHE_HOME` (or `~/.cache`),
Apple's `~/Library/Caches`, `ZAN_ANDROID_FILES_DIR` or `ZAN_OHOS_FILES_DIR`.
Set `ZAN_GL_PROGRAM_CACHE_DIR=0` before GL initialization to disable it. An
absolute path to a trusted, app-private directory enables caching for small
programs as well. Never share this directory with untrusted writers.

`GuiGlShaders.ProgramBinaryHits` counts successful driver loads in this
process. The cache has 256 slots, each holding up to 1 MiB of driver data.
Shader source, vendor, renderer and driver version determine the key. A slot
collision, failed integrity check or rejected binary falls back to source.
Export runs at loop exit or when disposing the GL context, so the first
close after compiling new shaders can take longer. Benchmark repeated launches
against the same executable with the driver's own cache warm.

Platform presenters borrow read-only, tightly packed pixels for the current
synchronous call. Finish consuming the pointer before drawing, resizing or
releasing the surface. `GuiRuntime.GetPixels` still returns a separate mirror
that can be replaced on the next snapshot of that surface.

For remote images (`http://` / `https://`), explicitly import `Gui.Http` and
call `ImageHttp.Install()` before creating the view. Local and embedded images
work without this setup.

Use `Html.LoadWith` or `Html.ParseWith` when the application owns the set of
controls that a document can use. The factory receives the normalized kind
(`Button` for `<button>`, `InputNumber` for `<input type="number">`). It
returns a fresh control, or `null` to render the tag as an ordinary `Element`.
The document uses the same factory for includes and template row clones. For
custom components, register their definitions with
`UserComponentRegistry.RegisterDefinition(name, doc)` and have the factory call
`UserComponentRegistry.BuildWith(name, factory)` for the component kinds it supports.

```zan
static Control CreateControl(string kind) {
    if (kind == "Button") { return new Button(); }
    if (kind == "Label") { return new Label(); }
    return null;
}

// Inside the application entry point, after creating the host:
Control view = Html.LoadWith(app, "<label>Ready</label><button>Save</button>",
    handlers, "", CreateControl);
app.SetRootControl(view);
```

Named window documents accept the same factory through `Form.ShowWith`,
`ShowOffscreenWith`, `ShowDialogWith`, `ChildWindow.OpenHostWith`, and
`OpenStandaloneWith`. `Html.Load` and `Html.Parse` retain the standard HTML
vocabulary and resolve extensions through `ControlFactory`. `Form.Show` and
the original child window entry points install the standard design factory
when they find a matching document.

Published forms accept the `document`, `factory`, and `register` arguments in
`ShowWith`, `ShowOffscreenWith`, and `ShowDialogWith`. Child windows accept the
same arguments in `OpenStandaloneWith` and after the parent in `OpenHostWith`.
Pass the exact resource name from `--embed path=resource-name`. Project
publishers can forward each `gen.embed` entry in `zan.proj` as an `--embed`
argument. Applications that relied on automatic window resource discovery
must declare those documents and fragments when publishing. Each
`<include src="…">` also uses its full embedded resource name. Register document
actions with `ModelBinder.Handle` and `HandleArg` in the `register` callback.
For a button declared as `@click="save"`, register `binder.Handle("save", this.Save)`.
The window checks for missing resource names and unregistered actions before
opening. The explicit entry points support template and two-way model bindings
and run the existing window lifecycle hooks.

For documents with explicit events and no model directives, use
`Form.ShowStaticWith(document, factory, register, onLoad)` or
`ShowOffscreenStaticWith`. Register actions through `HandlerRegistry.Set` and
`SetArg`. The optional `onLoad` callback receives the assembled form after
event wiring. The development overload omits `document` and looks it up by
class name. The static entry points reject missing actions and model
directives before opening the window. Use `ShowWith` for `bind`, `:prop`,
and `data-for`. The `gui-empty` template uses the static entry point and
enables the settings drawer and UI automation only in development builds.

`Form.Show`, `ChildWindow.SetView` and `UiViewScope.Bind` assemble the real
`ModelBinder` for model paths, template rows and two-way binding. Hand-built
windows can register their binder through `App.RegisterModelHost`; layout and
writeback consume only the `AppModelHost` lifecycle contract and existing loop
registration. Plain typed `Binding<T>` controls do not install a model engine.

## Local Progress animation

Call `form.SetLocalAnimation(true)` before running a Form to enable local
updates for a single processing bar Progress on the Windows x64 CPU renderer.
The Form paints normally to establish the background. During a phase-only
update it restores that background, redraws the stripe, and submits the clipped
fill rectangle in client device pixels.

A processing stripe moves one device pixel every 33 ms. Use
`progress.Processing(true).DisplayCadence(true)` to sample intermediate
positions at the window's display cadence in both ordinary frames and local
updates. On Win32 the monitor rate sets the timer cadence. Use
`DisplayCadence(false)` to restore the default integer-pixel updates.
Reduced motion keeps the stripe stationary in either mode.

Input, scrolling, layout or DPI changes, model polling, and later paint that touches the
stripe use the ordinary Form frame. For custom paint, keep state changes outside
paint callbacks and request a redraw when state changes. The option defaults to
false and can be turned off with `form.SetLocalAnimation(false)`.

Ordinary partial frames are on by default (`form.GetApp().SetPartialFrames(false)`
turns them off), and a Form reuses committed layout when only a paint animation
is due (`form.SetReusePaintLayout(false)` turns that off). A processing Progress with
a non-live value can use this path. The Form composites the damage rectangle in
paint order, including any overlapping translucent controls. The paint clip and
native dirty rectangle use the same client device pixels. Input, scroll and DPI
changes use normal layout and input preparation.

Request a redraw after changing layout or style through public fields or after
changing custom paint state. Keep paint callbacks free of layout mutations. A
custom leaf can opt in to culling through `PaintWithinBounds()` if its paint is
confined to its arranged box. Layout reuse defaults to on and can be disabled
with `form.SetReusePaintLayout(false)`.

## Native platform contracts

`IPlatformWindow` and `IPlatformShell` select Win32 on Windows and the
`zan_gui_*` C ABI on the other targets. Native sources are in
`src/drivers/gui/`; each target needs a driver built from the matching sources.
A source implementation or successful cross-compilation alone does not establish
native UI behavior on that platform.

- Desktop X11 and Cocoa accept client resize dimensions in **device pixels**.
  `ResizeClientExact` uses the same native operation; neither method promises a
  synchronous resize event. Cocoa converts through the target window's backing
  scale. Mobile surfaces follow their host layout, so client resize and desktop
  window positioning do not resize or move the mobile host.
- X11 Xdnd and Cocoa file-URL drops expose paths for the **current dequeued
  event and window**. Check `DropPending()` and consume `TakeDroppedFiles()`
  during that event; advancing to another event releases unconsumed paths.
  Remote file hosts and invalid UTF-8 paths are rejected. X11 cancels an
  unanswered selection request after one second and currently rejects
  incremental (`INCR`) selection transfers.
- Android, iOS and OHOS text-input sessions use `ImeSetOpen`, `ImeSetCaret` and
  `ImeComposing`. Text events carry Unicode scalar values; backspace uses text
  code 8. Desktop input methods own their composition UI and may return an
  empty composition string. iOS keeps marked text in a UIKit text-input proxy;
  this interface does not provide the application's full document context or
  promise grapheme-cluster deletion.
- OHOS clipboard reads and writes use the system Pasteboard/UDMF services
  (API 13). Missing services, denied access and other failures return a
  failed write or an empty read result. The platform layer loads these
  services dynamically and does not substitute a process-local clipboard.

### OHOS host integration

The OHOS platform layer is pure Zan (`src/Gui/Platform/Ohos/`). Build the app as
a shared library, for example
`zanc app.zan --auto-stdlib --target ohos-arm64 --emit-lib -o libmain.so`,
and package it in a HAP. There are two ways to host it:

1. **XComponent only.** When the library loads, it registers a NAPI module
   named after its file (`libmain.so` registers `main`). An ArkTS page with
   `XComponent({ id: 'zan', type: XComponentType.SURFACE, libraryname: 'main' })`
   needs no native shim. The library binds the surface, touch, key, focus,
   blur and surface show/hide callbacks, then runs the Zan `Main` on its own
   thread with a 16 MB stack. Touch coordinates are surface pixels.
2. **Existing native shim.** A HAP shell with its own NAPI module calls
   `zan_gui_ohos_xcomponent_init(env, exports)` to bind the callbacks, then
   either `zan_gui_ohos_start()` or its own worker thread calling
   `zan_hap_main()`. It can also drive the flat bridge instead of the
   XComponent callbacks: `zan_gui_ohos_attach/detach/touch/touch_pointer/key/
   set_focus/set_visible/set_dpi/set_safe_area/set_keyboard_height/
   set_files_dir`. The signatures are listed in `OhosHostExports.zan`.

Every bridge call is thread-safe and may arrive before `Main` has started.
When the host does not report a density, the library reads the default
display's `densityDpi`. The refresh rate comes from `OH_NativeVSync_GetPeriod`,
falling back to the display manager and then to 60 Hz. Animation frames are
paced by `OH_NativeVSync_RequestFrame`. The CPU present path copies only the
damage each BufferQueue buffer has missed since it was last written, and
submits the frame's damage rectangle. Set `ZAN_OHOS_FULL_COPY=1` to force
full-frame copies when diagnosing.

After every surface attach, and whenever the surface's screen position, layout
or transform changes, the host should report the surface geometry for
input-method candidate positioning:

```c
int32_t zan_gui_ohos_set_geometry(double surfaceScreenLeftPx,
                                 double surfaceScreenTopPx,
                                 double physicalScreenPxPerSurfacePx);
```

The origin is the surface's absolute position in physical screen pixels,
including window and content offsets. Convert ArkUI `vp` coordinates first;
parent-relative XComponent offsets alone are insufficient. An untransformed
surface uses scale 1. A non-positive or non-finite scale invalidates the
geometry and returns -1; valid geometry returns 0. Until valid geometry
arrives, the input method gets no cursor updates.

Soft-keyboard and IME text input (Chinese pinyin and other composing input
methods) uses the InputMethod Kit C API (API 12, `libohinputmethod.so`, loaded
at run time). Focusing a text control attaches an `OH_TextEditorProxy` session
and shows the keyboard; tapping again after the user hides it shows it again.
Committed text arrives as character input. The IME's preview text (for
example pinyin while composing) is exposed through `Ime.Composing()`. Delete,
enter, cursor-move and select-all/cut/copy/paste requests map to the matching
keys. The editor's text is not shared with the IME, so suggestions run without
surrounding context. Set `ZAN_OHOS_IME_NO_PREVIEW=1` to let the IME show the
composition in its own candidate bar. When the API is missing, only hardware
keyboards work (US layout).

The focused regressions are `conformance_gui_capi_platform` and the
`case_gui_mac_*` cases. They do not replace system keyboard, permissions or
cross-app clipboard checks on devices. Cocoa
window/drop behavior requires a macOS SDK and a graphical macOS session;
Retina, mixed-display scaling and real desktop drag sources need native
acceptance checks.

## Embedding a native child window

`Zan.Gui.Core.NativeWindowHost` participates in layout, tab visibility, scrolling,
overlay clipping and app shutdown. Supply a factory that returns a fresh
`NativeWindowEntry` for each attachment. The adapter owns the backend-specific
window creation and teardown. For example, given a `PlayerEntry` adapter, use

```zan
NativeWindowHost player = new NativeWindowHost((App app) => new PlayerEntry());
tabs.Page(0).Add(player);
```

- `PrepareEndpoint(app, x, y, w, h)` creates the child hidden on first use and
  updates its bounds in client pixels on later UI turns. Keep this idempotent.
- `ApplyClip(spec)` receives the visible rectangles in client pixels as
  `x,y,width,height;...`. An empty string hides the child without unloading it.
  On Windows, `Win32Shell.SetEmbeddedClip` converts to child coordinates.
  Hide the child on failure. Apply the region before showing the child.
- `SetInputEnabled(enabled)` returns true if the backend can disable native
  input separately. Windows adapters can use `Win32Shell.SetEmbeddedInput`.
  When this returns false, the host hides the child while input is blocked.
- `RetireEndpoint(app)` releases the attachment on removal, transfer to another
  App or loop shutdown. Keep native resources on the entry and use its weak
  `box` reference for the owning control. A hidden tab stays attached.

`WebViewBox`, `CefBrowserBox` and `FirefoxBrowserBox` already inherit this
host. Keep one box per open tab. Repeating `SetStartUrl` with the same value
preserves the current document. Use `Navigate` or `Reload` for explicit actions.
