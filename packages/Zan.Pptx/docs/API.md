# Zan.Pptx — 公开 API 冻结草案（W2d）

- 版本：W2d 草案（2026-11-14，随波次 2d 交付）；W10b 增补保真透传（2026-11-19）
- 状态：**草案**——波次 3（排版接入 + Designer/UI）对接时可按反馈微调；接入后升级冻结。
- 命名空间：`Zan.Pptx`（源码在 `src/Office/Pptx/`，一文件一类型）。
- 依赖：Zan 标准库 + `.zan-packages/` 的 Zan.IO（Zip）与 Zan.Xml（XML DOM）+
  `Zan.Office.Core`（仅 `Office.Argb` 颜色）。**不依赖 Zan.Gui**（headless 硬约束），
  **不依赖 Zan.TextLayout**（本波次不做排版接入；也不私拉 Zan.Docx/Xlsx）。
- 定位：pptx **格式层**——OOXML（PresentationML + DrawingML + OPC）读 ↔ 包内文档模型。
  放映/渲染/画布由波次 3 在此之上产出；本包只管"文档事实"。
- 单位口径：模型字段一律 **EMU**（位置/尺寸/页宽高、marL/indent），**百分之一磅**
  （sz 字号、spcBef/spcAft/lnSpcPts），**千分之一百分点**（lnSpcPct），与 OOXML
  原文一一对应，不做隐式换算；转磅用 Core `Units.PointsFromEmu`（见对接提示）。
- 失败口径：对齐 Core"失败不抛异常"——数据导致的失败（坏 zip/缺主部件/坏 XML）
  返回 null/false + `error`（"阶段: 细节"）；非致命问题进 `warnings`（同名去重）继续。
- id 口径：`sldId`（256..2147483647）用 **int**；`sldMasterId`/`sldLayoutId`
  （2147483648..4294967295，**超 int32**）用 **long**。

## 类型总览

| 类型 | 形态 | 职责 |
|---|---|---|
| `Presentation` | class | 包内演示文稿：页面尺寸（EMU）+ slides/masters/layouts 三张顶层表 + 包级媒体表 |
| `Slide` | class | 幻灯片：形状树 + 布局关联（layoutId）+ sldId |
| `PptShape` | class | 形状（p:sp）：cNvPr 名/id、txBox 标记、占位符引用、xfrm、prstGeom、txBody |
| `PptPicture` | class : PptShape | 图片（p:pic）：媒体部件路径引用（imagePath） |
| `PptXfrm` | class | 位置尺寸（a:off/a:ext，EMU；null = 未设、占位符继承） |
| `PptPhRef` | class | 占位符引用（p:ph type/idx 原文） |
| `PptTextBody` | class | 文本体（p:txBody）：bodyPr anchor 摘要 + 有序段落 |
| `PptParagraph` | class | 段落（a:p）：有序 run + 直接段落格式 |
| `PptRun` | class | run（a:r）：文本 + 直接 run 格式；也承载段内换行（a:br，isBr） |
| `PptRunFormat` | class | rPr（只存已设字段；哨兵口径） |
| `PptParaFormat` | class | pPr（只存已设字段；同上） |
| `PptSlideMaster` | class | 母版（p:sldMaster）：形状树 + 布局 id 表 |
| `PptSlideLayout` | class | 布局（p:sldLayout）：形状树 + 所属母版 id |
| `PptImage` | class | 媒体部件记录：包内路径 + 内容类型 + 字节（写侧原样落盘） |
| `PptInherit` | static class | **占位符两级回退**的正式实现（EffectiveXfrm/EffectiveTextBody） |
| `PptxReader` | class（实例级） | zip/部件/关系链 → Presentation |
| `PptxWriter` | class（实例级） | Presentation → 合法 pptx 部件集 |
| `PptxPackage` | class : OoxmlPackage | **透传上下文**（W10b）：原包字节 + 部件路径表 + 关系 id 映射 + 根属性 |
| `PptRawShape` | class : PptShape | 不透明形状（grpSp/graphicFrame/cxnSp/contentPart）原文 |
| `PptRawBuckets` | class | 根级未建模子元素**按 schema 位分段**留存（parts[i] = 第 i 个建模元素之前） |
| `PptRelNeed` | class | 写侧"必须存在"的关系（类型/目标/原 id/最终 id/唯一型标记） |
| `PptRel` | class | 关系记录（rels 解析的产物：type 末段 + target） |
| `PptxXml` | static class | 严格整数解析/文本净化/三态解析/媒体扩展名映射（读侧小件） |

