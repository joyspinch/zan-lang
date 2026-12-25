---
name: game-dev
description: Zan 游戏开发规范——Gui 美术风格一致性、帧循环、HUD 合成、性能与手感、无头仿真与像素复核。用 Zan 写实时游戏、改游戏模板、用 Gui 做游戏 HUD/菜单/面板，或排查帧率/卡顿/失焦/HUD 字号/DPI 异常时使用；无帧循环游戏的排版同时读 gui-design。
---

# Zan 游戏开发：美术风格、帧循环、HUD 与手感

> 框架侧看 Gui App 帧循环（`github:joyspinch/zan-gui/src/Zan/Gui/Core/App/App.zan`），
> 范例看 `templates/game/` 各游戏。
> 用代码生成 3D 道具、模块建筑或排查网格与材质时，同时使用 `zan-modeling`，在游戏镜头下复核模型。

## 图形游戏的 Gui 组件必须匹配游戏美术风格（硬规则）

**玩家可见的 Gui 组件必须呈现游戏风格的图形界面。** 复用组件时，按钮、
面板、血条、菜单、背包、提示及弹窗都要与游戏场景使用同一套视觉语言。
依据：用户指出图形游戏搭配默认桌面风格 Gui 不协调，会降低游戏品质；
已有工厂塔防 HUD 也曾因通栏表单式布局被否决为“把游戏改成工具”。

- **先定游戏美术，再配置组件**：从题材、场景与素材确定配色、字体层级、
  图标语言、面板材质、边框形状及动效节奏。像素游戏的 UI 延续像素语言，
  卡通游戏的 UI 延续插画与圆润造型；只给默认桌面按钮换个颜色不足以验收。
- **用标准组件实现交互，用游戏专属皮肤实现外观**：布局、命中、焦点与
  输入继续复用 Gui；外观统一放进游戏的 `skins/<名>/skin.css`、语义类与
  UI 素材。图形化不要求每个控件贴图，但需要材质时应配按钮底、面板框、
  图标等游戏素材。使用处不以 Canvas 重画已有控件；样式能力不足先查
  现有 API，确属缺口则补组件/样式层，避免每个游戏各造一套控件。
- **覆盖整套界面和交互状态**：主菜单、对局 HUD、暂停/设置、结算与弹层
  都要同风格；常态、悬停、按下、选中、禁用及键盘焦点（按组件适用状态）
  不能回落为桌面样式。提示气泡、滚动条与弹出菜单也属于验收范围。
- **HUD 边缘贴靠、中心让位、干脆反馈**：对局 HUD 收紧边缘与角标密度，
  禁通栏表单与冗余卡片框把中心玩法视口挤窄；信息靠字号/字重/对比度分级，
  按钮按压与数值反馈用 `spring-snappy` 等短促节奏（细则见 `gui-design` 的
  `aesthetic-craft.md` 与 `style-directions.md`），不以重动画抢帧率预算。
- **在真实游戏画面中验收**：截图同时包含场景与 Gui，逐页复核风格、
  信息层级、文字对比度、命中反馈和目标窗口/DPI 下的清晰度；只看孤立
  控件或只通过功能测试不算美术验收。默认桌面外观可作开发占位，交付前
  必须替换并复核发布后的游戏皮肤与素材是否加载。
- **皮肤基线由编译器内嵌，磁盘上不要再放一份**：编译器对 GUI 程序按包清单自动内嵌
  皮肤基线（见 `github:joyspinch/zan-gui/zan.pkg` 与 `src/compiler/Driver/Packages/PackageEmbeds.zan`），
  而 `embedres` 的过滤器只作用于 depth-1 的**皮肤包目录**——`base.css` 是
  文件，照内嵌。运行时 `Skin.BaseCss()` 是**磁盘优先、内嵌兜底**。所以项目
  只需把**自己的**皮肤包拷到 exe 同级 `skins/<名>/skin.css`（它被过滤器排
  除在内嵌之外），**不要**手工拷 `base.css`：磁盘那份会盖住 exe 内嵌的新
  基线，"内嵌兜底到底生效没有"就永远测不出来。
  坑出处：任务书写成"Gui 只在磁盘上找皮肤、没有内嵌兜底"，被 11 个项目的
  worker 继承，7 个项目的 build.ps1 照抄进去，还各带一句错注释。
