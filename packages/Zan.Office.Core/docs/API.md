# Zan.Office.Core — 公开 API 冻结清单

- 版本：W1 冻结版（2026-11-14）
- 状态：**冻结**。改动需过冻结变更评审（改 Core = 所有下游重编译回归）。
- 命名空间：`Office`（模型 + 共享类型）、`Zan.Office.Core.Commands`（命令层）。
- 依赖：仅 Zan 标准库。**不依赖 Zan.Gui**（headless 硬约束）。
- 坐标口径：**0 基**（row 0..1048575，col 0..16383，xlsx 上限）。A1 记法互转见 `A1`。
- 日期口径：日期/时间一律以 Excel 序列值（double）存于 number；是否按日期呈现
  完全由样式的 numberFormat 决定，模型不设独立"日期种类"。

## 选型备忘（冻结依据）

1. **工作表按行号索引**。行位移只需重挂受影响的行键。每行前两个单元格直接
   保存列号和对象，紧凑的后续列共用数组，跨度较大时使用字典。切换存储时保留
   原 `Cell` 对象。`Row.cells` 由字段改为同名读写属性，原有读取、赋值和字典操作
   仍可用，依赖字段布局的代码需要重新编译。首次读取会将这一行转换为字典，
   后续通过该引用和 `Row` 读写可见相同的变化，直到赋入另一份字典。
   批量扫描建议复用 `CopyColumnIndexes` 的目标列表，避免逐行创建字典。
2. **主记录窄定长 + 大字段拆分**：Cell 记录全部是标量字段；文本/错误信息入
   Sheet 级 `StringPool`（同文同 id 去重，与 xlsx sharedStrings 精神一致），单元格
   只持 textId。唯一例外：公式文本直接挂 Cell.formula（null 即无）——它是文档事实
   且必须与值一起快照回滚。
3. **样式去重表**：样式不可变（入表后禁止改），`StyleTable.Intern` 按全字段规范化
   键去重，单元格只持 styleId；0 号位恒为全默认样式（styleId==0 即"默认"的稀疏
   缺省）。改样式 = Clone→改字段→Intern 换 id。
4. **稀疏不变量**（读写一致，Sheet 原语维护）：
   - 单元格记录存在 ⇔ kind!=Blank ∨ styleId!=0 ∨ formula!=null；
   - 行记录存在 ⇔ 有单元格 ∨ customHeight ∨ hidden ∨ styleId!=0；
   - 列记录存在 ⇔ customWidth ∨ hidden ∨ styleId!=0 ∨ bestFit。
5. **派生数写时维护**：`maxRow`/`maxCol` 是"任何记录"的**上界**（含仅有行高/列宽的
   记录行），只增不减、可能偏大；空表形状 (max=-1)。供 xlsx `<dimension>` 与 UI
   初始化用，不是精确 bbox。
6. **所有权单向**：Workbook→Sheet 单向引用，Sheet 绝不反指 Workbook（ARC 不收集
   环，文本池因此挂 Sheet 不挂 Workbook）。常驻可变状态全部实例级，无包级 static
   可变集合。
7. **命令合并策略**：仅"同一单元格连续设值/设公式"合并（撤销直达输入前状态，
   Office 惯例）；其余命令不合并。撤销/重做严格 LIFO——这是结构命令"快照回滚"
   正确性的前提，调用方不得绕过 CommandHistory 直接交错执行/撤销。
8. **失败不抛异常**：用户输入导致的失败（越界/重名/重叠合并）由命令返回 false +
   message 可查询；模型层防御性异常（StyleTable 越界 id 等编程错误）仍抛。

## namespace Office — 共享类型

