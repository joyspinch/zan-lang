# Zan 游戏开发——门控渲染与 HUD 合成

> 从 game-dev SKILL.md 拆出：门控渲染、合成契约、世界画布与 HUD 边界、资源内嵌加载、精灵合批。

## GL 着色器启动耗时

- 用同一路径的可执行文件交替测 `ZAN_GL_PROGRAM_CACHE_DIR=0` 和应用私有绝对目录，
  分开统计首次编译、驱动已有缓存、跨进程二进制命中与退出开销。用
  `GuiGlShaders.ProgramBinaryHits` 的增量和像素回读验证实际命中及渲染结果。
- 驱动导出成本可能超过热编译。实测 Intel GL 上一次形状程序导出约 18～29 ms，
  在持有当前上下文的应用循环退出或上下文销毁路径导出。源码、驱动变化或缓存损坏后验证
  源码回退和下一次命中。小滤镜直接编译可能更快，默认只缓存合计至少 8 KiB 的 GLSL。

- 音频驱动的实时 3D 场景要单测主角首次入镜。`video/catch` 开头只有桌面和鹅，
  首帧可见仍未用到角色常驻网格。第 219 帧首次提交时多轮测到 32–52 毫秒，
  此时队列中仍有四帧可用。可在启动音频前向离屏画布提交一次完整角色姿势，
  覆盖轮换缓冲后再显示开场。分别记录场景准备、提交、绘制、呈现及帧间隔，
  核对实际后端。`Image.SetSurface` 借用画布，释放前先解除绑定。

## 门控渲染：静态不重画，动画跟随显示节奏

- 独占内容区的旋转、平移等时间函数动画用 `GuiHost.RunAnimation(renderer)`。在
  `IGuiAnimationLoop.DrawAnimation` 里用 `elapsedUs` 采样姿态，随窗口显示回调绘制，无需模拟线程。
  支持独立图层的 GL 后端可在渲染线程执行，其余后端走窗口绘制。画布只在回调内有效。
- 需要独立模拟的单窗口 GL 场景用 `GuiHost.AtHz(...).RunScene(renderer, source)`。预置槽 0，
  `IGuiSceneLoop.DrawScene` 在渲染线程消费最新完整快照，只画 `contentTop` 以下的内容。
  不持有画布，不访问控件树或可变宿主状态。需要叠加 GUI 控件或 HUD 时用 `RunFrames`。
  计算落后时保留画面，无新结果不重复提交。同步读回、换面后由窗口重新提交。
  不支持独立图层时 `RunScene` 返回 false。
- 用 `scripts/gui_frame_trace.py` 对照 `--mode animation`、`--mode scene` 和 `--mode worker`。
  设 `--stall ui` 检查四次窗口停顿期间的绘制、快照序号增量和成功提交数。Windows 在显示节奏下
  可由垂直同步线程直接通知独占图层，依赖窗口派发显示回调的平台需单独核对窗口阻塞时间。
  同时看 `repeated`，窗口重建可以重绘相同快照。两个入口的 `interval_us` 分别取自窗口和渲染线程，
  后端提交成功次数与物理显示帧数要分开统计。Windows 尺寸压力测试放在独立桌面执行。
  `scene` 慢帧先看 `layer_source`，区分显示和快照哪一方后到，再核对 `layer_dispatch`。
  `layer_backlog` 可能覆盖上一次交换，不能算作线程唤醒延迟。
  计算端晚醒要分开查定时器设置、等待返回与返回后的延迟。`wait_return_late` 包含系统调度时间。
  Windows 已由显示线程定拍时核对 `wgl_swap_intervals`，避免交换时再等垂直消隐。间隔为 0 仍需实测 `swap`。
  更换窗口拷贝方式时先核查 GL 版本和扩展，WGL 返回入口地址仍可能调用失败。
  在交换前逐像素核对源和后台缓冲，检查 GL 错误，再关闭读回做交替计时。
  混合显卡先核对 `gl_renderer`，同名程序交替复测。分开统计启动、稳定动画和缩放期间的新快照绘制间隔。
  `syncs` 包含已经交回上下文的空操作，不能直接当成实际阻塞次数。
  同时设 `ZAN_FRAME_SCENE=1` 和 `ZAN_FRAME_DOUBLE=1` 可测 120 Hz 计算、60 Hz 绘制。
  稳定时相邻 `sequence` 通常递增 2。模拟每步发布完整快照，显示回调只取最新结果。
  `RunScene` 分别合并显示信号和快照通知，两者齐备才唤醒绘制。重建期间先接收快照，分批提交成功后开放显示信号。
  用 `layer_signal_interval` 看通知节奏，`layer_dispatch` 看等待中的线程恢复耗时。通知早于等待时看 `layer_backlog`，
  其中可能包含前一帧工作。`empty_scene_wakes` 只统计无快照的常规回调，不能当成阻塞时间。
