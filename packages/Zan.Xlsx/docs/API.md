# Zan.Xlsx — 公开 API 冻结清单（W2a 草案，W5a 补账）

- 版本：W2a（2026-11-14）；W5a 补账（2026-11-15）：函数清单 115 口径、TEXT/FIXED
  语义与边界、依赖行加 Zan.Office.Format。
- 状态：**草案**——随 W2a 验收定稿；下游（UI 层）按此对接。
- 命名空间：`Zan.Xlsx`（读写 + 编解码小件）、`Zan.Xlsx.Formula`（公式引擎）。
- 依赖：`Zan.Office.Core`（`Office` 模型 + `Zan.Office.Core.Commands` 写回钩子可选）、
  `Zan.IO`（Zip）、`Zan.Xml`（DOM）、`Zan.Office.Format`（W5a 起：TEXT 的格式
  代码引擎；Format 仅依赖 Core，无环）。**不依赖 Zan.Gui**（headless 硬约束）。
- 坐标/日期口径：全部沿用 Core 冻结口径（0 基坐标；日期 = 序列值 double，
  是否按日期呈现由样式 numberFormat 决定）。

## 选型备忘（W2a 落点）

1. **失败不抛异常**：读写的结构性失败（坏 zip / 缺部件 / 坏 XML）返回 null +
   `error` 诊断（"阶段: 细节"形态）；非致命降级（越界索引、未知属性值）进
   `warnings` 继续加载。`XmlException`/IO 异常在包内收口，不泄漏给调用方。
2. **样式往返等价，不保 id**：cellXfs 下标 == 模型 styleId（写侧），读侧经
   `StyleTable.Intern` 去重后 id 可能收敛——比对样式一律比**解析值**（见
   conformance 的 StyleSig 口径），不比 id。0 号样式恒为全默认（占位字体
   "名字+字号=簿默认"读回时归一为继承形态，与写侧"0 号字体=簿默认"对称）。
3. **sharedStrings 全局合并**：Core StringPool 是每 Sheet 一份；写侧合并进
   全局表并做 per-sheet textId 重映射（按表序寻址）；读侧 `t="s"` 按当前表
   `Intern`。公式缓存文本值按 Excel 惯例走 `t="str"` 内联，不进 sharedStrings。
4. **公式引擎 = 拉取式 DFS + 模型即缓存**：引擎把结果经写回钩子落进模型单元格，
   重算只发生在脏集内；UI 可把钩子换成 `SetCellValueCommand` 执行，让重算结果
   进撤销域（Core 使用范式的落点，见"写回钩子"）。
5. **依赖图区域前驱按已用包络截断**：建图时对每个表快照 maxRow/maxCol，区域
   前驱展开截断到包络；单区域超过 100k 格记"常脏"全量重算不进图。写入越出
   建图包络 → `MarkDirty` 自动重建图。
6. **错误值像值一样传播**：`1/0` 产生 `Error(Div0)` 值沿表达式流动；IF 丢弃
   未选分支的错误值（参数先求值，错误是值不是异常）；环上单元格显式置
   `#REF!` + info "循环引用"，环路径进 `FormulaEngine.cycles` 报告。
7. **1900 日期系统**：序列值换算用 1900 口径（serial 1 = 1900-01-01，serial 60
   假闰日映射到 1900-02-28 并入 59 段）。1900-03-01 起走 +1 桥接
   （`NumFmt.SerialFromParts` / `SplitSerial` 唯一实现，TEXT/DATE/YEAR/CSV 共用）。

## namespace Zan.Xlsx

| 类型 | 形态 | 职责 |
|---|---|---|
| `XlsxReader` | class（实例级） | zip 字节流 → Workbook；`error`/`warnings` 可查询 |
| `XlsxWriter` | class（实例级） | Workbook → ZIP 字节数组或 XLSX 文件，`error`/`warnings` 可查询 |
| `XlsxResult` | class | 统一结果通道（预留：过程型 API 用；Load/Save 走 null+error） |
| `NumText` | static class | 严格数字文本解析/编码（xlsx `<v>`、公式字面量、CSV 共用） |
| `NumFmt` | static class | 内建数字格式表 + 日期格式识别 + 最小格式化 + 1900 序列值换算 |
| `XlsxStyles` | static class | 枚举↔xlsx 属性串、`<color>` 解析（rgb/indexed/theme+tint）、颜色序列化 |
| `XlsxStyleReader` | class | styles.xml 解构（字体/填充/边框/xf spec）→ `CellStyle.Resolve` |
| `XlsxTheme` | class | 主题色板（`xl/theme/theme1.xml` 的 `a:clrScheme`）+ tint 亮度调整 |
| `XlsxSpecs` | — | `XlsxFontSpec`/`XlsxFillSpec`/`XlsxBorderSpec`/`XlsxXfSpec`/`XlsxSharedFormula`（读侧中间形态） |

### 关键签名

