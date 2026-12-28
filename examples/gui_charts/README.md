# Zan.Gui.Charts v2 全族图表演示 (`gui_charts`)

基于 `Zan.Gui` v2 + `Zan.Gui.Charts` v2 的全族 34 种图表交互演示台：

- **34 种图表类型**一键切换：折线、平滑曲线、面积、柱状、水平条形、堆叠柱、饼图、环形、玫瑰图、散点、气泡、雷达、漏斗、仪表盘、K线、箱线图、热力图、桑基、树图、旭日、关系图、瀑布、极坐标柱、平行坐标、主题河流、矩形树图、词云、液位球、子弹图、哑铃图、地图、日历热力图等。
- **14 套内置配色主题**：`default` / `dark` / `macarons` / `shine` / `infographic` / `roma` / `vintage` / `westeros` / `wonderland` / `walden` / `chalk` / `purple-passion` / `sakura` / `echarts6`。
- **企业交互**：双 Y 轴、MarkArea / MarkLine / MarkPoint 标注、底部 DataZoom 滑块、Shift+拖拽框选缩放、右上角 Toolbox、多图联动 (`ChartLinkGroup`)、SVG / CSV 导出。

## 运行与自测

```bash
zanc examples/gui_charts/Charts.zan --auto-stdlib --stdlib-path stdlib --pkg-dir ../zan-packages-split --strict-null --arc-guard --check-leaks -o /tmp/gui_charts
/tmp/gui_charts --self-test
/tmp/gui_charts
```
