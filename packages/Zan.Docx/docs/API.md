# Zan.Docx — 公开 API 冻结草案（W2c）

- 版本：W2c 草案（2026-11-14，随波次 2c 交付）；W10b 增补保真透传（2026-11-19）
- 状态：**草案**——波次 3（排版接入 + UI）对接时可按反馈微调；接入后升级冻结。
- 命名空间：`Office.Docx`（源码在 `src/Office/Docx/`，一文件一类型）。
- 依赖：Zan 标准库 + `.zan-packages/` 的 Zan.IO（Zip）与 Zan.Xml（XML DOM）+
  `Zan.Office.Core`（仅 `Office.Argb` 颜色）。**不依赖 Zan.Gui**（headless 硬约束），
  **不依赖 Zan.TextLayout**（本波次不做排版接入；也不私拉 Zan.Xlsx）。
- 定位：docx **格式层**——OOXML（WordprocessingML + OPC）读 ↔ 包内文档模型。
  排版事实（换行/分页）由 Zan.TextLayout 在波次 3 之上产出；本包只管"文档事实"。
- 单位口径：模型字段一律 **twip**（缩进/段距/页面）与 **半磅**（字号），与 OOXML
  原文一一对应，不做隐式换算；转磅用 Core `Units.PointsFromTwips`（见对接提示）。
- 失败口径：对齐 Core"失败不抛异常"——数据导致的失败（坏 zip/缺部件/坏 XML）
  返回 null/false + `error`（"阶段: 细节"）；非致命问题进 `warnings`（同名去重）继续。

## 类型总览

| 类型 | 形态 | 职责 |
|---|---|---|
| `DocDocument` | class | 包内文档：有序块级序列 + 样式表 + 页面设置 |
| `DocBlock` | class | 块级基类（kind 区分；`is DocParagraph`/`is DocTable` 下探） |
| `DocParagraph` | class : DocBlock | 段落：有序 run + 直接段落格式 |
| `DocRun` | class | run：文本（UTF-8）+ 直接 run 格式 + 换行标记 + 图片引用 |
| `DocTable` | class : DocBlock | 表格：列网格（twip）+ 有序行 |
| `DocTableRow` | class | 行：有序单元格 |
| `DocTableCell` | class | 格：块级序列（段落/嵌套表格）+ gridSpan/vMerge/宽 |
| `DocRunFormat` | class | rPr（只存已设字段；三态/哨兵口径） |
| `DocParaFormat` | class | pPr（只存已设字段；同上） |
| `DocStyle` | class | 样式定义（kind/styleId/name/basedOn/default + rPr/pPr） |
| `DocStyleTable` | class | 样式表：docDefaults + 有序样式 + 按 id/名查找 + 链展开 |
| `DocPageSetup` | class | sectPr 的 pgSz/pgMar（twip；构造默认 A4 + 常规边距） |
| `DocStyles` | static class | **三级合并**的正式实现（EffectiveRun/EffectivePara） |
| `DocText` | static class | 平文本抽取（ParaText/PlainText/TableText/CellText） |
| `DocxReader` | class（实例级） | zip/部件/关系 → DocDocument（成功后带 `package` 透传上下文） |
| `DocxWriter` | class（实例级） | DocDocument → 合法 docx 部件集（置 `package` 走透传路径） |
| `DocxPackage` | class : OoxmlPackage | 透传上下文：原归档字节 + docx 部件路径 + 原根元素属性 |
| `DocRawBlock` | class : DocBlock | body 级不透明原文块（sdt/altChunk 等；写侧原样回写） |
| `DocxStyleReader` | class | styles.xml 解构（DocxReader 内部件，可单独用） |
| `DocxResult` | class | ok/message 结果通道（写文件便捷入口返回 bool 用） |
| `DocxXml` | static class | 严格整数解析/文本净化/三态解析（读侧小件） |

枚举（全部 top-level，一文件一枚举）：
`DocTriState`（Inherit=0/On/Off）、`DocBreakKind`（None=0/Line/Page）、
`DocBlockKind`（Paragraph=0/Table/Raw）、`DocStyleKind`（Paragraph=0/Character/Table/Numbering）、
`DocVMerge`（None=0/Restart/Continue）。

