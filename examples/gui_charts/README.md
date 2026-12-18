# Zan Charts 精选示例

在 Windows 仓库根目录构建并启动。窗口使用 `Zan.Gui` 的标准控件和 `Zan.Gui.Charts.ChartView`。全部 25 份配置打包进程序，无需联网。

```powershell
./scripts/build_gate.ps1 -Script { ./scripts/build_charts.ps1 }
./build/charts_test.exe
./build/charts_test.exe dynamic-data2
./build/charts_test.exe dynamic-data2 --aurora
./build/charts_test.exe map-regions
./build/charts_test.exe dashboard
```

Windows 窗口跟随 `Zan.Gui` 自动选择后端，优先用 OpenGL，设备不可用时回退到 CPU。可在启动前设置 `$env:ZAN_GUI_BACKEND = "gl"` 或 `"cpu"` 做对照，用 `Remove-Item Env:ZAN_GUI_BACKEND` 恢复默认。设置 `$env:ZAN_FRAME_PROF = "1"` 可在工作目录的 `zan_frame_perf.log` 查看每 60 帧的渲染、上屏和 GPU 计时。

加 `--aurora` 可在窗口中直接播放极光。比较 `line-simple` 和 `dynamic-data2` 开关极光的开销时，保持窗口尺寸和焦点一致，失焦会降低背景刷新频率。日志中 `partial` 统计局部帧数，`damage_px` 累计这组帧的重绘区域像素数，包含整帧。比较固定时长的开销还要看上屏次数，因为每组 60 帧所用的时间可能不同。

左侧有经营看板和 19 个单图入口。同一场景下的不同图形用上方按钮切换。左上切换导航语言，右上切换配色。配置中的业务数据、标题和指定颜色会保留。可用 [目录](charts-registry.json) 里的 ID、别名、中英文名或分类启动。未识别的名称打开第一张图。

| 分类 | 场景 | 可直接打开的示例 |
| --- | --- | --- |
| 趋势分析 | 订单趋势、活跃用户与分端访问、销量和退货率 | `line-simple`、`area-basic`、`area-stack-gradient`、`mix-line-bar` |
| 实时模拟 | 请求速率、健康评分、资源占用 | `dynamic-data2`、`gauge-grade`、`gauge-ring` |
| 对比分析 | 门店营收、地区销量、预算偏差、现金流、服务质量 | `bar-simple`、`bar-stack`、`bar-y-category`、`bar-negative2`、`bar-waterfall2`、`radar` |
| 构成与转化 | 访客来源、终端分布、下单转化 | `pie-simple`、`pie-padAngle`、`pie-alignTo`、`funnel` |
| 数据分布 | 身高与体重、提交时段、接口延迟 | `scatter-weight`、`scatter-punchCard`、`heatmap-cartesian`、`boxplot-light-velocity` |
| 地理分析 | 区域销售目标达成率 | `map-regions` |
| 行情分析 | K 线均价、跨日和午休断点 | `candlestick-sh`、`intraday-breaks-1`、`intraday-breaks-2` |

## 经营看板

从左上角进入「经营看板」，或直接用 `dashboard` 打开。选择 Q1 至 Q4 可以切换季度。点击地图按区域筛选，重复点击取消选择。「重置区域」清除选择并复位地图，保留当前季度。「返回图表」回到之前的示例，后台实时采样在看板打开时暂停。

地图卡片右上角选择「叠加销售额」。底色表示达成率，橙色气泡的面积表示区域销售额。气泡使用[省会或代表城市坐标](Models/SalesLocations.zan)定位，数值为整片区域的模拟合计。季度间沿用同一比例，零销售与未上报的区域都不显示气泡，可通过底色与悬停提示区分。点击气泡筛选该区域，再次点击取消。切换图层保留选区和缩放位置。密集点可用滚轮放大后查看。

[数据模型](Models/SalesQuarter.zan) 使用确定性的模拟数据，每季度按 13 个业务周展示，第四季度达成率取自 `map-regions`。销售额、订单量、客单价和达成率下方显示环比。达成率按销售总额除以目标总额计算，环比显示百分点。Q1 与模拟的上年 Q4 比较。四条迷你图分别展示周销售额、周订单量、周客单价和累计达成率。区域未上报时指标留空，零订单时客单价留空。