| 类型 | 形态 | 职责 |
|---|---|---|
| `Units` | static class | EMU/磅/Twip/像素(96dpi)/英寸/cm/mm 互转；`RoundHalfUp` 显式取整 |
| `Argb` | struct (int 位形 0xAARRGGBB) | 颜色承载；严格解析 "#RRGGBB"/"#AARRGGBB"；`None`=0 未设置 |
| `RangeRef` | struct | 0 基矩形区域（含端点）；含端点判定/相交/外接/平移/面积(long) |
| `A1` | static class | A1 记法 ↔ 0 基坐标；严格解析（非法返回 -1/false） |
| `CellValue` | class（不可变约定） | 值传递对象：kind/number/flag/error/text |
| `CellStyle` | class（不可变约定） | 字体/填充/四边边框/对齐/数字格式，`Clone()` 供改样式 |
| `StyleTable` | class（实例级） | 样式去重表：`Intern(CellStyle)→id` / `Get(id)→CellStyle`；0 号全默认 |
| `StringPool` | class（实例级，每 Sheet） | 文本池：`Intern(string)→id` / `Get(id)→string`；同文同 id |
| `Workbook` | class | 表有序集合（稳定 id）+ 样式表 + 默认字体 + activeSheetId |
| `Sheet` | class | 两级键控稀疏单元格表 + 列宽表 + 合并区 + 冻结窗格 + 读写原语 |
| `Row` | class | 行记录：行高/隐藏/行样式 + 本行列键控单元格表 |
| `Column` | class | 列记录：列宽/隐藏/列样式/最优宽标记 |
| `Cell` | class | 单元格存储记录（窄记录）：种类/数字/布尔/错误码/textId/styleId/formula |

枚举（全部 top-level，一文件一枚举）：
`CellValueKind`（Blank=0/Number/Text/Bool/Error=4）、
`CellError`（None=0/Null/Div0/Value/Ref/Name/Num/NA/Spill/Calc/GettingData=10）、
`UnderlineStyle`（None=0/Single/Double/SingleAccounting/DoubleAccounting=4）、
`BorderStyle`（None=0..SlantDashDot=13，xlsx 全集）、
`HAlign`（General=0..Distributed=7）、
`VAlign`（Top=0..Distributed=4）。

### 关键签名