- Windows GL 首帧把目标画布的 `Clear` 和场景回调一起录制，直接提交，避免中途同步查询
  `SurfacePainted` 导致绑定失效。只在复用健康子窗时并行改尺寸与离屏绘制，窗口线程负责 HWND，
  首帧和呈现在同一批时，从绘制回调开始就能合并快照通知，成功提交后才消费。首次显示的尺寸
  直接用于首帧。缩放时离屏绘制与呈现分批，仍需等子窗就绪。用 `native_window_size_test.zan`
  验证首绘期间的通知合并、复用和重建子窗。
  首批提交前，标题文字测量可使用录制线程独占的字体缓存。首帧回放时，同画布下一批完整清屏可排队，
  仍要保留像素读回、补绘和上下文切换的同步。用暂停首帧回放的测试检查第二帧能否入队。
  `first_draw_start_us` 包括场景初次上传网格的时间。GL 异步执行可能让等待落在后续映射或交换调用上，
  对照整帧间隔，诊断用的 `Finish` 不进入运行时帧循环。分开测首次和稳定期的 `SwapBuffers`，
  用相同显卡、窗口尺寸和交换间隔的原生清屏程序作对照，检查等待是否转移到下一次交换。
- 持续动画需要独立计算时，`GuiHost.AtHz(...).RunFrames(renderer, source)` 用计算线程调用
  `IFrameSource.Compute(slot, elapsedUs)`，窗口线程在 `IGuiFrameLoop.Render` 里只读指定槽。
  预置槽 0，准备三份独立状态。普通 GUI 可使用 `Zan.Gui.Frames.FrameProducer`，绘制前调用
  `Advance()`，隐藏时 `SetPaused(true)`，关闭时先 `Stop()` 再释放数据。单线程 WASM 启动返回 false。
  原 `Run` 的 Update 和 Render 共用窗口线程，不能把读写控件的逻辑直接搬入 Compute。
- 用 `tests/perf/gui/frame_pipeline.zan` 检查独立性。分别设 `ZAN_FRAME_STALL=compute` 和 `render`，
  看计算停顿时绘制是否继续、绘制停顿时序号是否跳过旧状态。相邻 Render 间隔、交换返回间隔和
  屏幕实际显示间隔需要分别测量。统计计算长帧时要包含未被取走的状态。
  同频时还要逐帧对照 `sequence` 和 `age_us`。序号反复停住再跳两份、快照年龄集中在零和一帧附近，
  表示发布与读取挤在同一时刻。换几次启动时机复测，分开统计模拟耗时、快照年龄和绘制间隔。
- 在同一基准设置 `ZAN_FRAME_WORKER=1`，首帧建立窗口和资源后开启 `GuiRuntime.SetRenderThreadEnabled(true)`。
  将 3D 绘制和相关状态一起交给 `EnqueueRenderJob`，按值捕获矩阵，禁止引用轮换槽或并发修改渲染计划。
  直接在窗口回调里调用 `DrawMesh3DEx` 会触发 GPU 上下文同步。关闭线程后再释放作业引用的资源。
  队满时 App 和 GuiHost 在录制前合并重绘，已录制命令按序执行。用 `submit_us` 检查窗口提交耗时，
  `draw_us` 检查绘制调用耗时，并在注入停顿时向窗口发送输入，用 `events_during_stall` 确认事件仍在派发。
- 高频缩放压测放在独立测试桌面，先核对桌面和进程归属，避免干扰用户操作。交替改变窗口宽度至少 80 次，
  同时核对末帧像素、绘制返回值和进程私有内存曲线。统计实际发出的尺寸请求，防止提前画完导致负载缩水。
  长间隔按上一帧提交到下一帧开始分段。Windows 消息泵内若连续交换旧帧，检查 `WM_SIZE` 和 `WM_PAINT`
  是否在新帧提交前反复补绘，尤其要测客户区恢复原尺寸的情形。
  画布编号随重建递增，按活跃画布管理深度与不透明标记，销毁时移除。工作线程交还 GL 后，
  在清理回调前重新绑定上下文。Windows 的 GL 子窗创建、重建和调整尺寸交给窗口所属线程，
  避免 `CreateWindowEx` 或 `MoveWindow` 同步发消息给正在等渲染完成的父窗。放大时检查旧帧回读。
