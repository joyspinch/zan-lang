# Zan.Docx

docx（OOXML WordprocessingML + OPC）读写 —— 纯 headless 格式层。

- **现状（W2c）**：格式解析/写回已交付——包内文档模型（段落/run/表格/样式链）、
  三级合并（docDefaults → 样式链 → 直接格式）、关系解析、页面设置、round-trip
  conformance。公开 API 见 [docs/API.md](docs/API.md)。
- **波次 3**：接入 Zan.TextLayout 做排版（jc/twip/行距映射已按其 API.md 对接提示
  预留兼容，见 docs/API.md 对接节）；真实编号定义、图片解析等边界届时排期。
- 依赖：Zan.IO（Zip）、Zan.Xml（XML DOM）、Zan.Office.Core（仅 Argb）。
  不依赖 Zan.Gui；不私拉 Zan.Xlsx / Zan.TextLayout（跨包需求走 Core，项目纪律）。
