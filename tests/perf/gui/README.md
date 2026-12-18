# GUI 帧管线诊断

`frame_pipeline.zan` 在 1280 × 720 逻辑窗口中运行 601 次绘制。`ZAN_FRAME_TRACE` 只在诊断构建中启用供帧与 OpenGL、D3D12 提交打点。探针在内存中记录时间，停止后一次性导出。分析脚本使用 Python 3 标准库。

## 运行

从仓库根目录运行。Windows 已有诊断程序时可以跳过构建。`--out` 每次使用新目录。

```powershell
./scripts/build_gate.ps1 -Status
./scripts/build_gate.ps1 -Name build -Script {
    New-Item -ItemType Directory -Force build/cases | Out-Null
    ./build/zanc.exe tests/perf/gui/frame_pipeline.zan --auto-stdlib -O2 -D ZAN_FRAME_TRACE -o build/cases/frame_trace.exe
    if ($LASTEXITCODE) { throw 'frame trace build failed' }
}
python -B scripts/gui_frame_trace.py build/cases/frame_trace.exe --out build/test-out/trace-cube --hz 144
python -B scripts/gui_frame_trace.py build/cases/frame_trace.exe --out build/test-out/trace-gpu --hz 144 --gpu
python -B scripts/gui_frame_trace.py build/cases/frame_trace.exe --out build/test-out/trace-fences --hz 60 --fences
python -B scripts/gui_frame_trace.py build/cases/frame_trace.exe --out build/test-out/trace-gl --workload rect
python -B scripts/gui_frame_trace.py build/cases/frame_trace.exe --out build/test-out/trace-dxgi --workload rect --backend d3d12 --dxgi-adapter Intel --dxgi-stats --gpu
python -B tests/gui/frame_trace_test.py
```

Windows 默认在独立桌面运行，减少对当前窗口的干扰。独立桌面的可见性、合成和调度可能不同。复现前台问题时加 `--visible`，保持窗口可见。其他桌面平台使用当前桌面。先核对实际渲染器、画布像素尺寸和窗口报告的刷新率。显示驱动模式按窗口节拍运行，超过刷新率的目标只提高独立模拟频率。慢帧阈值取绘制上限和有效刷新率中较低者对应周期的 1.5 倍。不要把 60 Hz 窗口上的 144 Hz 上限作为 144 Hz 显示测试。混合显卡上先用 `--dxgi-adapter` 匹配同一块硬件，示例中的 Intel 按实际设备替换。

| 参数 | 用途 |
| --- | --- |
| `--mode animation` | 默认在绘制时按经过时间采样，不启动模拟线程。`scene` 在显示时机消费模拟线程最新完整快照。`worker` 经窗口录制再回放，`inline` 在窗口线程绘制 |
| `--workload cube` | 默认旋转立方体。`clear` 仅清屏，`rect` 画移动矩形，三组保留相同矩阵计算 |
| `--hz 60` | 指定绘制上限和独立模拟的目标频率，范围 30 到 240。实际节奏还受窗口后端和显示环境影响 |
| `--stall none` | `compute` 每 60 次计算、`render` 每 120 帧各注入 80 ms 停顿，`ui` 注入四次 150 ms 窗口停顿 |
| `--ms-wait` | 独立模拟线程的 Windows 对照组，强制使用毫秒等待。默认在可用时使用可中断的高精度定时器，`timeout_us` 记录实际请求时长 |
| `--flush-only` | 仅限 Windows 独立桌面。保留绘制和窗口拷贝，GL 用 `glFlush` 提交，D3D12 提交同一命令列表后跳过 `Present`，不显示探针帧。只用于比较交换路径带来的耗时，不能当成显示帧率 |
| `--backend gl` | `d3d12` 仅支持 Windows 的 `clear` 和 `rect`。立方体用 GL 网格接口。无法确认所选后端时拒收报告 |
| `--late-acquire` | 仅限 D3D12 的 `scene` 和 `animation` 对照。先取快照，再由分配器等上传槽。默认在取快照前等槽，等待期间合并新通知，窗口有序任务可以中断 |
| `--dxgi-adapter` | 按区分大小写的名称片段筛选 DXGI 硬件适配器。省略时按 DXGI 枚举顺序选择首个支持 D3D12 的硬件适配器。混合显卡设备可逐卡对照默认结果 |
| `--dxgi-stats` | 仅 D3D12。每次成功呈现后各查一次 `GetLastPresentCount` 和 `GetFrameStatistics`。查询会影响后续帧的时序，和不开统计的基线分开跑 |
| `--fences` | GL 每帧在窗口拷贝后插入一个同步标记，以零超时、无刷新标志查询。仅用于诊断，可能改变提交时序 |
| `--preflush` | 在正常交换之前调用一次 `glFlush` 做对照，不能和 `--flush-only` 同用 |
| `--gpu` | 启用异步 GL 或 D3D12 时间戳。查询与批次刷新会改变提交时序，单独测一轮。缺失或未返回的样本不填零 |