- 计算结果可以覆盖时，用 `Zan.Gui.Frames.FrameExchange` 交接三份独立状态。一个计算线程
  填完 `WritingIndex` 指向的整份状态后调用 `Publish()`。按需绘制时，只有返回 true 才调用
  `app.NotifyFrameReady()` 唤醒窗口。工具沿用 App 事件循环，游戏可用 `GuiHost.RunOnDemand`。
  持续动画用 `GuiHost.Run`，无需逐次唤醒。绘制前调用一次 `TryAdvance()`，从 `CurrentIndex`
  取最新完整状态，未更新时仍可读原状态。下次成功推进后旧槽就可能被改写，异步 GPU 作业
  不能继续引用它。输入、模拟步骤、增量命令须保序。关闭窗口前停止发布。
- 游戏逻辑与呈现分离：可见世界或 HUD 有动画时按显示节奏绘制；画面完全静态
  时跳过重绘、回读和合成，继续处理输入与必要逻辑。
- HUD/合成贵（一次全画布回读、软件栅格、纹理上传和呈现可占数毫秒），应缓存
  静态内容并声明真实动画损伤，覆盖旧位置与新位置。App 默认局部帧关闭，只有
  调用 SetPartialFrames(true) 后声明才会裁剪；必须用实际 partial 统计和与整帧
  的像素对照验证，不能只看 RequestAnimationFrameIn 的参数就宣称优化已生效。
- 内存精灵缓存按真实字节量检查，并显式清理不再使用的状态/尺寸键。为什么：
  mem: 注册表的项数上限不受文件图片缓存的 12MiB 预算约束；256 个 132×148
  姿态已占约 19MiB，保留多种状态和尺寸会继续累积。用真实 MemReport 验证
  状态切换、缩放与最终释放，不能从文件缓存上限推断内存精灵已受限。
- **鼠标移动不得击穿重绘门**：MouseMotion 每秒上百条，只记坐标，不标记
  需重绘——否则轻轻晃一下鼠标，门控失效，恒定满帧率。
- 失焦"几秒一刷新"的教训：放宽档位的同时必须保留**唤醒源**（状态切换、
  输入事件立即合成的那条路）。节流节掉唤醒源，窗口就像死了一样。
- 可见窗口失焦仍按显示节奏推进世界、GUI 与皮肤动画；隐藏/最小化才暂停
  光栅化。动作/工厂游戏通过 GuiHost 分开固定逻辑步与显示帧，并保留必要
  输入状态。为什么：用户实机否决失焦时世界停住，焦点或输入空闲不能代表
  没有人在看。
- **降速闸门必须选"没人看"的真信号，输入空闲不算**（Gui App 帧循环对照
  条 用户实机反馈后删案）：App.zan `FxIntervalMs` 曾按输入
  空闲把 BackdropFx 心跳 ×2/×4/×8（基值才 80–200ms，×2 起粒子漂移就
  肉眼可见地一卡一卡）——失焦可见窗首当其冲。前提"输入空闲=没人看"
  不成立：可见动画按显示节奏推进；CPU 节省来自**隐藏/最小化**暂停绘制、
  静态缓存和**条带裁剪**。页面与背景特效同拍合成后只提交一次，但仍须
  推进条带外特效并声明旧/新损伤，不能靠放慢可见动画或跳过特效来省提交。

## 动态分辨率与场景构建

- 需要本帧的动态 LOD 时，GPU 用 `renderer.DrawScene(canvas, plan, root)`，
  软件光栅用 `soft.RenderScene(plan, root, surfaceId, x, y, w, h, clearArgb)`。
  两个入口都先更新预算，再选网格并提交，调用方无需再调用 `Build` 或 `TickFrame`。
  自行构建计划后调用 `Draw` 或 `Render` 时，新的偏置到下次构建才参与选网格。
- 测帧预算要覆盖连续超时、交替丢刷新、正常抖动和暂停恢复。
  用 `ItemAt` 核实本帧选中的网格，单看 `DynamicBudget().LodBias` 无法发现晚一帧生效的问题。
