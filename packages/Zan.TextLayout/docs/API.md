# Zan.TextLayout — 公开 API 冻结草案（W2b）

- 版本：W2b 草案（2026-11-14，随波次 2b 交付）
- 状态：**草案**——Docx/UI 接入前可按对接反馈微调；接入后升级冻结。
- 命名空间：`Office.TextLayout`（源码在 `src/Office/TextLayout/`，一文件一类型）。
- 依赖：Zan 标准库 + `Zan.Office.Core`（仅复用 `Office.HAlign`/`Office.VAlign` 两个对齐枚举）。**不依赖 Zan.Gui**（headless 硬约束）。
- 定位：纯计算流式排版引擎——产出**布局事实**（换行点/位置/尺寸/字节区间），
  不画任何东西。同一套计算两条度量数据源：实机由 Gui 提供度量实现，无头用固定表。
- 单位口径：全部几何与度量同单位，**基准为磅（pt）**。换像素/EMU 用 Core 的 `Units`。
- 坐标系：排版盒左上角为原点，x 向右、y 向下；`baselineY` 是**页内**基线坐标
  （单段排版无分页时即段落流内坐标）。首行基线 = `Ascent()`，行进距见 `LineAdvance`。
- 文本口径：输入是 UTF-8 字节串。**按码点遍历**（`Encoding.DecodeCodePoint`），
  字节区间（`byteStart/byteEnd`）以字节计——`string.Length` 是字节数。

## 类型总览

| 类型 | 形态 | 职责 |
|---|---|---|
| `IFontMetrics` | interface | 度量抽象（引擎唯一字体信息源）：码点 advance、ascent/descent/gap、字号 |
| `FixedMetrics` | class : IFontMetrics | 内置固定宽度表：窄 0.5em / 宽 1.0em，可调字号；golden 确定性来源 |
| `TableMetrics` | class : IFontMetrics | 调用方注入宽度表（`WidthFn` 回调或码点字典）；负值 = 未命中走 fallback |
| `WidthFn` | delegate | `double WidthFn(int codePoint)`——码点 → em 宽度 |
| `CharClass` | static class | 码点分类（宽字符区段表）；宽度全角 ⇔ 逐字断行（v1 口径） |
| `Kinsoku` | static class | 行首禁则集（关闭类标点不落行首）；扩展点 |
| `ParagraphStyle` | class（可克隆） | 段落参数：对齐/缩进/行距/tab/空格折叠/段前分页 |
| `TextParagraph` | class | 段落输入：文本 + 样式 |
| `LayoutLine` | class | 一行的排版事实（见下） |
| `LayoutPage` | class | 一页的行集合（与 `LayoutFacts.lines` 同一批实例） |
| `LayoutFacts` | class | 排版总产出：全行平铺 + 分页视图 |
| `LineBreaker` | static class | 行断引擎（`Tok`/`WrapCtx` 是实现细节，不冻结） |
| `TextLayoutEngine` | static class | 门面：单段排版 / 多段分页 / 行进距 / 垂直偏移 / \f 拆段 |

## 关键签名