## 保真透传（W10b）：打开原档再保存不丢未建模内容

**问题**：本包只建模正文/表格/样式/页面；真实 Word 文件里的图片、页眉页脚、
批注、主题、编号定义、docProps 等部件若不处理，打开再保存即整包重建 → 内容丢失。

**解法**：读侧产出**透传上下文**，写侧按"透传 + 剪贴"装配：

```zan
DocxReader reader = new DocxReader();
DocDocument doc = reader.Load(bytes);      // 失败返回 null（读 error）
DocxPackage pkg = reader.package;          // 成功时非 null

DocxWriter w = new DocxWriter();
w.package = pkg;                           // 不置 = 纯模型重建（既有行为）
byte[] out = w.Save(doc);
```

装配口径：

| 部件 | 透传路径下的处理 |
|---|---|
| `word/document.xml` | **模型重生成** + 未建模内容原文内嵌 + 根元素沿用原命名空间声明 |
| `word/styles.xml` | 原文件有则**整份原样写回**（本版无样式编辑，重生成只会丢样式属性） |
| `word/numbering.xml` | 同上（编号定义整份保留；原文件没有且模型用到 numPr 时才生成骨架） |
| `[Content_Types].xml` | 重生成 + 合入原文件里透传部件的条目（去重） |
| `_rels/.rels` | 主部件关系 + 原根关系（docProps/thumbnail）合并；根关系 id 不被引用，可安全重编号 |
| `word/_rels/document.xml.rels` | **原关系全留**（document.xml 里的 r:id 依赖编号不变）；指向缺失部件的关系丢弃并记 warning |
| 其余部件（media/header/footer/comments/theme/settings/fontTable/docProps/…） | **字节原样写回** |

未建模内容的原文留存通道（模型侧）：

| 位置 | 字段 | 承载 |
|---|---|---|
| run 内 | `DocRun.rawXml` | `<w:drawing>`/`<w:pict>`/域代码/脚注尾注与批注引用 |
| 段落级 | `DocParagraph.rawHead` / `rawTail` | 书签与批注锚点（起/止）、域容器、修订标记 |
| body 级 | `DocRawBlock.xml` | `<w:sdt>`/`<w:altChunk>` 等整块不透明内容 |
| sectPr | `DocPageSetup.extraHead` / `extraTail` | 页眉页脚引用（pgSz 前）、cols/docGrid 等（pgMar 后） |

**边界**（当前版本）：

- 超链接仍**展平为普通 run**（链接目标不保留；关系条目随 rels 透传留存）。
- 域代码容器（fldSimple/ins/del/smartTag）**原文留存但不进编辑模型**：可见、存得回，
  不可就地编辑。
- 样式/编号部件在透传路径下**只读不写**——样式编辑能力落地前，改样式不会生效。
- 透传路径不修复原文件自身的问题（原文档就缺部件/关系悬空，只丢悬空关系并记 warning）。

## "未设置"哨兵口径（三级合并的地基）

| 字段类 | 未设置 | 已设 |
|---|---|---|
| 开关（bold/italic/strike/pageBreakBefore） | `DocTriState.Inherit` | `On` / `Off`（显式关可覆盖样式的开） |
| 字符串（jc/underline/highlight/styleId/rStyle/字体） | `""` | 原文（underline 保留 val 原文："none" 是显式无下划线） |
| 数值（szHalf/before/after/line/ind*/firstLine/hanging/ilvl） | `0` | 原值 |
| 编号组（numId） | `-1` | 0=显式脱离编号；≥1=编号组 |
| 颜色（color） | `Argb.None()` | `Argb`（docx 不承载 alpha，写侧只出 RRGGBB） |

## 样式解析链（三级合并，DocStyles 是唯一实现）

**run 有效格式**（`DocStyles.EffectiveRun(styles, paraStyleId, direct)`），后位覆盖前位：