- 验证 2D 流式位图时，同一帧连续提交两次序号为 0 的图像，检查第二次上传前
  已提交第一次绘制。同尺寸更新应复用纹理存储。完全处于裁剪区外的精灵批和视频帧
  应在上传前跳过，旋转精灵按旋转后的范围判定。

- `Canvas.Width()`、`Height()` 与 `GuiRuntime.TryGetSurfaceSize` 只查已登记的尺寸。
  自定义渲染作业若创建或销毁表面，依赖其结果前调用 `SyncRenderThread()`。
  用 `RenderThreadSyncCount()` 核实普通尺寸查询没有触发同步，用 `GetPixel` 验证绘制顺序。
- 即使只有一次绘制，也要检查片元工作量。`GameGpuResources.GetProgram` 依据顶点布局和
  实际材质选程序。`IsDiffuseOnly` 判定纯漫反射，`FsDiffuse` 在无贴图时省去采样器。
  增加材质效果时同步检查该判定。对比同一镜头整帧像素，覆盖纯色、贴图、特效再切回纯色。
  内存贴图用 `mem:` 键，断言注册成功，避免用白色回退纹理误过测试。
- 桌面 GL 用 `GuiGlBindings.GetString(GuiGlBindings.GlRenderer)` 确认实际显卡。
  同显卡交替对照，GPU 时间戳延后读取，另测窗口帧间隔和上屏耗时。`FinishGpu` 会强制
  同步，计时包含驱动与调度。Windows 的 `--prefer-high-performance-gpu` 只表达选卡偏好。
- 透明 GPU 画布按需分配 CPU 数组。查询尺寸和裁剪时避免访问 `GuiSurface.Pixels`，
  读取 GPU 内容前先同步。软件光栅器在入口调用 `PrepareCpuPixels()`，循环内直接使用
  `CpuPixels`，避免逐像素触发数组属性的引用计数。分开测创建、绘制和首次读回，
  同时记录分配字节、进程私有提交量和工作集，未触碰的零页可能尚未驻留。
- 测背景覆盖时分别检查不透明、半透明、裁剪和带标题栏的偏移内容区。全屏实色填充后
  只画 11×7 的矩形，回读应只传 77 个像素，另核对矩形外的底色。

## 精灵批次与 3D 实例剔除

- `GuiGlBatcher` 写入原生精灵时，满批或切换到旋转路径可能立即调用 `Flush()`。
  在此之前合并当前段的写入边界并登记纹理采样依赖，避免回读遗漏或换纹理时错用后续纹理。
  用小容量批次混合旋转、裁剪与着色，逐项对照单精灵的 38 个浮点字段，并检查提交后边界已重置。
- `InstanceBatch.Begin(source)` 后按绘制顺序调用 `AppendRange(start, length)`。
  连续可见时直接使用源缓冲中的区间，出现间隔才合并。绘制完成前保持源缓冲有效且不变，
  每次追加后重新取 `Ptr`，因为合并或扩容会改变地址。逐个交替可见时复制成本最高，
  单测全可见场景会漏掉这一开销。验证矩阵、颜色与顺序时同时覆盖分段、扩容和下一批复用。
- `PropAsset.SelectVisible` 和 `SelectShadowsAround` 复用包围球。直接写 `Instances.Ptr`
  后调用 `InvalidateBoundsCache()`，否则数量不变时还会按旧位置剔除。用 `Clear()` 重新填入
  同样数量的实例会自动刷新。验收时连续查询同一批至少 128 个实例三次，让分组缓存生效，
  然后移动相机，逐项对照可见编号。混合大小、贴边和不满 64 个的尾组都要覆盖，
  因为一组的最远球心与最小半径可能来自不同实例。
- 实例上传复用要按实际内容校验。`MeshBatch` 和可见实例列表会在同一地址改写矩阵与颜色，
  指针和数量相同也可能要重传。用 `GameGpuFrameStats.Reset()` 统计一帧的 `InstanceUploads`、
  `InstanceUploadBytes` 和 `InstanceReuses`，同时对照像素。覆盖跨网格、阴影与主绘制复用、
  原地址只改颜色、整批替换和环形缓冲回绕。已提交的范围只能用同步更新，非同步映射限于新追加区间，
  因为前一次绘制可能还在读取旧数据。
