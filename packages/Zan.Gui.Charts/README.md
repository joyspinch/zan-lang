# Zan.Gui.Charts

在 Zan.Gui 窗口中用 `ChartHost` 展示图表。可以直接用 `ChartOption` 组装系列，也可以用 `ChartOption.FromJson` 载入支持的 ECharts 配置。示例库见 [gui_charts](../../examples/gui_charts/Charts.zan)。

## 从一张折线图开始

下面的代码可直接编译运行。它在离屏窗口中布置图表并验证首帧。在已有窗口中，把 `chart` 添加到现有布局容器，保留该实例即可。

```zan
using System;
using Zan.Gui;
using Zan.Gui.Charts;

class SalesChart {
    static void Main() {
        ChartOption sales = ChartOption.Line("月度销售额", new List<string>{"一月", "二月", "三月"});
        sales.Add("销售额", new List<int>{120, 200, 150});
        ChartHost chart = new ChartHost(sales);
        chart.StaticFrame = true;

        App app = App.CreateOffscreen("销售", 640, 360);
        chart.UseApp(app);
        app.SetRootControl(chart);
        chart.MeasureTree(app, 640);
        chart.Arrange(0, 0, 640, 360);
        app.BeginOffscreenFrame();
        chart.RenderTree(app);
        app.EndOffscreenFrame();
        Console.WriteLine(chart.View.Status());
        chart.Dispose();
        app.StopLoop();
        app.canvas.Destroy();
    }
}
```

`ChartOption.Bar` 和 `ChartOption.Pie` 采用相同的标题、分类和 `Add` 写法。需要混合图时，用 `sales.Add(ChartSeries.Bar("目标", values))` 追加不同类型的系列。用 `chart.SetOption(next)` 整体换图，`chart.SetTheme("macarons")` 切换主题。交互窗口可省略 `StaticFrame` 以播放入场动画。

## 局部更新密集折线

单条类目折线开启采样且完整可见时，修改已有点之后可以用 `chart.View.RefreshLineValues(first, count, stride)` 声明本次改动。`first` 从 0 开始，`count` 是点数，`stride` 默认为 1。同一帧可以分多次声明，重叠部分以准备绘制时的值为准。

```zan
chart.View.RefreshLineValues(100, 30);    // 更新了下标 100 到 129
chart.View.RefreshLineValues(2, 4, 10);  // 还更新了下标 2、12、22、32
```

必须覆盖上次准备后所有改动的下标，包括共享同一个 `ChartData` 的位置。无法确定范围、增删或重排数据、修改配置时用 `chart.View.Refresh()`。未声明范围的普通刷新仍会重新读取全部可见样本。

## 指标卡和迷你趋势图

`ChartOption.Sparkline(values, color)` 使用随数据变化的数值范围，默认隐藏坐标轴、图例、网格与提示。颜色可省略。把 `ChartView` 放入小容器时，可参考 120 × 56 的尺寸。

```zan
ChartOption trend = ChartOption.Sparkline(new List<int>{ 14, 18, 16, 24, 21, 29 }, 0xff366ad3);
ChartView view = new ChartView(trend);
```