1. `docDefaults/rPrDefault/rPr`（styles.defaultRun）
2. 段落样式链的 rPr——`DocStyleTable.Chain(styleId)` 沿 basedOn 上溯到根，
   **从根到叶**逐层叠（`ApplyOver` 只叠已设字段）
3. 字符样式链的 rPr——入口是直接格式里的 `rStyle`（同样 basedOn 上溯）
4. 直接 rPr（run 自己的 w:rPr）

**段落有效格式**（`EffectivePara`）：docDefaults/pPrDefault → 段落样式链 pPr（根到叶）→ 直接 pPr。
表格样式（table style）不参与链（v1 边界）。

- `Chain` 返回**叶先序**表（[0]=自身，末位=链根）；环与悬空 basedOn 就地截断（深度帽 64）。
- 合并原语：`DocRunFormat/DocParaFormat.ApplyOver(over)`（over 已设字段覆盖）与
  `Merged(baseFmt, over)`（生成新对象，不改入参）。

## 关键签名

```
// DocDocument
DocDocument()                        // styles/page 已就绪；page 默认 A4
List<DocBlock> blocks                // 有序块级序列（公开字段，波次 3 结构位移前直接遍历）
DocStyleTable styles;  DocPageSetup page
int    BlockCount()
DocBlock    BlockAt(int index)       // 越界 null
DocParagraph AddParagraph(DocParagraph p) / AddText(string text)   // 返回段落
DocTable    AddTable(params int[] gridTw)                          // grid 为各列宽 twip

// DocParagraph
List<DocRun> runs;  DocParaFormat paraFormat
DocRun AddRun(string text)                          // 返回 run 供继续设格式
DocRun AddRunWith(string text, DocRunFormat fmt)    // fmt 引用直接挂入

// DocRun
string text            // UTF-8 字节串；'\t' 约定承载 <w:tab/>
DocRunFormat runFormat // 永远非 null
DocBreakKind brType    // None/Line/Page——写侧先出 <w:br/> 再出 <w:t>
string imageRid        // a:blip r:embed 引用（只记不解析；写侧 v1 不输出）
bool   IsEmpty()

// DocTable / DocTableRow / DocTableCell
List<int> grid;  List<DocTableRow> rows;  int RowCount() / ColumnCount()
DocTableRow AddRow()
List<DocTableCell> cells;  DocTableCell AddCell()   // 自带一个空段落（OOXML 要求）
List<DocBlock> blocks;  int span;  DocVMerge vMerge;  int width
DocParagraph AddParagraph(string text) / AddParagraph()

// DocRunFormat（rPr）——全部公开字段
string rStyle;  DocTriState bold/italic/strike
string underline        // val 原文（""未设/"none"显式无/"single"/"double"/"wave"…）
int    szHalf           // 半磅
Argb   color
string fontName         // w:rFonts ascii（读侧缺 ascii 回退 hAnsi）
string eastAsia         // w:rFonts eastAsia（中文语料字体保真）
string highlight        // val 原文（"yellow"…/"none"）
bool   HasAny()
void   ApplyOver(DocRunFormat over)
static DocRunFormat Merged(DocRunFormat baseFmt, DocRunFormat over)
DocRunFormat Clone()
// 便捷连写：SetRStyle/SetBold/SetItalic/SetStrike/SetSizeHalf/SetColor/
//           SetFont/SetEastAsia/SetUnderline/SetHighlight（返回 this）

// DocParaFormat（pPr）——全部公开字段，twip 口径
string styleId;  DocTriState pageBreakBefore
int numId;  int ilvl                 // numPr 引用（numbering.xml 不解析）
string jc                            // val 原文（left/center/right/both/distribute…）
int before;  int after               // 段距（twip）
int line;  string lineRule           // 行距（240 份单位；"auto"/"exact"/"atLeast"）
int indLeft;  int indRight           // 缩进（twip；可为负）
int firstLine;  int hanging          // 互斥；写侧 hanging 优先
bool HasAny();  void ApplyOver(over);  static Merged(base, over);  Clone()

// DocStyleTable
DocRunFormat defaultRun;  DocParaFormat defaultPara    // docDefaults
List<DocStyle> items
bool     Add(DocStyle s)          // styleId 重复/空 → false（先到先得）
DocStyle GetById(string styleId)  // 可空
DocStyle GetByName(string name)   // 可空
int      Count()
List<DocStyle> Chain(string styleId)   // 叶先序；环/悬空截断

// DocStyles（三级合并正式实现）
static DocRunFormat   EffectiveRun(DocStyleTable styles, string paraStyleId, DocRunFormat direct)
static DocParaFormat  EffectivePara(DocStyleTable styles, string paraStyleId, DocParaFormat direct)

// DocText（平文本抽取；T1 验收面）
static string ParaText(DocParagraph p)     // br 处补 '\n'
static string PlainText(DocDocument doc)   // 块间 '\n'；表格 TableText
static string TableText(DocTable t)        // 格间 '\t'、行间 '\n'
static string CellText(DocTableCell cell)  // 块间 '\n'

// DocxReader（实例级；error/warnings 每次 Load 重置）
DocxReader()
DocDocument Load(byte[] data)      // 失败 null → 读 error；降级项看 warnings
DocDocument LoadFile(string path)  // 文件不存在抛 IO 异常
string error;  List<string> warnings
// 静态小件：JoinPath/DirName/BaseName（包内路径拼接）

// DocxWriter（实例级）
DocxWriter()
byte[] Save(DocDocument doc)       // 失败 null → 读 error
bool   SaveFile(DocDocument doc, string path)
string error;  List<string> warnings
// 部件集：[Content_Types].xml、_rels/.rels、word/document.xml、
//         word/_rels/document.xml.rels、word/styles.xml、
//         [word/numbering.xml（正文/样式引用了 numId≥1 时写骨架定义）]
```