```
// Units（全部 double 进出；EmuPerPixel=9525、EmuPerPoint=12700、EmuPerTwip=635）
static double Units.EmuFromPixels(double px) / PixelsFromEmu(double emu)
static double Units.EmuFromPoints(double pt) / PointsFromEmu(double emu)
static double Units.EmuFromTwips(double tw)  / TwipsFromEmu(double emu)
static double Units.EmuFromInches/Cm/Mm(double) / Inches/Cm/MmFromEmu(double)
static double Units.PointsFromPixels(double px) / PixelsFromPoints(double pt)
static double Units.TwipsFromPixels(double px)  / PixelsFromTwips(double tw)
static double Units.TwipsFromPoints(double pt)  / PointsFromTwips(double tw)
static int    Units.RoundHalfUp(double v)   // .5 远离零；UI 像素取整用它

// Argb
Argb(int value);  static Argb Argb.None() / FromArgb(a,r,g,b) / FromRgb(r,g,b)
static bool Argb.TryParse(string text, out Argb outValue)   // 6/8 位 hex，# 可省
static Argb Argb.Parse(string text)                          // 非法抛 FormatException
int A()/R()/G()/B();  bool IsNone();  bool SameAs(Argb other);  string ToString()

// RangeRef（值结构体：改字段=改副本，要"换形状"就整体重新赋值）
RangeRef(int minRow, int minCol, int maxRow, int maxCol)
static RangeRef RangeRef.Cell(int row, int col) / Rect(r0,c0,r1,c1)  // Rect 自动归一
RangeRef Normalized() / Shift(int dRow, int dCol)
bool Contains(int row, int col) / Intersects(RangeRef) / ContainsRect(RangeRef)
     IsNormalized() / IsSingleCell() / SameAs(RangeRef)
int RowCount() / ColCount();  long Area()

// A1
static string A1.ColumnName(int col)                       // 0 基→"A".."XFD"；越界 "?"
static int    A1.ColumnIndex(string name)                  // →0 基；非法 -1
static string A1.CellName(int row, int col)                // (2,1)→"B3"
static bool   A1.TryParseCell(string text, out int row, out int col)
//   列字母**双射 26 进制**（W6d 修复，ColumnIndex/TryParseCell 与
//   Zan.Xlsx.Formula 求值侧 ParseRefShape 同口径）：位值 +1 累积、末尾整体 -1——
//   A=0..Z=25、AA=26、ZZ=701、AAA=702、XFD=16383。CellName ↔ TryParseCell
//   全域（列 0..16383 × 行 0..1048575）往返恒等。拒绝面：假列（>XFD）、
//   ≥4 列字母、悬空 $、尾部杂字符、越界行、行号 >8 位；$ 旗标不在本面
//   （公式词走 Zan.Xlsx.Formula.FormulaParser.TryParseRefWordEx）。
static string A1.RangeName(RangeRef r)                     // "A1" 或 "A1:C4"

// CellValue（工厂构造，创建后不得改字段）
static CellValue Blank() / Number(double) / Text(string)   // Text(null)=Blank
static CellValue Bool(bool) / Error(CellError, string info)
bool IsBlank()
// CellErrorText.Display(CellError) → "#DIV/0!" 等标准串（唯一映射）

// Workbook
Workbook()                          // 默认带 "Sheet1"
Sheet  AddSheet(string name)        // 重名/空名 → null
Sheet  AddSheetWithId(int id, string name)  // 撤销/重做专用：复用原 id
Sheet  RemoveSheet(int sheetId)     // 最后一张不可删 → null；返回被删实例
void   ReinsertSheet(Sheet s, int index)    // 撤销专用
bool   RenameSheet(int sheetId, string newName)
Sheet  SheetAt(int index) / GetSheet(int sheetId) / GetSheetByName(string name)  // 可空
int    SheetCount { get; }  int IndexOfSheet(int sheetId)
// 字段：sheets, styles(StyleTable), activeSheetId, defaultFontName="Calibri", defaultFontSize=11

// Sheet
Sheet(int id, string name)   // defaultColWidth=8.43（字符单位）defaultRowHeight=15.0（磅）
Row    GetRow(int) / EnsureRow(int)          // Row 可空；Ensure 建
Column GetColumn(int) / EnsureColumn(int)
Cell   GetCell(int row, int col) / EnsureCell(int row, int col)   // GetCell 可空
CellValueKind GetKind(int, int)              // 无分配快速路径
double GetNumber(int,int);  string GetText(int,int);  bool GetBool(int,int)
CellError GetError(int,int);  string GetErrorInfo(int,int)
CellValue GetCellValue(int,int)              // 每次新建，批量用
int    GetStyleId(int,int);  string GetFormula(int,int)  // 无公式 null
bool   HasCell(int,int)
double GetColWidth(int) / GetRowHeight(int)  // 自定义或默认
bool   AddMerge(RangeRef)    // 归一+面积≥2+不重叠；违反 false
bool   RemoveMerge(RangeRef) // 形状精确匹配
long   CellCount();  RangeRef GetUsedRange()   // 上界口径
static int Sheet.MaxRows = 1048576;  static int Sheet.MaxCols = 16384
// 写入原语（命令层的执行面；加载器/批量导入可直接用，UI 编辑一律走 Zan.Office.Core.Commands）
void SetCellValue(int,int,CellValue)      // Blank 清值和公式，保留样式。非空值保留公式
void SetCellText(int,int,string)          // 等效于传入 CellValue.Text，null 清内容，空串为文本
void SetCellStyleCore(int,int,int styleId)
void SetFormulaCore(int,int,string)       // null=清除；不动值
void SetRowHeightCore(int,double) / ClearRowHeight(int)   // 负高=清除
void SetColWidthCore(int,double)  / ClearColWidth(int)
// 字段（公开只读纪律——结构位移由命令层完成，外部勿直接改键）
//   id, name, rows, cols, merges, strings, defaultColWidth, defaultRowHeight,
//   freezeRows, freezeCols, maxRow, maxCol

// Row 公开 index/height/customHeight/hidden/styleId，读写属性 cells，只读属性 CellCount
// GetCell(int) 可空，TryGetCell(int, out Cell) 返回是否找到，EnsureCell(int) 按需创建
// ColumnIndexes() 返回独立列表，CopyColumnIndexes(List<int>) 清空并填充传入的工作列表
// 两种遍历均只包含已占用列，顺序不保证。IsEmpty() 检查行内是否还有单元格
// Column：index/width/customWidth/hidden/styleId/bestFit；IsEmpty()

// Cell：kind/number/flag/err/textId/styleId/formula；HasFormula{get}；IsEmpty()

// CellStyle（全部字段公开，创建后不得改）：fontName/fontSize/bold/italic/strikeout/
//   underline/fontColor/fillColor/borderLeft..Bottom(+Color)/horizontal/vertical/
//   wrapText/shrinkToFit/textRotation(0..180,255=竖排)/indent/numberFormat
//   CellStyle Clone()；全默认构造 = StyleTable 0 号位内容

// StyleTable
int        Intern(CellStyle s)   // 内容去重；null→0；防御性 Clone 入表
CellStyle  Get(int id)           // 越界抛（编程错误）
int        Count { get; }

// StringPool
int    Intern(string s)   // null→-1；同文同 id
string Get(int id)         // 越界抛
int    Count { get; }  bool Contains(string s)
```

