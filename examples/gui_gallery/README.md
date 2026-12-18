# GuiGallery — Zan GUI 全组件交互演示程序

基于 `Zan.Gui` + `Zan.Gui.Markup` 构建的现代化桌面组件陈列馆（Component Gallery），全部采用标准库保留式控件组合与 `var(--*)` 样式令牌（零自绘、零硬编码颜色），支持全部 12 套官方内置皮肤实时热切换。

## 覆盖组件分类

| 分类 | 深链 ID | 覆盖组件 |
|---|---|---|
| **总览与主题** | `overview` | 组件目录、语义色阶令牌、ThemeSettings 外观抽屉（12 套内置皮肤、强调色、密度和背景动效） |
| **基础与排版** | `basic` | `Button`（7 变体 / 3 档尺寸 / `.icon-only` 正方形图标钮 / 禁用态）、`ButtonGroup`、`Label`、`TextBlock`、`RichText`、`IconView`、`Divider`、`FloatButton` |
| **布局与容器** | `layout` | `Flex` / `Row` / `Column`、`Grid`、`Card`（标准与 `Lift`）、`SplitPanel`、`ScrollColumn`、`Watermark` |
| **表单与输入** | `inputs` | `Input`、`TextArea`、`InputNumber`、`InputOtp`、`Checkbox`、`CheckboxGroup`、`Radio`、`RadioGroup`、`Switch`、`Slider`、`Rate`、`SelectBox`（单选搜索 / 多选）、`Dropdown<T>`、`ColorPicker`、`DatePicker`、`Calendar`、`FormGroup` / `FormItem` 校验表单 |
| **导航与菜单** | `navigation` | `Tabs` / `TabPane`、`Segmented`、`Breadcrumb`、`PageHeader`、`Steps`、`Pagination`、`ToolStrip`、`Ribbon`、`Menu`、`ContextMenu`、`Wizard` |
| **数据展示** | `data` | `Table`、`ListView<T>`、`VirtualList`、`TreeView`（带搜索与复选框）、`Tag`、`DynamicTags`、`Avatar`、`Badge`、`Statistic`、`NumberAnimation`、`Countdown`、`Collapse` / `CollapseItem`、`Timeline`、`Carousel`、`Marquee`、`Transfer<T>`、`Image`（内嵌矢量 SVG） |
| **高级表格** | `datatable` | `Zan.Gui.DataTable` (`DataTableControl`)：固定列、多列排序/筛选、斑马纹、行号、多选统计、条件格式数据条、Tag/Progress 富单元格、行内 Dropdown/Spinner 编辑与底部聚合汇总行，同一张工单表可选 10k、100k、500k、1000k、2000k 行 |
| **数据图表** | `charts` | `Zan.Gui.Charts` (`ChartView` + `ChartTheme`)：折线面积图、分组柱状图、环形饼图、雷达图与仪表盘，支持 `default`/`macarons`/`dark`/跟随皮肤热切与动态数据刷新 |
| **反馈与浮层** | `feedback` | `AlertBox`、`Message`（含 Undo 撤销动作）、`Progress`（线型流光 / 环形 / 仪表盘）、`Spin`、`Skeleton`、`Empty`、`Result`、`Popover`、`Tooltip`、`Modal`（确认 / 表单 / 多层栈）、四向 `Drawer`、`Prompt`、`ChildWindow` 独立子窗、纯 Zan `FilePicker` 与系统原生 `FileDialog` 双轨对比 |
| **动效与专业套件** | `advanced` | `SpringAnim` 物理弹簧实验室（Snappy / Bouncy / Smooth / Gentle）、CSS `@keyframes`（spin / pulse / float / skeleton）与 `reducedMotion` 全局开关、`QrCode` 矢量二维码（`Zan.Gui.Barcode`）、`ChatView` 富文本对话流、`Upload` 文件上传队列 |

## Windows 单文件发布

在仓库根目录使用已构建的 `build/zanc.exe` 执行以下命令。

```powershell
pwsh -File scripts/build_gallery.ps1 -Publish
```

生成的 `dist/GuiGallery.exe` 静态链接原生驱动，内置图标和 12 套皮肤。复制这一个文件即可运行。可以通过位置参数、命名参数或环境变量 `ZAN_GALLERY_PAGE` 和 `ZAN_GALLERY_SKIN` 指定初始页面和皮肤。

```powershell
.\dist\GuiGallery.exe inputs obsidian
.\dist\GuiGallery.exe --page feedback --skin liquid
```

图库沿用 Zan.Gui 的自动后端选择，按需刷新，帧率上限为 60 帧每秒。Windows 上可在启动前设置 `$env:ZAN_GUI_BACKEND = "cpu"` 或 `$env:ZAN_GUI_BACKEND = "gl"` 对比软件渲染与 OpenGL，执行 `Remove-Item Env:ZAN_GUI_BACKEND` 可恢复自动选择。

启动时沿用 Zan.Gui 的默认浅色皮肤。「静态皮肤」保留当前皮肤背景的首帧，切换皮肤时更新，控件动效独立运行。选择「跟随皮肤」播放原生背景动效，也可点选其他效果。关闭「启用背景动效」会移除背景效果层。点击页头「外观」进入设置，动效页先展示四种常用背景，其他预设在「更多背景」中。选择具体效果后换肤会保留该效果，选择「跟随皮肤」则按新皮肤决定是否播放。

侧栏、顶栏和演示卡片使用标准 `panel.card.material-surface`，由皮肤决定玻璃透光、青瓷釉面、陶面、宣纸纤维、绢纹、岩面细粒、描金或金属质感。普通按钮和输入框沿用皮肤的默认样式。

结构化表格和高级表格随内容区伸缩，滚动在表格内部进行。高级表格默认 10k 行，切换行数时复用同一个 DataTable、八列定义、工具栏和数据源，按需生成工单，保留已编辑的单元格。所有档位都使用相同的编辑、排序、筛选和汇总功能。长页面按组浏览，使用标题栏选项卡切换。窄窗自动换行，各分组都可直接点击。返回分类时保留所选分组。在侧栏输入中文分类或控件名即可筛选。搜索 `DatePicker` 可直接查看日期选择演示，清空搜索可恢复全部分类和分组选项。外观设置里的皮肤缩略图使用各套皮肤的底色、文字色和强调色。

## 开发与交互验证

省略 `-Publish` 会生成包含 UiDriver 的 `build/GuiGalleryDev.exe`。以下命令验证皮肤切换、搜索、清空和单独指定 `--page` 的启动行为，也会检查多选、评分键盘操作、切组时的弹簧状态和减弱动效前后的实际画面。

`-CheckViewports` 编译并离屏运行同一套首页，检查 100%～200% 缩放、800×480 短窗、分类卡片随容器宽度换行和恢复。第二步构建原生窗口，交互脚本沿用当前显示器的 DPI，在 1280、1040、900、800 逻辑宽度下检查标题、外观按钮和窄窗导航。

```powershell
pwsh -File scripts/build_gallery.ps1 -CheckViewports
pwsh -File scripts/build_gallery.ps1
python tests/gui/gui_gallery_input.py
```