## 设计决策

1. **docx 专属模型不上移 Core**：段落/run/样式链是 Word 的结构（与 Workbook/Sheet
   异构），上移会污染 Core 的冻结面。模型与 Core 的交界面只有 `Argb`（颜色）。
2. **"未设置"哨兵而不是可空字段**：Zan 值类型不可空（`int?` 字段支持度未实证），
   三态枚举 + 哨兵值让合并算法只用 `ApplyOver` 一个原语，读写两侧对称。
3. **样式链根到叶、后位覆盖**：与 Word 的属性继承语义一致（近端覆盖远端）；
   docDefaults 是链根之下的第一层（最弱）。显式 Off 是"已设"——能覆盖样式的 On。
4. **命名空间前缀容错**：读侧一律**裸名查询**（"p"/"r"/"t"/"val"…），靠 Zan.Xml 的
   "无前缀查询回退本地名匹配"命中 `w:`/`wordml:`/任意前缀节点；写侧固定出标准
   `w:` 前缀。探针 D 实证非标准前缀包（wordml: + mc:Ignorable）全量解析成功。
5. **表格模型只记事实**：grid + rows + cells（span/vMerge/width 记原始值）；
   合并推导、行高、表格级边框/底纹都留给波次 3/UI 层——格式层不做布局推断。
6. **写侧确定性**：同一模型两次 Save 字节一致（探针 C 断言）；元素顺序按 OOXML
   schema（pPr/rPr 子元素各就各位），"未设置"不输出——读→写→读稳定收敛。
7. **转义复用 Zan.Xml**：`XmlDocument.EscapeText/EscapeAttr`（& < > 与属性引号、
   CR/LF/TAB 全转义）；'\t' 不进 `<w:t>`，拆成 `<w:tab/>` 元素。

## 边界（v1 明确不做，波次 3 按需排）

- **numbering.xml 不解析**：numPr 只记 numId/ilvl 引用；纯模型重建路径下写侧为被引用的
  numId 生成骨架定义（单层 decimal）。**透传路径**下原 numbering.xml 整份保留
  （真实多级/项目符号定义不丢），但样式编辑能力落地前改不动它。