```
// IFontMetrics——所有度量与几何同单位（约定 pt）；按码点查询，不是按字节
double AdvanceOf(int codePoint)   // \t/\n/\r 不经由此接口（返回值不约束）
double Ascent()                   // 基线到行顶（正值）
double Descent()                  // 基线到行底（正值）
double LineGap()                  // 行距附加量；行进距=(A+D+Gap)×lineSpacing
double Size()                     // 基准字号（信息性）

// FixedMetrics（构造给定字号；字段可调：halfEm=0.5 fullEm=1.0 ascentEm=0.8 descentEm=0.2 gapEm=0）
FixedMetrics(double fontSizePt)
static bool IsWideCodePoint(int cp)   // 委托 CharClass

// TableMetrics（宽度回调按 em 计；返回负值 → fallbackEm 兜底；回调 null → 全 fallback）
TableMetrics(double fontSizePt, WidthFn widthFn)
static TableMetrics FromDict(Dict<int, double> widthsEm, double defaultEm, double fontSizePt)

// ParagraphStyle（默认值见构造；跨段共享先 Clone）
HAlign align             // Left/Center/Right/Justify；General/Fill/CenterContinuous/Distributed 按 Left
double leftIndent / rightIndent        // pt，负值按 0
double firstLineIndent                 // 首行额外缩进；负值=悬挂缩进（总起点钳 ≥0）
double lineSpacing                     // 行距系数，≤0 按 1.0
double tabAdvance                      // tab 步进 pt，≤0 = 8×空格宽
bool   collapseSpaces                  // 连续空格折叠为单个（tab 不折叠）
bool   pageBreakBefore                 // 分页从本段起新页（页首已是新页则不重复换页）
ParagraphStyle Clone()

// TextLayoutEngine——全静态纯函数
static List<LayoutLine> LayoutParagraph(string text, IFontMetrics fm, ParagraphStyle style, double boxWidth)
static LayoutFacts      Layout(List<TextParagraph> paragraphs, IFontMetrics fm, double boxWidth, double pageHeight)
static double           LineAdvance(IFontMetrics fm, ParagraphStyle style)
static double           VerticalOffset(Office.VAlign v, double contentHeight, double boxHeight)
static List<string>     SplitOnPageBreak(string text)   // 按 \f 拆段，至少返回一段

// LayoutFacts（渲染器无关的产出）
List<LayoutLine> lines   // 阅读序全行（跨段跨页平铺）
List<LayoutPage> pages   // 分页视图；页内行与 lines 是同一批实例
int LineCount();  int PageCount();  List<LayoutLine> LinesOfParagraph(int p)

// LayoutLine（一行的全部绘制事实）
int    paragraphIndex / lineIndex / pageIndex
double startX        // 行起点 x（已含缩进与对齐偏移）
double baselineY     // 基线 y（页内坐标）
double width         // 落笔宽度（justify 伸展后）
double naturalWidth  // 未伸展自然宽度（含 tab 实际占宽）
double spaceExtra    // justify 行每空格附加宽；其余行 0
string text          // 行文本（实际进入本行的内容）
int    byteStart / byteEnd   // 行在源段落中的字节范围（见下方语义注记）
bool   paraLastLine / hardBreak
```

## 渲染契约（UI 怎么画）

从 `(startX, baselineY)` 起落笔，按 `text` 的码点顺序逐个推进
`fm.AdvanceOf(cp)`，**空格码点额外加 `spaceExtra`**（两端对齐行）；tab 按
`style.tabAdvance` 的 stop 规则（下一倍数）复现展开位置。tab stop 以**排版盒
左缘**（含缩进的文本区起点）为原点计量。

## 断行规则（确定性口径）

1. **词块贪心 + CJK 逐字**：窄字符连成词块（内部不断行），空格是断点；
   宽字符（`CharClass.IsWideCodePoint` 的区段：CJK 部首/标点/假名/谚文/统一
   表意/兼容表意/全角形式/扩展表意平面）逐字可断。宽度全角 ⇔ 逐字断行。
2. **行首禁则**：，。！？；：、）｝］】〕〗〉》」』"'…·・（共 22 码点，
   `Kinsoku.IsLineStartForbidden`）不落行首——断行遇它"向前带走"并入当前行，
   **宁溢出不落行首**；连排禁则字符逐个前带。空格断点后紧跟禁则字符时，
   空格与它一并留在本行。
3. **超长词硬切**：单词宽超过整行可用宽时按码点切分（每行至少 1 码点）；
   单个码点超宽时原样放置（不死循环）。
4. **行尾空格悬挂**：软换行断点处的空格不带入任何一行；恰好落在行宽内的
   行尾空格保留在行内（宽度计入）。硬断（`\n`/`\r\n`/`\f`）前的空格保留。