- **裁源取景只有一条路，源矩形在最后**：`Canvas.BlitImage(key, dx, dy, dw,
  dh, sx, sy, sw, sh)`（`sw=0,sh=0` 是整幅），key 用
  `CDraw.BlitSource(c, path)` 换内存键；`CDraw.BlitImage` 只能贴整幅（自带
  视口映射），要裁源矩形就用 `CDraw.BlitImageSrc`——**目标矩形走视口映射、
  源矩形按源图像素裁**，两组坐标单位不同，最容易搞错。
  坑出处：snake 模板调 `CDraw.BlitImageSrc` 而那个方法不存在，模板编译不
  过；voxel/powder/crawler 又各自己写了一份 BlitSrc，视口映射重写三遍。

## 帧循环结构：每段有名字，预算算整帧

- 主循环分段测量事件、世界步进、场景绘制、HUD 合成与提交；预算覆盖整帧。
  逻辑固定步长与呈现节奏分开，呈现跟随当前显示器刷新率。Android 使用显示帧
  回调，缺少回调的平台使用绝对微秒截止时间，保留 60/120/144Hz 的小数周期。
  错过的周期直接跳过，输入提前到达不推迟原定截止时间。为什么：固定 16ms 与
  宿主额外 16ms 睡眠曾叠加；25fps 动画在高刷手机上也有可见顿挫。
- 等下一帧时使用可被输入和后台任务唤醒的原生等待，不叠加帧尾 Sleep；隐藏/
  最小化窗口跳过光栅化。慢速运动仍按连续时间求值，不能因速度慢而隔几十毫秒
  才更新相位；加载圆点 90ms 整步在提高帧率后仍会重复同一画面。
- 标准控件与 GameViewport 在 App 输入泵中即时路由，世界输入不能在 Render
  后重查旧 hitTester/ClickClaimed 再桥接。GuiHost.SetContentRoot 显式挂真实内容树，
  AttachViewport 只认领逻辑步进；HUD/Layer 复用既有 adapter 链的末端 fallback。
  KeyDown 尊重当前 GUI 消费，未消费的全局动作保持兼容；KeyUp、失焦与 Stop
  幂等释放，InputMapper 的按下/释放边沿只在实际逻辑步后清理，零步与重绘保留。
  HoldEventKind 和离散事件先呈现的节奏仅保留旧绘制期消费者兼容，不是标准输入主路径。
  `guihost_loop_test` 已通过真实离屏输入与原循环的 strict golden/leak/guard。
- **首次登记早于输入准备快照**：HUD/区域 scope 在装配时创建并 Bind，PrepareView
  只更新当前区域几何；BeforeInput 首次注册会改变 participant generation，旧准备必须
  放弃尾部。SceneDesigner 用 `InitializeInput(app)` 提前登记，再用 SetBounds 更新区域，
  不能等 Render 时首次安装，也不能放宽 generation 守卫来吞掉首输入失败。
- **绑定登记由共享宿主阶段推进**：`UiViewScope.Bind(model)` 创建、注册并
  Wire binder，游戏页面不另建逐帧模型泵。无 AppHostLayout 时，App 共享准备
  在区域布局前 `SyncModelHosts()`，已准备的 null-host 帧在
  RenderFrameOverlays 末 `WriteBackModelHosts()`，原生与 offscreen 同源；
  Form/ChildWindow 保持既有模型阶段。自定义手动帧必须在 BeginFrame 和业务
  更新后、绘制前检查 `PrepareStandardHostFrame()`，每个业务绘制回调后及
  呈现前检查 `ContinuePreparedFrame()`，任一 false 就放弃旧帧尾部和呈现；
  null-host 也校验 hostLayoutRevision。该模型阶段已通过严格 probe，不能据此
  宣称正在修改的 HUD、Designer、DataTable 或其他游戏消费方已验收。
- 焦点语义释放与业务 Blur 分开：FocusManager 保存取得时的 weak Control，
  setter 先提交新 id/身份再调用旧 OnInputFocusLost，回调后不写回；Tab、ClearFocus、
  kind9 同源，隐藏后卸载仍按保存身份清理。根/fallback 变化只释放离开新输入树的
  状态，回调可替换第三棵树；generation/原链接检查防外层覆盖重入结果。
  `scene_router_input_test` 已验证根替换保留与释放、Cancel/失焦重入、真实 HTML
  输入、OnEnter/OnExit/Stop 重入、无树场景与关闭 weak 寿命，并通过 strict golden/leak/guard。
  这些定向回归不代表游戏实窗或模板全量验收完成。