```
// XlsxReader
Workbook Load(byte[] data)          // 失败 null；error/warnings 必读
string error                        // "zip: …"、"package: …"、"xml[部件]: …"
List<string> warnings               // 降级清单（每次 Load 清空）
// 静态小件（读侧/公式共用）
static string RichText(XmlNode si)  // <si> 文本（run 拼接、<rPh> 剔除）
static RangeRef ParseRange(string)  // "A1:B2"/"A1"；非法给 min>max 形状
static CellError ParseErrorText(string)  // CellErrorText.Display 逆映射；未知给 Calc

// XlsxWriter
byte[] Save(Workbook doc)           // 失败返回 null
bool SaveFile(Workbook doc, string path)
bool SaveFile(Workbook doc, string path, OfficeFileVersion expected)
bool SaveEncryptedFile(Workbook doc, string path, string password)  // 空密码走 SaveFile
string error;  List<string> warnings
// 静态小件
static string EscText(string) / EscAttr(string)   // XML 转义（控制字符剔除）
static List<int> CopyKeys(List<int>) / SortInts(List<int>)  // 插入排序

// NumText
static bool TryParse(string, out double)     // [+-]?d[.d][(e|E)[+-]d]，严格
static bool TryParseInt(string, out int)
static bool TryEncode(double, out string)    // NaN/Inf false；整数纯形；1E-06→1E-6
static string Encode(double)                 // 失败给 ""
static string NormalizeExponent(string)

// NumFmt
static string BuiltinCode(int numFmtId)      // 0..49 内建段；未列给 ""
static bool   IsDateFormat(int numFmtId, string code)   // 内建日期段 + 代码扫描
static string Apply(string code, double v, out bool isDate)  // TEXT/CSV 展示
static string ApplyDate(double)              // "yyyy-mm-dd hh:mm:ss" 基准形
static string ApplyDateCode(string code, double v)  // m/d/yyyy、h:mm、AM/PM 子集
static void   SplitSerial(double, out y, out m, out d, out hh, out mm, out ss)
static double SerialFromParts(int y, int m, int d, int hh, int mm, int ss)
static string ApplyNumber/ApplyGroupDigits/PrimarySection/Pad2/Pad4

// XlsxStyles
static string BorderName(BorderStyle) / BorderOf(string)
static string HAlignName(HAlign) / HAlignOf(string)
static string VAlignName(VAlign) / VAlignOf(string)
static string UnderlineName(UnderlineStyle) / UnderlineOf(string)
static Argb ColorOf(XmlNode color, List<string> warnings)                 // rgb/indexed；theme→None
static Argb ColorOf(XmlNode color, List<string> warnings, XlsxTheme theme) // theme+tint 解析
static string ColorText(Argb)               // "FFRRGGBB"；None → ""

// XlsxTheme（主题色板 + tint）
static XlsxTheme Parse(XmlDocument doc)     // xl/theme/theme1.xml → 12 槽色板
static int  IndexOfColor(string name)        // lt1→0 dk1→1 lt2→2 dk2→3 accent1..6→4..9 hlink→10 folHlink→11
static string ColorHex(XmlNode slot)         // a:srgbClr val / a:sysClr lastClr
string ColorAt(int themeIndex)               // → "RRGGBB"；无色给 ""
static Argb ArgbOf(string hex)              // "RRGGBB" → Argb
static Argb ApplyTint(Argb c, double tint)  // HSL 亮度调整（色相/饱和度不变）
```

**读取覆盖面**：sharedStrings（含富文本 run 拼接）+ inlineStr、styles.xml
（字体/填充/边框/对齐/numberFormat → CellStyle，走 StyleTable.Intern；indexed
64 色调色板按 ECMA-376 §18.8.27；theme 色按 `xl/theme/theme1.xml` 的 `a:clrScheme`
解析成 RGB，tint 按 HSL 亮度调整）、合并区（AddMerge 校验失败进 warning）、
列宽/行高/隐藏/bestFit、sheetFormatPr 默认宽高、冻结窗格（state=frozen）、
公式文本（SetFormulaCore）+ 缓存值、**共享公式从属格按主格位移平移**
（`FormulaShift`，保留 `$` 绝对标志）、多 sheet（保序、文件 sheetId 尽量保留——
首表 sheetId==1 时由占位表顶用）、workbookView activeTab、日期格式识别（内建
14..22/45..47 + 自定义代码扫描 → numberFormat）。

**主题色索引序**（ECMA-376 §18.8.27 / MS-OI29500）：`<color theme="n"/>` 的 n 是
**主题索引序**，与 `a:clrScheme` 的 XML 元素顺序不同——`0=lt1 1=dk1 2=lt2 3=dk2
4..9=accent1..6 10=hlink 11=folHlink`（Excel 默认主题里正文黑字是 `theme="1"`
= dk1，可作口径校验）。**tint 口径**：HSL 空间只调亮度（L），色相与饱和度保持
原值；`tint<0` → `L'=L*(1+tint)`，`tint>0` → `L'=L*(1-tint)+tint`。对照 Excel 的
公开色值：accent1 `4472C4` + tint `-0.25` = `#2F5597`（Darker 25%）、
+ tint `0.4` = `#8FAADC`（Lighter 40%）、+ tint `-0.5` = `#203864`（Darker 50%）。

**填充降级口径**（Core `CellStyle.fillColor` 只有一个单色槽，图案几何无处安放）：
- `solid` → `fgColor`（精确，ISO/IEC 29500-1 §18.8.20）；
- `none` → 无填充；
- 其余图案 → `bgColor`（同条：带图案的填充，单元格填充色由 bgColor 决定；
  bgColor 缺失退回 fgColor），并记 warning；
- 渐变（`gradientFill`）→ 全部停靠点的均色（线性渐变的面积均色近似），记 warning。

**共享公式**：`<f t="shared" si="n">` 主格带公式文本与 `ref` 范围，从属格只有 `si`；
读侧按 si 表把主格公式按位移平移给从属格（`FormulaShift.Shift`，词法跨距重写，
`$` 绝对轴不动），主格先于从属格出现（Excel 的写法）；从属格先于主格出现时
从属格公式留空并记 warning。**si 索引按工作表作用域**（ECMA-376 §18.3.1.40）——
换表即换 si 表（语料 `xlsx_semantic_v1` 第二张表另起 si=0 组验证）。写回时按普通
公式逐格展开（不重建 `t="shared"`）。