- `Renderer3D` 连续填充同一段 `MeshBatch` 内存时，先找同一网格的快照，再按内容复用其他网格的区间。
  只在同地址、同网格的区间上做局部更新，否则两个网格仅颜色不同也会在每次切换时互相覆写。
  整批变化时单独暂停该来源的快照复制，仍查找已有快照。用交替网格对照单独绘制的像素，
  再在两次静态绘制之间插入连续变化的批次，确认静态数据仍能命中。

## 通用 3D 渲染器的提交与回读

- `UniversalRenderer3D` 在填充各后端的绘制列表前按静态网格的局部包围盒剔除，
  `LastCulledMeshCount` 记录最近一次 `RenderFrame` 跳过的网格绘制项数。模型和相机矩阵可在原数组上改写，
  每帧按当前值计算。仅盒心在视锥外仍可能有部分网格可见，须把旋转、负缩放和剪切纳入投影半径。
  用 `FrustumCullingEnabled = false` 生成同后端像素参照，分开测全可见、少量可见和全部在外的耗时。
  同时测试前 256 项在屏外、最后一项可见的情况，核对剔除数和回读像素。
- `D3D12RasterPipeline3D` 和 `MetalRasterPipeline3D` 的 `MaxDrawsPerFrame` 保留旧值 256，表示初始容量。
  实例缓冲按需增长。相邻项的顶点缓冲、索引缓冲、对应计数和纹理都相同时可合为一次实例绘制，
  每项仍有独立的矩阵、光照和材质。用 513 个视锥内物体检查第 256 和 512 项前后的颜色与位置，
  另测交替纹理无法合批时的耗时。D3D12 同一命令列表内多次绘制须保留各次的实例数据，
  Metal 只在对应帧槽完成后复用或扩容。
- 网格句柄、纹理和颜色可在同一批内复用。跨帧要重新解析资源，矩阵始终使用当前值。
  交替绘制不同索引数的网格并切换颜色和纹理，可检查绑定状态是否沿用了上一项。
- `UniversalRenderer3D` 的桌面 OpenGL 路径在同一上下文中按顺序绘制、复制和回读。
  `RenderFrame` 返回时可能仍有命令在执行，`ReadbackRgba8` 返回后才可读取 CPU 像素。
  每帧调用 `glFinish` 会阻止 CPU 提交下一帧。计时时把最后一次回读计入总耗时，
  另测每帧都要取图的场景，避免把等待时间的转移算成性能提升。
- GUI 原生位图在小端平台使用 BGRA 字节顺序。桌面 GL 可直接回读 BGRA，普通 RGBA 接口仍按 RGBA 输出。
  验收时选奇数高度，连续更换纹理和矩阵后核对上下方向、中间行、未对齐目标和两种输出的每个颜色通道。

## 合成契约：重绘后才能 present

- 画布内容在 present 后不保留。**拿旧画布凑帧会把空 HUD 贴上屏**（整条
  顶栏闪烁）。任何"跳过一帧不画但照常 present"的优化都违反契约，症状
  就是周期性闪屏。
- 场景帧与 HUD 帧解耦时，场景帧保留在后备缓冲，中间拍不回读。
- HUD 不显示/不置顶/画布错位，先查三条：合成循环是否根本没跑（空闲
  死锁）、是否绕过了置顶链、锚点算的是窗口还是画布坐标。

## 世界画布与标准 HUD 的边界

游戏 UI 采用 HTML + CSS 或保留模式声明式对象树。HUD、血条、伤害数字、
小地图 UI、菜单、背包、提示、结算与 SceneDesigner 都属于标准控件面；
像素绘制封在控件 `OnPaint` 内，应用只配置属性、样式、绑定与数据。
RTS/动作游戏也遵守这条规则，高刷新率不是外部直绘 HUD 的例外。

世界、实体、地形、世界内粒子等仍走 Zan.Game 的世界/视口渲染，
不把世界渲染当成 Gui 控件范式。两者在同一帧合成，避免多个宿主重复
清屏或 Present；帧顺序按实际 GuiHost/视口契约核对，不照抄旧手工布局循环。

- **长生命周期控件**：初始化时建 HUD 树并接事件，对局中更新状态与绑定。
  不逐帧重建控件，不另建 zone 表与手写按钮命中体系。