- 逐段计时用**环境变量开关的 prof 走廊**（如 `XXX_PROF=1`）：启动后定时
  自动触发一次玩家操作（自动发射/自动点击），从那一帧起连打 N 帧分段
  账单到 stdout。复现"首次操作卡"这类问题全靠它，人手点永远复现不齐。
- **周期动画"几秒才走一拍"，先查计时源、别查步进逻辑**。`Form.Every(ms)`
  这类周期任务在**空闲窗口**上会拿着"上一渲染帧的钟"反复判"未到期"：窗口
  不重绘 → 帧钟不前进 → 任务重挂唤醒，表现是动画慢 N 倍、日志永不推进，
  一直等到有输入事件逼出一帧才追一步（案例：4 秒只走 8px =
  一拍；键盘一动立刻补上）。修复在框架侧——`Form.PumpTasks` 改读
  `Window.GetTickMs` 真实单调钟（仍服从 `Window.FreezeTick`，确定性截图
  不受影响）。**自制帧循环同理：计时一律取真实单调钟，不要复用"渲染帧
  时间戳"**；后者只该用于帧间隔统计，不该当"现在几点"。

## 首次操作卡顿：惰性初始化必须预热

- 声卡设备首次播放时才同步打开（WASAPI 上 ~500ms）、首帧纹理/字体
  图集/着色器编译同理——这些开销会**正好落在玩家第一次操作的那一帧**。
  启动期预热：以 0 音量播一声、预绘一帧，把初始化移出对局。
- 定位方法就是 prof 走廊：账单显示卡的那段在哪，修复就是把哪段挪到开局。

## 追逐平衡：吸力/拉力必须压过目标速度

"每帧向移动目标收拢"的磁吸（糖果吸向蛇头、相机跟角色、吸附对齐），
若吸力是**固定值**且 ≤ 目标速度，目标一跑起来吸附物会吊在触发圈边缘
一路跟跑、永远到不了——观感即"糖果粘在身上跟着跑"。吸力绑定目标当前
速度取倍数（如 `1.5×速度 + 常数`），保证圈内确定性捕获；蛇蛇乐磁吸
260px/s 固定值 vs 冲刺 348px/s 即踩坑。

## 手感：参数曲线，不是常数

- "速度"是一个**按对象属性分档的曲线**（如收线速度=重的慢轻的快，轻重差
  拉开到 3 倍以上才有"吃力/轻松"的手感差异），整体档位另调。对照参照
  原版逐段校：先整体放慢一档，再调比值，玩 30 秒就能 felt-diff。
- AI/自动玩家的决策阈值同属手感：挡道的垃圾必抓（别浪费收线时间）、
  值不值当的分数线随剩余时间放宽——曲线写参数，不写死散落各处。

## 验证仪式（每轮全做）

- 可见渲染/输入回归在 Start 显式显示测试自己的窗口；Windows 启动为隐藏/
  最小化时必要的再次 Show/恢复仅作用于该窗。为什么：CMake execute_process
  的 STARTUPINFO 会控制首次 ShowWindow，普通直启通过而 harness 曾 frames=0。
  墙钟失败保护放 Update，并报告可见性、帧数和经过时间；隐藏时不调用 Render，
  把退出条件只放 Render 会无限等待。不能修改宿主隐藏语义来使测试通过。

- 编译零错误 → **无头仿真**：模拟一个"会连点的中等玩家"打关，多种子
  （seed 可覆盖）跑经济快照 + 不变量检查，PASS 才算逻辑没坏。
- **HUD 截图通道**：无头渲染一帧 HUD 并存图，供像素复核。
- 真机跑一遍真实交互。三个通道（仿真/截图/真机）**必须是同一条代码
  路径**——截图路径单独直调而主循环漏调，就会出"截图里有、游玩看不到"
  的分叉，且被兜底渲染长期掩盖。每加一个功能，先问：三条通道都走到它吗？
- 资产定位先分清**内嵌**与**运行时**两种：模板的 `assets/` 编译期就整体内嵌进
  exe（见"资源：内嵌内存加载"节），从任何目录启动都读得到；只有"编译时就没有
  该目录"才退回矢量兜底。`Assets.Find`（相对 exe 目录/工作目录向上 4 级）管的是
  运行时追加的资源，不是模板自带素材。