枚举（top-level，一文件一枚举）：`PptTriState`（Inherit=0/On/Off）。

## 保真透传（W10b）：打开原档再保存不丢未建模内容

**问题**：本包只建模页面/母版/布局/形状/文本；真实 pptx 里的主题、备注页、
备注母版、媒体、表格框、背景、转场、母版样式等若不处理，打开再保存即整包重建
→ 内容丢失（PowerPoint 打开还会提示"需要修复"）。

**解法**：读侧产出**透传上下文**，写侧按"透传 + 剪贴"装配：

```zan
PptxReader reader = new PptxReader();
Presentation pres = reader.Load(bytes);   // 失败返回 null（读 error）
PptxPackage pkg = reader.package;         // 成功时非 null

PptxWriter w = new PptxWriter();
w.package = pkg;                          // 不置 = 纯模型重建（既有行为）
byte[] out = w.Save(pres);
```

装配口径（pptx 是多部件图：presentation → slides → layouts → masters）：

| 部件 | 透传路径下的处理 |
|---|---|
| `ppt/presentation.xml` | **模型重生成**（sldMasterIdLst/sldIdLst/sldSz/notesSz 按模型）+ 未建模根级子元素原文内嵌（notesMasterIdLst/handoutMasterIdLst/defaultTextStyle…）+ 根命名空间声明沿用原文 |
| `ppt/slides/slideN.xml` | **模型重生成**（形状树）+ 未建模内容原文内嵌（p:bg/p:transition/p:timing/p:style/项目符号/autofit/几何调整/域/段落尾格式…） |
| `ppt/slideLayouts/*`、`ppt/slideMasters/*` | 同上（形状树 + clrMap/clrMapOvr + txStyles 等未建模根级子元素） |
| 各部件的 `_rels/*.rels` | **原关系尽量保留原 id**（slide 里的 r:embed、presentation 里的 r:id 依赖编号不变）；指向缺失部件的关系丢弃并记 warning；模型已删除的页/布局/母版，其关系与部件一并丢弃 |
| `[Content_Types].xml` | 重生成 + 合入原文件里透传部件的条目（去重） |
| `_rels/.rels` | 主部件关系 + 原根关系（docProps/thumbnail）合并 |
| 其余部件（theme/notesSlides/notesMasters/media/presProps/viewProps/tableStyles/docProps/…） | **字节原样写回** |

未建模内容的原文留存通道（模型侧）：

| 位置 | 字段 | 承载 |
|---|---|---|
| 形状 | `PptShape.styleXml` / `rawXml` / `spPrExtra` | p:style、p:extLst、spPr 里的填充/线条/效果/3D |
| 形状 | `cNvPrAttrs` / `cNvSpPrAttrs` / `cNvSpPrXml` | cNvPr 的 descr/title/hidden、cNvSpPr 的 a:spLocks |
| 形状 | `nvPrRaw` / `phAttrs` / `geomXml` | nvPr 的 a:extLst、p:ph 的 orient/sz、a:avLst 几何调整 |
| 变换 | `PptXfrm.attrs` / `extraXml` | xfrm 的 rot/flipH/flipV、a:chOff/a:chExt |
| 图片 | `PptPicture.cNvPicPrAttrs/cNvPicPrXml`、`blipAttrs`、`blipInnerXml`、`blipFillRestXml` | picLocks、blip 的 cstate/r:link、blip 子元素、srcRect/stretch/tile |
| 文本体 | `PptTextBody.bodyPrAttrs` / `bodyPrXml` / `lstStyleXml` | bodyPr 属性、autofit/prstTxWarp/scene3d、lstStyle |
| 段落 | `PptParagraph.pPrAttrs` / `rawXml` / `endParaRPrXml` | pPr 属性、项目符号/tabLst/defRPr、段落尾格式 |
| run | `PptRun.rPrAttrs/rPrLnXml/rPrMidXml/rPrAfterXml`、`isFld`/`fldXml` | rPr 未建模属性/轮廓/效果/超链接、a:fld 域原文 |
| 根级 | `PptRawBuckets`（`Slide.sldRaw/cSldRaw`、`PptSlideMaster.raw/cSldRaw`、`PptSlideLayout.raw/cSldRaw`、`PptxPackage.presRaw`） | 未建模根级子元素**按 schema 位分段**（parts[i] = 第 i 个建模元素之前的原文） |