- **检查器的持久属性树与单一提交**：SceneDesigner 等属性面板按实例保留
  根、属性行与输入控件，渲染/选择切换只同步值和显隐，不重建或重挂子树。
  Change/Click 走一个模型提交出口，回填时抑制提交，比较旧值后才写入并
  记录一次 undo；无变化、拒绝值和绘制不添空 undo。资源选择调用 `SetText`
  后须显式 commit（如 `CommitInspectorText`），因为 SetText 不触发 Change；
  RGB 提交保留独立 alpha。2026-11-11 `scene_designer_inspector` 严格 golden
  probe 覆盖真实离屏输入、undo、anchor、RGB/alpha、资源、滚动和根/行稳定，
  `scene_designer_color` 亦通过；这些结果不代表 正式 CTest 已通过。
- **区域 HUD 先绑定与准备，再绘制**：输入前用 `HudLayer.SetBounds(x,y,width,height)`
  （App 坐标）与 `Bind(app)`，共享 prepare 对同一树 Measure/Arrange；
  `Paint(app)` 只消费该区域的准备结果，不 Bind、不 Measure/Arrange、不重置区域。
  旧 Render/RenderIn/RenderViewport/PrepareLayout/BindInputRoot 已移除；Paint 核对
  当前 App、适配器实际根链与准备证明，隐藏、摘除或跨 App 的旧绘制不能复活输入。
  连续 Paint 不改准备票据、根代次与布局次数，首绘前真实输入另作断言。
  区域尺寸决定的子控件样式须在 Measure 前由现有 PrepareView/状态同步配置，
  不能在 Arrange 才改 CSS、再靠重复 Bind 补测；Pin 首菜单点击曾暴露此迟到布局，
  前移配置后删除了只转发布局的 PinHudRoot，直接采用标准 Panel。
  缩放时隐藏的按钮可保留旧几何；验证刚显示弹层的首次输入，应从当前区域的
  可见目标位置发送 Down 并断言真实命中，再 Up 验证动作，不能先采旧 bx/by，
  也不能预热 Paint/布局。casual HUD 严格回归保留原 golden 与恢复游戏断言。
  SceneDesigner 当前用 `InitializeInput(app)`、`SetBounds(app,x,y,w,h)` 与
  `SetHostPanelBounds(app,tools,properties)` 更新自身区域；SceneDesigner、Cards、Inspector
  与 ScrollColumn 新旧布局/输入生命周期均有对应 frozen strict 收据，SceneView 与 casual HUD
  仅按各自 direct probe 计。不要外推为完整工具或实窗验收。
  不另算命中坐标、不重新收养节点，单独 RenderTree 不接输入。关闭 dock/离页用
  `SetInspectorVisible(false)` 或该层 `SetVisible(false)`，只退休本层输入。
- **验收状态入口（2026-11-14）**：具体收据、版本与未验项按本节列出的
  单项结论与待验项为准。
  ControlInputHost reentry、DynamicTags options 已有各自正式单项通过，不外推为完整产品验收。
  Tag 当前缺陷及后续测试、素材工具新布局、AI 修订仍待验；Gallery 当前官方构建仍在运行，
  整窗性能/帧预算仍待验。capture、首输入与重入按对应版本收据确认，历史局部通过不替代当前实窗证据。
- **ScrollColumn/Cards 的 viewport cull 不改作者可见性**：新旧 ScrollColumn 与 Cards
  收据验证 viewport cull 不覆写作者设置的 `visible`；绘制、命中与焦点统一使用
  `ChildInViewport` eligibility，且该 eligibility 不参与 measure，避免上一轮视口结果改变内容
  extent。保留 snapshot 与 generation/reentry 守卫，断言按当前真实 clip 更新，不用应用侧扩大
  viewport 绕过生产裁剪或测量缺陷。
