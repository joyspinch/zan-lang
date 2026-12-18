# Zan.Gui.DataTable - 企业级数据表格组件包

使用 `using Zan.Gui.DataTable;` 导入组件，依赖见 `zan.pkg`。需要编辑 Office 工作簿、接入 `Zan.Office.Collab` 或导出分组报表时，可选用 [Zan.Gui.DataTable.Office](../Zan.Gui.DataTable.Office/README.md)。

## 数据与报表约定

- `DataTableControl.Bind` 更换数据源或列集合时清除旧的编辑、选区和撤销历史。同一列集合换源时保留详情展开和分组折叠偏好。宿主在原地改变列含义时调用 `DataTable.ResetSchema(st)`，在外部改变行值时调用 `DataTable.InvalidateData(st)`。
- `DataSource.CellEditText` 默认返回显示文本，带格式的数据源可提供可写回的原值。`DataSource.TrySetCell` 返回写入确认。兼容层比较 `SetCell` 前后的文本。异步源应覆写确认入口，按自身协议处理排队和最终确认。`QueryDataSource` 写入仍走 `SubmitTransaction`。
- 内联编辑提交时复核原值，发现并发修改会保留输入并提示重新打开编辑器。整组单元格撤销和重做会预检原值。数据源逐项确认，若执行期间源拒绝后续写入，已完成的项仍生效，需业务原子性时使用事务数据源。
- `TableEditPreview.Replace(st, cols, src, needle, replacement)` 预览可见数据的区分大小写替换。可读取 `changes`、`rejected`、`errors`，或调用 `Propose` 添加单格候选。`Apply()` 复核版本及原值后提交有效项，返回确认写入数，错误样本最多 100 条。部分失败时已写入项保留为一组撤销。普通粘贴可读 `st.rejectedCells`、`firstRejectedRow`、`firstRejectedCol`、`firstRejection`。
- `GroupReportOptions` 的 `sortColumn` / `filterColumn` 使用聚合列的模型索引，对顶层组生效。`minimum`、`maximum` 为包含边界的范围。`subtotalsBelow` 将展开组的小计放到组末，`hideSingle` 隐藏只有一行的展开组标题，`subtotalLevels` 为空时显示全部层级，层级从 0 起。改完后调用 `options.Apply(st)`。
- 本地源可以实现 `OrderRows(order, columns, groups, keys, out ends)`，一次处理筛选后的多键排序及分组顺序。输入行号按源顺序排列，返回新行号列表，所有键相等时保持原序。单层分组可返回按序递增的排他结束位置，末项等于结果行数。其余情况 `ends` 置空。返回 `null` 时沿用内置排序。无排序的单列分组继续走内置计数分组。
- `UsesGroupRanges()` 返回 `true` 时，叶子组不额外构造 `members`。通过 `st.order` 中从 `group.start` 开始的 `group.count` 个位置访问该组成员，折叠不影响范围。
- `summary = 6` 按同一组的基础聚合值计算，比例的分母为零时返回 0。`summary = 7` 统计当前过滤结果中的勾选行。`GroupAggregateEntry.realValue` 保留小数，未聚合列的条目可以为空。`CustomSummaryProvider.CalculateGroup` 接收排序后的 `[start, end)` 区间。
- 远程源不完整时 `st.incomplete` 为真。通过 `DispCount`、`DispRowOf` 读取虚拟位置。服务端总计来自 `QueryResult.Aggregates()`，没有结果的列显示未加载完整。`ExportSnapshot` 全表导出要求数据完整，选区允许导出已加载的单个矩形。失败时可读取 `st.exportError`。文件导出使用同目录临时文件，数据版本变更或取消时放弃替换。异步任务期间不应原地修改未受版本追踪的源或列。
- 查找框输入时分帧计数，显式 `CommitFind` 完整扫描。大选区在界面上分帧统计，`GetSelectionSummary` 同步给出当前结果。`SelectionSummary.incomplete` 表示选区仍有未加载数据。

## 表头与区间筛选

`DataTableControl` 和 `DataGrid<T>` 共用 `ShowFilterRow` 开关，默认关闭。可在图库的“高级表格”工具栏勾选“筛选行”试用。

```zan
grid.ShowFilterRow = true;
grid.ShowFilterPanel = true;  // 可选，在表头上方集中显示已生效的条件
```

初始化 `DataTableState` 时也可设置 `st.showFilterRow = true`。运行中用控件属性切换，隐藏时暂停快速筛选并保留文字，重新打开即恢复。空筛选行只改变布局，有条件时切换会重算查询并触发一次 `FilterChanged`。

`ShowFilterPanel` 与 `ShowFilterRow` 独立。筛选面板默认关闭，有状态栏时在底部显示条件。打开面板或进入透视视图后，条件移到表头上方，底部保留行数和选区统计。图库中勾选“筛选面板”即可试用，`DataGrid<T>` 属性编辑器中对应 `filterPanel`。

保存布局会记录两个开关，加载旧布局时保留当前的面板设置。需要恢复各列的筛选条件时，给每列设置唯一且稳定的 `field`，未命名列的条件不会写入布局。

- 点击可编辑的条件文字会滚动到对应列，打开列筛选菜单或聚焦快速筛选输入框。切换面板和翻看条件都不会重新查询。
- 条件只占一行。长文字显示省略号，悬停可看完整标签。点 `+N` 查看后续条件，末组点“首组”返回。翻组按钮获得焦点时也可以按 `Enter`。
- 点 `×` 只移除对应条件，焦点回到表格。面板有多项且宽度足够时提供“清除全部”。
- `column.IsFilterable = false` 的列不显示输入框。快速筛选按显示文本做不区分大小写的包含匹配，与其他列条件取交集。横向滚动后，移出视口的条件仍然生效。
- 输入框的清除按钮或 `Esc` 清空当前文字。输入框为空时按 `Esc`，或按 `Enter` 保留条件，焦点回到表格。表头菜单的“清除筛选”会同时清掉该列的菜单条件和快速筛选，保留其他列。
- 透视面板用“原表 · ”标出聚合前的快速筛选，可单独移除。“清除全部”同时清除原表与透视视图的条件，退出透视后也不会恢复已清除的文字。

桌面端悬停列头时显示该列的菜单按钮。菜单打开、列条件生效或该列筛选行有内容时保留按钮。按钮隐藏后标题可以占用这段宽度。触屏保留入口，业务端也可以设置 `st.ShowHeaderMenuIcons = true` 常显。

在数值或日期页拖动区间两端，点“应用”提交一次。拖动一端时，另一端保留输入的精度。点“全范围”把上下限恢复到本列的候选范围，保留其他条件。按 `Esc` 关闭弹窗会放弃尚未应用的区间草稿。窗口高度不足时，滚动条件区即可访问后续操作，底部操作按钮保持可见。

