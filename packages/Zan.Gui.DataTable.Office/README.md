# Zan.Gui.DataTable.Office

可选的工作簿、协作与报表适配层。基础表格继续使用 `Zan.Gui.DataTable`，大批量扁平数据可沿用 `DataTableXlsx` 的流式导出。

## 批量读入报表

使用 `Zan.Xlsx` 的 [XlsxRowReader.ReadFile](../Zan.Xlsx/docs/API.md#逐行读取) 可按行处理 `TableReport.SaveXlsx` 生成的文件。列索引对应导出时的可见列顺序，空列保留位置。表头、小计和明细都会交付，调用方可根据报表布局和 `row.outlineLevel` 选择所需的行。用固定批次写入数据源，等文件读取成功后提交，再刷新表格。绑定完整工作簿或保留所有行会额外占用内存。

## 大文件按需浏览和编辑

需要反复跳行时可绑定 [PagedSheet](../Zan.Xlsx/docs/API.md#按需读取和编辑单表值)。打开阶段先顺序读完选中工作表并建立临时索引。交互界面可直接使用[后台打开](#后台打开)。下面跳过第一行表头，`columns` 按原工作表列号排列。

```zan
using Zan.Gui.DataTable;
using Zan.Gui.DataTable.Office.Paging;
using Zan.Xlsx.Paging;

PagedSheet data = PagedSheet.Open("orders.xlsx", 0);
PagedSheetSource source = new PagedSheetSource(data, 1, columns);
DataTableControl table = new DataTableControl(columns, source);
```

`PagedSheetSource` 借用快照。使用完表格并解除绑定后调用 `data.Dispose()` 释放快照，最后一个读者关闭时删除临时文件。支持用 `DataColumn` 设置编辑权限、数字和布尔列，表格的常规编辑可撤销和重做。`data.SaveValuesAs("edited.xlsx")` 逐行另存整张表的值，要求使用新路径。导出当前筛选、排序和分组后的视图时，使用 `TableReport.SaveXlsx(table.state, columns, source, path, null, out error)`。

快照保留公式的缓存值，修改后不会重算或同步到协同房间。表格排序、筛选、分组与撤销历史各有自己的内存开销，跨页访问会同步读盘。需要公式依赖、样式或多人编辑时，请使用下方的工作簿适配器。

### 后台打开

`OpenAsync` 立即返回可绑定的源。以下示例打开第一张工作表，跳过首行。`columns` 按原表列号排列。控件会轮询打开任务，并按交接时最新的筛选、分组和排序条件建立视图。

```zan
using Zan.Gui.DataTable;
using Zan.Gui.DataTable.Office.Paging;

AsyncPagedSheetSource source = AsyncPagedSheetSource.OpenAsync("orders.xlsx", 0, 1, columns);
DataTableControl table = new DataTableControl(columns, source);
DataTable.SortBy(table.state, 1, 2);
```

- `Opening` 表示等待打开或接收结果。`OpenLastRow` 是已处理到的 Excel 行号，`OpenTemporaryBytes` 是已报告的快照字节数。共享字符串解析期间行号保持 0。`CancelOpen()` 取消未交接的打开请求。通过 `OpenCancelled` 和 `OpenError` 区分取消和读取失败。重新打开时绑定新源并释放旧源。
- 默认渐进显示。`table.state.ShowingPreview` 为 `true` 时，表格按原始行号显示已接收的行，`DataTable.DispCount(table.state)` 给出实际可浏览的行数，已扣除跳过的标题行。`OpenLastRow` 可能领先于当前预览。启用 `table.state.showStatusBar` 可显示“只读预览，原表顺序”。小文件可能直接交付完整结果。
- 首次预览在行号推进至少 256 行后产生，此后每隔至少 50 毫秒才尝试发布一次。后台最多保留一份待接收的只读快照。全选只作用于当时可见的行。预览期间可以更改查询条件，首次排序、筛选或分组完成前仍按原表顺序浏览。切换结果时保留源行勾选，清空旧单元格范围。绑定自定义业务键时建议显式关闭预览，避免在打开期间执行全表键映射。
- 预览数据尚未通过完整文件校验。取消或解析失败后，明细控件在轮询时撤下预览。期间禁止编辑、复制、导出、内置透视和转置。若业务要求完整校验前一律不显示数据，使用 `AsyncPagedSheetSource.OpenAsync(path, 0, 1, columns, false)`。
- 文件校验成功后，`PivotSheet()` 可供透视计算。`OfficePivotTable(source, definition, true)` 可以直接接收打开中的源，也可单独使用。`PivotBusy` 包括等待文件的时间。透视先接收时会保留明细表的刷新通知。明细导出仍需等待 `DataComplete()` 和 `CanExport()`。
- 此工厂创建的源拥有快照。解除明细和透视绑定后调用 `source.Dispose()`，即使仍在加载也可调用。使用 `new AsyncPagedSheetSource(data, 1, columns)` 时快照归调用方所有，释放源不会关闭借用的 `data`。

### 分页排序与分组

`PagedSheetSource` 直接使用表格原有的排序和分组入口。以下示例在第 0 列分组，组内先按第 1 列降序，再按第 2 列升序。所有键都相等时保持原始行序。

```zan
DataTable.GroupBy(table.state, 0);
DataTable.SortBy(table.state, 1, 2);
DataTable.AddSort(table.state, 2, 1);
DataTable.Recompute(table.state, columns, source);
```

- 筛选后达到 32,768 行或快照临时文件达到 2 MiB 时，普通排序、带排序的分组和多层分组按源行序一次提取所有键。公式排序或公式分组仍沿用表格的内存算法。单列分组且无组内排序时保留计数分组。
- 每段最多 32,768 行，键数据累计达到约 2 MiB 时在当前行结束后切段。能放入一个段时直接排序，否则把行号和键以明文写到系统临时目录，每次归并 2 至 32 个段。长键会减少并发归并段数。多趟归并时上一趟和下一趟文件会同时存在，结束或抛出异常时释放临时文件。
- 普通 `PagedSheetSource` 在调用线程同步完成排序。内存仍包括筛选和排序的行号、分组对象、汇总、单行值与归并读窗口。分组范围可通过 `st.order[group.start + i]` 读取，分页源不复制 `group.members`。高基数分组、组小计和随机读取明细仍有额外成本。

### 后台排序和分组

在需要交互的控件中选择 `AsyncPagedSheetSource`。每个控件使用独立的源，可共用同一个 `PagedSheet`。跳过第一行表头的写法如下。

```zan
AsyncPagedSheetSource source = new AsyncPagedSheetSource(data, 1, columns);
DataTableControl table = new DataTableControl(columns, source);
table.state.showStatusBar = true;
DataTable.GroupBy(table.state, 0);
DataTable.SortBy(table.state, 1, 2);
```

控件自动轮询。没有窗口时先 `DataTable.EnsureInit(st, columns, source)` 和 `DataTable.Recompute(st, columns, source)`，在 `source.NeedsPoll()` 为真期间按顺序调用 `DataTable.PollSource(st, source)`、`DataTable.EnsureInit(st, columns, source)` 和 `DataTable.Recompute(st, columns, source)`。外部编辑或关闭后也要执行这三个步骤。

- 任务独占 `data.OpenReader()`，后台完成列筛选、筛选行、筛选树、Top-N、排序、分组、条件格式统计及内置汇总。复用分段排序，单列分组且没有排序键时使用计数分组。控件只接收完成的结果。连续换序或修改数据时，旧任务收到取消通知，退出后按最新条件启动下一次计算。
- `OrderProgress` 是 0 至 100 的阶段进度，交付后才到 100。`CancelOrder()` 请求取消，`OrderCancelled` 和 `OrderError` 分别表示手动取消与失败信息。取消或失败后可用 `DataTable.InvalidateQuery(st)` 重试。解除绑定时可主动取消以节省后台计算。
- 已交付非空结果后，同一份数据上的排序、筛选和分组重算会保留上次的行序、分组区间、小计与总计。`table.state.ShowingPreviousView` 此时为 `true`。启用状态栏后会提示正在显示上次结果。表头和筛选条件反映新请求。可以滚动、勾选，分组列和层级未变时还能折叠与展开。手动行重排暂停，交接时结束拖动手势，勾选仍按源行保留。
- 取消或计算失败后仍可继续查看有效的上次结果。等待、取消或失败时 `DataComplete()` 和 `CanExport()` 均返回 `false`，复制和报表导出要等最新结果成功交付。更改查询字段或直接修改筛选条件后调用 `DataTable.InvalidateQuery(st)`。同一版本的旧结果只对后续查询生效。首次加载可显示原序预览。重新绑定、编辑导致文件版本变化或 `DataTable.InvalidateData(st)` 后不会复用旧查询结果。
- 保留旧视图会同时占用新旧两份结果所需的内存。旧行序直接复用原列表，工作线程另建新行序。百万行的旧行号约占 4 MiB，分组和统计还会占用额外内存。
- 含表格公式列、树、主从详情、按选择计数、自定义汇总回调的视图沿用同步路径。不同分组的对象存储和折叠投影仍有开销。后台线程和界面线程各自独占一个快照实例。

[排序基准](../../tests/perf/gui/datatable_paged_order.zan) 用 `generate <新路径>` 生成百万行双列文件，再用 `paged`、`memory`、`group`、`async` 或 `async-group` 加同一路径运行。各模式逐行校验，分组模式检查 16 个组内的降序结果。异步模式用 `OpenAsync` 打开，检查预览增长、首尾值、全选范围和首次排序期间的连续显示。`firstPreviewMs` 记录首次读到预览值的时间，`previews` 和 `previewRows` 记录接收次数及最后一次预览的行数。降序完成后再切到升序，每次轮询都从上一版视图跳行读取文本，交付后对比全部行号。`maxReadMs` 记录单次最长跳读，`refreshMs` 包含等待和跳读。基准分开报告打开调用、初次 `EnsureInit`、打开至交接、最长打开轮询、排序提交、排序至完成、最长排序轮询以及空选表头与末行单选耗时。异步总耗时包含轮询等待。进程峰值由外部采集。基准未创建窗口，耗时不包含绘制。

[分页基准](../../tests/perf/gui/datatable_paged_sheet.zan) 接受行数和一个空闲文件路径，生成四列数据，每行包含唯一订单号。测试编辑首尾行、随机跳行一万次、另存及逐行校验。运行 `100000` 和 `1000000` 两组时应分别启动进程，使用不同路径。峰值包含生成、导入和另存回读，未创建窗口或表格视图索引。

## 绑定协作表格

```zan
using Zan.Gui.DataTable;
using Zan.Gui.DataTable.Office;
using Zan.Gui.DataTable.Office.Collab;
using Zan.Office.Collab;
using Zan.Office.Core;

// client 使用 XlsxCollabDriver，指定工作表 ID，并跳过第 0 行表头。
CollabSheetSource source = new CollabSheetSource(client, sheetId, 1, columns);
DataTableControl table = new DataTableControl(columns, source);
```

`WorkbookSource(book, sheetId, firstRow, columns)` 可直接绑定本地 `Workbook`，包括 `XlsxReader.Load` 读出的工作簿。列与工作表按零基索引对应，使用 `DataColumn` 声明数字、小数、布尔类型及可编辑性。公式、溢出子格及工作表锁定单元格拒绝编辑。本地 `WorkbookSource` 首次写入时建立公式依赖图，之后按变更格增量重算。只读展示沿用工作簿已有的缓存值。如果宿主绕过适配层修改公式或结构，请重新绑定本地数据源。`CellText` 使用工作簿格式显示金额，`CellEditText` 提供可写回的数字原值，供编辑、填充和撤销使用。

本地和协同工作簿都保留可编辑的行与单元格，内存随实际占用增长。逐行处理文件时，可以用 `XlsxRowReader.ReadFile` 分批消费数据，输出分组报表可直接调用 `TableReport.SaveXlsx`。需要遍历已加载的工作簿时，使用 `Row.CellCount`、`GetCell` 和 `CopyColumnIndexes`，直接读取兼容属性 `row.cells` 会让该行分配字典。

[工作簿内存基准](../../tests/perf/gui/datatable_workbook_memory.zan) 接受行数、列数及可选的新文件路径。分别用 `1000000 2` 和 `125000 16` 独立运行，对比同为 200 万格时的进程峰值工作集。使用 `100000 4 _scratch/roundtrip.xlsx` 还会保存工作簿并逐行核对文件中的值。回读时源工作簿仍驻留内存，第一列交替使用两个字符串，其他列为数字。大量唯一文本会额外占用字符串池。

`CollabSheetSource` 通过 `CollabClientSession.SubmitLocalOp` 提交单格 `xlsx.set_cell` 或批量 `xlsx.set_cells`，本地接受后由原会话排队、发送和处理服务端确认。宿主通过 `Zan.Office.Collab.Net` 管理传输连接和重连。在启动传输前调用 `session.AttachOutbox(store)` 可启用[重启后恢复待发编辑](../Zan.Office.Collab/README.md#重启后恢复待发编辑)，首次入房完成后再启用表格编辑。控件在窗口事件循环结束时检查数据变更和拒绝，准备帧时也会检查。会话回调和源读取应在同一线程串行执行。复制和导出要求用户拥有导出权限。

使用 `InMemoryCollabBus` 时，`CollabServerRoom` 可以在同一次调用中确认或拒绝编辑，拒绝的操作不会进入表格撤销历史。WebSocket 连接上的确认通常稍后到达，宿主可读取 `pendingQueue`、`rejectCount` 与 `lastError` 提示同步状态。表格撤销会作为新的反向修改提交给会话，同一操作只应由一个撤销入口处理。

表格和会话各自保留历史。可分别用 `table.state.undoByteLimit` 和 `session.maxHistoryBytes` 设置预算，两者默认各 32 MiB。`DataTable.HistoryBytes(table.state)` 和 `session.HistoryBytes()` 返回各自的用量。清空其中一层不会清空另一层，也不会删除待发操作。

### 同一份明细生成透视表

额外导入 `Zan.Gui.DataTable.Office.Pivot` 就能把 `OfficePivotTable` 作为标准 `DataTableControl` 放进布局。它接受 `PagedSheetSource`、`CollabSheetSource` 和 `WorkbookSource`。已有 Excel 透视定义时，可直接传入 `sheet.pivotTables[i]`，明细源应绑定定义指向的源工作表。

```zan
using Zan.Gui.DataTable.Office.Pivot;

// 明细列依次是团队、季度、金额。第 0 行存放字段名，范围包括以后追加的行。
PivotTableDef sales = new PivotTableDef("销售分析", 1, sheetId, "",
    new RangeRef(0, 0, Sheet.MaxRows - 1, 2), new RangeRef(0, 0, 0, 0));
sales.rowFields.Add(0);
sales.colFields.Add(1);
sales.valueFields.Add(new PivotValueField(2, "销售额", PivotAggKind.Sum));
PivotValueField share = new PivotValueField(2, "行内占比", PivotAggKind.Sum);
share.showAs = PivotShowAs.PercentOfRowTotal;
sales.valueFields.Add(share);
OfficePivotTable pivot = new OfficePivotTable(source, sales);
```

- `sourceRange` 使用工作表的零基坐标，首行是字段名。字段索引相对区域左边界计算，至少指定一个值字段。限定末行时，范围外的追加数据不参与汇总。视图忽略 `locationRef`，不会向工作表写入结果。
- 明细仍在原表编辑和撤销。视图复制透视定义，按 `PivotEngine` 的顺序展示，冻结行标签列。修改切片器、分组或指标后调用 `pivot.SetPivotDefinition(sales)`。每个客户端独立配置视图，协同会话只传递原有明细操作。
- 宿主收到协同事件后安排布局。准备布局或处理输入时，视图检查工作表实例和版本，变化后按控件所选的模式刷新。需要立即取值可调用 `pivot.RefreshPivot()`，失败时读取 `pivot.PivotError`。查看权限撤销或结果过期时数据源停止提供旧值。导出另行检查权限。
- `pivot.SavePivotXlsx(path, null, out error)` 按透视引擎的完整行列顺序逐行写出静态 XLSX，保留多层表头、数字格式、空白交叉格和冻结窗格。文件不包含原明细、切片器或可刷新的 Excel 透视缓存。
- 汇总时缓存和透视结果驻留内存，使用工作簿源时还会保留完整工作簿。引擎限制为 50,000 个行键、1,000 个列键和 200,000 个输出单元格。高频更新可合并多次明细变更后再安排一次布局。

### 直接分析分页文件

沿用上面的 `PagedSheetSource source` 和 `PagedSheet data`。假设 A 列为团队，B 列为金额，第一行是字段名。透视表和明细控件共享同一份磁盘快照。

```zan
using Zan.Office.Core;
using Zan.Gui.DataTable.Office.Pivot;
using Zan.Gui.DataTable.Office.Pivot.Drill;
using Zan.Gui.DataTable.Office.Pivot.Slicers;

PivotTableDef totals = new PivotTableDef("团队汇总", 1, data.SheetId(), data.SheetName(),
    new RangeRef(0, 0, Sheet.MaxRows - 1, 1), new RangeRef(0, 0, 0, 0));
totals.rowFields.Add(0);
totals.valueFields.Add(new PivotValueField(1, "金额", PivotAggKind.Sum));
OfficePivotTable summary = new OfficePivotTable(source, totals, true);
OfficePivotDetails lines = new OfficePivotDetails(summary);
OfficePivotSlicer teams = new OfficePivotSlicer(summary, 0);
```

- 透视范围指向文件中的原始坐标。`PagedSheetSource` 的起始行、显示列和表格筛选只作用于明细控件。多个透视表使用同一份 `PagedSheet` 时，可以联动切片器。
- `SetValue`、表格编辑、撤销和重做都会使旧汇总、下钻结果和候选项失效。下一次刷新按块重算。释放快照前先解除所有绑定。关闭后未完成的任务不能发布旧结果或导出。
- 后台模式仍在宿主线程读盘、解码当前行和提取字段。内存还取决于行宽、聚合键数量、结果规模和下钻命中行数。分页快照只提供值和工作表身份信息，无法还原原单元格样式或进行协同编辑。

### 增量刷新、后台计算和字段面板

沿用上例的 `source` 和 `sales`，第三个参数传 `true` 可把首次汇总和后续刷新安排在后台。字段面板独立导入，可放在表格旁的侧栏。

```zan
using Zan.Gui.DataTable.Office.Pivot;
using Zan.Gui.DataTable.Office.Pivot.Fields;

OfficePivotTable view = new OfficePivotTable(source, sales, true);
OfficePivotFields fields = new OfficePivotFields(view);
```

`OfficePivotFields` 支持搜索、多选和拖放。把顶部字段按钮拖到行或列选择框，可将维度移到对应轴的末尾。同一轴内按拖放顺序排列。拖到值选择框会添加指标，保留原维度。每组展示六个字段按钮，点击“换一组”浏览其他字段。直接多选时已有维度保留原顺序，新增维度按源列顺序追加。点击“应用透视设置”后生效。默认保留同一字段的多个指标及各自的显示格式。选择统一汇总或显示方式会作用于所有选中指标。清空值字段或让同一维度同时出现在行和列时，面板会保留草稿并提示纠正。调用 `fields.Reload()` 可放弃草稿。

`RefreshPivotAsync()` 请求一次后台刷新。调用成功只表示请求已接受。GUI 在布局或准备输入时调用 `PollPivot()`，后台批次完成后通知已挂载的应用重新布局。无窗口或手动驱动帧时，宿主在所属线程的更新循环中调用 `PollPivot()`，完成并发布结果后返回 `true`。`PivotBusy` 表示还在计算，`PivotError` 保存失败信息。需要导出本轮结果时，等待 `PollPivot()` 返回 `true` 再调用 `SavePivotXlsx`。`RefreshPivot()` 始终同步完成。

工作表按每 512 行记录变更版本。更改单元格后只重扫受影响的块，再按原行序合并摘要并重新生成显示结果。可读取 `PivotRowsScanned` 和 `PivotBlocksReused` 查看最近一轮的明细扫描量与复用块数。切换工作表、调整透视定义、结构版本不连续或切换稀疏扫描模式时重新计算。缓存最多保留 200,000 个聚合器，超出的块在下一轮重新扫描。请使用工作表的写入接口更新数据，直接改 `Cell` 字段不会产生变更版本。

后台模式在宿主线程按批复制参与计算的字段，包含启用的筛选和切片器字段。一次计算复用连续存放的字段快照，不为每批创建临时工作表。每批最多处理 8 个块，通常不超过 8,192 个字段值，单行超过预算时仍复制完整一行。汇总、下钻与搜索还会检查批内文本量，累计达到 1 MiB 后不再复制下一行，最后一行可能超出预算。后台线程只对独立投影做聚合。发布前重新检查工作表实例、版本和查看权限。后台线程启动失败时当前批次在宿主线程完成。

### 双击汇总查看明细和多表筛选

```zan
using Zan.Gui.DataTable.Office.Pivot;
using Zan.Gui.DataTable.Office.Pivot.Drill;
using Zan.Gui.DataTable.Office.Pivot.Slicers;

// 沿用销售分析示例。将明细控件放到透视表下方，切片器可放入侧栏。
OfficePivotDetails details = new OfficePivotDetails(pivot);
OfficePivotSlicer teams = new OfficePivotSlicer(pivot, 0);
PivotTableDef byQuarter = sales.Clone();
byQuarter.rowFields.Clear();
OfficePivotTable quarterly = new OfficePivotTable(source, byQuarter, true);
bool linked = teams.Link(quarterly);
```

双击数值格或调用 `details.OpenCell(row, col)` 可查看该组通过页筛选和切片器的全部源记录，包括指标为空的记录。参数使用零基数据行和源列索引，跳过表头，保留左侧行标签列。占比按分子所在组下钻，行合计、列合计和总计分别放开对应维度。双击空交叉格或行标签会关闭明细。`details.CloseDetails()` 清空当前结果，`details.Disconnect()` 同时解除双击订阅。

明细只读，按 `sourceRange` 原列和源行序展示。工作表变化、透视结果被替换或失去查看权限后，旧明细停止读取，需重新下钻。导出另查权限。下钻结果只保存本次命中的源行号，单元格按需读取。明细源通过 `DataSource.UsesPositionKeys()` 声明只使用临时位置键，绑定时省去逐行创建键和字典的开销。明细仍可本地排序、筛选、选择和按权限导出，安装自定义行键提供器时恢复完整索引。下钻和切片器沿用聚合的空白、分组、筛选及稀疏行规则。

切片器可搜索、多选。候选来自主表，遵守页筛选、分组和其他字段的切片器，保留当前已选项。超过 1,000 个候选时会显示源数据搜索框。输入关键词后按回车或点击“查找”，可查找初始候选范围外的分组。搜索按标签做不区分大小写的包含匹配，连续搜索保留勾选草稿。匹配项与已选项合计仍超过 1,000 时需缩小搜索范围，可直接清除筛选。`teams.Apply()` 应用选择，空选和 `teams.ClearFilter()` 均表示全选。`Link` 要求同一个工作表实例、相同源区域和相同字段分组，每表该字段最多一个切片器。联动从下一次应用或清除开始，各表保留自己的其他筛选和指标，`teams.Unlink(quarterly)` 解除联动。数据或配置变化后可用 `teams.Reload()` 重取候选。联动只影响当前客户端，各表独立计算，后台结果通过各自的 `PollPivot()` 和 `PivotError` 检查。

### 大表下钻与候选项加载

大表可用 `new OfficePivotTable(source, sales, true)` 启用后台透视。实际数据跨度超过 4,096 行时，双击下钻自动分批执行，后台透视的切片器也会在构造时分批加载。同步透视的切片器首次构造保持同步。挂载后由布局触发的大表候选项更新使用后台模式。直接调用 `OpenCell` 或 `Reload` 始终同步完成。

```zan
// 需要由程序启动时，参数使用与 OpenCell 相同的坐标。
bool accepted = details.OpenCellAsync(0, 1);
teams.SearchAsync("华东");
```

- `OpenCellAsync` 返回 `true` 表示接受请求。用 `DetailsBusy` 和 `DetailsError` 检查状态，调用 `CloseDetails()` 取消并清空。`ReloadAsync()` 重新加载切片器，`SearchAsync(text)` 发起源数据搜索，`ItemsBusy` 表示仍在加载。用户可以点击“取消加载”或调用 `CancelLoad()`，随后可点击“重新加载”。
- 正常布局自动推进扫描。无窗口时，在工作表所属线程的更新循环中分别调用 `PollDetails()` 和 `PollItems()`。返回 `true` 表示结果可用。停止忙碌但返回 `false` 时检查错误、权限或切片器提示。发起新请求会取消上一次请求。扫描中途不发布部分结果，切片器拒绝应用未完成的选择。
- 宿主每批最多探测 4,096 个行位置，按需复制至多 4,096 个字段值。单行超出预算时仍复制完整一行。后台直接读取该批快照，工作表实例、版本、透视定义或查看权限变化时丢弃旧结果。同步调用、全量命中行号、工作簿本身和最终 DataTable 绑定仍有开销。

直接使用 `Zan.Office.Core` 时，`PivotRecordScan.Details(sheet, pt, fields, expected)` 按字段索引和标签匹配源行号，`PivotRecordScan.Candidates(sheet, pt, field, query)` 收集去重标签。两者返回一次性扫描任务，在工作表所属线程调用 `Advance(true, notify)`，返回 `true` 后先检查 `Error`，再读取 `Rows` 或 `Items`。当 `Items.Count > PivotRecordScan.MaxItems` 时，扫描已提前结束，调用方应提示缩小搜索范围。`Cancel()` 请求停止。后台完成回调 `notify` 只用于通知宿主安排下一次更新。直接使用这些接口时，宿主负责检查工作表身份和协作权限。

### 后台调度和无窗口运行

汇总、下钻和切片搜索各自在一次操作内复用工作线程。每个作业同时最多处理一个批次，上一批完成后，宿主才能改写快照。结束或取消时通知线程退出。空闲约 250 毫秒后也会退出，之后可从原进度继续。多张表并行时，每个活动作业独立调度。`PivotBatches` 和 `PivotWorkerStarts` 分别显示最近一次汇总的批数和线程启动次数。同步汇总的启动次数为零。

GUI 保持非阻塞，由控件在布局时调用 `Poll…`。**请勿在界面线程等待。** 无窗口宿主可用 `WaitForPivotBatch(timeoutMs)`、`WaitForDetailsBatch(timeoutMs)`、`WaitForItemsBatch(timeoutMs)` 等待当前批次。例如，沿用前面的 `view`，在工作簿所属线程执行下面的代码。

```zan
while (view.PivotBusy) {
    if (view.WaitForPivotBatch(100)) { view.PollPivot(); }
}
if (view.PivotError != "") { throw new Exception(view.PivotError); }
```

等待只检查当前批次，返回 `true` 表示可以继续推进，最终结果仍由 `Poll…` 发布。超时返回 `false`，操作继续执行，传入零只检查状态。底层 `PivotCalculation` 和 `PivotRecordScan` 也提供 `WaitForBatch(timeoutMs)`、`Batches` 和 `WorkerStarts`。宿主在取消 `PivotCalculation` 后继续调用 `Advance` 至返回 `true`，可再次 `Begin`，已取消的部分结果不会进入下次汇总。

[百万行基准](../../tests/perf/gui/datatable_pivot_million.zan) 使用两列真实工作表，校验分组求和、50 万条下钻明细以及末尾唯一候选。`--paged <新文件路径>` 先流式生成相同的两列 XLSX，打开分页快照后执行相同校验，再修改第一条数据并检查仅重扫 511 条记录、复用 1,953 个块。默认使用内存工作簿，按批完成通知推进，加 `--poll` 则在每次轮询前调用 `Thread.Sleep(1)`，实际等待时间受系统调度影响。输出提交耗时、最长单次宿主处理耗时、端到端耗时、汇总批数和线程启动次数，并单独记录明细首次生成显示模型的耗时。该基准不包含窗口绘制，进程峰值内存由测试宿主采集。

### 批量写入

协作源的粘贴、向下填充、向右填充和拖拽填充使用 `TableEditPreview.ApplyAtomic()`。手动编辑可以将不相邻的格子加入同一批。示例中的行号从跳过表头后的第一行算起。

```zan
TableEditPreview plan = new TableEditPreview(table.state, columns, source);
plan.Propose(0, 1, "11.00");
plan.Propose(1, 1, "12");
int changed = plan.ApplyAtomic();
```

一次提交最多更改 4096 格，正向和逆向 JSON 各不超过 1 MiB。超限、重复坐标、列校验失败或目标包含公式、溢出子格、受保护单元格时拒绝整批。提交前核对每格原值，撤销时核对实际写入值，金额 `11.00` 归一为 `11` 后仍可撤销。只改动了部分单元格时，只将实际变化记入历史。显式调用 `TableEditPreview.Apply()` 仍使用逐格写入。

`changed` 表示本地接受的变更格数。远端另有一格被锁时，服务端拒绝整批，客户端收到拒绝后回滚并在下次 `PollSource` 刷新历史。并发修改按服务端提交顺序处理。请在房间所有参与端与服务端都支持 `xlsx.set_cells` 后启用批量编辑。

### 远端更新与编辑冲突

标准 GUI 宿主在 UI 线程处理 `WsCollabTransport.PollIncoming()` 后，已布局且可见的 `DataTableControl` 会在这一轮窗口事件结束时自动检查 `CollabSheetSource`。同一轮收到的消息一起处理，无需再逐表调用 `PollSource`。宿主仍负责传输层的唤醒和收件，控件不启动定时器或网络线程。每个明细控件使用独立的 `CollabSheetSource`，可以共用一个会话。

`OfficePivotTable` 独立检查工作表身份和版本。已发布的透视结果过期时，它会请求整窗刷新，布局时再计算，避免只更新明细的一小块区域。透视控件不会消耗明细的通知。后台计算仍由批次完成回调唤醒窗口。

无窗口、手动驱动帧或在窗口事件循环之外接收消息时，仍可显式按以下顺序处理。要使用局部刷新，请在下一次 `BeginFrame` 和 `Arrange` 之前完成。

```zan
transport.PollIncoming();
DataTable.PollSource(table.state, source);
```

避免提前调用 `source.Poll()` 消耗通知。`PollSource` 会安排已挂载控件所需的重绘，再调用 `app.RequestRedraw()` 会升级为整窗刷新。准备帧时才发现的更新仍走完整刷新。

每个 `CollabSheetSource` 独立跟踪工作表写入版本，按 `firstRow` 换算坐标。单格、批量和跨表公式在当前表产生的写入会合并刷新。普通文本表格只刷新可见行对应的列区，视口外的改动仍会使旧导出快照失效。每张已订阅的表只保留最近 128 次写入的坐标，一次单元格操作可能写入多个版本。记录不全或行数变化时会重新计算表格。

在普通平面视图中，改动未涉及排序和逐列筛选时直接复用行序。一批内多行的排序键或筛选值变化时，控件按源行去重，逐行复核最终值，按原始类型比较排序键，再合并行序。可增量处理的范围取决于写入记录是否完整，公式重算也会占用记录。行位置和成员不变时仍可局部刷新。行移动、进入或退出筛选结果时会整窗重绘，无需重排整表。

单层和多级文本分组支持跨父组移动、新建组、移除空组以及组内排序和逐列筛选。行序与筛选结果不变且未写分组列时，控件复用分组投影和未改的基础汇总列。父组优先合并直接子组的整数汇总和极值，页脚只合并顶层组。多子组的浮点求和及平均值仍按明细顺序累加，以保持与全量重算相同的精度。已折叠组的明细也参与统计，不同父组下的同名子组分别保留折叠状态。按组汇总排序或筛选、数值分组、布尔分组、日期分桶、自定义汇总、Top N、平均值筛选、日期预设、筛选树和透视等场景保留完整重算。

同一张表只收到 `xlsx.set_cell` 和 `xlsx.set_cells` 时，表格保留编辑草稿和撤销历史。其他人修改了正在编辑的格子时，提交会复核原值，保留草稿并设置 `st.editRejected`。收到新快照、结构变化、换表或服务端拒绝时，表格结束编辑并清空旧的撤销历史，避免写到错误的坐标。

[双客户端回环测试](../../tests/perf/gui/datatable_collab.zan) 在本机启动 `CollabWsServer` 和两个 `WsCollabTransport`，覆盖首次同步、在线修改、离线排队、重连补交和反向修改。随后两个客户端从同一版本各写一个不同的单元格，连续 24 轮。每轮校验服务器版本、两端待确认队列和两份工作簿的值，两端分别撤销后，再进行 24 轮同格并发写入，逐轮核对双方公式结果，最后由写入生效的一方撤销，验证恢复的是另一方的值。运行时需允许本机回环通信。该测试验证双端同步，不代表公网延迟或多用户容量。最后的批量编辑与撤销各占一个版本，测试核对两端公式结果依次为 113、143、113。

## 输出分组报表

只导出 Excel 时直接传表格状态、列和数据源。同步调用期间保持数据源和视图只读。如果报表没有导出权限、数据不完整、单元格未就绪或检测到数据变更，保存失败，原文件保留。

```zan
using Zan.Gui.DataTable.Office;

string error = "";
bool saved = TableReport.SaveXlsx(table.state, columns, source, "orders.xlsx", null, out error);
```

直出复用表格已计算的排序、筛选和分组索引。只为列宽、冻结窗格、打印标题和样式创建空表布局，明细与小计按顺序写入同目录暂存文件。文本使用 `inlineStr`，相同内容可能增加文件大小。额外内存主要取决于可见列数、分组深度、最大单元格和压缩缓冲区。若视图需要重算，表格仍会创建行序与分组索引。单表最多 1,048,576 行，包含表头、实际输出的小计和总计，最多 16,384 列。可将 `null` 替换为 `OfficeFileVersion` 来检查目标文件是否被外部修改。

需要继续编辑或打印时使用 `TableReport.Create` 构造完整的内存工作簿，可交给 `TablePrint.SavePdf` 或 `TableReport.SaveXlsx(book, path, expected, out error)`。两种报表出口都保留可见列、左冻结列、分组大纲和折叠状态，Excel 大纲最多七层，组小计在明细下方。小计与总计使用表格的格式化文案，普通数字和布尔明细写为原生值。

[导出基准](../../tests/perf/gui/datatable_report_export.zan) 使用按需生成的 16 列数据，第一列为分组键，其余每格文本不同。分组完成后等待 300 毫秒供外部采样工作集，再计时保存。`direct` 直接写出，`version` 同时计算文件版本摘要，`model` 先建完整报表。每次运行使用新路径。

```powershell
build/zanc.exe tests/perf/gui/datatable_report_export.zan --auto-stdlib --package-project . --subsystem console --publish -o _scratch/report.exe
_scratch/report.exe direct 62500 _scratch/direct.xlsx
_scratch/report.exe model 62500 _scratch/model.xlsx
_scratch/report.exe version 62500 _scratch/version.xlsx
```

完整示例与回归用例见 [datatable_office_test.zan](../../tests/gui/datatable_office_test.zan)。
