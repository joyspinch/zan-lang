# GuiGallery — Zan GUI 全组件交互演示程序

基于 `Zan.Gui` + `Zan.Gui.Markup` 构建的现代化桌面组件陈列馆（Component Gallery），全部采用标准库保留式控件组合与 `var(--*)` 样式令牌（零自绘、零硬编码颜色），支持全部 10 套官方内置皮肤实时热切换。

## 覆盖组件分类

| 分类 | 深链 ID | 覆盖组件 |
|---|---|---|
| **总览与主题** | `overview` | KPI 指标卡、10 套官方内置皮肤（Porcelain / Obsidian / Linen / Graphite / Liquid / Frosted / Clay / Cyber / Brutal / Luxe）实时切换墙、语义色阶令牌、ThemeSettings 外观抽屉 |
| **基础与排版** | `basic` | `Button`（7 变体 / 3 档尺寸 / `.icon-only` 正方形图标钮 / 禁用态）、`ButtonGroup`、`Label`、`TextBlock`、`RichText`、`IconView`、`Divider`、`FloatButton` |
| **布局与容器** | `layout` | `Flex` / `Row` / `Column`、`Grid`、`Card`（标准与 `Lift`）、`SplitPanel`、`ScrollColumn`、`Watermark` |
| **表单与输入** | `inputs` | `Input`、`TextArea`、`InputNumber`、`InputOtp`、`Checkbox`、`CheckboxGroup`、`Radio`、`RadioGroup`、`Switch`、`Slider`、`Rate`、`SelectBox`（单选搜索 / 多选）、`Dropdown<T>`、`ColorPicker`、`DatePicker`、`Calendar`、`FormGroup` / `FormItem` 校验表单 |
| **导航与菜单** | `navigation` | `Tabs` / `TabPane`、`Segmented`、`Breadcrumb`、`PageHeader`、`Steps`、`Pagination`、`ToolStrip`、`Ribbon`、`Menu`、`ContextMenu`、`Wizard` |
| **数据展示** | `data` | `Table`、`ListView<T>`、`VirtualList`、`TreeView`（带搜索与复选框）、`Tag`、`DynamicTags`、`Avatar`、`Badge`、`Statistic`、`NumberAnimation`、`Countdown`、`Collapse` / `CollapseItem`、`Timeline`、`Carousel`、`Marquee`、`Transfer<T>`、`Image`（内嵌矢量 SVG） |
| **高级表格** | `datatable` | `Zan.Gui.DataTable` (`DataTableControl`)：固定列、多列排序/筛选、斑马纹、行号、多选统计、条件格式数据条、Tag/Progress 富单元格、行内 Dropdown/Spinner 编辑与底部聚合汇总行 |
| **数据图表** | `charts` | `Zan.Gui.Charts` (`ChartView` + `ChartTheme`)：折线面积图、分组柱状图、环形饼图、雷达图与仪表盘，支持 `default`/`macarons`/`dark`/跟随皮肤热切与动态数据刷新 |
| **反馈与浮层** | `feedback` | `AlertBox`、`Message`（含 Undo 撤销动作）、`Progress`（线型流光 / 环形 / 仪表盘）、`Spin`、`Skeleton`、`Empty`、`Result`、`Popover`、`Tooltip`、`Modal`（确认 / 表单 / 多层栈）、四向 `Drawer`、`Prompt`、`ChildWindow` 独立子窗、纯 Zan `FilePicker` 与系统原生 `FileDialog` 双轨对比 |
| **动效与专业套件** | `advanced` | `SpringAnim` 物理弹簧实验室（Snappy / Bouncy / Smooth / Gentle）、CSS `@keyframes`（spin / pulse / float / skeleton）与 `reducedMotion` 全局开关、`QrCode` 矢量二维码（`Zan.Gui.Barcode`）、`ChatView` 富文本对话流、`Upload` 文件上传队列 |

## 编译与运行

在仓库根目录执行：

```powershell
$srcs = Get-ChildItem examples\gui_gallery\src -Filter *.zan | ForEach-Object { $_.FullName }
.\build\zanc.exe @srcs --auto-stdlib --subsystem windows -o _scratch\gui_gallery.exe
.\_scratch\gui_gallery.exe
```

支持通过命令行参数或环境变量直达任意页面与皮肤：

```powershell
.\_scratch\gui_gallery.exe inputs obsidian
.\_scratch\gui_gallery.exe --page feedback --skin liquid
```
