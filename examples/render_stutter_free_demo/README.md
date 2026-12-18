# Zan 2D/3D Stutter-Free Unified Desktop Stress Demo

独立纯 Zan 桌面综合渲染压测示例（零 C 胶水），在 `1360×840` 单窗口内每帧同时驱动三类高负载 2D/3D 渲染管线：

1. **100,000 点实时动态折线图（`Zan.Gui.Charts`）**
   - 绑定 `100,000` 个数据点，启用 `sampling = "lttb"` 像素列保峰抽稀与 `labelLayout.hideOverlap = true` 屏幕空间 O(K) 标签避让；
   - 每帧原地更新全量程步进采样点与 `2,048` 点行波高频脉冲包（零 JSON 重解析、零 `ChartData` 分配）。
2. **异步大图流式加载画廊（`ImageCodec.PrefetchAsync` + `GuiRuntime.BlitPixels`）**
   - 启动时程序化生成 6 张 `1024×1024`（单张 `4 MB` 原始 ARGB 像素，共 `24 MB`）高精度干涉纹理 PNG 并清空内存缓存；
   - 后台工作线程异步解码，完成后从占位卡切换为全幅缩略图与 `1:1` 实时平移放大镜。
3. **`UniversalRenderer3D` 动态 3D 视口（`Zan.Render3D.Rhi.Universal`）**
   - 每帧原位更新 `81` 个动态 PBR 网格（`7×7` 谐波柱阵 + `32` 颗双环轨道卫星，零逐帧 `float[16]` 分配）；
   - 设备支持时通过 `TryExportGpuTexture -> Canvas.BlitExternalGpuTexture` 共享纹理。当前 Vulkan 后端和无法共享的设备使用 `ReadbackNativeBitmapPtr -> GuiRuntime.BlitPixels`，回读开销计入压测。
   - Vulkan 在更新场景矩阵后通过 `SubmitReadbackFrame` 提交本帧，CPU 接着更新图表和布局。绘制视口时读取同一帧的像素，GPU 尚未完成时仍需等待。最多保留一个未完成批次，调整视口尺寸后用新尺寸重新绘制。

## 编译与运行

在仓库根目录执行：

```bash
# 1. 使用 stage2 编译器编译独立可执行文件
./build/zanc2_stage2 --auto-stdlib examples/render_stutter_free_demo/*.zan -o build/render_stutter_free_demo

# 2. 启动桌面交互窗口（支持实时暂停、重触发 6x4MB PNG 异步流式重载、10 万点脉冲波注入）
./build/render_stutter_free_demo

# 3. 实机 120 帧全负载离屏压测（输出 FPS、Mean/P50/P95/P99/Max 帧耗时、子系统拆分耗时与主线程分配）
./build/render_stutter_free_demo --bench 120

# 4. 使用独立渲染线程回放 GUI 命令
./build/render_stutter_free_demo --bench 120 --render-thread

# 5. 用同一程序对照 Vulkan 提前提交与绘制时同步提交
./build/render_stutter_free_demo --bench 1200 --render-thread
./build/render_stutter_free_demo --bench 1200 --render-thread --serial-3d

# 6. 当前桌面可见窗口，预热 30 帧后采样，自动关窗并输出 CSV
./build/render_stutter_free_demo --window-bench 360
python tests/perf/gui/stutter_window.py ./build/render_stutter_free_demo --frames 360
```

## 可见窗口

窗口在绘制时用 `RequestAnimationFrame()` 预约下一帧。`Form.FrameUpdate` 在窗口接受本帧后、布局前推进场景，覆盖首帧和系统拖动重绘，队列延期时不重复计算。暂停时停止预约。场景按更新次数推进，所以不同刷新率下动画速度可能不同。顶部 `Update Hz` 和 `Peak` 分别根据最近最多 120 个更新间隔计算平均频率和最大间隔。

`--window-bench N` 记录 `step_us` 场景更新开始、`begin_us` 开帧、`present_us` 进入提交和 `end_us` 主线程提交返回。时间单位为微秒。`worker` 标记该帧是否启用独立渲染线程。测试时保持窗口可见且不做交互。脚本检查每次提交间只推进一次场景、3D 提交有效、图片最终就绪。`--render-thread` 还要求每帧启用独立渲染线程。

要分开看主线程提交和缓冲交换，可在 Windows 桌面运行以下 PowerShell 命令。

```powershell
$src = (Get-ChildItem examples/render_stutter_free_demo/*.zan).FullName
./build/zanc.exe @src --auto-stdlib -O2 -D ZAN_FRAME_TRACE -o build/cases/stutter_trace.exe
python tests/perf/gui/stutter_window.py build/cases/stutter_trace.exe --frames 1200 --render-thread
```