**写回纪律（Core 对接建议的落点）**：加载用 Sheet 写原语批量建模，**加载完成后
由调用方对 CommandHistory 调 `history.Clear()`**（加载不在撤销域内）。

## namespace Zan.Xlsx.Formula

| 类型 | 形态 | 职责 |
|---|---|---|
| `FormulaEngine` | class（每 Workbook 一份） | 依赖图 + 惰性求值 + 脏标记重算 + 环检测 |
| `FormulaFuncs` | class（引擎内一份） | 函数表：内置 45 + 扩展 70（`FormulaFuncsExt.RegisterAll` 追加）= 115 处注册；TEXT 扩展版覆盖内置同名注册，去重 114 个不同函数名 |
| `FormulaParser` | class | 公式文本 → AST（`error` 可查询） |
| `FormulaShift` | static class | 公式引用平移（填充柄地基）：相对/绝对/混合/区域/跨表/全行全列/出界 `#REF!` |
| `FormulaEval` | static class | AST 求值 + Excel 强转口径 + 区域遍历 |
| `FormulaValue` | class | 运行期值：Number/Text/Bool/Error/Range/Blank |
| `FNode` | class | AST 节点（Number/Text/Bool/ErrorLit/CellRef/RangeRef/Unary/Binary/Call）；CellRef 携带 rowAbs/colAbs 旗标（W6c，求值不消费） |
| `FormulaLookup` | static class | VLOOKUP/HLOOKUP/INDEX/MATCH/COUNTIF/SUMIF/AVERAGEIF + criteria/通配 |

### 关键签名

```
// FormulaEngine
FormulaEngine(Workbook doc)
ValueWriter writeValue             // 写回钩子（delegate void(int sheetId,int row,int col,CellValue v)）
                                   //   默认 null=直写模型；UI 可换成命令层执行（重算进撤销域）
void   RebuildGraph()              // 扫全簿公式建图（解析失败置 #NAME? + warning）
bool   RecalculateAll()            // 全量重算；返回是否有环
void   MarkDirty(int sheetId,int row,int col)   // 值变更 → 该格+后继闭包置脏
bool   RecalculateDirty()          // 增量重算；返回本次是否有新环报告
int    FormulaCount { get; }
List<string> warnings              // 解析失败等（Rebuild 清空）
List<string> cycles                // 环路径 "Sheet1!A58 → Sheet1!A59 → Sheet1!A60 → Sheet1!A58"
static FormulaValue FromCellValue(CellValue)
static long PackKey(int sheetId,int row,int col) / UnpackSheet/UnpackRow/UnpackCol

// FormulaFuncs（内置 45：SUM AVERAGE COUNT COUNTA MIN MAX IF AND OR NOT IFERROR
//   ISERROR ISBLANK ISNUMBER ISTEXT TRUE FALSE ROUND ABS SQRT INT MOD POWER
//   LEFT RIGHT MID LEN TRIM UPPER LOWER CONCATENATE TEXT TODAY NOW DATE YEAR
//   MONTH DAY VLOOKUP HLOOKUP INDEX MATCH COUNTIF SUMIF AVERAGEIF）
// FormulaFuncsExt.RegisterAll 构造器末尾追加 70（W4b 68 + W5a TEXT/FIXED）：
//   数学 24：ROUNDUP ROUNDDOWN TRUNC MROUND EXP LN LOG LOG10 PRODUCT SUMPRODUCT
//     SIGN GCD LCM RAND RANDBETWEEN SUMSQ PI DEGREES RADIANS FACT FLOOR CEILING EVEN ODD
//   统计 12：COUNTBLANK LARGE SMALL RANK MAXIFS MINIFS MINA MAXA COUNTIFS SUMIFS
//     AVERAGEIFS MEDIAN
//   文本 14：PROPER CONCAT TEXTJOIN SUBSTITUTE REPLACE FIND SEARCH REPT VALUE CHAR
//     CODE EXACT TEXT FIXED
//   日期时间 9：HOUR MINUTE SECOND WEEKDAY WEEKNUM EDATE EOMONTH DATEDIF DATEVALUE
//   逻辑/信息 11：XOR IFS SWITCH ISNA ISERR ISNONTEXT ISEVEN ISODD N T NA
// 总数口径：115 处注册（45+70）；TEXT 扩展版覆盖内置同名注册（构造器序：内置先、
//   扩展后）→ 去重 114 个不同函数名。
void Register(string name, Fn impl)   // 扩展位（实例级；键大写归一，可覆盖内置）
delegate FormulaValue Fn(List<FormulaValue> args, FormulaEval.Ctx ctx)
static FormulaValue Call(string name, List<FormulaValue> args, Ctx ctx)  // 未知 → #NAME?
// 文本码点小件（中文按字符不按字节）
static string TextLeft/TextRight/TextMid(string, int...)
static int ByteOffsetOfCodePoint(string, int)

// FormulaParser
FNode Parse(string text)           // 失败 null；error 必读；容忍前导 '='
static bool TryParseRefWord(string, out row, out col)                 // 单格词（旗标丢弃兼容版）
static bool TryParseRefWordEx(string, out row, out col, out rowAbs, out colAbs)  // 单格词四形 + $ 旗标
static bool TryParseColWord(string, out col, out colAbs)              // 纯列词 A / $A（全列端点）
static bool TryParseRowWord(string, out row, out rowAbs)              // 纯行词 1 / $1（全行端点）
static bool TryRowNumber(double, out row)                             // 裸数字端点（1:5 的数字侧）
// 文法：比较 → & → + - → * / → ^（左结合，Excel 口径）→ 前缀 -/+ → 后缀 % → 原子
// 引用（W6c 起）：A1/$A1/A$1/$A$1 四形（单格旗标入 AST FNode.rowAbs/colAbs，求值
//   语义与相对一致）；区域 A1:B2 / $A$1:B$2 / A1:B（端点旗标仅语法层接受，AST 不带）；
//   跨表 Sheet1!$A$1 / 'My Sheet'!$A$1:B$2；全列 A:B / $A:$B；全行 1:5 / $1:$5
//   （数字/词端点四组合，逆序端点按 Rect 归一）。列字母双射 26 进制（A=0..Z=25、
//   AA=26、XFD=16383）；假列（XFE）/≥4 列字母（TRUE/ABCD）/越界行/悬空 $/尾部杂
//   字符一律拒绝，与 FormulaShift 同口径（Excel COM 定标）。

// FormulaShift（W6a）——契约见下节
static string Shift(string formulaText, int originRow, int originCol, int dRow, int dCol)

// FormulaEval
static FormulaValue Eval(FNode, Ctx)
class Ctx { Workbook doc; int curSheetId; CellReader readCell; FormulaFuncs funcs; }
delegate FormulaValue CellReader(int sheetId, int row, int col)   // 空格返回 Blank
delegate bool RangeVisitor(FormulaValue v)                        // false=提前终止
static bool RangeIterate(FormulaValue range, Ctx, RangeVisitor)   // 全列按已用上界截断
static FormulaValue ToNumber/ToText/ToBool(FormulaValue)          // Excel 强转口径
static FormulaValue Scalarize(FormulaValue, Ctx)                  // 单格区域解引用
static int StrCompare(string, string)                             // 字节序（小写化后）

// FormulaValue
static FormulaValue Num/Txt/Bl/Er/Blank/Rng(...)
FValKind { Number, Text, Bool, Error, Range, Blank }
```