## namespace Zan.Office.Core.Commands — 命令层

| 类型 | 职责 |
|---|---|
| `DocumentCommand` | 命令抽象基类：label/succeeded/message/affected/sheetId 可查询 |
| `CommandHistory` | undo/redo 双栈、深度上限（默认 100）、连续输入合并、变化通知 |
| `CompositeCommand` | 多命令一个撤销单元；任一步失败整体回滚（要么全成要么全无） |
| `SetCellValueCommand` | 设单元格值；同单元格连续输入合并 |
| `SetCellStyleCommand` | 矩形区域设样式 id；快照旧样式，新建"格式化空格"撤销时回收 |
| `SetCellFormulaCommand` | 设/清公式文本（不动缓存值）；公式栏连续键入合并 |
| `InsertRowsCommand` | 插入行：内容/行高/合并区随移，跨越插入点的合并撑大 |
| `DeleteRowsCommand` | 删除行：带内行整条保存、撤销原样放回 |
| `SetRowHeightCommand` | 设行高（负值=清除）；快照区域每行原状 |
| `SetColumnWidthCommand` | 设列宽（负值=清除）；快照区域每列原状 |
| `InsertColumnsCommand` | 插入列：单元格/列记录/合并区随移 |
| `DeleteColumnsCommand` | 删除列：单元格与列记录一并摘除保存 |
| `AddMergeCommand` | 添加合并区（重叠/退化失败可查询） |
| `RemoveMergeCommand` | 取消合并区（形状精确匹配） |
| `AddSheetCommand` | 新增表；重做复用首次分配的 id |
| `RemoveSheetCommand` | 删除表（最后一张拒绝）；撤销放回原下标并恢复活动表 |
| `RenameSheetCommand` | 重命名表（重名/空名失败） |
| `StructuralOps` | 结构位移/快照/位置打包的共享机制（命令层内部件，勿直接用于改模型） |

### 关键签名