- **无头 smoke/自测窗口必须隔离桌面输入**：smoke/autotest 模式下不把
  桌面事件转发给游戏窗口——弹出的窗口会吃到宿主机用户正在使用的真实
  桌面滚轮/拖动，缩放/相机全被带跑，确定性截图与断言间歇性失败（实测
  zoom 从 1 漂到 2.2/0.45/1.12，程序内事件审计却干净）。
- **ZPX1 像素是内存序 B,G,R,A**：转 PNG 按 R=px[2] G=px[1] B=px[0]
  A=px[3] 切片赋值；按 RGB 直觉写映射会整帧红蓝互换（琥珀变青）。
  现成转换器 `scripts/zpx2png.py`。
- **像素取证按应用类型选通道，两条通道都会骗人**：UiDriver `dump pixels` 读的是
  画布表面——Form 类应用保留上一帧（dump 可信），GuiHost 游戏每帧 present 后
  表面被清空，dump 拿到的是**全白帧**（尺寸对、像素全 255），那不是渲染失败；
  反过来窗口截图（BitBlt）抓的是屏幕最后一帧，Form 应用可能抓到还没重绘的
  空帧。所以：GuiHost 游戏用 Win32 按 PID 找窗口 → GetDC → BitBlt 存 PNG；
  Form 应用用 `dump pixels`（ZPX1→PNG）做 A/B。看到整片空白先判断走的是哪条
  通道，别急着改渲染代码。为什么：platformer 首轮 UiDriver dump 全白，差点
  去修渲染；实际渲染一直正常，窗口 BitBlt 一抓就是正确画面。
  `ZAN_UI_SCRIPT` 的驱动文件只传裸文件名（launcher 会拼目录，带路径
  就静默不跑）；点击后等数秒再 dump，否则 tree 全零。
- **GameClock 按墙钟计步，同步进程内泵 Tick 出 0 步**（E2E 探针）：窗口 Open 完立刻 `StepLogic` 时 elapsed≈0，
  AdvanceFixedStep 一次都不跑；而 `AddEntity` 只进 pending 队列、
  `AdvanceFixedStep` 才折叠进世界——表现为"实体永远画不出来、世界全黑"，
  并非渲染坏。先忙等 ~100ms（`Window.GetTickMs` 自旋）攒出逻辑步再 Step。
- **Canvas.DumpRaw 落盘是 24 位 BMP，不是裸像素+头**（探针）：'BM' 头、像素数据偏移 54、BGR 三字节、行序底朝上、行宽 4 字节
  对齐（64×64 纯色 = 12342 字节）——像素复核脚本按标准 BMP 解析（数据
  偏移在 10、宽高在 18/22），别按"裸 BGRA+定长头"猜到越界切片。
- **ctest 管道到 `tail` 会吃掉退出码**：后台跑 `test.ps1 … | tail` 得到 exit 0，
  日志尾却是 `TEST_FAIL`。判定看日志里的 `tests passed` / `TEST_FAIL` 文本，
  不看管道退出码；失败项先按名字归因（网络类 / 其他会话未提交的 stdlib
  改动 / 属性计数漂移），再决定是不是自己的。
- **改算法 / 抽包要做等价性 A/B**：把**旧实现原样搬进一次性探针**，与新实现
  在随机输入上**逐格比对输出**（距离、路径指针），零差异才算"行为未变"。
  为什么：单元断言只锁住几个点，"树变了但点没变"照样通过；随机网格 + 逐格
  比对才能证明整棵树同构。坑出处：把工厂自动化的敌军寻路抽成公共距离场时，
  用 400 张随机网格、28532 格比对，零差异才算过。

## 商业化外壳与高能效游戏架构

