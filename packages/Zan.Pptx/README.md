# Zan.Pptx

pptx（OOXML PresentationML）格式层：读 ↔ 包内文档模型（演示文稿/幻灯片/形状树、
占位符 slide→layout→master 文本与 xfrm 两级回退、OPC 关系链、媒体部件）。纯 headless，
零 GUI 依赖，依赖 Zan.Office.Core（仅 Argb）；排版接入在波次 3（Zan.TextLayout 之上）。

公开 API 见 [docs/API.md](docs/API.md)。