**边界**（当前版本）：

- 透传路径**只保真、不编辑**：原文留存通道不可就地编辑（可见、存得回）。
- 纯模型重建路径（`w.package == null`）不输出任何原文留存内容——原文片段里的
  关系引用会悬空，故只在透传路径回写。
- 空 `<p:cNvSpPr/>`（无属性无子元素）写侧省略——它不承载信息。
- 母版/布局里的图片形状仍不支持写出（图片关系只挂 slide rels；警告丢弃）。
- 透传路径不修复原文件自身的问题（原文档就缺部件/关系悬空，只丢悬空关系并记 warning）。

## "未设置"哨兵口径（占位符继承的地基）

| 字段类 | 未设置 | 已设 |
|---|---|---|
| 开关（bold/italic） | `PptTriState.Inherit` | `On` / `Off`（DrawingML b="1"/"0"） |
| 字符串（algn/lang/underline/anchor/字体/prstGeom/typeface） | `""` | 原文（u="none" 是显式无下划线，原样保留） |
| 数值（sz/spcBefPts/spcAftPts/lvl） | `0` | 原值 |
| 数值（marL/indent/lnSpcPct/lnSpcPts） | `0` | 原值（indent 负值 = 悬挂缩进） |
| 占位符 idx | `-1` | ≥0 |
| 位置尺寸 | `PptShape.xfrm == null` | `PptXfrm` 对象（存在即已设） |
| 占位符引用 | `PptShape.ph == null` | `PptPhRef` 对象 |
| 文本体 | `PptShape.txBody == null` | `PptTextBody` 对象 |
| 颜色（color） | `Argb.None()` | `Argb`（a:srgbClr val；**大写 RRGGBB**） |

## 占位符继承链（PptInherit 是唯一实现）

**回退范围（本版）**：只做 **文本**（txBody）与 **位置尺寸**（xfrm）两级回退
（layout → master）。rPr 样式链合并、占位符属性继承（字号/颜色从母版占位符下传）
本版不做——字段口径已备好，波次 3 接排版时按需扩展。

**配对规则**（`FindPh(shapes, type, idx)`）：slide 占位符按 (type, idx) 在布局/母版
形状树里找同键占位符，维度规则：

- type：双方都已设（非 ""）则必须相等；一方未设则该维度放行；
- idx：双方都已设（≥0）则必须相等；一方未设（-1）则该维度放行；
- 两个维度都通过即命中，按**文档顺序**取第一个。

**文本回退语义**：slide 形状 txBody 缺失**或没有任何段落**都算"无文本"——与
PowerPoint 的占位符提示文本行为一致（空占位符显示 layout/master 的提示文字）。
`EffectiveTextBody` 返回的对象可能是形状自己的（调用方不得就地改段落序列）。

**xfrm 回退语义**：只认"对象存在"（`xfrm != null` 即已设）。slide 无布局关联时
（layoutId < 0）直接回退第一个母版（真实包 slide 恒有布局关系，这条只服务手工模型）。

**归属链**：slide.layoutId → `Presentation.FindLayout` → layout.masterId →
`FindMaster`；布局 masterId 悬空时按母版 layoutIds 表反查。全部以 long id 互指，
**不放对象引用**（ARC 不收集环）。

## 关键签名