用 `trend.Grid(4, 4, 5, 5)` 设置绘图区的左、右、上、下像素边距。在原数据上修改数值后调用 `view.Refresh()`。[经营看板示例](../../examples/gui_charts/README.md#经营看板) 演示了怎样将 `Statistic`、迷你趋势图、区域地图和明细图组合到同一个窗口。

## 热力图

每次 `Add` 写入一行。用 `AddLabel` 表示小数和缺失值，短行尾部和 `Gap()` 留空，数值 0 正常参与着色。

```zan
ChartOption table = ChartOption.Heatmap("负载", new List<string>{"上午", "下午", "晚间"});
table.Add("节点一", new List<int>{10, 80, 20});
table.AddLabel("节点二", new List<ChartData>{ChartData.Numeric(12.5), ChartData.Gap(), ChartData.Of(0)});
table.VisualRange(0, 100, new List<int>{ChartColor.Rgb(229, 244, 250), ChartColor.Rgb(10, 78, 150)});
chart.SetOption(table);
```

稀疏数据可按格子写入。列、行从 0 开始，原点在左上。重复坐标以最后一个有效格为准。显式轴限定范围，未指定轴时按数据坐标推导。两种形式分别建图。

```zan
ChartOption grid = ChartOption.Heatmap("请求量", new List<string>{"上午", "下午"});
grid.Y(ChartAxis.Category(new List<string>{"上海", "杭州"}));
grid.AddLabel("请求", new List<ChartData>{ChartData.Cell(0, 0, 35.5), ChartData.Cell(1, 1, 98.0)});
chart.SetOption(grid);
```

JSON 支持 `[列, 行, 值]` 和 `{"value":[列, 行, 值], "itemStyle":{"color":"#ee3355"}}`。`null` 和 `"-"` 表示缺格。`VisualRange` 的上下界使用原始数据单位，自动边界可传 `ChartOption.Auto()`。

## 持续更新

用 `ChartView.Bind` 绑定控制器，并将返回的视图挂入控件树。每次收到一批数据后更新控制器并请求重绘。长时间运行时，按业务时间窗口用 `SetData` 替换旧数据，`AppendValues` 会一直追加。

```zan
ChartOption trend = ChartOption.Line("吞吐量", null);
trend.Add("每秒请求", new List<int>{120});
ChartController model = ChartController.Of(trend);
ChartView view = ChartView.Bind(model);
model.AppendValues(0, new List<int>{130, 145});
view.Refresh();
```

- `ClearData(i)` 清空指定系列，`Clear()` 清空所有系列，保留样式和轴配置。`Restore()` 回到创建或最近一次 `SetOption` 的基线。
- 静态预览可用 `ChartView.KeyedStatic(option, key)`。循环中复用视图，销毁时调用 `Dispose()`，外部控制器由持有者释放。
- 手动管理整图快照时，`AllocCacheSlot()` 返回负数表示没有空槽，此时继续使用普通视图。每帧先 `PrepareCached` 再 `RenderCached`，视图接入控件树后才能处理输入。离开页面时调用 `ReleaseCached(app.canvas, slot)`。

## 从 JSON 读取图表

`ChartOption.FromJson(text)` 支持 `dataset.source` 对象行。列名缺省时按首行的键顺序推导，后续各行按键名取值。类目柱图和折线图的内联数组可用 `dimensions` 声明列名，再用 `encode.x` 和 `encode.y` 指定类目和数值列。

对于固定顺序的二维大散点数据，可以让 `data` 直接保存交错的 x、y 数值。需启用 `large`，声明两个维度，省略 `encode`。长度为偶数且全为数字时，每两个数生成一个点。普通数组也可继续写成 `[[1.25,-3.5],[2,0]]`。

```json
{"series":{"type":"scatter","large":true,"dimensions":["x","y"],"data":[1.25,-3.5,2,0]}}
```

### 类目散点和打卡图

数字坐标从 0 开始索引 `xAxis.data` 和 `yAxis.data`。例如下面的周一 09:00 有 4 次提交，周二 10:00 有 9 次。`symbolSizeFn` 取 `zSqrt` 时，半径按第三列的平方根调整，并限制在格子内。零和负值不绘制，也不会触发悬停。

```json
{
  "xAxis": {"type":"category", "data":["09:00", "10:00"]},
  "yAxis": {"type":"category", "data":["周一", "周二"], "inverse":true},
  "series": [{"type":"scatter", "name":"提交次数", "symbolSizeFn":"zSqrt", "data":[[0,0,4], [1,1,9]]}]
}
```

同一类目有很多样本时，在类目轴上设置 `"jitter":40`，让点向两侧最多偏移 40 个逻辑像素。偏移受类目宽度限制，按数据下标固定，重绘时位置稳定。用 `symbolSize` 指定统一直径。抖动只能减少重叠，不能保证所有样本完全分开。

### 多饼图和仪表盘

并排饼图可以给两个 `pie` 系列分别设置 `"right":"50%"` 和 `"left":"50%"`。`center` 与 `radius` 的百分比会按各自区域计算。外标签的 `alignTo` 可取 `none`、`labelLine` 或 `edge`。设 `distanceToLabelLine` 可调整文字与引导线的间隔，`edgeDistance` 可指定到区域边缘的像素距离。

仪表盘 `detail.precision` 控制读数的小数位数，刻度按量程和 `splitNumber` 自动保留最多三位小数。可以用一条无数据的 `gauge` 系列叠加辅助刻度，该系列不显示指针或读数。

## 入场动画与区域地图

`ChartOption.FromJson` 读取 `animationDuration` 作为入场毫秒数。对象 API 设置 `animMs`，设为 0 可跳过入场。对保留的 `ChartView` 调用 `ReplayIntro()` 可重播入场并保留选择与视口。`KeyedStatic` 直接使用最终帧。`animationThreshold` 限制地图顶点数和散点数，超出时直接显示最终状态。

先用 `ChartMaps.Register("sales-regions", geoJsonText)` 注册一次底图，再解析[区域示例配置](../../examples/gui_charts/options/map-regions.json)。`map` 系列设置 `roam: true` 可平移缩放，设置 `selectedMode: "single"` 或 `"multiple"` 可启用区域选择。

- 按 `properties.name` 绑定整数值。未匹配的区域保留底图上的 `properties.value`。底图也没有数值或业务值为 `null`、`"-"` 时，`ChartMapRegion.missing` 为真，自动色域不计该区域。零值仍参与色域计算。
- `view.On(ChartEventType.MapSelected, handler)` 接收区域名称 `dataName`、选择状态 `selected` 和数值 `value`。地图事件的 `numberValueSet` 可区分有值与缺失。`view.ResetMap()` 清空地图选择，恢复初始平移和缩放。

### 地理气泡

已有地图配置 `map` 时，追加一个 `geo` 散点系列即可。`ChartPoint.GeoBubble` 接收名称、经度、纬度、业务值、直径和可选的区域名称。经纬度使用度，直径使用逻辑像素。气泡面积与业务值成比例时，直径取值的平方根乘以固定系数。直径为 0 的点不绘制，也不能命中。

```zan
ChartSeries layer = new ChartSeries("区域销售额（千元）", ChartType.Scatter);
layer.coordSys = "geo";
ChartPoint point = ChartPoint.GeoBubble("新疆", 87.62, 43.83, 495, 7, "新疆");
point.color = 0xffffa333;
layer.points.Add(point);
map.Add(layer);
```

设置区域名称并开启底图选择后，点击气泡会发出对应区域的 `MapSelected`，原有 `Click` 事件仍提供散点的名称和数值。省略区域名称时只触发普通散点交互。`itemStyle.normal.borderColor` 与 `borderWidth` 可以为密集点增加描边。示例见[经营看板](../../examples/gui_charts/Charts.Dashboard.zan)。

## 在本机测量帧耗时

[帧复用测试](../../tests/gui/chart_frame_model_reuse_test.zan) 内置可选基准。单独运行编译好的测试程序时设置环境变量 `ZAN_CHART_FRAME_BENCH=1`。常规回归不需要设置该变量。

- `CHART_HEAT_BENCH` 在 800 × 520 离屏画布绘制 20,301 格，预热两帧，分别测量静态数据和每帧修改一个格子。计时覆盖布局、命中准备、绘制和离屏帧结束。
- `CHART_FRAME_BENCH` 检查整图缓存，分别统计 120 帧的缓存命中与失效次数。
- 用 `elapsed_us / frames / 1000` 算平均毫秒数，用 `allocated_bytes / frames` 算每帧线程分配字节。比较版本时保持编译选项一致，泄漏检查和 ARC 检查会增加耗时。

## 从表格数据出图

额外导入 `using Zan.DataFrame;`。分组按首次出现顺序生成系列。缺少列会抛出 `InvalidOperationException`。

```zan
DataFrame df = DataFrame.FromCsv("city,sales,group\n上海,20.5,A\n杭州,12,A\n");
ChartOption grouped = ChartOption.Create();
ChartBridge.AddGrouped(grouped, df, "group", "city", "sales", ChartType.Bar);
chart.SetOption(grouped);
```

`ChartBridge.CategorySeries` 和 `CategoryAxis` 可单独构造系列及类目轴。`ToDataset` 只转换数据集，自动绑定 `dataset` 和 `encode` 发生在 JSON 解析期间。

## 从 JSON 导入 K 线

| JSON 入口 | 四值顺序 |
|---|---|
| `type: "candlestick"` 的 `data` 或 `dataset` 的 `encode.y` | 开盘、收盘、最低、最高 |
| `type: "k"` 的 `data` 或 `dataset` 的 `encode.y` | 开盘、最高、最低、收盘 |
| `candles` 数组 | 开盘、最高、最低、收盘 |

`data` 可用四值数组，也可用带 `value` 数组和 `itemStyle` 的对象。`encode.y` 支持列序号和列名。`candles` 也支持通过 `open`、`high`、`low`、`close` 键写明各字段。