**强转/比较口径**（对齐 Excel，详证见探针）：算术文本严格数字解析（失败
`#VALUE!`）、布尔 1/0、空格 0；`&` 数字走 General 编码、空格 ""；条件文本只认
TRUE/FALSE；比较"数值域（数/布尔/空格）< 文本"，文本对文本不区分大小写。
聚合口径：区域参数只取数字格（文本/布尔跳过）；直接文本参数可解析才收
（失败 `#VALUE!`）；COUNTA 数一切非空；AVERAGE 无数字 `#DIV/0!`。

### TEXT / FIXED（W5a 接线，Excel COM 定标 79 行，语料 `_scratch/w5a/`）

**TEXT(value, format_text)** → 文本。底层 = `Zan.Office.Format` 的 `FormatCode`
引擎（依赖方向 Xlsx → Format 合法：Format 仅依赖 Core）：

| value 形态 | 口径 |
|---|---|
| Number | `FormatCode.Format`：四节/条件节/日期 serial/百分比/千分位缩放/科学计数/分数/elapsed 全引擎承接（显示舍入含 15 位有效数字收敛：2.675 + `"0.00"` → "2.68"） |
| Text | 代码含**未引号 @** → `FormatText`（@ 节替换）；否则原样（`"0.00"` + "abc" → "abc"；全引号 `"pre @ post"` 里的 @ 是字面量、不替换 → 原样） |
| Bool | 同 Text：无未引号 @ → "TRUE"/"FALSE"；有 → @ 节渲染（`"@""x"""` → "TRUEx"） |
| Blank | 按 0 走数值路（`TEXT(空格,"@")` → "0"——无数值节回落 General） |
| 错误 | 原样传播（`TEXT(1/0,…)` → #DIV/0!，格式参数同） |

- **空代码 → `""`**（实测；与单元格显示"空格式 = General"口径不同）。
- `"General"` 关键字：本机 Excel TEXT 拒收（#VALUE!）；引擎按 W4a 单元格契约
  General 兜底——差分边界，已记录。
- 条件节负号（Format 引擎待修项，W5a 新证据）：`[<0]` 命中不另加 `-`（W4a 实测，
  仍成立）；`[<=0]` 命中 Excel 实测仍前置 `-`（`[<=0]"neg"` + -1234.5 → "-neg"，
  证伪 W4a 抑制规则的 `<=0` 半边）；2 节条件格式回落段对负值渲染 \|v\| **无负号**
  （`[>0]"pos";0.00` + -1234.5 → "1234.50"；3 节回落段带负号，W4a golden 不变）。

**FIXED(number, [decimals], [no_commas])** → 文本。自实现十进制核心，**不走格式
码**（区别于 TEXT）：

- decimals 默认 2；小数截断取整（2.9 → 2）；**> 127 → #VALUE!**（本机 Excel COM
  实测；MS 文档写 #NUM!，按本机证据）；负值 → 整数位舍入（-1 → "1,230"、
  -200 → "0"——舍入到 0 时只出 "0"）。
- 舍入 = 先 15 位有效数字收敛（显示口径）再按目标小数位 half-away：
  FIXED(1.005,2) → "1.01"、FIXED(2.675,2) → "2.68"。
- 千分位逗号默认加；no_commas 为真（TRUE/非零数字）去除；舍入到 0 丢符号
  （FIXED(-0.001,2) → "0.00"；FIXED(-0.5,0) → "-1"）。
- 十进制核心：frexp → m·2^53 精确整数 → ×2^k / ×5^k 抵 2^k 分母 → 精确十进制
  展开（无累乘 ULP 误差）→ 15 位 half-up 收敛 → 目标位 half-away；127 位
  decimals 与 10^307 级整数位均可达。