```
// Presentation
Presentation()               // slide 12192000x6858000（16:9）、notes 6858000x9144000（EMU）
int slideW / slideH / notesW / notesH          // EMU
List<Slide> slides;  List<PptSlideMaster> masters;  List<PptSlideLayout> layouts
List<PptImage> images                          // 包级媒体表（ppt/media/*）
Slide AddSlide()                               // 空页（layoutId=-1）
PptImage AddImage(string path, string contentType, byte[] data)   // 同路径去重
PptImage FindImage(string path)                // 可空
PptSlideLayout FindLayout(long id)             // 可空
PptSlideMaster FindMaster(long id)             // 可空
int SlideCount()

// Slide
int id                                        // sldId（0=写侧按 256+序号分配）
long layoutId                                 // -1=未关联；写侧兜底绑第一个布局
string name                                   // cSld name（""=默认）
List<PptShape> shapes                         // 文档顺序（PptPicture 是 p:pic）
PptShape    AddTextBox(int x, int y, int cx, int cy, string text)   // txBox+rect+单段落
PptShape    AddShape(string prst, int x, int y, int cx, int cy)     // rect/ellipse/line/…
PptPicture  AddPicture(int x, int y, int cx, int cy, string imagePath)
PptShape    AddPlaceholder(string phType, int phIdx)                 // 无 xfrm → 两级回退
int ShapeCount()

// PptShape（p:sp）/ PptPicture（p:pic）
int id;  string name                          // cNvPr（写侧 0=id 自动分配、""=名自动命名）
bool isTextBox                                // p:cNvSpPr txBox="1"
PptPhRef ph;                                  // null=非占位符
PptXfrm xfrm;                                 // null=未设（继承）
string prstGeom                               // ""=未设；"rect"/"ellipse"/"line"/…
PptTextBody txBody;                           // null=无文本体
bool IsPlaceholder();  bool HasText()
// PptPicture 增量：string imagePath            // presentation.images[].path 的键；""=无

// PptXfrm
PptXfrm(int x, int y, int cx, int cy)
PptXfrm Clone();  bool SameAs(PptXfrm other)  // int x/y/cx/cy 公开字段（EMU）

// PptPhRef：string type（""=未指定）；int idx（-1=未设）；HasKey()；Clone()

// PptTextBody
string anchor                                 // a:bodyPr anchor 原文（"t"/"ctr"/"b"…；""=未设）
List<PptParagraph> paras
PptParagraph AddParagraph() / AddParagraphWith(string text)
bool IsEmpty()                                // 0 段落；写侧补一个空 <a:p/>

// PptParagraph
List<PptRun> runs;  PptParaFormat paraFormat
PptRun AddRun(string text) / AddRunWith(string text, PptRunFormat fmt)
PptRun AddBreak()                             // a:br 段内换行
string PlainText()                            // run 文本拼接；br 记 '\n'

// PptRun：string text；PptRunFormat runFormat；bool isBr；IsEmpty()

// PptRunFormat（a:rPr）——全部公开字段
string lang                                   // "en-US"/"zh-CN"…（""=未设）
PptTriState bold / italic
int sz                                        // 百分之一磅（2400 = 24pt；0=未设）
Argb color                                    // a:srgbClr；schemeClr 本版不解析（警告丢弃）
string fontName / eastAsia                    // a:latin / a:ea typeface（""=未设）
string underline                              // u 属性原文（"none"/"sng"/"dbl"…；""=未设）
bool HasAny();  PptRunFormat Clone()
// 便捷连写：SetLang/SetBold/SetItalic/SetSz/SetColor/SetFont/SetEastAsia/SetUnderline

// PptParaFormat（a:pPr）——全部公开字段
string algn                                   // "l"/"ctr"/"r"/"just"/…（""=未设——按 l）
int marL;  int indent                         // EMU（indent 负值=悬挂缩进）
int lvl                                       // 0..8（0=未设）
int lnSpcPct                                  // 千分之一百分点（100000=单倍；0=未设；写侧优先于 pts）
int lnSpcPts                                  // 百分之一磅（0=未设）
int spcBefPts;  int spcAftPts                 // 百分之一磅（0=未设）
bool HasAny();  PptParaFormat Clone()
// 便捷连写：SetAlgn/SetMarL/SetIndent/SetLvl/SetLnSpcPct/SetLnSpcPts/SetSpcBefPts/SetSpcAftPts

// PptSlideMaster：long id（0=写侧补发）；string name；List<PptShape> shapes；List<long> layoutIds
// PptSlideLayout：long id（0=写侧补发）；long masterId（-1=未关联）；string name；List<PptShape> shapes

// PptImage：PptImage(string path, string contentType, byte[] data)；string BaseName()

// PptInherit（占位符继承唯一入口）
static PptShape        FindPh(List<PptShape> shapes, string type, int idx)          // 可空
static PptSlideLayout  FindLayoutOfSlide(Presentation pres, Slide slide)            // 可空
static PptSlideMaster  FindMasterOfLayout(Presentation pres, PptSlideLayout layout) // 可空
static PptXfrm         EffectiveXfrm(Presentation pres, Slide slide, PptShape sp)   // 可空
static PptTextBody     EffectiveTextBody(Presentation pres, Slide slide, PptShape sp) // 可空

// PptxReader（实例级；error/warnings 每次 Load 重置）
PptxReader()
Presentation Load(byte[] data)      // 失败 null → 读 error；降级项看 warnings
Presentation LoadFile(string path)  // 文件不存在抛 IO 异常
string error;  List<string> warnings
PptxPackage package;                // 透传上下文（成功时非 null；W10b）
// 静态小件：ResolvePath/DirName/BaseName（含 "../" 上跳的包内路径归一）

// PptxWriter（实例级）
PptxWriter()
byte[] Save(Presentation pres)      // 失败 null → 读 error
bool   SaveFile(Presentation pres, string path)
string error;  List<string> warnings
PptxPackage package;                // 置 = 透传路径（保真）；不置 = 纯模型重建（W10b）
// 部件集：[Content_Types].xml、_rels/.rels、ppt/presentation.xml(+rels)、
//         ppt/slideMasters/slideMaster1.xml(+rels)、ppt/slideLayouts/slideLayoutN.xml(+rels)、
//         ppt/slides/slideN.xml(+rels 恒写——rId1 恒布局)、ppt/theme/theme1.xml、ppt/media/*
// 公开序列化件（供 UI 层局部复用）：ParaXml/ParaFormatXml/RunFormatXml/ShapeXml

// PptxPackage（透传上下文；: Office.OoxmlPackage）
string presentationPath / presentationRelsPath
List<string> slidePaths / layoutPaths / masterPaths   // 原包部件路径表（逐项与模型对齐）
Dictionary<string,string> relIds        // "拥有者部件|目标部件" → rId
Dictionary<string,string> rootAttrExtras // 部件路径 → 根元素附加命名空间属性串
PptRawBuckets presRaw                   // presentation 根级未建模子元素分段
void SetRelId(owner, target, rid);  string RelId(owner, target);  string RootAttrExtras(path)

// PptRawBuckets：List<string> parts；string At(int i)；int Count()
// PptRawShape：string xml（不透明形状原文）
// PptRelNeed：type/target/id/assigned/external/singleton（写侧内部件）
```