```
// DocumentCommand（抽象基类）
abstract class DocumentCommand {
    string label;          // 撤销菜单文案（UI 可覆写做本地化）
    bool   succeeded;      // 最近一次 Execute/Redo 结果
    string message;        // 失败原因（成功为 ""）
    RangeRef affected;     // 受影响范围（表内 0 基；默认形状 min>max=未设置）
    int    sheetId;        // 主作用表 id（-1=文档级）
    abstract bool Execute(Workbook doc);
    abstract void Undo(Workbook doc);
    virtual bool  Redo(Workbook doc);          // 默认重新 Execute
    virtual bool  CanMerge(DocumentCommand next);
    virtual void  Merge(DocumentCommand next);
}

// CommandHistory
CommandHistory()
bool Execute(Workbook doc, DocumentCommand cmd)  // 成功才入栈；失败不清重做栈
bool Undo(Workbook doc) / Redo(Workbook doc)     // 空栈返回 false
bool CanUndo { get; } / CanRedo { get; }
int  UndoDepth { get; } / RedoDepth { get; }
string UndoLabel() / RedoLabel()                 // 空栈 ""
void SetLimit(int limit)                         // 下限 1，默认 100
void OnChanged(Action callback)                  // 栈状态变化通知（可空委托）
void Clear()

// 构造（sheetId 按表稳定 id 寻址）
new SetCellValueCommand(int sheetId, int row, int col, CellValue value)
new SetCellStyleCommand(int sheetId, RangeRef range, int styleId)
new SetCellFormulaCommand(int sheetId, int row, int col, string formula)  // null=清除
new InsertRowsCommand(int sheetId, int rowIndex, int count)
new DeleteRowsCommand(int sheetId, int rowIndex, int count)
new SetRowHeightCommand(int sheetId, int rowIndex, int rowCount, double height)
new SetColumnWidthCommand(int sheetId, int colIndex, int colCount, double width)
new InsertColumnsCommand(int sheetId, int colIndex, int count)
new DeleteColumnsCommand(int sheetId, int colIndex, int count)
new AddMergeCommand(int sheetId, RangeRef range)
new RemoveMergeCommand(int sheetId, RangeRef range)
new AddSheetCommand(string name)
new RemoveSheetCommand(int sheetId)
new RenameSheetCommand(int sheetId, string newName)
new CompositeCommand(string label);  composite.Add(DocumentCommand)

// StructuralOps（命令层内部件）
static long PackRC(int row, int col) / int UnpackRow(long) / int UnpackCol(long)
static void ShiftRows(Sheet, int threshold, int delta)          // [threshold,∞) 换键
static List<Row> TakeRows(Sheet, int at, int count) / PutRowsBack(Sheet, List<Row>)
static void ShiftColumns(Sheet, int threshold, int delta)
static void TakeCells(Sheet, int at, int count, List<long> keys, List<Cell> cells)
        / PutCellsBack(Sheet, keys, cells)
static List<Column> TakeColRecords(Sheet, int at, int count) / PutColRecordsBack(Sheet, cols)
static void PruneEmptyRows(Sheet)
static void AdjustMergesInsertRows/DeleteRows/InsertCols/DeleteCols(Sheet, at, count)
static List<RangeRef> CopyMerges(List<RangeRef>)
static int IntMax(int a, int b)
```

## 文件保存与外部修改校验

`OfficeFileSave.Write(path, data, expected, out error)` 接受完整字节数组。分块生成文件时使用 `OfficeFileSave.WriteStaged(path, write, expected, out error)`。`OfficeStageWriter(string tempPath)` 回调负责写完并关闭指定的同目录暂存文件，生成失败时抛出异常。保存器负责刷盘、串行校验并替换目标，以及清理失败的暂存文件。两个接口均以 `bool` 返回保存结果。

传入 `null` 可跳过版本检查。需要检测覆盖冲突时，打开文件后调用 `expected.Capture(path, bytes)`，保存时传回同一对象。保存器在锁内校验同路径文件的 SHA-256，发现外部修改或删除时拒绝覆盖。成功时更新基线，另存为其他路径会将基线绑定到新路径。启用版本检查时，保存器通过 `Sha256.HashFile` 使用 64 KiB 缓冲区分别顺序读取暂存文件和待校验的原文件，不在内存中保留整份文件。