- **图片只记引用**（imageRid）：不解析媒体部件；纯模型重建路径不输出 drawing。
  **透传路径**下 drawing 原文内嵌（图片在 Word 里照常显示），媒体部件字节原样写回。
- **hyperlink 展平**为普通 run（链接目标不保留；关系条目随 rels 留存）；域代码
  （fldChar/instrText）与 sym 在**透传路径**下原文内嵌（纯模型重建路径丢弃 + warning）；
  `w:noBreakHyphen` → U+2011 文本。
- **表格级格式**（tblPr：边框/底纹/对齐/宽）与行属性（trPr）不建模；嵌套表格
  递归解析（深度帽 8）但样式不参与表格样式链。
- **显式 0 与未设置不分**（before/after/ind）：样式里 `<w:spacing w:before="0"/>`
  这类"抵消 docDefaults"的写法合并时会被基底覆盖——需要时加显式集合标志位
  （字段尾部追加，不破坏现有消费方）。
- **szCs/bCs/iCs**（复杂脚本变体）忽略；`color val="auto"` 按未设置处理。
- **段落内 sectPr**（分节符）只读 body 级一处；多节文档的节属性 v1 丢弃。
- 段落标记的 rPr（¶ 格式）忽略。
- 读侧 `LoadFile` 文件不存在抛 IO 异常（字节入口 `Load` 不抛）。

## 给波次 3（排版接入）的对接提示

1. **单位换算**：`indLeft/indRight/before/after/页边距` 用 `Office.Units.PointsFromTwips`
   转 pt；字号 `szHalf * 0.5`（pt）。页面盒宽 = `page.ContentWidth()`（twip）→ pt。
2. **jc 映射**（对齐 Zan.TextLayout ParagraphStyle.align，Office.HAlign 同形）：
   `left/start`→Left、`center`→Center、`right/end`→Right、`both`→Justify、
   `distribute`→按 Left 近似（TextLayout v1 边界）；""/未设→Left。
3. **行距映射**：`lineRule=="auto"` 时 `lineSpacing = line / 240`；
   `exact`/`atLeast` 需要固定行高模式（TextLayout v1 未做）——先按 auto 近似并记 warning。
4. **缩进映射**：`indLeft/indRight` 直送 ParagraphStyle（twip→pt）；**hanging 优先于
   firstLine**（都设了取 hanging，ParagraphStyle.firstLineIndent = −hanging）。
5. **分页**：`DocBreakKind.Page` run → 在该 run 处拆段标 `pageBreakBefore`；
   `paraFormat.pageBreakBefore == On` 直接映射（TextLayout 对接提示同款）。
6. **有效格式是唯一入口**：排版引擎不要自算合并，调 `DocStyles.EffectiveRun/EffectivePara`
   （含字符样式链）。run 文本是 UTF-8 字节串，`string.Length` 是字节数——
   按码点遍历用 `Encoding.DecodeCodePoint`（TextLayout 断行口径一致）。
7. **空段落**（runs 空仍占一行）与表格格内段落（`cell.blocks`）都要排版；
   vMerge Continue 格按"被并格"跳过绘制。
8. TextLayout 的"两端对齐按空格近似"边界对 CJK 段落不齐——属上游已知边界，
   不在 docx 层修（TextLayout API.md 边界节）。

## 验证记录（W2c 交付时点）

- round-trip conformance（探针 C）：6 份语料（4 好 2 坏）73 断言全 PASS——
  中英文文本、转义敏感字符（& < > 引号）、样式三级合并、表格 span/vMerge、
  多 run 混排（三态/下划线/字号/颜色/字体/高亮/tab/换行/分页）、
  二次写出字节一致；坏包（非 zip / 缺部件）显式报错不崩。
- 前缀容错（探针 D）：非标准前缀 + 多余 xmlns 11 断言全 PASS。
- 边缘（探针 E）：空文档/纯 tab run/零网格表格/缺 styles+rels 降级 14 断言全 PASS。
- `--check-leaks` 零报告；源文件 23 个，最大 476 行（≤1200 纪律）。
