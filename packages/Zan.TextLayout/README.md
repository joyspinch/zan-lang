# Zan.TextLayout

流式排版引擎（行断/分页/度量）。纯计算，字体度量接口注入，依赖 Zan.Office.Core。
渲染与计算分离：引擎产出布局事实（`LayoutFacts`——行数组：起始 x、基线 y、宽度、
行内文本与字节区间），UI 负责画；实机跑 Gui 度量、无头跑固定表，同一套计算。

公开 API 见 `docs/API.md`（W2b 冻结草案）。golden 探针在 `_scratch/w2-tl/`（不入库）。