5. **硬断**：`\n` 与 `\r\n` 都算一次段内换行；孤立 `\r` 同 `\n`。
   硬断行 `hardBreak=true`；`\n` 结尾的段落最后补一个空行（段落标记行）。
6. **折叠**：`collapseSpaces` 把连续空格折成一个（段首保留一个）；tab 不折叠。

## 对齐口径

- Left/Right/Center：偏移钳在文本区内（`off ≥ 0`），溢出行不出文本区左缘。
- **Justify（v1 近似）**：行宽不足量平摊到行内每个空格（`spaceExtra`）；
  段落末行、无空格行（纯 CJK）、已溢出行（禁则前带）不伸展、不压缩。
  Word/browser 的"CJK 字间伸展"与"末行分散"不在 v1（见边界）。

## 分页口径

- 行放得下 ⇔ `baselineY + Descent() <= pageHeight`（页内坐标，页首基线 = `Ascent()`）。
- 溢出行起新页；`pageBreakBefore` 段起新页（页首已是新页不重复换页）。
- 显式分页符 `\f`（U+000C）：分页前把段拆成子段，后续子段标 `pageBreakBefore`
  （即 docx `<w:br w:type="page"/>` 的落点）。
- 页高放不下一行时：每页仍先放一行再换页（不产空页、不死循环）。

## 边界（v1 明确不做，接需求再排）

- **孤行控制**（widow/orphan）不做——分页纯按行切，docx `w:widowControl` 接入时在分页器加"最少行数"规则。
- **行尾禁则**（开启类括号（【" 不落行尾）不做——`Kinsoku` 预留扩展位。
- **避头尾挤压**（前带后压缩回宽度内）不做——前带行允许溢出。
- **两端对齐的 CJK 字间伸展**不做（只按空格近似）；`text-align: distribute` 语义不做。
- **断词连字**（hyphenation/shaping/ligature/kerning）不做——等宽近似；
  实机接入 Gui 度量后 kerning 差异由度量实现吸收，引擎不改。
- **竖排**、**双向文本（BiDi）**不做。
- **emoji/组合序列**按单码点计宽（U+1F600 走半角档），ZWJ 序列不合成。
- `byteStart/byteEnd` 与 `text` 的关系：折叠/丢弃空格的字节被跳过时，
  `text` 以实际放置内容为准（长度可小于区间字节数）。

## 复用 Core 的类型（不许改 Core）

- `Office.HAlign`：Left=1/Center=2/Right=3/Justify=5 与 docx `jc` 同形；
  General/Fill/CenterContinuous/Distributed 在流式排版按 Left 处理。
- `Office.VAlign`：Top/Center/Bottom 直接可用；Justify/Distributed v1 按顶对齐。

## 给 Docx/Pptx 的对接提示

- docx 段落属性映射：`jc`→`align`；`ind left/right/hanging|firstLine`（twip）→
  对应缩进（`Units.PointsFromTwips`）；`spacing line/lineRule`→`lineSpacing`
  （`lineRule=auto` 时 line/240 为系数；exact/atLeast 需要"固定行高"模式，v1 未做）。
- docx 页属性映射：页高（twip）→`pageHeight`；正文宽 = 页宽−左右页边距（twip→pt）；
  页边距本身由调用方在绘制时偏移，引擎只管"盒内"几何。
- `<w:br w:type="page"/>` → 在该 run 处拆段/标 `pageBreakBefore`；
  `w:pageBreakBefore` 段属性直接映射。
- 两端对齐近似策略的影响：docx 交互渲染若发现 CJK 段落两端不齐（无空格可摊），
  属 v1 已知边界；后续"字间伸展"版本会在 `LayoutLine` 上加新字段（加字段不破坏现有消费方）。
- 候选上移 Core：暂无——`HAlign`/`VAlign`/`Units` 已在 Core；本包未新增跨包共享类型。