## 设计决策

1. **pptx 专属模型不上移 Core**：形状树/占位符链是 PresentationML 的结构（与
   Workbook/Sheet、docx 块级序列异构）。模型与 Core 的交界面只有 `Argb`（颜色）。
2. **"未设置"哨兵而不是可空字段**（数值/字符串/三态）：与 Docx 同地基；例外是
   xfrm/ph/txBody 用**对象引用判空**表达"元素不存在"——这三个天然是结构体级事实，
   对象判空最贴 OOXML 原文（元素缺席），也给占位符回退一个明确的判据。
3. **占位符链只以 id 互指**：masters/layouts/slides 之间不放对象引用（ARC 不收集
   环），归属用 long id + Presentation 级查找表。查表 O(n) 在文档规模（个位数母版/
   十位数布局）下无感。
4. **图片引用记解析后的媒体路径**（imagePath），不记 slide 级 rId——关系 id 是
   slide 级作用域，跨页同名 rId 会撞；模型存"指向哪个部件"这一事实，写侧按
   path 重建每张 slide 自己的 rels（同一图片多页引用只落一份字节）。
5. **写侧归一口径**（有意非双射，读→写→读对"手工构造的欠账模型"收敛）：
   slide.layoutId 悬空 → 兜底绑第一个布局；模型无布局 → 补一个空布局部件（警告）；
   多母版 → 折叠为第一个（警告）；母版/布局里的图片形状 → 丢弃（警告）。
   固定 id（sldMasterId=2147483648、sldLayoutId=2147483649+i、sldId=256+i）在
   模型 id 为 0 时补发。