- **玩法封装遵循扁平直达与帧热路径零搬运**：按玩法系统用 `Type.Facet.zan` 同构分片；高频帧循环（`[FrameHot]`）直接读写紧凑定长数组/强类型结构体，技能冷却、无敌帧与连击窗口优先用“单调钟 + 绝对到期戳” $O(1)$ 判过期自愈（零后台定时器协程）；**严禁**在帧循环内引入单实现接口转发、进程内动态 `EventBus`、弱类型字典查表或 `Entity → DTO` 对象拷贝链。
- **核心数值防篡改与反加速（语言层内置）**：金币、元宝、等级、经验、材料、血量等核心标量字段直接加 `[Protected]`（`using System;`），由编译器脱糖为 4 槽动态轮换密钥掩码 + 备份自动回滚（堆内存零明文）；游戏主循环将每帧 `dt` 经 `RuntimeGuard.ClampDelta(dt)` 过滤（Windows 直读 `KUSER_SHARED_DATA.InterruptTime` 三源反加速，必要时用 `RuntimeGuard.IsSpeedTampered()` 弹提示）；发布构建使用 `--publish`（或 `--release`）即默认开启字符串混淆、`--hide-diagnostics`、`--protect-fields=attr` 与 `--anti-tamper=throttle`（详见 `docs/STDLIB.md` §3.2c 与 `docs/ZANC_CLI.md` §2.2）。
- **外壳用基座，不各写一遍**：`Game.Foundation` 的 `GameProfile`（纪录/计数/
  开关，落用户数据目录 `ZanGames/<游戏>/`，无头用 `InMemory()`）、`SfxPresets` +
  `SfxBank.AddPresets/AddSynth/Warm`（零音频文件的程序化音效）、
  `GuiHost.WindowActive()`（失焦自动暂停——最小化时主循环仍步进逻辑）、
  Form 应用的 `App.OnUnhandledKey` / `OnWindowBlur`（全局快捷键与失焦，
  焦点在输入框时不回调）。**存档绝不写工作目录**（安装目录可能只读）。
- **验收清单**：开始页 → 对局 → 暂停（P/Esc，Esc 不得一键退出）→ 结算
  （NEW BEST）→ 重开不重启；M 静音入档；首玩操作提示；规则改了就重录回放并
  补不变量，难度曲线用无头 Sim + 机器人量化（空闲/随机/中等/高手各跑一组）。
- **画布画法的坑**：`DrawRect(…, thickness)` 是**描边**不是填充（match3/survivor
  曾全是空心框）——实心用 `FillRect/FillRoundRect/FillCircle`；Canvas 无多边形
  填充，菱形/三角/六边形用逐行 `FillRect` 扫描线；`FillRadial` 的末参是中心不透明度，
  传 0 什么都不画。
- **皮肤**：`app.UseSkin(...)` 会让 `app.UseCss(...)` 失效——游戏皮肤只用
  `UseCss(<内嵌 CSS 串>)`。HTML 场景里 `<p>/<h1>` 是 Typography 不是 Element，
  按 `is Element` 改字会静默失效；皮肤按钮定高，竖向 padding 会把字挤没——写
  显式 height + 仅横向 padding。GuiHost 标题栏盖住内容顶部约 32px，HUD 从
  `app.ContentTop()` 起排。
- **内嵌资源**：`Canvas.ImageWidth(path)` 只认磁盘，发布后返回 0 致整图跳过——
  用 `CDraw.ImageWidth/ImageHeight(c, path)`（与 BlitImage 同一解析）。
- **GuiHost 只在请求重绘时步进**：动画/提示计时在静止画面会冻结，动画期每帧请求一帧。
- **像素复核（macOS）**：GuiHost 游戏须在 `host.Run` 前
  `host.OnAppCreated((Gui.App a) => Gui.Backend.UiDriver.Enable(a))`（会话在窗口
  显示时启动，`Start` 里启用已晚）；GuiHost 的 `dump pixels` 前必须 `redraw full`，
  否则是全白帧。被其他窗口遮住的 Mac 窗口拿不到显示帧，`redraw full` 永久挂起——
  多个游戏同时截图要用跨进程锁串行（实测 9 个并行代理互相遮挡）；自动暂停在
  自动化脚本运行时应豁免，否则截到的是暂停页。

## 主题档案索引

- 门控渲染、合成契约、世界画布与 HUD 边界、资源内嵌、精灵合批：[game-dev-render.md](references/game-dev-render.md)
- 设计稿界面方案、面板布局缩放、DPI 契约、输入事件、保留树点击排空、登录门、SceneRouter 迁移：[game-dev-ui.md](references/game-dev-ui.md)
- WorkerW 桌面壁纸、GPU 档 3D（NVIDIA 死锁）、移动端与触屏：[game-dev-platform.md](references/game-dev-platform.md)
- github:joyspinch/zan-game 各子系统定式（基础设施/2D 物理/寻路/粒子/资源运行时/音频/Procgen/公共基座/放置挂机/联机/基座引擎体系）：[game-dev-engine.md](references/game-dev-engine.md)