对比时固定显卡、目标频率、负载和 GPU 采样开关，按 A、B、B、A 顺序跑多轮，分别比较 `start_late`、`interval` 和 `swap_return_interval`。使用 `--flush-only` 时报告改列 `flush`、`flush_return_interval`。原始 CSV 的 `swap_us` 在 GL 对照组表示进入 `glFlush` 的时间。D3D12 对照组的 `flush` 只覆盖跳过交换的分支，提交计入 `before_submit`。交换会改变驱动排队方式，两组差值不能直接当成合成耗时。

## 读数

`animation` 的 `compute` 列记录同线程姿态采样，`start_late` 和 `wait_overrun` 无独立生产者样本。`--stall compute` 和 `--ms-wait` 需选用带模拟线程的模式。

先看 `report.txt`，再用 `summary.json` 查帧号和 `parts_us`，在 Perfetto 中打开 `trace.json` 对照时间线。原始记录在 `frames.csv`，线程、显卡和探针检查结果在 `probe.log`。排查失败时查看 `error.txt`。

- 时间单位为微秒。`interval` 是相邻绘制开始间隔，`swap_entry_interval` 和 `swap_return_interval` 分别是相邻交换调用入口和返回间隔。前 60 个间隔单列，稳定期超过实际绘制预算 1.5 倍的间隔分别记录在 `slow` 和 `slow_returns`。交换返回不能确认桌面合成或实际显示。
- `empty_scene_wakes` 统计 `scene` 图层进入常规绘制回调却没有新快照的次数，不计首帧或重建。它不能用来推算阻塞时间。没有计数的旧版本不显示此项。
- `layer_signal_interval` 是相邻图层唤醒通知的间隔。`animation` 只需显示信号，`scene` 由显示与快照中后到的一方发通知。`layer_dispatch` 从发信号量前计到渲染线程等待返回，仅统计通知时已进入等待调用的样本，包含调用和调度开销。若通知早于等待入口，同一段时间记作 `layer_backlog`，其中与上一帧交换区间重叠的部分单列 `backlog_in_swap`（跳过交换时为 `backlog_in_flush`）。这些指标与其他阶段重叠，不直接累加。
- `layer_snapshot` 为 1 表示快照最后到达，为 0 表示显示最后到达。`scene` 的 `layer_first_us` 是先到信号首次置位前的时间，重复通知会合并。`display_to_snapshot` 和 `snapshot_to_display` 分别统计两种次序下从首次通知到唤醒通知的间隔，含发布开销。期间快照可能被替换，实际消费的结果看 `sequence` 和 `ready_to_draw`。
- 从上次唤醒通知（缺失时用等待入口）起算一帧预算。渲染线程等待期间，超出预算且两路均未到达的时间记为 `both_inputs_late`。接下来若只缺显示，查看 `display_overrun`，只缺快照时查计算和定时等待。`resume_render` 单列唤醒通知后到线程恢复的时间。首路时间缺失时沿用旧算法，无法区分共同迟到。重建和无通知的帧没有样本。
- Windows GL 的 `submit_cycles` 是 `QueryThreadCycleTime` 在交换调用前后的线程周期差，`--flush-only` 时包围 `glFlush`。按同一设备、模式和负载对照正常帧与慢帧。周期数不计入微秒总和，不能用标称频率折算调度时长。未采到的值留空。
- `slow_returns` 的 `interval_us` 等于 `entry_interval_us` 加上 `duration_change_us`。后者是本次调用耗时减去上次耗时，可以为负数。入口节奏稳定而返回间隔拉长时查交换调用。入口已经迟到时先看绘制、拷贝和供帧。`--flush-only` 下只衡量命令提交。
- `--dxgi-stats` 的 `dxgi.id_gap` 统计最新提交编号与系统报告的最近显示编号之差，包含统计回报延迟，不能直接换算成输入延迟。`refresh_step` 只统计显示编号恰好增加 1 时跨过的刷新次数，限帧时跨越多次刷新可能符合预期。重复观察、编号跳跃、计数回退和无效数据分列，不跨中断推算掉帧。原始 `dxgi_status` 为查询结果，启动时可能出现统计不连续或尚无显示编号。
- `draw` 只覆盖绘制调用，`setup` 从绘制结束到进入提交，`bind` 覆盖 `PresentBegin`，`blit` 覆盖窗口拷贝，`swap` 覆盖 `PresentEnd`。
- 桌面 GL 的 `--gpu` 用两组异步时间戳分别测量绘制作业 `gpu_span` 和窗口拷贝 `gl_blit_span`。两段都可能含提交空档，均不含交换，不能与 CPU 耗时相加。`slow_returns` 附带返回帧 `next_frame` 的两项采样，查询未就绪的末帧留空。用不开采样的同负载复核慢帧，时间戳命令也可能改变驱动的提交时机。
- D3D12 的 `--gpu` 在呈现命令列表开头、开始写交换链后台缓冲之前和写完后打点。`gpu_draw` 和 `gpu_blit` 相加得到 `gpu_span`，包括 GPU 命令间的等待。多次提交时只覆盖最后一个命令列表。每 60 个样本重新校准 GPU 与 CPU 时钟。`submit_to_gpu` 从 CPU 调用提交前量到第一个 GPU 标记，含关闭列表、驱动提交与排队，保留时钟误差造成的负差。只在原有栅栏等待完成后读取，末尾未回收的槽不参与统计。
- CPU 返回稳定时也检查 `gpu_end_interval`。`slow_gpu` 只比较相邻且都有时间戳的帧。末标记间隔等于 CPU 提交间隔 `submit_interval_us` 加上提交至首标记耗时的变化 `latency_change_us` 和 GPU 执行跨度的变化 `span_change_us`。GPU 末标记早于查询回收和栅栏完成，也不表示画面已经显示。
- `slot_target` 用实际 `slot_fence` 匹配 `submit_fence`，在等待区间内分别统计首标记前、绘制、后台缓冲拷贝和末标记后的重叠时间。末段包含查询回收、栅栏信号和 CPU 恢复调度。缺少对应提交或时间戳时不推算。分段已经包含在 `slot_wait` 中。
- `before_submit` 单列窗口拷贝结束到交换前的工作，GL 包括标记和提前刷新。D3D12 时 `bind` 包含交换链准备与命令列表开启，`blit` 包含命令录制，`before_submit` 包含队列提交，`swap` 覆盖 DXGI 呈现调用。
- `slot_wait` 是 D3D12 独立场景在消费快照前等待上传槽的时间，记在即将开始的帧上。分析器从同一间隔的供帧活动中扣除与其重合的部分。`age_at_return` 从选中快照计算完成计到提交返回，表示提交数据的新鲜程度。比较 `--late-acquire` 时同时看两段等待、快照年龄和连续返回间隔。`computed_during_slot_wait` 统计选中快照的计算结束时间落在等待区间内的次数，`slot_waits` 统计稳态非零等待次数。仅等待位置变化不能证明卡顿减少。
- `fence_wait` 记录 D3D12 从 `GuiFrameTrace.Begin` 到交换返回期间进入 `WaitForFence` 慢路径的累计时间，含注册事件与线程唤醒。它包含在已有阶段里，不能二次相加。`slow` 标在间隔起始帧，`slow_returns` 标在末帧。等待时间不等于 GPU 着色耗时。
- `draw_fence` 在当前帧场景绘制前检查上一帧，宿主可能已经清屏。`previous_fence` 在本帧窗口拷贝后再次检查上一帧，`current_fence` 在交换返回后检查本帧。CSV 中 0 表示无样本，1 已完成，2 尚未完成，3 查询失败。标记只覆盖插入前的命令，无法证明画面已显示。`slow_returns` 的标记均取自间隔末帧 `next_frame`，可与前一帧的 `parts_us` 区分。
- `start_late` 是供帧线程恢复执行相对计划时刻的延迟。`wait_overrun` 是从请求等待到重新执行之间超出请求时长的部分，含调用与线程调度开销。未等待时只统计前者。`ready_to_draw` 从所选快照计算结束计到绘制开始，包含快照复用时的年龄。
- 新记录将 `wait_overrun` 按时间顺序拆成 `setup_overrun`（设置定时器时已经超期）、`wait_return_late`（等待调用返回时新增的超期）和 `after_wait_late`（返回至重新检查时钟新增的超期）。三段之和等于同一次等待的超期，不能再加总各列的百分位。`timer_setup` 是从读取时钟到 Windows 高精度定时器设置完成的全长，普通毫秒等待没有该项。`wait_return_late` 包含线程就绪后尚未获得 CPU 的时间，单凭它不能区分内核定时偏差与调度延迟。旧记录沿用 `wait_overrun`。
- Windows GL 在绑定窗口时读取驱动报告的交换间隔，结果去重后存入 `wgl_swap_intervals`。未提供查询入口时省略。值为 0 时驱动或合成器仍可能阻塞交换。
- `slow` 与 `slow_returns` 各自按 `parts_us` 分解完整间隔。两者共享上次提交返回到本次绘制开始的空档，供帧活动只计落在空档内的部分。绘制间隔计入前一帧的绘制和提交，返回间隔计入本帧的绘制和提交。`planned_wait` 单列且不参与最长阶段排名。`compute_overlap` 包括后来被覆盖的计算。窗口停顿另记 `ui_overlap_us`。时间重叠只能说明并发发生，不能单独证明阻塞关系。`skipped` 只统计两次绘制之间跳过的计算序号。
- Windows 每秒采样进程 CPU 时间、工作集和私有提交量。进程 CPU 百分比按首末采样差折算到一个逻辑核，短测计数无变化时标为不可用。`system_cpu_pct` 统计 `GetSystemTimes` 相邻样本的系统繁忙比例，包含本进程，超过 64 个逻辑处理器时只覆盖调用线程所在处理器组。缺失或异常计数不参与统计。工作集和私有提交量有重叠，不能相加。