日期可直接选今天、近 7 天、近 30 天，或点起止日期打开日历。选定近 7 天等有明确起止日的预设后，点“自定义区间”可以沿用这两个日期再微调。应用后保存固定日期，保留预设则随当天日期变化。更多比较方式和排名在“更多条件”里。只有当前列中出现其他文本时才提供“同时包含其他值”。例如在完成度列选 20 到 80，再勾选同列的“待下载”。其他列仍分别筛选，各列条件取交集。

- `ColFilter.cmpMode = 7` 表示含端点的区间，`cmpA` 和 `cmpB` 是边界。`IncludedStates = "待下载|暂停"` 额外接受指定文本，`IncludeOtherText` 接受全部非空文本，`IncludeBlank` 接受空白。状态名中的 `|` 不能作为普通字符使用。按值、文本和批量筛选仍独立生效。
- 数值比较以百分点为单位，`80%` 对应 `80`。混合列的平均值只统计有效数值，计数仍按记录数计算。`RowListSource` 自动识别混合值。自定义数据源可设置 `DataColumn.MixedValues = true`，在需要时覆写 `TryCellNumber` 返回原生数值和有效性。混合编辑需显式开启 `MixedValues`。
- 自定义表头面板可调用 `DataTable.TryMenuRange(st, out low, out high)` 读取当前列端点。后台候选页最多 512 个值，端点统计覆盖全部候选行。滑块最多 10000 步，精确数值可在边界框微调。其他文本只缓存最多 512 种，超过时可补填或选择全部文本。

## 整批编辑与撤销

需要多格同时成功时，绑定由表格线程独占的 `AtomicRowListSource`，每个行下标对应独立的 `DataRow`。以下示例假定两行金额列都可编辑，行列下标从 0 开始。

```zan
AtomicRowListSource source = new AtomicRowListSource(rows);
DataTableState state = new DataTableState();
DataTable.EnsureInit(state, columns, source);
TableEditPreview plan = new TableEditPreview(state, columns, source);
plan.Propose(0, 1, "120");
plan.Propose(1, 1, "240");
int changed = plan.ApplyAtomic();
```

`Propose` 省略与原值相同的项。`ApplyAtomic()` 在提交前冻结候选，复核版本、原值、列约束和 `CellValidating`。存在拒绝项、缺页、重复坐标或已开启其他撤销组时返回 0。可检查 `incomplete`、`rejected`、`errors` 并重新生成预览。校验回调应只校验，回调自身的外部副作用无法撤销。

内存源仅复制被修改的行，成功后替换这些行的 `cells`，保留行对象。提交成功触发一次 `CellEdit`，全部变更计为一次撤销。`DataTable.Undo` 和 `Redo` 都要求整批确认，原值冲突时数据和历史游标保持不变，处理冲突后可以重试。

`st.undoLimit` 默认保留 100 组，`st.undoByteLimit` 默认 32 MiB。两项限制都合计撤销和重做，设为非正数可单独取消该项限制。调低限制立即生效，优先移除最远的重做组，再移除最旧的撤销组。新编辑会清空重做路径。一组操作本身超限时，写入仍生效，整组和此前历史均丢弃，下一组恢复记录。

`DataTable.UndoDepth(st)` 返回可撤销组数，`DataTable.HistoryBytes(st)` 返回两栈的预算用量。每条编辑按 64 字节加原值、新值、快照标识的 UTF-8 长度计费。删除行时另计每格 8 字节和文本长度。该估值不包含完整的对象、容器及数据源开销。宿主只读日志条目，调用 `DataTable.ClearUndo(st)` 清空两栈并保留预算设置。

频繁刷新撤销按钮时请用 `DataTable.UndoDepth(st)`。默认情况下，淘汰一组后立即释放其记录引用，累计空位达到一半时才集中移动剩余条目。直接读取 `st.undoLog` 或 `st.undoState.undoLog` 会返回实时列表。为保持已取出的列表引用和连续下标，该实例此后每次淘汰都会立即整理列表。

自定义源可覆写 `TryApplyCells`，在同一事务内核对全部 `before` 并提交全部 `after`，失败须保持源不变。成功后按 `CellEditText` 读取实际存储值供撤销校验。默认实现拒绝整批写入。`ApplyAtomic()` 不会降级为逐格提交。