## 工作表单元格变更

在工作表所属线程调用 `Sheet.TrackCellEdits()`，保存返回的起始版本。之后调用 `sheet.CellEditsSince(revision)` 读取该版本之后的写入坐标，用 `Sheet.UnpackCellRow` 和 `Sheet.UnpackCellCol` 取出零基行列。处理完后将自己的版本推进至 `sheet.Revision()`。多个读取方共享同一份记录，读取不会清空它。

首次订阅才分配 128 个 `long` 的环形缓冲区。值、公式和溢出子格写回都会占用版本，连续同格写入在读取时合并。版本相同时返回空列表，记录不足或版本不连续时返回 `null`，调用方应完整刷新。样式、结构、工作表替换和权限变化仍需调用方独立判断。

## 透视表读取接口

`PivotInput` 是 `Sheet` 和 `Zan.Xlsx.Paging.PagedSheet` 共用的读取接口。`PivotCalculation.Begin`、`PivotRecords` 和 `PivotRecordScan` 接受任一来源。行列使用零基绝对坐标，透视定义中的字段索引相对于源范围左边界。`LastRow()` 为末行下标，空表可以返回 -1。`HasRow` 用于大跨度区域跳过物理缺行。`GetCellValue` 返回的值只读。

每次写入都要更新 `Revision()`。实现新数据源时，可在写入成功、版本递增前调用 `RecordPivotEdit(row)` 标记受影响的 512 行块。没有逐行标记的版本变化会使所有块失效。读取和 `Advance` 在数据源所属线程执行，后台计算只处理当前批次的字段快照。

## 使用范式（下游包约定）

- **UI/CLI/宏/AI 编辑**：一律 `history.Execute(doc, cmd)`——撤销语义、失败查询、
  变更通知全在里面。禁止绕过命令层直接调 Sheet 写原语做交互编辑。
- **文件加载**（Zan.Xlsx/Docx/Pptx 读入）：可用 Sheet 写原语批量建模（加载不在
  撤销域内），加载完成后 history.Clear()。
- **公式引擎**（Zan.Xlsx）：读 `sheet.GetFormula` 拿公式文本建依赖图；算完用
  `SetCellValueCommand` 写回结果（进撤销域，重算结果可撤销）。设置公式文本用
  `SetCellFormulaCommand`，只动公式不动缓存值。
- **格式层落盘**（xlsx writer）：遍历 `rows`（键控表）+ `merges` + `cols` 直接
  序列化；文本从 `sheet.strings.Get(textId)` 解析，样式从 `wb.styles.Get(styleId)`
  解析；数字格式串/字体名与 xlsx 属性一一对应。
- **A1/单位换算**：xlsx 单元格引用用 `A1`；docx/pptx 的 EMU 尺寸用 `Units`；
  颜色统一 `Argb`（xlsx hex ↔ Argb.Parse）。

## 已知边界（冻结时明确不做，下游按此设防）

- 图案填充、主题色引用（theme color）、富文本（cell 内部分段样式）不在 CellStyle——
  M2 扩展位在字段尾部 + StyleTable 键同步，走冻结评审。
  （包级处理：Zan.Xlsx 读侧把 theme 色解析成 RGB 并做 tint 调整后进 Core；图案/渐变
  填充降级为单色 + warning。Core 侧仍只有单色 `fillColor` 槽。）
- 列级样式（Column.styleId）有存储位但暂无命令；UI 列样式批量操作走加载器原语或
  后续评审补命令。
- 大区域样式（整列百万格）性能未优化——调用方自行分批或走行/列记录。
- 集合遍历口径：`rows`/`cols`/`cells` 的 Keys 是内部表，遍历中禁止增删；
  需要排序请拷贝后自排（List<T> 无 Sort）。
