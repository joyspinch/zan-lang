# Zan.Office.Pdf

Zan Office 的纯无头（headless，零 `Zan.Gui` 依赖）PDF 导出引擎，支持将 `Workbook`（表格）、`DocDocument`（文字）、`Presentation`（演示）导出为标准 PDF 1.4 文件。

## 特性

- **双通道字体排版**：ASCII 可打印字符走 PDF Standard 14（`Helvetica` / `Helvetica-Bold` / `Helvetica-Oblique` / `Helvetica-BoldOblique` / `Courier`）；CJK 与全角符号走 Type0 字体（`/BaseFont /STSong-Light /Encoding /UniGB-UCS2-H` + `CIDFontType0` + `FontDescriptor`，UTF-16BE 十六进制输出），兼容 PyMuPDF / PDFium / Chrome / Acrobat 提取与渲染。
- **表格导出（`XlsxPdfExporter`）**：A4 横向自动分页（行×列网格分页）、列宽/行高换算、隐藏行列跳过、合并单元格、填充底色、四边边框线型（细/中/粗/虚线/点线/双线）、数字格式（`FormatCode`）、对齐与自动换行、页脚工作表名与页码。
- **文字导出（`DocxPdfExporter`）**：遵循 `DocPageSetup` 纸张尺寸与边距、样式三级合并（`DocStyles`）、段前/段后距与缩进对齐、混排 run（加粗/斜体/下划线/删除线/字号/颜色/高亮）、`\f` 与 `pageBreakBefore` 分页、`DocTable` 表格（列网格/跨列/纵向合并/自动换行与跨页）。单元格和嵌套表格保留空段及段间距，跨页表头复用原始段落位置。指定东亚字体且含中日韩文字时，自动行距参考实际字形所在字体的 `hhea` 高度及 Word 16 样本估算。固定行距按文档值计算。缺少字体时可能与桌面排版不同。
- **演示导出（`PptxPdfExporter`）**：每张幻灯片一页（EMU→pt 等比）、占位符两级回退（`PptInherit`）、矩形/圆角矩形/椭圆/线条形状、文本框垂直锚点与多 run 格式化排版。