### FormulaShift 公式引用平移（W6a 新增，Excel COM 定标 213 条，语料 `_scratch/w6a/`）

```
static string Shift(string formulaText, int originRow, int originCol, int dRow, int dCol) -> string
```

把公式文本里的单元格引用按填充位移 `(dRow, dCol)` 平移，产出新公式文本（填充柄/
复制粘贴的地基件）。**失败不抛异常**：null 入 null 出；无法理解的字符序列逐字节
原样返回。`originRow/originCol` 为公式所在格 0 基坐标，A1 语义下平移只依赖位移量
（与 Excel 填充一致），参数保留为契约对称/未来 R1C1 扩展位。

| 语法形 | 平移口径（Excel COM 实证） |
|---|---|
| `A1` 相对单格 | 两轴各加位移；出界 → 整引用变 `#REF!`（`=A1` 向上填出第 1 行 → `=#REF!`） |
| `$A$1` / `$A1` / `A$1` | 绝对轴不动、相对轴平移；混合引用相对轴出界同样塌缩 |
| `A1:B2` 区域 | 两端各自按各自的 `$` 标志平移；**任一端出界 → 整段塌缩 `#REF!`**（`SUM(A1:B3)` 上填 → `SUM(#REF!)`） |
| `A1:B` 列通配混合形 | **末端列词钉住**（横移不动、纵移无行可动）；首端整平移，首端出界只首端变 `#REF!`（`#REF!:B`），不整段塌缩 |
| `A:A` / `1:5` 全列/全行 | 只动对应轴（含 `$` 端点）；端点出界 → 整对塌缩 `#REF!` |
| `Sheet1!A1` / `'My Sheet'!A1:B2` | 表前缀原样保留（`''` 转义保真），其后引用同规则；塌缩保前缀（`Sheet1!#REF!`） |

- **不动项**：字符串字面量（`"A1"` 是文本）、函数名（词后紧跟 `(`，含 `LOG10`
  这类引用形词）、既有错误字面量（`#REF!` 等）、空白与全部其余字节。
- **裸引用形词**（不带 `(`，如 `LOG10+1`）：Excel 按相对单元格引用平移
  （`LOG10+1` 右填 → `LOH10+1`，COM 实证）；引擎同口径。假列名 `XFE1` 不是
  引用、四向不动（Excel #NAME? 名称不随填充平移，实证一致）。
- **归一**：引用词统一输出大写规范形（`a1`→`A1`、`a001`→`A1`，Excel 录入口径）；
  列字母双射 26 进制（`Z9` 右移 → `AA9`、`AAA1` 左移 → `ZZ1`）。
- **恒等保证**：`Shift(text, 0, 0)` 对规范输入逐字符相等（conformance C 组 26 断言）。
- 实现走**词法跨距重写**、不走 FormulaParser AST（W6a 决策，冻结维持）：W6a 时
  AST 不携带 `$` 标志且 `$A$1`/`1:5` 解析不过（前置实证）；W6c 已补齐解析面
  （四形旗标入 `FNode.rowAbs/colAbs` + 全列/全行，见 FormulaParser 节），但本模块
  的恒等保证（`Shift(x,0,0)` 逐字符相等）与字节级保真不依赖解析器，实现不动。

## 使用范式（下游对接提示）

```
// 读文件（headless；加载后清撤销历史）
XlsxReader reader = new XlsxReader();
Workbook doc = reader.Load(bytes);
if (doc == null) { show(reader.error); }
for (string w in reader.warnings) { ... }        // 降级提示
history.Clear();                                  // Core 对接建议

// 重算（加载后/打开后）
FormulaEngine engine = new FormulaEngine(doc);
engine.RebuildGraph();
bool hasCycle = engine.RecalculateAll();          // 环详情 engine.cycles

// UI 编辑路径（命令层执行 + 引擎增量重算；重算结果经钩子进撤销域）
engine.writeValue = (int sid, int row, int col, CellValue v) => {
    history.Execute(doc, new SetCellValueCommand(sid, row, col, v));
};
history.Execute(doc, new SetCellValueCommand(sid, r, c, CellValue.Number(1)));
engine.MarkDirty(sid, r, c);
engine.RecalculateDirty();

// 写文件
XlsxWriter writer = new XlsxWriter();
if (!writer.SaveFile(doc, "report.xlsx")) { show(writer.error); }
```

`SaveFile` 返回 `false` 时可从 `error` 获取原因。传入打开时捕获的 `OfficeFileVersion` 后，发布前会校验同路径原文件。冲突时保留外部修改及原基线，成功后更新基线。无透传包时，工作表数据和共享字符串按 256 KiB 分块压缩。透传回写仍需在内存中拼接工作表 XML。分块边界会影响 ZIP 压缩结果，比较输出时请核对解压后的部件内容。

### 逐行读取

```zan
using System;
using Zan.Xlsx;

// 读取第一张表，每次仅处理当前行。第一列可能为空，第三列仍在下标 2。
bool complete = XlsxRowReader.ReadFile("report.xlsx", 0, (XlsxReadRow row) => {
    if (row.index > 0 && row.cells.Count > 2 && row.cells[2].text != null) {
        Console.WriteLine(row.cells[2].text);
    }
    return true;
});
```

