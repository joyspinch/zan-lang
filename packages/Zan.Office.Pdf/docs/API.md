# Zan.Office.Pdf — 公开 API

- 命名空间：`Office.Pdf`
- 硬约束：纯 headless，不依赖 `Zan.Gui`；复用 `Document.Pdf`（`PdfBuffer` / `PdfColor` / `PdfPageSize`）、`Office`（`Units` / `Workbook` / `Sheet` / `CellStyle`）、`Office.Format`（`FormatCode`）、`Office.TextLayout`、`Office.Docx`、`Office.Pptx`、`Office.Xlsx`（`NumText`）。
- 坐标口径：左上角原点，单位为 PDF 磅（`pt = 1/72 in`），`y` 向下；写 PDF 流时统一做 `pageHeight - y` 翻转。

## 类型与入口

| 类型 | 职责 |
|---|---|
| `PdfExportResult` | 导出结果：`ok`、`error`、`pageCount`、`warnings` |
| `PdfFontMetrics` | 实现 `IFontMetrics`：Helvetica ASCII 精确宽度表 + CJK `1.0em`（对应 `/STSong-Light /DW 1000`） |
| `PdfCanvas` | 无头 PDF 1.4 画布：页面管理、裁剪、矩形/圆角矩形/椭圆/直线、混排文本渲染、字节与文件输出 |
| `XlsxPdfExporter` | `Export(Workbook wb, string outPath)` / `ExportToBytes(Workbook wb, out PdfExportResult res)` |
| `DocxPdfExporter` | `Export(DocDocument doc, string outPath)` / `ExportToBytes(DocDocument doc, out PdfExportResult res)` |
| `PptxPdfExporter` | `Export(Presentation pres, string outPath)` / `ExportToBytes(Presentation pres, out PdfExportResult res)` |