6. **命名空间前缀容错**：读侧一律**裸名查询**（"sp"/"xfrm"/"embed"…），靠 Zan.Xml
   的"无前缀查询回退本地名匹配"命中 p:/a:/r:/px:/dx: 等任意前缀；关系引用属性
   （r:id）按"带前缀的 *:id"扫描 + 无前缀 id 值恰为关系键兜底（探针 E 实证
   px:/dx:/rr: 非标准前缀全量解析）；写侧固定标准前缀。
7. **写侧确定性**：同一模型两次 Save 字节一致（探针 C 断言）；部件顺序固定、
   形状 id/name 自动分配确定（TextBox/Picture/Shape + 序号）、无字典序依赖。
8. **主题恒输出**：读侧不解析 theme（警告），写侧恒输出最小 theme1.xml
   （clrScheme/fontScheme/fmtScheme 各三档）保证包合法；主题保真波次 3 接入。

## 边界（v1 明确不做，波次 3 按需排）

> 下列"不建模"项在 **纯模型重建路径**成立；**透传路径**（`w.package` 已置）下它们
> 以原文留存通道保留（见上文 W10b 一节），可存回但不可就地编辑。

- **theme 不解析**（读侧警告；写侧纯模型路径固定最小主题，透传路径原字节保留）。
- **组合形状（p:grpSp）、表格/图表框（p:graphicFrame）、连接线（p:cxnSp）、
  contentPart 不建模**：纯模型路径读取警告跳过；透传路径按 `PptRawShape` 原文保留。
- **rPr 样式链合并不做**（占位符字号/颜色继承）：PptRunFormat 字段口径已备好。
- **schemeClr 主题色、bullets（buNone/buChar/buAutoNum）、defRPr（a:pPr 默认 run
  格式）、tabLst、lstStyle 不建模**：纯模型路径丢弃；透传路径原文留存。
- **xfrm 的 flipH/flipV/rot/chOff/chExt 不建模**；形状填充/线条/效果
  （solidFill/ln/effectLst）不建模——透传路径原文留存。
- **a:fld 域文本**：纯模型路径丢弃（警告）；透传路径保留原文并把可见文本入模
  （`PptRun.isFld`）。endParaRPr（段落标记格式）纯模型路径忽略、透传路径留存。
- **显式 0 与未设置不分**（sz/spcBef/marL 等 0 哨兵字段）：样式里"显式 0 抵消上级"
  的写法回退时会被基底覆盖——需要时加显式集合标志位（字段尾部追加，不破坏消费方）。
- **母版/布局里的图片形状不支持写出**（图片关系只挂 slide rels；警告丢弃）。
- **无 data 的媒体条目跳过部件**（警告）；imagePath 未登记的图片形状丢弃（警告）。
- 读侧 `LoadFile` 文件不存在抛 IO 异常（字节入口 `Load` 不抛）。

## 给波次 3（排版/Designer 接入）的对接提示

1. **单位换算**：xfrm 用 `Office.Units.PointsFromEmu`（1pt = 12700 EMU）；
   `sz * 0.01`（pt）；`spcBefPts * 0.01`；`lnSpcPct / 100000.0`（倍率）；
   `lnSpcPts * 0.01`（固定行距——TextLayout v1 无固定行高模式，先按 auto 近似并记警告）。
2. **algn 映射**（对齐 Zan.TextLayout ParagraphStyle.align）：`l`→Left、`ctr`→Center、
   `r`→Right、`just`→Justify、`justLow`/`dist`/`thruDist`→按 Left 近似（TextLayout v1
   边界同 docx）；""/未设→Left。
3. **缩进映射**：`marL`（EMU→pt）直送 ParagraphStyle.leftIndent；`indent` ≥0 →
   firstLineIndent；`indent` <0 → 悬挂（firstLineIndent = indent，负值语义与
   ParagraphStyle 一致）。`lvl` 只提示层级（视觉缩进需 Designer 决策）。