- `sheetIndex` 按工作簿中 `<sheet>` 的顺序从 0 开始，必须指向普通工作表。`row.index` 与 `row.cells` 下标也从 0 开始。只回调文件中的行，保留显式空行。跳过的列补 `CellValue.Blank()`，末尾不补齐。行列需按升序排列。
- 每次回调得到独立的 `XlsxReadRow`。可读取 `outlineLevel`、`hidden`、`collapsed`，包括折叠组内的隐藏行。公式读取缓存值，缺少缓存时为空。富文本取纯文本，日期按 Excel 序列值读取。需要样式、公式重算、编辑、保真回写或密码时使用 `XlsxReader`。
- 返回 `false` 会直接停止读取，`ReadFile` 也返回 `false`。格式错误、文件错误或回调异常会向外抛出。只有完整读完选中部件、长度和 CRC 校验通过才返回 `true`。部分行可能已在出错前交付，需要整批原子性的调用方应在成功后再提交事务。
- 导入使用可定位的经典 ZIP 文件（小于 2 GiB），支持 stored 与 DEFLATE。中央目录上限 8 MiB，工作簿和每份关系表各 4 MiB。选中工作表及共享字符串表各允许解压 512 MiB，单个行或共享字符串的 XML 上限 8 MiB。按 UTF-8 读取。文件内其他表不会解压。
- `sharedStrings.xml` 在首行回调前按项建立索引。内存保留前 4096 项以内且文本总量至多 1 MiB 的前缀，剩余文本每 128 项组成一块写入系统临时目录，每项占用 4 字节的块内偏移。块目录在内存中最多占 128 KiB，超过 32768 块后额外的块边界每块占 8 字节，写入临时索引文件。读取复用一个 64 KiB 缓冲区。普通块一次读入，较大的块按需移动窗口，单项超过 64 KiB 时另用可复用的缓冲区。读取结束、取消或异常时清理临时文件。内联字符串无需临时索引。内存还包括元数据、解压缓冲、最大单行和 XML 解析工作区。持有行快照的开销由调用方控制。

### 分批读取

```zan
int received = 0;
bool complete = XlsxRowReader.ReadBatches("report.xlsx", 0, 500, (List<XlsxReadRow> rows) => {
    received += rows.Count;
    return true;
});
```

`batchSize` 必须为正数。每批是独立列表，满批同步交付，回调结束后才继续读取。最后不足一批的行在文件校验成功后交付，空表和刚好整批时不会额外回调。回调返回 `false` 时方法也返回 `false`，异常向外传递。

批量入库时在回调内写入当前批次并释放引用。内存还需容纳该批次的全部行，宽表和长文本适合较小的批次。若整份导入必须原子提交，将所有批次放在同一事务中，只有 `complete` 为真才提交，取消或异常时回滚。先前交付的满批仍可能遇到文件尾部校验失败。

### 按需读取和编辑单表值

`Zan.Xlsx.Paging.PagedSheet` 适用于需要反复跳行和修改单元格值的大文件。`Open` 通过 `XlsxRowReader` 顺序扫描一遍选中工作表，在系统临时目录建立独立快照。工作表校验完成后即可关闭或移走原文件。只读取一遍数据时直接使用 `ReadFile` 可省去建立快照的开销。

```zan
using Zan.Office.Core;
using Zan.Xlsx.Paging;

using (PagedSheet data = PagedSheet.Open("orders.xlsx", 0)) {
    if (data.RowCount > 1) {
        CellValue amount = data.GetValue(1, 3);
        data.SetValue(1, 3, CellValue.Number(125.5));
        data.SaveValuesAs("orders-values.xlsx");
    }
}
```

