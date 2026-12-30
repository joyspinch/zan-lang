# Zan.Gui.Charts v2 全族图表演示 (`gui_charts`)

基于 `Zan.Gui` v2 + `Zan.Gui.Charts` v2 的全族 **38 种图表**交互演示台：

- **38 种图表类型**一键切换：折线、平滑曲线、面积、柱状、堆叠柱、分组柱、水平条形、散点、气泡、K 线+成交量副图、箱线图、误差棒、象形柱、饼图、环形、玫瑰图、雷达、极坐标柱、仪表盘、漏斗、和弦、矩形树图、旭日、树图、桑基、韦恩、词云、热力图、矩阵、平行坐标、力导向、主题河流、事件河流、地理地图、日历热力图、以及金融专业扩展（**瀑布图 Waterfall / 区间带 RangeArea / 美国线 OhlcBar / 盘口深度 Depth**）。
- **14 套内置配色主题**：`default` / `dark` / `macarons` / `shine` / `infographic` / `roma` / `vintage` / `westeros` / `wonderland` / `walden` / `chalk` / `purple-passion` / `sakura` / `echarts6`。
- **企业与金融交互**：静态底层 `DrawCmd` 缓存（O(1) 悬停）、双 Y 轴、MarkArea / MarkLine / MarkPoint 标注、底部 DataZoom 滑块、Shift+拖拽框选缩放、右上角 Toolbox、多图联动 (`ChartLinkGroup`)、SVG / CSV 导出。

> 另见独立实时动态股票交易看板示例：`examples/stock_board`。

## 运行与自测

```bash
zanc examples/gui_charts/Charts.zan --auto-stdlib --stdlib-path stdlib --pkg-dir ../zan-packages-split --strict-null --arc-guard --check-leaks -o build/gui_charts
build/gui_charts --self-test
build/gui_charts
```