4. **有效 xfrm 是唯一入口**：排版/画布不要自算占位符回退，调
   `PptInherit.EffectiveXfrm/EffectiveTextBody`；返回对象可能是形状自己的，
   要改先 Clone。占位符无 xfrm 且链上也无 → 形状不可定位（Designer 场景按画布外处理）。
5. **文本框映射**：txBody.paras → TextParagraph 序列；段落 PlainText() 已把 a:br
   落成 '\n'（TextLayout 硬断口径一致）；空段落（runs 空）仍占一行。anchor 映射
   VAlign：`t`→Top、`ctr`→Center、`b`→Bottom、其余按 Top。
6. **画布几何**：slide 尺寸 slideW×slideH（EMU）即画布逻辑尺寸；形状盒 =
   EffectiveXfrm；图片按 imagePath 查 `presentation.images`（含原始字节，
   Designer 自行解码）；坐标原点左上、y 向下，与 Gui 一致。
7. **Edit 路线**：本包模型是纯数据对象（公开字段），波次 3 的命令层包装在
   Zan.Office.Core.Commands 语义上另做（参照 Xlsx 的命令范式），不在本包内。
8. 已知上游边界：TextLayout"两端对齐按空格近似"对 CJK 段落不齐——pptx 文本框
   大量 CJK，接入时优先评估"字间伸展"是否需要提前进 TextLayout。

## 验证记录（W2d 交付时点）

- round-trip conformance（探针 C）：5 份语料（t1 纯文本 / t2 占位符 / t3 多形状 /
  t4 图片 / t5 综合）**97 断言全 PASS**——读→写→再读模型逐字段一致（文本/转义
  字符/段落与 run 格式/几何/占位符/图片路径与字节/母版布局链）、写侧字节确定
  （两次 Save 一致）。
- 占位符两级回退（探针 C SpotT2 + 探针 A）：slide 无 xfrm → 布局优先 → 母版兜底；
  无文本 → 母版提示文本；跨非标准前缀包回退成立（探针 E）。
- 边缘与容错（探针 E）：空演示文稿归一、未关联布局兜底、未登记图片丢弃+警告、
  多母版折叠、转义敏感形状名、负坐标、重复媒体去重、非标准前缀（px:/dx:/rr:）+
  graphicFrame 跳过，**34 断言全 PASS**。
- 坏包负例（探针 C）：非 zip / 缺主部件 / 坏 XML 显式报错不崩（error 含阶段词，
  重复读幂等），12 断言 PASS。
- `--check-leaks` 零报告；源文件 19 个，最大 801 行（≤1200 纪律）。
- 语料生成（探针 B/gen）：tests/fixtures/pptx/ 8 份（5 好 + 3 坏）纯 Zan 构造落盘。
- **未验证项**：本包产物未在真实 Office/WPS 打开验证（纪律禁止本机启动 GUI）——
  交保真度基准库工具链（M0-8）用黑盒渲染 diff 收口。

## 验证记录（W10b 增补，2026-11-19）

- **闸门** `tests/gates/pptx_gate.zan`（**不依赖任何外部程序**，无 Office 也可复跑），
  语料 `tests/baseline/pptx/ppt_synth_v1/src.pptx`（`tools/mkcorpus pptx` 合成，21+ 部件）：
  - `passthrough`：未建模部件字节保真（11 个）/ 模型内容不丢（平文本一致）/
    关系闭合（目标存在 + rId 可解析）/ 内容类型覆盖完整 /
    **未建模元素留存（逐局部名计数不减）**——5 条全 PASS；
  - `roundtrip`：纯模型重建与透传两条写路径读→写→读指纹一致——2 条全 PASS；
  - `edit`：打开→删页→加页→保存后页数/新页文本/关系闭合/内容类型/未建模部件留存
    ——5 条全 PASS。
- **负控**：临时关闭 `bodyPrXml` 回写后，闸门如期报 FAIL（`normAutofit` 源 1 → 产 0）——
  判据有牙，非空过。
- 重建部件与原件逐标签 diff：仅项目符号字符实体写法不同（`&#8226;` vs `•`，语义等价）
  与空 `<p:cNvSpPr/>` 被省略（不承载信息）。