- **聚合输入根须覆盖焦点与成员查询**：HudInputRoot 不收养 HUD 节点，必须通过 `Control.ContainsInputControl` / `FindInputFocus` 覆盖它聚合的子树。重排根仅取消已经离开新输入树的捕获；隐藏、Remove、Clear 调用 `App.ReleaseInputSubtree`，只释放本层状态。2026-11-12 GuiHost 原用例新增多层字符输入、重排/移出区域后捕获与隐藏隔离断言，以相同 golden/leak/guard 通过；测试循环持有 Button 时，Stop 必须解除反向强捕获的测试回调，否则测试自身成环。此结果不等于全部 HUD 已迁移。
- **性能优化留在组件层**：静态缓存、变值更新、真实动画损伤、限速
  重绘与素材合批。帧预算包括世界、HUD 与最终提交，不能凭历史均值
  宣称当前组合有固定余量。样式 offscreen before `gui-style-benchmark-20261114T104202Z`
  与 after `gui-style-benchmark-20261114T105803Z` 均为 201 nodes × 120 frames、两模式 style_resolve=0。
  总分配均 57758400→53899200 bytes（−6.68%）；measure 27916800→26947200、
  arrange 4819200→1929600（−60%）、render 25022400 不变。普通/关系 pipeline
  270588/272022→256466/253595 μs，单轮观察下降约5.2%/6.8%，不代表普遍加速、
  零分配或游戏整帧达标，也不冒充历史旧版全面基线。style 功能和 flow regression
  分别通过，core 三文件输入冻结；broad manifest 有 Designer 并发变化、功能收据
  frozenPass false，不能合称整批冻结通过；该轮性能证据不代表消费方当前验收状态，后续结果统一查上述架构文档入口。
  经验：按 measure/arrange/render 归因分配，核心冻结与广域无漂移分别核对。
- **JsonValue 模型更新用 Set**：如 `model.Set("hp", JsonValue.NewInt(hp))`，再标脏。
  Put 与 PutStr/PutInt/PutDouble/PutBool 等助手只追加，重复键读取首值，不能更新
  已存在的 HUD/页面字段；更新用 Set(key, JsonValue)，不虚构 SetInt/SetStr。
- **游戏发布与原生证据分开**：五个 game 的实际 Main publish 编译均通过；FPS 最新实际发布
  `gui-consumer-fps-3d-20261114T134002Z` 为 pass、无 fallback、12 objects、changedInputs:[]。
  具体收据及编译器身份见上述架构文档。native 的 `observed-native-routing-only` 只证明
  对应启动、路由和关闭，不构成画面、玩法或完整产品验收。
- **文档入口**：约定式窗口 `new MainForm().Show()` 配同名 HTML；
  已有宿主页面 `Gui.Html.Load(app, html, handlers, baseDir)` 返回树，
  再挂进父控件，并按需注册 ModelBinder。Parse 内自动 Install。
  zanc 只编译 `.zan`，HTML 运行期读取，发布用 `--embed`。
- **CSS 组合**：HUD 根与窗口表面需要让世界透出时配置透明；根尺寸
  按 Flex/Grid 与视口确定，不能靠数字 dock 或已删除的 JSON 建树接口。
- **输入分工**：HUD 使用控件路由、焦点与指针捕获；世界输入应尊重
  UI 消费结果，防止同一次操作同时触发 UI 和世界。
- **像素检查在 Present 前**：Present 后不再假定画布保留；采样回读
  自身有成本，不放进生产帧热路径。FillRect 的夹具标记须有不透明 ARGB alpha，
  如 `unchecked((int)0xFFEA00D4)`；省略 FF 是透明色，会伪装成没画或 clip 错误。
  先确认标记可见，再检查裁剪/合成，不能据透明夹具误修生产代码。

以上是当前开发约定，不表示仓库旧 HUD、SceneDesigner 或各模板已全部
迁移或通过实机验证。实现现状与迁移门见本节前述验收边界。

## 资源：内嵌内存加载

- **渐变遮罩先核对混合契约**：`Canvas.FillVGrad` / `CDraw.FillVGrad`
  是覆写像素的背景填充，透明端点不等于叠加透明；盖在贴图上会抹掉
  材质，并在矩形边缘产生断层。半透明遮罩用 `Canvas.FillGradMask`
  的混合路径，纯色遮罩用 alpha 混合的 `FillRect`；背景已足够清晰时
  不加遮罩。用遮罩内外的像素与实际截图验收，不能只检查 ARGB 参数。

- 内嵌资源全程内存加载（ReadAllBytes→内存解码），不落盘解压。字节链要
  显式长度——**内嵌 NUL 会截断**，音频/图片"随机坏一块"先查这里。

- **模板的 `assets/` 会被编译期自动内嵌进可执行文件**：编译器在入口文件同级、
  上一级以及包项目根下找 `assets/` 目录，找到就整体内嵌（资源名保持
  `assets/xxx`）。所以发布单文件程序不必带旁挂素材目录；反过来，
  "把素材目录删掉再跑"**验不到矢量兜底**——内嵌副本还在，
  `File.Exists("assets/x.png")` 依然为真。要真验兜底，必须在**没有该目录的
  情况下重新编译**（临时把目录改名再编译）。为什么：platformer 首轮
  "缺素材"测试连续三次看到背景照常出现，误判兜底失效，真因是资源已进 exe。