`WINDOW` 行的 `backend` 是 GUI 实际设备，`viewport` 是 3D 视口设备。`ZAN_FRAME_TRACE` 构建关闭了 Windows 默认的自动渲染线程选择。去掉 `--render-thread` 可测窗口线程内交换。GL 和 D3D12 的 `SWAP` 行独立记录准备、窗口绑定完成、拷贝命令录制完成、交换调用和返回的时间戳。GL 还记录交换线程消耗的周期数。交换按准备时间进入观测区间，可能包含预热末尾排队的画面，待取画面也可能被替换，不能按行号和 UI 帧对齐。

D3D12 可另开一个 PowerShell 窗口做以下诊断。用同样的帧数和线程模式分别测量开启和关闭采集的结果。

```powershell
$env:ZAN_GUI_BACKEND = 'd3d12'
$env:ZAN_FRAME_GPU = '1'
$env:ZAN_FRAME_DXGI_STATS = '1'
python tests/perf/gui/stutter_window.py build/cases/stutter_trace.exe --frames 1200 --render-thread
```

Windows 双显卡机器可在启动进程前设置 `$env:ZAN_GUI_BACKEND = 'd3d12'` 和 `$env:ZAN_GUI_D3D12_ADAPTER = 'RTX 4060'`。正式版也支持这项选择，按名称片段匹配，忽略大小写。未指定或匹配的设备不可用时按 DXGI 顺序选硬件。此选项只影响 GUI，3D 视口另选设备。诊断构建中的 `ZAN_FRAME_DXGI_ADAPTER` 优先。对照测试时核实 `ADAPTER` 输出，跨显卡上屏可能增加拷贝成本。

`fence_wait_us` 记录两次交换之间渲染线程在 `WaitForFence` 中实际等待的累计时间，`slot_wait_us` 记录场景快照最近一次成功等到上传槽的耗时。两者在 D3D12 诊断构建下无需开启 GPU 查询即可采集。`GPU start minus Present entry` 用校准后的 GPU 首标记减去 CPU 进入交换时的时间。命令在交换前已提交，差值允许为负，正值包括排队和调度延迟，不能直接当成 CPU 阻塞时间。

`GPU draw` 只覆盖 GUI 队列中上屏前最后一份命令列表的绘制部分。`fence` 的增量大于 1 时可能还有更早提交的命令。`GPU window blit` 单列上屏拷贝。末尾尚未自然回收的查询槽不计入 GPU 样本。`DXGI` 只对连续的显示编号统计刷新计数跨过一个以上周期的次数。交换返回间隔超过 1.5 个刷新周期和 DXGI 刷新间隔是两项独立指标，均无法测量屏幕实际发光时间。

## 离屏读数与判定

- `Sustained FPS` 是离屏吞吐量，包含最后一次排空队列。`UI Mean` 和各分位数记录主线程从更新数据到提交本帧的时间，不代表显示器实际帧率。
- `Slowest UI frame` 记录计时段内最慢一帧的下标（从 0 开始）、更新、绘制、提交耗时（微秒）和主线程分配字节数。`3DSubmitUs` 计入更新，`3DUs` 计入绘制并包含 `ReadbackUs`。
- `3D-UI` 是主线程处理 3D 的合计耗时。`EarlySubmit` 统计更新阶段的提前提交，`Render` 统计绘制阶段剩余的渲染调用，`Readback` 包含回读时尚未完成的 GPU 等待及像素转换，`Present` 包含纹理导出尝试和画布合成调用。GPU 与 CPU 并行执行的时间不会重复相加。`--serial-3d` 仅用于离屏对照，在绘制视口时才调用原同步路径。
- `Chart-Paint` 从图表宿主的 `Paint` 事件计到子视图的 `Paint` 事件，包含进入子视图和绘制图表的主线程耗时。`Other` 包括布局及其余未单独计时的工作。
- `Flush` 在单线程模式包含就地回放，在异步模式包含提交时等待空闲队列槽的时间。`RenderThreadSyncCalls` 只统计计时循环内显式同步路径的调用，零次也可能有排队。
- `UI Allocations` 报告主线程累计分配字节数。`Warmup` 包含预热 8 帧并标注末帧图片就绪数，`Mean`、`P50`、`Max` 分别为计时段帧均值、中位数和最大值。异步图片完成时可能集中分配，跨版本比较时同时看 `Warmup+Run` 和 `P50`。这些数据不代表常驻内存或显存。
- `3D-Submitted` 记录提交共享纹理或有效位图的帧数。预热结束和测量结束后各采样一次视口内部的 160 个像素，绕开顶部文字。`ViewportHashes` 两次都要求非纯色且结果不同。`Mock RHI-ZeroCopy-Bridge` 只验证模拟设备。
- `RESULT: PASS` 表示图片就绪、逐帧提交了 3D 内容、采样检测到变化且异步录制期间同步调用为零。它不保证每帧显示正确，也不设帧率门槛。