`AtomicClipboardLimit()` 默认为 0，粘贴与填充逐格写入。实现批量提交的源可以返回正数，要求整批提交并限制变更格数。[协作工作表](../Zan.Gui.DataTable.Office/README.md#批量写入) 的上限为 4096 格。

## 多级分色表头

给相邻列设置同一个 `BandPath` 即可合并它们上方的标题。路径用 `/` 分层，例如 `成交/直销`。没有路径的日期列占满整个表头，层级较浅的字段标题也会向上补齐。下面的示例以 `app` 为当前应用，`source` 为按列顺序提供数据的 `DataSource`。

```zan
List<DataColumn> cols = new List<DataColumn>();
cols.Add(DataColumn.Pin(DataColumn.Text("日期", 92)));
cols.Add(DataColumn.Band(DataColumn.Text("花费(元)", 110), "投放"));
cols.Add(DataColumn.Band(DataColumn.Text("千次展现成本", 156), "投放"));
cols.Add(DataColumn.Band(DataColumn.Text("点击量", 98), "投放"));
cols.Add(DataColumn.Band(DataColumn.Text("点击率", 98), "投放"));
cols.Add(DataColumn.Band(DataColumn.Text("平均点击花费", 156), "投放"));
cols.Add(DataColumn.Band(DataColumn.Text("直接成交笔数", 156), "成交"));
cols.Add(DataColumn.Band(DataColumn.Text("总成交笔数", 136), "成交"));
cols.Add(DataColumn.Band(DataColumn.Text("点击转化率", 136), "成交"));
cols.Add(DataColumn.Band(DataColumn.Text("总成交金额", 136), "成交"));
cols.Add(DataColumn.Band(DataColumn.Text("直接加购人数", 156), "加购"));
cols.Add(DataColumn.Band(DataColumn.Text("直接加购率", 136), "加购"));
cols.Add(DataColumn.Band(DataColumn.Text("总购物车数", 136), "加购"));
cols.Add(DataColumn.Band(DataColumn.Text("加购率", 98), "加购"));
cols.Add(DataColumn.Band(DataColumn.Text("客单价", 98), "效益"));
cols.Add(DataColumn.Band(DataColumn.Text("加购成本", 116), "效益"));
cols.Add(DataColumn.Band(DataColumn.Text("投入产出比", 136), "效益"));
DataTableControl table = new DataTableControl(cols, source);
DataTableState st = table.state;
st.showRowNum = false;
st.showSelect = false;
st.BandRowHeight = 42;
st.TitleRowHeight = 42;
DataTable.SetBandStyle(st, "投放", new HeaderBandStyle(Color.Parse("#223346").ToARGB(), Color.Parse("#82c7ff").ToARGB()));
DataTable.SetBandStyle(st, "成交", new HeaderBandStyle(Color.Parse("#42241f").ToARGB(), Color.Parse("#ff9c87").ToARGB()));
DataTable.SetBandStyle(st, "加购", new HeaderBandStyle(Color.Parse("#1f392d").ToARGB(), Color.Parse("#7bd6ae").ToARGB()));
DataTable.SetBandStyle(st, "效益", new HeaderBandStyle(Color.Parse("#47311c").ToARGB(), Color.Parse("#ffc06a").ToARGB()));
```

将下列样式加入应用 CSS，统一字段标题、分组字号与网格线。

```css
datatable::header { background-color: #26211d; color: #dbc7a9; font-size: 17px; padding: 0 3px 0 16px; }
label.datatable-band { font-size: 17px; }
datatable::grid { background-color: #39332b; }
```

`SetBandStyle` 按完整路径匹配。自定义样式默认左对齐且无折叠箭头，`Alignment` 取 0、1、2 分别表示左、中、右，`Collapsible = true` 开启折叠。传入 `null` 恢复主题和默认折叠入口。高度使用逻辑像素，颜色为 ARGB，值为 0 时沿用主题。表头随列宽、顺序、隐藏状态和冻结区重新布局。颜色仅用于界面，XLSX 导出沿用原有表头合并规则。

## 分组与分页

普通分组按区间映射标题和连续明细。`DispCount(st)` 返回显示槽位总数。先检查 `DispKind(st, slot)`，再调用 `DispRowOf(st, slot)`。类型 0 返回数据源行号，类型 1 返回 `st.groups` 下标，类型 2 返回详情所属的主行。`DispNo` 只为明细提供从 1 开始的序号，折叠分组后沿用原序号。树和主从详情继续逐槽布局。请通过这些方法读取显示顺序，`st.dispRows` 在区间布局下为空。

分页源可以在 `QueryResult.WithShape` 的组列表里传入 `new QueryGroupBucket(key, count).WithSummary(first, col, label, values)`。`first` 为过滤排序后从 0 开始的绝对行号，`col` 为分组列的模型索引，`values` 中的 `QueryAggregateValue` 按模型列和聚合模式匹配。各页应提供相同版本的完整组列表。组键须非空且全局唯一。缺页期间，组标题可折叠，组勾选暂不可用。全部行加载后，组边界和层级一致时保留原折叠状态。

多层分组按先父后子的顺序传入 `new QueryGroupBucket(key, count).AtLevel(level).WithSummary(first, col, label, values)`，层级从 0 开始。每层都应连续覆盖全部明细，每组的子组须恰好覆盖父组的区间。例如父组 A 覆盖第 0 至 4 行，两个子组可以分别从 0 和 2 开始，行数分别为 2 和 3。相同名称的子组应使用包含父路径的独立键。层级缺失、跨父组、重叠、重复键、仅有计数、总数未知或带树和详情时，缺页期间按平铺显示。

`LocalDataSource` 未驱动查询时直接读取全部内存行。调用 `RequestQuery` 并由 `Poll` 接收结果后，行序由查询决定。未加载的显示行不能直接写回内存下标。`DataComplete()` 检查当前页与同一查询版本的缓存是否覆盖全部行，`HasMore()` 仅描述当前页之后是否还有数据。

## 后台查询与快照编辑

按行号定位且不支持插删的源可声明 `UsesPositionKeys()`。未安装业务键提供器时，初次绑定省去逐行键和布尔数组。单选或全选后仅排除一行时只记录一个行号，更多例外按每行一位分配。完整结果的全选、清空和表头勾选状态查询为常数时间。筛选后只批量更改结果内的行。读取选中行请使用 `DataTable.IsSelected`、`DataTable.PrimarySelected` 或 `st.SelectedRowIndices()`，最后一个接口会物化索引列表。

按需生成行的大表可继承 `BackgroundVirtualSource`，参考 [Gallery 工单源](../../examples/gui_gallery/src/VirtualWorkOrders.zan)。每个控件独占一个源，默认从 `BackgroundThreshold = 100000` 行起在后台筛选、稳定排序、分组并计算数据条和汇总。公式、树表、主从详情、透视、转置、自定义汇总和按选中行计数仍走同步路径。普通 `DataSource` 的线程行为保持不变。

- 重写 `CreateOrderReader()`。它在界面线程调用，应快速返回与当前版本行数、行号和值一致的独立 `DataSource`。例如工单源只复制行数与编辑过的单元格。工作线程只读取该快照，请勿返回原源、访问控件或共享可变集合。修改内容或调整行数后调用 `DataTable.InvalidateData(st)`。
- 初次加载或数据变动期间，`st.ShowingPreview` 表示可浏览原序只读预览。同一版本重排期间，`st.ShowingPreviousView` 表示保留上次结果。连续排序会取消旧请求，等待在途任务退出后再为最新请求创建快照。可开启 `st.showStatusBar` 显示提示。
- `DataTableControl` 自动轮询。无界面使用时先调用 `DataTable.EnsureInit`、`DataTable.Recompute`，在 `NeedsPoll()` 为真时继续调用 `Recompute`。发布完成后再用 `DataComplete()` 和 `CanExport()` 判断能否取数和导出。失败原因见 `OrderError`，修复后调用 `DataTable.InvalidateQuery(st)` 重试。

本地稳定排序在 4096 行起对值域紧凑的整数、整值实数及最多 1024 个不同值的文本尝试计数排序。其他文本按已有单调段归并下标，保持相同值的先后次序。后台计算仍需与匹配行数成比例的行号和排序键空间。

Excel 大表可以直接绑定 [AsyncPagedSheetSource.OpenAsync](../Zan.Gui.DataTable.Office/README.md#后台打开)。打开期间 `st.ShowingPreview` 表示正在按原始顺序展示已解码的只读行。可用 `DataTable.DispCount(st)` 查询可浏览行数。取消或解析失败时撤下预览。文件校验完成后按固定版本读取磁盘快照，在后台完成筛选、分组和排序。应用通过 `OrderProgress` 获取进度，通过 `CancelOrder()` 请求取消。同一数据版本重算期间，`st.ShowingPreviousView` 表示当前仍展示上次结果。此时可继续浏览，复制和导出需等 `DataComplete()` 和 `CanExport()` 都返回 `true`。

`BackgroundQuerySource` 适合需要反复筛选、排序和翻页的内存表，默认只读。构造时在调用线程建立快照，大表宜在加载阶段创建。等宽数据按列连续保存字符串引用，返回页面时才构造行对象。不等宽数据保留各行原有长度。修改原列表或行不会影响已创建的快照。

### 由表格驱动查询

```zan
BackgroundQuerySource source = BackgroundQuerySource.ForTable(rows, "orders");
source.SetPageSize(100);
DataTableState state = new DataTableState();
DataTableControl table = new DataTableControl(columns, source, state);
```

一个自动源绑定一张表。控件在首帧提交查询，表头排序、列筛选、快速筛选行、组合筛选树、分组或汇总改变时从第一页重新查询。直接修改筛选字段或列的类型时需调用 `DataTable.InvalidateQuery(state)` 并请求重绘。翻页复用查询结果，折叠分组、调整列宽不会重新查询。无筛选、排序、分组和汇总时直接按原始行号读取页面。行键在同一份快照内稳定，重新创建快照后不能用它恢复业务选择。

- 后台候选列表合并当前结果和本列已取消勾选的值，去重、排序并排除空串。快速切列只交付最后打开的列。每页最多 512 个唯一值，超出时弹窗提供上一页、下一页和“本页”复选框。勾选或取消“本页”只影响当前页的候选值。搜索覆盖全部候选页，点搜索框内的 `×` 清空关键词。无界面宿主可在 `OpenFilterMenu` 后调用 `source.SearchValues(state, text)`、`source.MoveValuesPage(state, false)`（下一页）或 `source.MoveValuesPage(state, true)`（上一页），轮询到 `menuLoading` 为假后检查 `menuFailed`、`menuHasPrevious`、`menuHasNext` 和 `menuVals`。
- `ForTable` 和 `ForEditing` 的等宽快照超过 512 行时，若使用原始行序、无需合并隐藏项或统计范围，首次空搜索会在扫描中逐行验证文本顺序。快照记住最近验证通过的列号和方向。已验证的升序或降序列翻页时用二分查找跳过边界的所有重复值，找到第 513 个不同的匹配值即可停止。乱序、独立行序、不等宽行及虚拟源用堆和去重集合选出一页。
- 上述原始行序的等宽快照还能在后台复用一列的搜索进度。新旧关键词均为 1 至 64 字节，且新词包含旧词（忽略 ASCII 大小写）时，有序列可以跳过首次命中前的区间。乱序列最多保存 131,072 个命中行的下标（最多 512 KiB 的整数数据，重复值按行计数），翻页或缩小搜索时只读这些位置。超过上限则放弃本次下标集合，仍会扫描到最后一行。编辑该列会清除其搜索进度和顺序记录。首次查找、换词或扩大范围仍可能读完整列。
- `BackgroundQuerySource.ForTable`、`ForEditing` 和 `BackgroundVirtualSource` 在当前菜单内复用一组完整候选。仅当结果无分页、候选文本合计不超过 16 KiB、关键词不超过 64 字节时启用。新关键词须包含原关键词（忽略 ASCII 大小写）。整列只有几种状态时，可直接改词、退格和清空。分页列另保留一份不超过 16 KiB 的原始首页，仅用于清空关键词，不能用它搜索其他页。数据或查询版本改变、切列和重开菜单都会使旧缓存失效。超长文本、扩大到缓存以外的范围仍走后台。
- 从 10 万行起，表头候选框在前次查找未完成或两次输入间隔小于 120 毫秒时，等输入停顿 90 毫秒再启动新扫描。命中缓存、清空、重试、翻页和直接调用 `SearchValues` 不增加等待。虚拟源使用 `source.SearchValues(state, columns, text)` 和 `source.MoveValuesPage(state, columns, reverse)`，由 `DataTable.Recompute` 轮询。
- 分页期间，单层和多层分组均可显示跨页组头及按模型列对齐的小计。后台支持求和、平均、最小、最大和计数，派生及选中行汇总在完整加载后计算。
- 需要对公式列执行查询时，先把公式结果存为普通列。直接对公式列筛选、排序、分组或汇总会通过 `ErrorResult()` 报错。

### 启用快照编辑

```zan
BackgroundQuerySource source = BackgroundQuerySource.ForEditing(rows, "orders");
source.SetPageSize(100);
columns[1].editable = true;
DataTableState state = new DataTableState();
DataTableControl table = new DataTableControl(columns, source, state);
```

- 仅写入源内部快照，原始 `rows` 和外部存储保持不变。`SnapshotRow(originalRow)` 按构造时的原始行号返回当前副本，越界或只读模式返回 `null`。更换源后旧快照的撤销日志不能写入新源。
- UI 线程在 `CanWriteSnapshot()` 为真时可以写入已加载行中实际存在的单元格。查询、翻页或候选读取进行中会拒绝写入，等待轮询结束后再试。普通页面快照 `CurrentResult()` 只代表上次查询，读取已确认的当前值用 `CellText`。
- 控件编辑使用列校验和撤销日志。多格同时成功用 `TableEditPreview.ApplyAtomic()`。直接调用 `TrySetCell` 或 `TryApplyCells` 属于数据源写入，由宿主负责业务校验和历史记录。写入后下一次 `DataTable.Recompute` 会重新计算筛选、排序、分组和汇总，并回到第一页。无界面宿主需主动调用 `Recompute`，随后用 `PollSource`、`EnsureInit` 和 `Recompute` 接收页面。
- 撤销和重做按原始行身份定位，可处理已移到其他页或被筛选掉的记录。整组原值检查失败时保留数据和历史游标。当前仅支持已有单元格，未实现增删行和跨进程持久化。

### 由宿主驱动查询

使用普通构造函数时，由调用方显式提供查询和首个视口。以下示例按第 2 列整数降序取前 100 条。

```zan
BackgroundQuerySource source = new BackgroundQuerySource(rows);
DataTableState state = new DataTableState();
QueryDescriptor query = QueryDescriptor.Of(state, "orders", QueryCapabilities.Sort + QueryCapabilities.Page);
query.AddSort(new QuerySortClause(1, 2, 1));
QueryRequestToken request = source.RequestQuery(query, new QueryViewport(0, 100, ""), null);
DataTableControl table = new DataTableControl(columns, source, state);
```

请求会复制查询条件和视口。每个源最多执行一个后台查询，并保留最新的一个待执行请求。新请求取消旧请求，工作线程分段检查取消标记。相同查询翻页复用最近一次生成的行序、分组和聚合，额外内存随匹配行数与组数增长。`RequestNextBlock()` 请求下一页，`RequestBlock(row)` 请求指定行所在页。

在同一界面线程上发起请求、调用 `source.Cancel(request)` 和接收结果。控件在准备帧时通过 `DataTable.PollSource` 接收结果，已有控件从外部发起新查询后应请求一帧刷新。无控件时，在 `NeedsPoll()` 为真期间定期调用 `Poll()`，读取 `CurrentResult()` 或 `ErrorResult()`。`Refresh()` 使视口和页缓存失效，原始行变化需重新创建快照。该源只提供异步查询，按查询同步导出可使用独立的 `LocalDataSource`。

## 按查询导出 CSV

```zan
// query 包含所需的筛选和排序，source 实现同步 Execute。
bool ok = QueryCsvExport.Save(st, columns, source, query, "orders.csv", null);
if (!ok) { Console.WriteLine(st.exportError); }
```

该接口在调用线程逐页读取查询明细，按当前可见列顺序写 UTF-8 BOM 文件。它不切换活动视口，不写入页面缓存，也不根据当前折叠状态省略明细。后端应提供稳定排序和一致的数据版本。短页按实际行数推进，支持续页游标。传入 `DataTableExportProgress` 可在页间获取进度并取消，进度包含表头，未知总行数时总量为 0。取消、权限丢失、版本变化、游标循环或空页无法推进时保留目标文件。

只实现异步 `FetchQueryPlan` 的源不能使用此同步入口。它要求查询计划可以完整执行，不能有待本地处理的残余操作。大数据导出宜使用专用数据源实例，避免阻塞界面或跨线程共享可变状态。需要包含标题、小计和折叠状态的工作簿时，使用 [Office 报表适配层](../Zan.Gui.DataTable.Office/README.md)。

## 渲染流程

```
               [DataTableControl / DataGrid<T>]
                                  │
                 [Arrange → DataTableVisualTree.Prepare]
                                  │
                [RenderTree → 已准备的绘制快照]
                                  │
       ┌──────────────┬───────────┴───────────┬──────────────┐
       ▼              ▼                       ▼              ▼
[RenderHeader]  [RenderFrozen]          [RenderBody]   [RenderFooter]
(Band/分组拖拽)   (冻结带裁剪/固定行)     (虚拟循环/主从挂载) (汇总/分页/状态栏)
       │              │                       │              │
       └──────────────┴───────────┬───────────┴──────────────┘
                                  ▼
                             [RenderCell]
                    (图元绘制/文本折行/迷你图)

输入树：DataTableInputRegion / DataTableTextField / 标准子控件
       → RoutedEventArgs → 模型更新 → 下一轮 Prepare
菜单与 Tooltip：既有 AppPreparationParticipant 准备阶段同步
```

### 1. 单职责分层渲染管线
- **`DataTable.Render.zan` / `DataTableVisualTree.zan`**：准备阶段统一计算布局、查询和可见子树；绘制阶段消费已准备的快照。
- **`DataTable.RenderCell.zan`**：单元格图元绘制、富文本断行、条件格式（数据条/色阶/图标）与 Sparkline 迷你图。
- **`DataTable.RenderHeader.zan`**：多级 Band 跨度表头、分组面板芯片拖拽、排序箭头与列宽调整手柄。
- **`DataTable.RenderFrozen.zan`**：冻结列坐标几何推算、双向区域裁剪（`PushBandClip`）与置顶固定行。
- **`DataTable.RenderBody.zan`**：虚拟滚动行循环、主从明细挂载（`DetailProvider`）、组件列控件池与选区高亮。
- **`DataTable.RenderFooter.zan`**：底部置底固定行、总计汇总行（Summary）、分页器（Pagination）与底部聚合状态栏。
- **`DataTable.RenderInteraction.zan` / `DataTableVisualTree.Input.zan`**：由真实控件路由驱动选区、拖拽、滚轮和键盘导航；不在 Paint 中推进输入。

### 2. 解耦就地编辑与筛选菜单
- **`DataTable.FilterMenu.zan`**：列头漏斗筛选菜单专用模块，包含唯一值列表去重、组合规则条件与日历选择。
- **`DataTableTextField.zan`**：持久 Input 负责查找、筛选行和就地编辑；焦点、提交和取消在准备阶段或输入路由中完成。
- **`DataTableFeaturePopup.zan`**：选择列表、日历、筛选与导出浮层均挂入现有 OverlayHost，并使用标准子控件。
- **`DataTable.NavKey.zan`**：全量键盘导航与剪贴板快捷键（上下左右、PageUp/Down、Home/End、Tab/Enter、Ctrl+C/V/X/A）。

### 3. 结构化运行时状态实体（State Encapsulation）
`DataTableState` 按功能组合状态，控件输入直接更新对应模型：
- **`DataTablePivotState`**：透视表交叉聚合矩阵、行列维度映射与物化源状态。
- **`DataTableUndoState`**：行级别撤销/重做日志堆栈、事务分组与回滚。
- **`DataTableFillState`**：Excel 式选区填充柄拖拽状态与源/目标矩形跟踪。

### 4. 深度 Visual Tree 互嵌与无冲突作用域
- **原生 Visual Tree 控件节点支持**：除强类型 `DataGrid<T>` 外，新增非泛型原生控件包装器 `DataTableControl`，允许将任意动态列与数据源作为一等公民挂入 Visual Tree（自动完成子控件度量与拓扑对接）。
- 主从明细通过 `ProvideControl` 与父级 Visual Tree 拓扑无缝缝合，支持事件双向冒泡（Bubbling）与隧道拦截（Tunneling）。
- 控件池与动态项直接复用保留式 `Control` 实例并通过 `WidgetId.Next()` 单调分配唯一标识。

### 5. 高阶企业级功能增强
- **帧级样式快照缓存（DataTableStyleSnapshot）**：帧开始时统一解析并缓存当前主题全部所需 `StyleBox`，消除虚拟滚动行循环与各管道子阶段中重复触发的样式表字典查找。
- **列宽实时指引线与像素指示胶囊**：拖拽列宽调整手柄时，沿网格全高绘制实时对齐引导线，并在表头浮动显示带有当前像素宽度的半透明指示胶囊（对标 ag-Grid & Excel）。
- **TreeGrid 递归 Rollup 汇总引擎**：`TreeAdapter` 与 `IdTreeAdapter` 开箱支持层级递归汇总计算（`Rollup` / `RollupSum` / `RollupAvg` / `RollupMin` / `RollupMax` / `RollupCount`），自动将后代叶子节点的度量值向上汇聚至父级分组节点。
- **通用标准 MessagePack 二进制与 Token 布局持久化**：采用通用成熟的 MessagePack 协议（`Zan.MsgPack`），提供 `SaveLayoutMsgPack` / `LoadLayoutMsgPack` 纯二进制流存取，以及 `SaveLayoutToken` / `LoadLayoutToken` 超紧凑单行令牌存取。体积相比传统 JSON 骤降 60%~80%，亚微秒级解析，彻底消灭字符串 GC 碎片，并完整保真自定义派生公式（`aggFormula`）、多列联合排序、分组与冻结带。
- **开箱即用富媒体单元格预设**：`WidgetComps` 与 `DataTable` 统一暴露常用高质感图元原语（`PaintTagPill` 状态胶囊标签、`PaintUserPill` 头像缩写与用户卡片、`PaintMultiTags` 自动测宽与 `+N` 溢出裁剪标签组）。

---

## 核心能力

- **DataGrid / DataTable**：强类型列模型、多字段排序、列显隐选择器（Column Chooser）、多级 Band 表头。
- **过滤与查找**：漏斗菜单、筛选行、筛选面板芯片条、组合筛选树（FilterBuilder）、Ctrl+F 高亮查找条。
- **数据源与分页**：本地数据源、HTTP 异步数据源、服务端视口分页（QueryRequest / QueryPlan / QueryResult）。
- **计算与视图**：计算列（CompCell 控件列）、公式引擎、透视交叉表（PivotView）、行列转置（Transpose）。
- **企业级交互**：主从嵌套（Master-Detail）、事务日志（Undo/Redo）、Excel 拖拽填充柄（Fill Handle）、多区域选区（Ctrl 多选并集聚合统计）、XLSX 流式导出。
- **多语言**：内置英文与中文参考语言包，跟随应用主题与 DPI 缩放。

## 依赖

基础包直接依赖 `Zan.Data`、`Zan.Formats`、`Zan.Globalization`、`Zan.Gui`、`Zan.Json` 和 `Zan.Net`。`Zan.Gui.DataTable.Office` 单独声明 Office 相关依赖。

## 单个显示值更新

`DataTableControl` 和 `DataGrid<T>` 共用 `InvalidateCell(row, col)`。当数据源已更新且只影响一个显示值时，在 UI 线程传入从零开始的源行号和原始列号。比如源行 202 的第一列显示最新报价，调用 `table.InvalidateCell(202, 0)`。排序后的显示行号、列拖动后的位置都不需要调用方换算。

- 通知推进内容版本，使旧导出快照失效。它不写入数据源、不创建撤销记录，也不清空行键和查询结果。
- 普通文本表体只检查当前视口的行列。目标不可见时无需安排绘制。可见时按目标行与所在列区的交集登记窗口脏区。同一帧多次通知由窗口合并，已有整窗刷新请求优先。
- 文本使用左冻结区、滚动区、右冻结区各自的裁剪边界。更新时会重绘该行同一区内的可见列，避免字符边缘残留。没有冻结列时会重绘整行的数据区。
- 视口已变、编辑中、合并、树表、自定义绘制等情况下会请求完整重绘。调用方要保证行键、行数、行高和派生结果保持不变。若修改会改变排序、筛选、汇总、透视结果或换行高度，请使用 `table.Refresh()` 并调用 `app.RequestRedraw()`。

### 轮询时报告单元格变化

本地数据源在 `Poll()` 返回 `true` 后，可以用 `PollKeepsCoordinates()` 保留编辑坐标，再用 `PollChangedCells()` 返回本批所有受影响的 `SourceCell(row, col)`。只有行数、行键、列定义不变，且能覆盖间接变化时才提供坐标。无法确定时返回 `null`。默认数据源继续完整刷新。

需要在窗口事件循环中自动处理更新的数据源可重写 `HasPendingChanges()`。它在 UI 线程检查待处理的变化，只读版本或状态，不发起 I/O，也不消费通知。默认返回 `false`。已布局的可见控件在事件循环末尾收到 `true` 后调用 `PollSource`，不会自行唤醒休眠的窗口。`NeedsPoll()` 仍用于后台结果需要后续帧的场景。

手动驱动时在 UI 线程、开始下一帧之前调用 `DataTable.PollSource(table.state, source)`。已布局的普通表格可直接复用行序和视口，整批只推进一次内容版本。返回 `true` 表示已消费变化，宿主会处理重绘请求。调用方再调用 `app.RequestRedraw()` 会把局部请求升级为整窗刷新。

支持 `SupportsIncrementalOrder()` 的本地源可在普通平面视图中保留排序和逐列筛选。该源应使用默认排序，并通过 `PollChangedCells()` 报告所有受影响的类型化键值和筛选值。同批变更没有触及排序或筛选列时，表格直接复用行序。一批最多可增量处理 128 个触及排序或筛选列的不同源行。同一行多次写入只复核最终值。表格从二分查找范围排除整批旧位置，再按多列排序键定位新位置，并列时保留源行顺序。若行移位或进入、退出筛选结果，整批合并行序并只推进一次查询版本，请求整窗重绘，保留行键缓存。已排序视图查找旧位置最多扫描一次行号，列表移动最坏仍需 O(n) 次整数操作。

单层和多级文本分组也支持这条增量路径。组内可以使用多列排序和逐列筛选。每批从外到内逐层合并同一父组下的分组，跨父组移动时重算移出和移入路径上的各级小计，更新叶子组成员。未变分支只调整起始位置，复用原有成员和小计。折叠状态按完整分组路径恢复。页脚只按顶层组顺序合并求和、计数、最小值、最大值和平均值，平均值使用各组原始和与总行数。修改无关的明细列仍可局部刷新。组成员或小计变化时请求整窗重绘。

当行序和筛选结果不变、整批未写分组列时，按既有组区间定位变更行，复用成员、勾选缓存和显示投影。涉及的组只重算本批写入的基础汇总列和派生汇总。其余情况重新合并分组并更新投影。

增量更新时先计算叶子组，再合并直接子组的小计。父组的最小值和最大值可由子组极值取得，遇到无法合并的 NaN 时回读该列。整数列通过 `CellNum` 读取，父组不超过 4,194,304 行时，任意部分和的绝对值都不超过 2⁵³，可以直接相加。平均值按子组原始和与总行数计算。父组只有一个子组时沿用其原始和。多个子组的浮点求和、平均值以及超过上述行数的整数求和、平均值仍按原始行序读取涉及列，避免改变浮点累加结果。开销取决于组数、变更叶子组的大小和需要按行重算的列。

超过上述行数、手工拖动行序、自定义排序、含非文本列的分组、按组汇总排序或筛选、选中数汇总、自定义汇总或组标题、未分组的页脚汇总、集合筛选、日期预设、有文字条件的筛选行、组合筛选树、列公式、条件格式或自定义行键等场景仍会重新计算。

## 性能复测

[宽表窗口基准](../../tests/perf/gui/datatable_wide_window.zan) 将隐藏窗口的客户区设为画布的物理尺寸（1280×720），输出画布尺寸 `size` 和实际客户区尺寸 `client`，然后调用 `BeginFrame`、`Arrange`、`RenderTree` 和 `PresentFrame`。虚拟源提供 100 万行，分别测试 100、1,000、10,000 列，包含两级表头和左右冻结列。万列场景额外测试倒数第二列自动换行（`wrap=1`），该列在滚动视口外，首个样本即可达到行数上限。默认每帧同时改变横纵滚动位置。万列纯文本还测试固定在中间列、只纵向滚动（`vertical=1`）。另设固定滚动位置的 `strip=1`，首帧完整绘制，之后只让表体第三行进入画布裁剪区，检查两端冻结列每帧各读一次。该场景仍执行完整布局和整窗提交，仅测绘制裁剪，不模拟窗口脏区调度。上述场景都检查两端冻结列及首个部分可见列是否被读取。每组预热 5 帧，记录 60 帧。`layout`、`render`、`present` 分别报告布局、绘制和提交调用的 P50、P95。`p50us`、`p95us` 和 `maxUs` 是从开帧到提交返回的耗时，单位均为微秒。`beforePresentP50us` 和 `beforePresentP95us` 统计每帧从开帧到绘制返回的耗时。各阶段分位数不能直接相加得到整帧分位数。

`update` 场景把纵向起点固定在源行 200，水平起点固定在中间列，每帧交替修改源行 202 的显示值。首帧完整绘制，后续局部帧由 `InvalidateCell` 触发。基准逐帧检查目标格恰好读取一次、局部提交高度等于行高、列区之外没有额外读取。总耗时包含通知。`update=3`、`4` 由基准宿主显式跳过重复 `Arrange`，仅适用于固定布局，普通宿主仍自行决定是否重新布局。

| update | 目标 | 布局 | 窗口提交 |
|---|---|---|---|
| 1 | 左冻结列 | 每帧布局 | 整窗 |
| 2 | 左冻结列 | 每帧布局 | 局部 |
| 3 | 左冻结列 | 复用首帧 | 局部 |
| 4 | 首个部分可见的滚动列 | 复用首帧 | 局部 |

设置环境变量 `ZAN_DATATABLE_FRAME_TRACE=1` 后，每组测量结束时会按采样顺序额外输出逐帧明细。按 `totalUs` 找到慢帧，在同一条记录中查看 `beginUs`、`layoutUs`、`renderUs` 和 `presentUs`。`presentUs` 包含提交调用中的等待，不能直接用作 GPU 执行时间。

编译时加 `-D ZAN_FRAME_TRACE` 并开启上述逐帧输出，可在同步 GL 路径查看 `glTrace=1` 的提交分段。`glBeginUs`、`blitUs`、`swapUs` 和 `otherPresentUs` 分别统计准备呈现、复制、交换和其余提交耗时，合计为同一帧的 `presentUs`。`glTrace=0` 表示未采到完整时间戳。Windows 上客户区大于画布时可能走读回路径，即使 `backend=gl` 也没有 GL 交换记录。比较耗时前请核对双方的尺寸和呈现路径。

`maxReads` 为预热结束后单帧最多调用 `CellText` 的次数。`layoutP50bytes` 和 `renderP50bytes` 分别统计布局与绘制阶段当前线程分配字节数的中位数。万列场景还对比内置文本（`renderer=0`）、按行列奇偶交替接管（`renderer=1`）和渲染器接管全部可见单元格（`renderer=2`）。渲染器仍使用标准单元格绘制相同文本，逐帧核对归属判断次数、实际绘制次数和数据读取次数。该基准不计文件加载、真实输入延迟和显示器完成刷新的时间。建议固定后端、DPI 和编译参数，交替运行三个来回取中位数。

控件按列顺序维护累计宽度和反向位置索引。横滚时分别定位左冻结区、滚动区和右冻结区的可见列。隐藏、重排、冻结、分组、列宽及多级表头路径均按值核对，允许原地改动。常规滚动只创建与视口相交的列对象。键盘导航和编辑提交后移动光标时，用反向索引定位源列，按当前窗口实际冻结范围和累计宽度计算横向滚动距离。拖列时按指针所在带区检查视口内的表头，插入线和放置共用同一套裁剪边界。列序快照已经覆盖全部源列且内容未变时，默认顺序和用户重排顺序都无需重新分配登记表。仅调整列宽时，复用列顺序、逆向索引、冻结区和表头层级。

无需换行采样时，表格在筛选换行列的同时核对多级表头路径，复用列索引时可省去第二次读取列对象。开启行号时，表格先调用 `RowCount()` 再核对表头。若有换行列需要采样，表格用该行数确定采样步长，采样结束后重新读取行数计算行号栏宽度，并核对最新表头。上一帧是否采样只影响核对时机，每帧仍按最新的列配置和文本测量行高。

复用索引时，长度与列数相同的列序随宽度一起核对，其他列序单独完整比较。只有一列或两列偏离基础宽度时，表格按显示顺序记录变化位置和差值，共享宽度与累计宽度数组。两列联动调宽时，即使总宽不变，中间列的位置也会跟随调整。连续调宽不会串联历史帧，嵌套布局保留原输入帧的几何信息。三列及以上偏离基础宽度时，表格生成新的宽度快照，从显示顺序中第一处变化开始重算累计宽度。列配置按值核对和状态同步仍需遍历所有列。

公式列在首次读取时编译，之后按列核对公式文本。直接改写 `DataColumn.formula` 后，下一次取值即可使用新表达式，其他列继续复用各自的编译结果。列数变化只清除该列集的缓存。同一列集内原地修改 `field`、`title` 或替换列导致名称映射改变时，应调用 `DataTable.InvalidateFormulaCache()` 重新解析引用。已有排序、筛选和汇总仍需按数据变更流程触发重算。

仅使用列自带的条件格式或查看菜单时，表格无需为每列创建菜单规则。首次读取 `st.cfRules` 或用菜单设置规则时会补齐规则列表。此后每次布局都会检查该列表，以支持直接修改规则、动态增列和重建列对象。

普通文本表体绘制时，表格按行检查数据区域与画布裁剪区是否相交。完全在裁剪区外的行跳过单元格读取与绘制。相交的行仅保留与裁剪区相交的列区，整行裁剪时仍包括两端冻结列。编辑、树形、跨行合并、自定义样式或渲染器等场景保留完整流程。分组、明细、固定行及布局阶段的换行采样独立处理。

准备可见控件时，表格逐行检查数据是否就绪并按需请求缺页。普通文本格没有合并、样式、自定义绘制或控件提供器时，跳过该格的控件布局计算。样式提供器、渲染器和子控件按此顺序确定单元格内容。仅当一行有内容被接管时，才按视口列位置记录绘制方式或子控件。绘制和命中判断直接读取本次布局的记录，重复绘制不会再次询问归属或创建子控件。重新布局和解除绑定都会清空记录。只有可编辑布尔格和树列需要额外检查单元格交互区域。可见子控件及顺序未变时，直接沿用当前控件顺序。换列后，若预期控件仍全部挂载且没有其他子控件，表格批量提交新的控件顺序。退场回调改动了子控件集合时，表格逐个检查仍在当前宿主上的控件。

输入区域按键名在相邻两次布局之间复用控件，两张索引表交替使用，布局结束时清空旧表。滚出视口的表头会解除绑定并取消未完成的拖动。命中测试复用控件到裁剪框的索引，同一带区内连续使用相同边界的控件共用裁剪框，切换边界时保留已登记的范围。

普通导航键移动光标后，输入路由会在同一事件内多次查询焦点。当焦点仍在表格本身、可见区域和绑定未变，且没有待处理的后台结果、编辑器或 `CellClick` 订阅时，这些查询可以直接沿用已准备的布局。输入状态仍标记为已变更，下一次输入、命中测试或布局会正常刷新。跨屏滚动、Shift 扩选和指针捕获等情况保持完整准备。

[跨屏键盘基准](../../tests/perf/gui/datatable_navigation.zan) 在 812×360、100% DPI 的离屏控件中绑定百万行虚拟源，设置左右各一列冻结，分别测试 100、1,000 和 10,000 列。初始布局后依次发送 End、左箭头、Home 和右箭头，每次按键后调用一次 `Arrange`，检查目标列和水平滚动距离。End 和 Home 落在冻结列，左右箭头触发跨屏滚动。预热 8 次后统计 80 次输入。万列场景额外测试交换滚动区首尾列后的导航（`reordered=1`），以及在此基础上每次按键后、布局前将中间列宽在 100 和 120 之间切换（`resize=1`）。双列联动用例（`resize=2`）将相邻两列在 120、80 和 110、90 两组宽度之间交替切换，总宽保持 200。每次布局后检查变化列的实际显示宽度，`cycleUs` 包含调宽与布局耗时。每种场景分别关闭和开启行号（`rowNumbers=0` 和 `rowNumbers=1`），开启时还会把百万行行号栏的实际测量宽度计入预期滚动距离。

- `totalUs`、`totalBytes` 和 `polls` 分别累计 `ProcessOffscreenInput` 内的耗时（微秒）、当前线程分配字节数和数据源 `Poll()` 调用次数。
- `cycleUs`、`cycleBytes` 和 `cyclePolls` 从输入开始累计到后续 `Arrange` 返回，已包含前一组指标。基准源的 `Poll()` 始终返回 `false`。每次输入前清零单次计数。
- 两组均不含绘制、操作系统输入和显示刷新。线程累计分配量不能用来推算常驻内存。

自动行高每帧先筛出支持多行、未隐藏且宽度足够的换行列，再从数据源等距抽取最多 64 行。横向滚出视口的列仍参与测量。若某列的最大行数已不可能增加当前行高，就跳过该列剩余的采样。下一帧重新采样以反映编辑和异步加载结果。该策略估算统一行高，未采样行的长文本可能被截断。

[后台查询用例](../../tests/perf/gui/datatable_background.zan) 从 10 万行中筛选 5 万行，按整数降序排序并计算分组与总计，校验前两页的实际值。`snapshotMs` 记录构造快照，`submitMs` 记录请求返回，`firstMs` 从发起请求计到首屏可读，已包含 `submitMs`。`nextMs` 记录首次请求第二页至可读的时间，包含轮询等待。用例不设机器相关的耗时门槛。

[百万行快照用例](../../tests/perf/gui/datatable_million.zan) 保留 100 万行两列输入，显式查询筛出 50 万行，验证整数降序、组行数、总计和前两页。`snapshotBytes` 是构造线程在快照阶段的累计分配量。进程峰值工作集另行采集，包含原始输入、快照、工作线程及结果页。计时包含轮询等待，不含控件绘制。建议固定编译器和构建参数，独立运行三次并取各项中位数。

[候选搜索基准](../../tests/perf/gui/datatable_values.zan) 直接调用数据源，计时含线程调度和轮询，不含输入等待和绘制。

- 200 万行虚拟源有 4 种状态。每轮重新打开菜单，依次搜索中英文、改变大小写、扩大范围、查找不存在的值并清空。`openMs` 单独记录打开时间。`totalMs` 统计 9 次搜索，`readers` 是搜索额外创建的读者数，`maxSubmitMs` 是最慢一次调用的返回耗时，`clearMs` 计到清空后候选可读。`callerBytes` 仅统计调用线程累计分配。默认 3 轮，设置环境变量 `ZAN_DATATABLE_VALUES_SOAK=1` 后跑 32 轮，每轮 9,000 次，方便外部按轮采集进程私有内存。
- 快照源按逆序生成 100 万个不同的七位 ID，测量菜单请求返回、前两页各 512 个候选和全量搜索耗时。用例检查有序边界、搜索命中未加载的记录，以及数据页保持不变。`prefixMs` 计到 `12345` 的全部 120 个匹配可读，`refineMs` 统计再追加两位、依次缩小为 11 项和 1 项的总时间，`resetMs` 记录清空关键词并恢复原始首页的时间。
- 另生成 200 万个带相同中文前缀的唯一编号，分别按升序和固定乱序运行。`submitMs` 记录打开请求返回，`initialMs` 记录首页可读，`nextMs` 和 `previousMs` 记录正反翻页。`searchMs` 记录搜索 `id-29` 到首批匹配可读，`pageMs` 记录搜索结果翻页，`narrowMs` 和 `oneMs` 分别记录改为 `ID-299` 和 `id-2999999` 的耗时。最后换词查找唯一编号 `1234567`（`sparseMs`）和不存在的 `华东-id-3`（`missMs`）。快照基准轮询间隔约 0.1 毫秒，以便观察短耗时操作。此间隔仅用于测量。

[数据表性能用例](../../tests/perf/gui/datatable.zan) 使用 10 万行单组数据，测量首次分组、缓存命中时的 10,000 次勾选状态查询，以及 2,000、4,000 和 8,000 格批量清空。清空计时包含数据源写回和撤销日志，不含构造测试数据和恢复原值。各规模重复五次，建议在同一编译配置下比较中位数。

[历史性能用例](../../tests/perf/gui/datatable_history.zan) 使用单列虚拟源，通过 `WriteCellValue` 写入固定长度的值。无参数时连续写入 6,144 组，每组 4 格，保留最近 2,048 组。计时结束后检查全部可撤销组和重做边界。传入 `million` 时单组写入 100 万格，检查默认 32 MiB 预算下整组超限、写入成功和版本递增。`ms` 只计写入阶段，`allocated` 为同期线程累计托管分配字节数，`historyBytes` 为保留历史的记账量。进程峰值工作集请在外部单独采集。两个场景均不含绘制、文件解析和网络传输。