- 工作表、行和列都从 0 开始。`RowCount` 包含到最后一行之间的缺失行，`ColumnCount` 是记录过的最大列号加一。缺失位置读作 `Blank`，可在行数范围内补写空行或新增列。`GetValue` 返回的值对象按只读约定使用，修改通过 `SetValue` 完成。
- `SheetId()` 和 `SheetName()` 从原工作簿读取。ID 缺失或无效时返回 0。`HasRow(row)` 区分物理记录与缺失行。`Revision()` 在每次成功写入和关闭时递增。该快照可以直接传给 `Zan.Office.Core.PivotCalculation.Begin`、`PivotRecords` 和 `PivotRecordScan`，也可通过 `PagedSheetSource` 绑定 [DataTable 透视表](../../Zan.Gui.DataTable.Office/README.md#直接分析分页文件)。
- 进度重载 `Open(path, sheetIndex, (int lastRow, long temporaryBytes) => true)` 在已扫描行号推进至少 256 行时回调，尾部不足一组时再回调一次。`lastRow` 从 1 开始。返回 `false` 即取消，`Open` 返回 `null`。读写或回调异常会向上传递，失败与取消都会清理临时文件。共享字符串解析阶段没有行进度。
- 内存中保留 32 KiB 目录、四组 256 行偏移和各自的 64 KiB 读取窗口，以及当前行与编解码缓冲。单条行记录展开后最多 16 MiB。首次解析和另存还需要 XML、ZIP 缓冲及共享字符串临时空间。`TemporaryBytes` 表示行记录和已写索引占用的字节数。编辑追加整行，旧记录占用的磁盘空间在最后一个句柄关闭时统一回收。
- `SaveValuesAs` 逐行另存到新文件，包含单张表的值、行隐藏状态和行大纲。原表跳过的行会补为空行，完全空的表会输出一个空行。只保留公式缓存值，日期为 Excel 序列值，样式、公式、其他工作表及对象不会写入。需要原文档保真编辑和重算时使用 `XlsxReader.Load` 和工作簿接口。
- `OpenReader()` 在快照所属线程上创建固定版本的只读 `PagedSheet`，可移交给后台线程。它共享仅追加的临时文件，复制 32 KiB 页目录，独立持有文件游标、读窗口与行缓存。原表之后的编辑和关闭不影响它读取旧值。向读者调用 `SetValue` 会抛出 `InvalidOperationException`。原表和每个读者都要分别释放，最后关闭的一方删除文件。
- `PagedSheet.OpenAsync(path, sheetIndex)` 返回 `PagedSheetOpen`，工作线程负责流式解析和建索引。`LastRow`、`TemporaryBytes` 沿用上述进度口径。`Completed` 表示任务已结束。无窗口宿主可用 `Wait(timeoutMs)` 限时等待，超时返回 `false`，同一任务只支持一个等待者。
- `PagedSheet.OpenAsync(path, sheetIndex, true)` 额外启用渐进预览。行号推进至少 256 行时尝试发布首份预览，后续发布间隔至少 50 毫秒，最多保留一份未领取的预览。普通两参数入口不生成预览。
- `TakePreview()` 非阻塞地取走一个 `PagedSheetPreview`，暂无预览时返回 `null`。每份预览固定在生成时的行数和文件边界，独立提供 `RowCount`、`GetValue(row, col)` 和 `Dispose()`。预览可能来自最终校验失败的文件，仅供临时浏览。任务完成时回收未领取的预览，调用方需在替换、完成、失败或取消时释放所有已取走的预览。最后一个句柄关闭后才会删除临时文件。
- 成功后 `Take()` 只交付一次快照，其余调用返回 `null`。调用方负责释放取走的快照。`Error` 给出失败原因。`Cancel()` 或 `Dispose()` 请求取消，或关闭已完成但尚未取走的快照。`Cancelled` 表示取消请求已受理。共享字符串和行 XML 在解压块边界检查取消，正在进行的文件操作、元数据解析或当前块处理可能继续到下一检查点。请始终释放任务。
- 同步 `Open`、快照读写和保存均在调用线程执行，每个实例同一时间只交给一个线程使用。临时文件按明文值存储，结束时调用 `Dispose` 或使用 `using`。关闭前未另存的编辑会丢失。

### 逐行保存

```zan
Workbook layout = new Workbook();
XlsxWriter writer = new XlsxWriter();
bool saved = writer.SaveRowsFile(layout, "report.xlsx", null, 1, 2, (XlsxRowWriter rows) => {
    rows.BeginRow(0, false, false);
    rows.WriteCell(CellValue.Text("订单"), 0);
    rows.WriteCell(CellValue.Number(42), 0);
});
```

`SaveRowsFile` 接受单张没有行记录的工作表布局，不能同时设置 `writer.package`。第四、第五个参数是实际输出行数和最大列数。每次 `BeginRow(level, hidden, collapsed)` 开始下一行，`level` 在 0 到 7 之间。`WriteCell(value, styleId)` 向右移动一列，可用 `CellValue.Blank()` 跳过空列。样式必须在调用前注册，文本以 `inlineStr` 写入。`XlsxRowWriter` 仅在同步回调期间有效。行数不符、列越界、无效样式或回调抛出异常时取消发布，返回 `false` 并设置 `writer.error`。

## Pass-through 保真契约（W10a）

> 目标：打开真实文件再保存，**未建模部件不得丢失**（图表/绘图/图片/批注/条件格式/
> 数据验证/表/主题/VML/打印设置等）。实现分两层：`XlsxReader.package`（透传包上下文）
> + `XlsxWriter.package`（透传回写装配）。

### 装配上下文（Zan.Xlsx）

```zan
public class XlsxReader {
    public XlsxPackage package;   // Load 成功后非 null；失败保持 null
}
public class XlsxWriter {
    public XlsxPackage package;   // 置入 reader.package 即走"透传 + 剪贴"路径
}
```

### 写侧装配顺序（W10a）

1. **建模部件重生成**：`[Content_Types].xml`、`xl/workbook.xml`（+ rels）、
   `xl/styles.xml`、`xl/sharedStrings.xml`、`xl/worksheets/sheetN.xml`。
2. **剪贴（splice）**：工作表 XML 里引擎未建模的未知元素按 **ECMA-376 schema 顺序**
   原位保留（与建模元素混排时以 schema 序为准）。
3. **透传部件**：未被建模的 ZIP 条目**原样字节回写**（含二进制，如
   `xl/printerSettings/*.bin`、`xl/media/*`）。
4. **`[Content_Types].xml` 合并**：重生成文本 + 透传部件的 `Default`/`Override`
   条目去重合并（`XlsxPackage.MergeContentTypes`）。
5. **关系补齐**：根关系与工作簿/工作表关系表按需补入透传部件的关系项。

### 冲突规则

| 情形 | 处理 |
|---|---|
| 透传部件名与建模部件名冲突 | 建模部件优先（模型是唯一事实源），透传部件跳过并在 `warnings` 记名 |
| 工作表 XML 同一元素既建模又残留原文 | 以建模输出为准（剪贴时丢弃旧片） |
| 关系指向不存在的部件 | 丢弃该关系并在 `warnings` 记名（不产出悬空关系） |
| chartsheet / dialogsheet / macrosheet | 不建模，按部件透传保留；原 `<sheet>` 元素与关系一并合并写回 |

### 已知边界

- **结构级编辑**（插删行列）会使工作表 XML 的未知元素拼接点偏移，需重新对齐。
- **`calcChain.xml`** 原样透传；引擎不重建计算链，由 Excel 重开时自行重算。
- **主题色已解析成 RGB**（含 tint）；写回时以 `rgb` 落色，不再引用 theme 槽——
  `xl/theme/theme1.xml` 仍原样透传，Excel 重开不受影响。
- **图案/渐变填充降级为单色**（图案几何丢失，Core `CellStyle` 只有一个填充色槽；
  精确图案渲染需 Core M2 扩展位 + UI 绘制，见台账待办）。
- docx / pptx 的同类透传尚未实现（见 W10b 台账）。

### 验证

- 语料：`tests/baseline/xlsx/com_passthrough_v1/`（Excel COM 生成，含 10 类未建模部件；
  清单与证据边界见其 `provenance.md`）。
- 语料：`tests/baseline/xlsx/xlsx_semantic_v1/`（`tools/mkcorpus xlsx` 合成，无 Office
  依赖）：共享公式（相对主格 + 混合绝对主格）、theme 色（tint 深/浅、dk1、lt1）、
  图案填充、渐变填充；期望值独立推导并记在 `provenance.md`。
- 闸门：`tests/gates/xlsx_gate.zan` 全量 **39 用例 / 78 项 PASS**（事实级：读入与
  读入→透传回写→再读入两轮，与 `golden.facts` 全等）。
- 负控：改动语料里的 tint 或从属格 `si`，闸门必须 FAIL（已验；闸门对这两条路径
  确实敏感，不是空跑）。
- Excel COM 重开矩阵（组件计数/内容逐项相等、无修复提示）由 W10a 执行方报 37/37；
  其证据目录已被工作区清理，**当前不可复跑**，需在有 Excel 的机器上重跑补记。

## 已知边界（W2a 明确不做 / 未决问题）

- **共享公式**（`<f t="shared" si="n">）从属格偏移**已翻译**（W13a，按 si 表 + 主格
  位移，`FormulaShift` 保留 `$` 绝对标志）；边界：主格必须先于从属格出现（Excel
  的写法），否则从属格公式留空 + warning；写回按普通公式逐格展开，不重建
  `t="shared"`（语义等价，文件体积略增）。
- **主题色**（`<color theme="n"/>`）**已解析**（W13a：theme 部件 → RGB + tint 调整）；
  边界：无 theme 部件时 → None + warning；`indexed="64"/"65"`（系统前/背景色）
  按黑/白近似 + warning；越界 indexed → None + warning。
- **图案/渐变填充**降级为单色近似 + warning（口径见上节）；精确图案渲染需 Core
  M2 扩展位（`CellStyle` 增图案槽）+ UI 绘制，未做。
- **未列入内建表的 numFmtId**（27..36 本地化日期变体等）按 General 处理——
  numberFormat 与日期判定保持同一口径，避免"格式串未知却按日期展示"的错位。
- **公式求值是值语义**：INDEX/MATCH 返回值不是引用（不支持 `INDEX:A1` 二次
  定位）；不支持数组公式溢出（#SPILL! 检测）、不支持定义名、交叉运算符
  （空格交集）、`INDIRECT/OFFSET` 动态引用。函数表 `Register` 是扩展点。
- **公式引用面（W6a 实证 → W6c 已修，Excel COM 差分 41 条语料 `_scratch/w6c/`）**：
  ① `TryParseRefWord` 多字母列非双射（修前 `colV = colV*26 + d` 使 `AA1`→col 0、
  `XFD1`→col 15681、`XFE1` 误收）已修为**双射 26 进制**（A=0..Z=25、AA=26、
  XFD=16383；位值 +1 累积末尾 -1，与 Core `A1.ColumnIndex`/FormulaShift 同口径），
  假列/≥4 列字母/越界行/悬空 `$`/尾部杂字符拒绝；② 绝对/混合引用与全行/全列
  （修前 `$A$1`/`A$1`→#NAME_TOKEN、`1:5` 文法死分支、`$A1` 旗标被丢）已修：解析层
  接受四形 `$` 旗标（单格旗标入 `FNode.rowAbs/colAbs`；区域端点旗标仅语法层接受，
  `RangeRef` 冻结不携带）、全列 `A:B`/`$A:$B`、全行 `1:5`/`$1:$5`（数字/词端点四
  组合，含跨表前缀）。**求值语义与相对引用一致**（绝对性只影响 FormulaShift 式
  平移）；SUM(A:A)/SUM(1:1) 大表口径=数据区（区域前驱按已用包络截断 + 100k 帽
  常脏兜底，不物化 1048576 行）。**严格化 side effect**（对齐 FormulaShift）：
  `$$A1`（修前剥全部前导 `$` 误收为 A1）现按名称形解析 → #NAME?；非整数全行
  端点（`1.5:2`）与假列对（`XFE:XFF`）拒绝。
- **`FormulaShift` 差分边界**：Excel 365 对"裸区域表达式塌缩 `#REF!`"会在录入
  通道前置隐式交集 `@`（`A1:B2` 上填 → `=@#REF!`；SUM 包裹或单格塌缩无 @）——
  引擎不产出 `@`（对拍按剥 @ 后语义断言，8 条边界记档）。`colOnly:cell` 形
  （`A:B1`）与 3-D 引用（`Sheet1:Sheet2!A1`）不在平移支持面（前者按词逐个处理、
  后者 sheet 词段原样保留，均不在 COM 语料内）。
- **XML 1.0 非法控制字符**（除 \t\n\r）在写出时剔除（极少见）。
- **`TEXT()`** 数字段全量走 `FormatCode`（W5a 起，W2a 的 0/#/,/% 子集实现已被
  覆盖）；边界见"TEXT / FIXED"节（General 关键字、条件节负号两条差分边界）。
- **`FIXED`** decimals > 127 给 #VALUE!（本机 Excel 实测，与 MS 文档 #NUM! 不符）；
  区域实参不接受（`FIXED(A1:B1)` → #VALUE!，与 W4b 舍入族 ArgNumber 口径一致）。
- [读写基准](../README.md#性能基准)覆盖大量文本和四表共百万格保存。公式依赖图区域展开保留 100k 上限和常脏兜底，未纳入该基准。