- **视差背景裁源矩形，不要平移两张接起来**：把同一张图按 `cameraX*0.25`
  平移两份拼起来，接缝处会有一条竖直硬边（天空/山景尤其明显）。正确做法是
  图放大到比视口宽（cover×1.2 左右），按偏移**裁源矩形**取景
  （`Canvas.BlitImage` 的 9 参重载 / `CDraw.BlitImageSrc`），越界偏移夹取，
  取景永远落在图内，横向滚动不会有缝。

## 渲染增强与精灵合批（SpriteBatch、烘焙与动画时间轴）

- **精灵批量渲染（SpriteBatch）性能基线**：
  - 弃用逐个 `DrawImage` 的高频开销，使用 `SpriteBatch` + GL `ZGL_K_SPRITE`（Kind 10）单批次提交成千上万个带 tint 颜色的四边形。万精灵批处理可在 0.1ms 内完成，完全满足 60fps 预算。
  - **浮点转整型 NaN 踩坑规避**：C/GL 后端解析 tint 时，严禁把 float 数组槽位强转为 int `(int)q[8]`，因为 `0xFFFFFFFF`（纯白不透明）在 IEEE 754 浮点下是 NaN，x86 `cvttss2si` 指令会将其强制转换为 `0x80000000`（导致半透明纯黑）。必须使用 `memcpy(&tint_raw, q + 8, sizeof(u32))` 保持原始 bit 模式。
- **离屏自绘烘焙为 GPU 纹理（BakeSprite）**：
  - 复杂粒子、光环与动态生成的矢量图，可通过 `Canvas.FillCircle/DrawRect` 等离屏绘制后调用 `Canvas.BakeSprite(key, ...)` 直接写入 GPU 纹理缓存并获取 handle，供 `SpriteBatch` 单批次极速复用。
  - 若重新烘焙同名 key，GL 后端自动销毁旧纹理并重绑，避免 GPU 句柄泄漏。
- **动画驱动与按需出帧契约（AnimationTimeline.BindApp）**：
  - 放置类游戏或交互界面最佳实践：使用 `AnimationTimeline.Shared.BindApp(app)`。当有 `Tween`、数值滚动或粒子发射时按需触发重绘；当动画结束时自动休眠，实现真正的 0% CPU 闲置占用。
  - **App.Show 后的表面重建契约**：`App.Show` 内部会调用 `SwapCanvas` 重新分配主表面，因此在 `Show` 之前的 Canvas 句柄会失效，绘制代码中必须始终动态获取 `app.canvas`。
  - **规范命名正交解耦**：动画调度时间轴统一采用 `AnimationTimeline`，与界面展示控件 `Gui.Widget.Timeline` 彻底分离，同时引用两命名空间时零歧义冲突。


### 从参考图制作可动角色

先读 `packages/Zan.Game/CHARACTERS.md`。正面手工标注用 `Zan.Game.Animation.Rigging.Humanoid.BodyLandmarks3D.Measure`，同姿势的侧面可补前后方向的骨长分量。不同裁切先按头顶和鞋底对齐，侧图摆臂不同要分开量，不能把两套姿势拼成骨长。`HumanoidRig3D.Reset()` 同时清空两骨 IK 历史，适用于按独立时间点取样。分层透明部件用 `Zan.Game.Render3D.Characters.Reference.ReferencePart3D` 对齐直骨链并绑定，`SkinDeformation3D` 比较姿势与静态三角面面积，不能代替碰撞检查。发束用 `Zan.Game.Render3D.Modeling.Strands`，建模时 `Branch` 派生细束、`Append` 进常驻批次，播放时只写骨链矩阵。CPU 点位和矩阵对比回归见 `game_3d_core`，配准、形变及跨身材动画见 `game_character_pipeline`。

分层换装用 `Outfit3D` 在装配时裁剪，跨区面只在所有区域都被覆盖时删除，活动边界标 0。骨架与衣服按 `BodyProportions3D` 和 `LandmarkMap3D` 共用肩、髋、膝、踝锚点。坐姿照片不能直接量站高。分离多条轮廓可用 `ReferenceStrip3D` 的逐行种子并检查 `MaxErrorPixels`，工具示例见 `examples/image_to_profile`。