[页面代码](Charts.Dashboard.zan) 用 `Statistic` 和 `ChartView` 组合。看板首次加载后按名称匹配区域，切换季度时原地更新数值并保留当前视口。单独使用迷你趋势图时可以这样创建。

```zan
ChartOption trend = ChartOption.Sparkline(new List<int>{ 14, 18, 16, 24, 21, 29 }, 0xff366ad3);
ChartView view = new ChartView(trend);
```

`Sparkline` 默认隐藏坐标轴、图例和提示。把它放进有明确宽高的容器即可，例如 120 × 56。更新已有数据后调用 `view.Refresh()`。普通折线图也可以用 `option.Grid(left, right, top, bottom)` 指定四边像素留白。

## 区域地图

地图在首次打开时从内嵌 [GeoJSON](maps/regions.geojson) 注册。颜色对应季度目标达成率，范围是 0% 到 120%。青海用 0% 演示真实零值，灰色区域没有样本。悬停查看指标，单击选择或取消，滚轮缩放，拖拽平移。「复位地图」恢复初始视口并清除选择。

底图沿用仓库历史 `MapChinaData.zan` 中来自 ECharts 4.9 的抽稀坐标，转回 GeoJSON 时去掉旧的随机值。边界和岛屿经过简化，仅作业务示意。生产应用请替换为适用场景的合规底图，并保持 `properties.name` 与业务区域名一致。

## 动效与动态更新

点击「重播动效」可重新查看当前示例的入场过程。实时示例使用暂停和继续。`animationDurationUpdate` 在这三个示例中控制采样间的过渡时长，单位为毫秒。每次采样记录真实值，仅更新显示副本进行过渡。暂停时显示最近一次采样的最终值。

三个实时示例使用本地模拟数据，切到对应页面后每秒采样一次。点击「暂停」可停留查看，点击「继续」从当前数据恢复。切换示例会停止旧页的采样，返回时沿用缓存中的数值。`--nomouse` 固定首帧并关闭提示，适合比对截图。

`dynamic-data2` 以最后一个采样点为当前时刻，保留最近 21 个值。`gauge-grade` 的评分范围是 0 到 1，`gauge-ring` 的三条进度环各自使用 0 到 100 的百分比。示例在 [Charts.zan](Charts.zan) 的 `StepLive` 内更新数据，显示副本插值后，单条折线调用 `ChartView.RefreshLineValues()`，仪表盘调用 `ChartView.Refresh()`。

`AppLoopParticipant.NextDeadline()` 分别安排每秒采样和过渡动画。实时数据与看板气泡的过渡间隔通常为 33 毫秒。实时过渡帧与背景帧相差不超过 8 毫秒时，二者共用一次上屏，采样时间保持独立。暂停或停在静态页时，图表不再安排采样和过渡。

## 验证

```powershell
./build/charts_test.exe --sweep
python tests/gui/charts_gallery_visual.py
python tests/gui/charts_gallery_input.py --groups --live --motion --dashboard --cadence
```

Windows 下 `--cadence` 还会在没有自动化输入的情况下，通过上屏日志检查看板静置和实时采样。显式指定 `gl` 或 `cpu` 时还会核对实际后端。测试期间请勿操作测试窗口。

`--sweep` 以默认 1160 × 760 画布导出静态图到 `_scratch/sweep/`。像素检查覆盖全部精选配置。窗口测试通过真实控件操作检查换肤、语言、悬停、缩放、选项切换、动效重播、地图点选与复位、动态更新和暂停恢复，以及看板的季度与区域联动。

旧版从 [Apache ECharts 示例](https://echarts.apache.org/examples/) 迁移的配置中，保留有专项测试依赖的部分到 [测试数据目录](../../tests/fixtures/gui_charts)。这些文件不进入演示程序。要额外检查 45 份历史渲染样本，运行以下命令。

```powershell
./build/charts_test.exe --sweep --fixtures tests/fixtures/gui_charts
python tests/gui/charts_gallery_visual.py
```

`--parsecheck` 和 `--census` 分别检查精选配置的解析与数据负载。`./build/charts_test.exe line-simple --bench` 预热后测量 25 次离屏静态快照，结果写入 `_scratch/bench.txt`。该计时不包含交互和动态更新。
