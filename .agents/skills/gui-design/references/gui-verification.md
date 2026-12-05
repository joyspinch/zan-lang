# GUI 验证定式——截图还原/像素复核/实机操作

> SKILL.md 主干只留收尾自查；验证的逐坑细则与截图还原流程在此。

## 验证

- **延迟生命周期测试须用 `Post` 排队**：`TriggerEvent` 同步执行，验证 owner 释放后的回调应使用 `header.On.Click.Post()`；collapse 修正该测试后实际 17 项断言及正式单 case 重跑通过（50.41 秒），golden 与产品代码未为失败修改。
- **复用页面须退休已排队的旧内容动作**：`UiEvent.Post(sender)` 捕获排队时的 handler，随后 `Remove`/重新绑定不会撤销旧回调；弱 owner 只解决释放，不能防同一页面换内容后误提交。事件 relay 捕获内容代次，处理时核对代次、sender 和当前可见归属。IDE Diff 的换路径、同路径重新暂存回归已证：真实 Down 后先排队内容变更，再 Up，旧 Click 不提交，新 Click 精确一次；不以手调 handler 代替输入。
- **关闭窗口先断开持有回调，清理按 owner 身份限定**：窗口关闭须清掉持有回调以破除 owner 自环；根树与 UiDriver 清理按 owner 身份匹配，不能误清其他窗口。
- **同进程重开窗口按创建寿命隔离退出状态**：退休旧主窗身份，将终止状态绑定该次创建，防止旧退出通知误停新窗口。
  阻塞等待被空唤醒时须在本次返回兑现自身 terminal，保留真实其他窗口事件和外部 WM_QUIT，不能把二者当陈旧唤醒吞掉。
  用真实销毁后重开、等待中关闭、空唤醒及并存窗口事件回归验证；共享消息队列通过不替代具体宿主验收。

- **真实离屏输入按当前 Window.EventSeq 去重与消费**：事件序号取当前窗口的
  `app.window.EventSeq()`，App 暂存、控件去重及输入消费标记必须使用同一窗口局部
  序号；不能读取平台 global 序号，否则离屏注入或其他窗口的事件会让各阶段
  对不上，造成重复处理或吞掉后续输入。验证须走实际离屏窗口事件入口：同一
  事件跨多次渲染只生效一次，新序号的后续字符、按键仍正常生效；多窗口的
  事件不能相互消费。仅直接调用 Change/Click 回调不能覆盖此契约。

- **游戏 HUD 的绘制与输入必须接同一棵树**：宿主须通过 `app.SetRootControl(hud)` 绑定 Visual Tree 输入根，`RenderTree` 自身不接输入。按下命中 Button 的子 Label、由祖先 Button 捕获时，Click 要求按下目标与实际释放命中都属于捕获祖先的子树；捕获仅保证 Up 投递，不能把拖到外部释放判成点击。`OnClick` 行为钩子执行后由 `TriggerEvent` 统一通知一次，钩子里不再重复通知订阅者。已由 `guihost_loop_test` 独立探针验证通过（`GUIHOST_LOOP_OK`），覆盖原四次点击及 disabled、拖外释放、默认/Float 单次通知回归。

- 依赖 Console 输出或 stdout golden 的 GUI 回归编译时显式加 `--subsystem console`；自动选择 Windows 子系统可能正常退出却没有 stdout，本轮样式探针已证。

- **运行期守卫的错误只进 stderr，进程照样退出 0**：除零这类软错误由运行期
  守卫打印到 stderr（并追加 `zan_crash.log`），**退出码仍是 0**——用例"绿"了，
  错误却已经发生（设计器宿主模式窄区除零就是这么溜过去的：IDE 里只留下一行
  stderr，画布照旧刷新，看着像没事）。盯这类错误要用独立门禁脚本把 stderr
  合进输出一并判（`tests/run_gui_no_runtime_error.cmake`），别只比 stdout。
- **设计器宿主模式（IDE 把组件面板/属性面板挂进自己的 dock）下两栏宽度都
  归零**：三栏按比例压缩那句 `side * palW / sum` 的分母就是 0，编辑区一窄
  就除零。宿主模式要**整段跳过**压缩（画布照可用宽度铺满），不能靠"分母
  恒为正"的巧合——非宿主模式两栏才有固定宽度。
- **驱动 IDE 本身（外壳/设计器）要隔离配置**：`ZAN_IDE_CONFIG_DIR` 指到临时目录并
  写入 `lastproject.txt`（工程绝对路径），IDE 启动即打开该工程，不碰用户自己的
  配置；`ZAN_UI_SCRIPT` 指脚本**文件**路径、`ZAN_UI_OUT` 指输出目录。命中区的
  **id 每帧都在变**（WidgetId 每帧分配），要判断"视图换没换"只能比**几何**
  （矩形集合），不能比 id。
- 编译:`zanc <file>.zan --auto-stdlib -o out.exe`(GUI 是 `packages/Zan.Gui` 纯 Zan 源码，随程序编入，没有外部驱动库)。
- 跑起来真实看一眼,截图对照自查清单(截图必须锚定被调试窗口的 PID、按窗口
  截取并先验证再判断);交互(点击/拖拽/键盘)用
  `ZAN_UI_SCRIPT` UiDriver 驱动做可重复流程,不要手点一次就算完。
- **外壳与换肤改动按完整窗口验收**：局部抽屉或控件通过后，仍须逐套查看含标题栏、主内容、工具区和状态栏的整窗截图，并操作缩小、恢复、换肤往返及关键命令。几何断言覆盖内容客户区、文字与按钮不重叠；像素断言区分透明阴影带与不透明内容基底。局部像素通过不能证明整窗主次、边界与可操作性正确。
- **命令验收包含启用条件**：菜单的完整可见集合与合法输入端点分别断言。依赖工程、选区或登录状态的禁用项须保留展示且拒绝执行；切换到满足条件的真实状态后，再验证全部启用项可点击。不能把禁用项排除输入树误判为丢失，也不能为测试通过放开业务门限。
- **窗口状态变化后须等待稳定画面再验收**：`IsZoomed` 为真或客户区尺寸改变只证明 OS 已响应，不代表 DWM 过渡结束或应用已完成 Resize → 布局 → Canvas → Present 新帧。
  设定总超时，在期限内连续采样同一窗口，确认客户区几何与目标区域画面稳定后，检查最大化后新增区域的背景、右缘标题按钮及正文布局：背景铺满新客户区、按钮贴合新右缘、正文按新尺寸排布。
  OS 状态或固定延时均不能单独判通过；超时保留样本并报告未通过，不能凭过渡截图归因布局缺陷。
- **判读像素前先核对产物时间戳**:`dump pixels x.png` 写出的**就是原始像素**
  (24 字节头 + RGBA,不是 PNG);自己另存的 `.raw` 副本下一轮不会被覆盖,
  手里那份就成了**上一轮的旧画面**——拿旧文件判读会把「已修好的」当成还在,
  或把「旧缺陷」当成新问题(坑出处:为一个 14:59 的旧截图追了 40 分钟,
  结论全错)。规矩:只读本轮 driver 直出的文件,判读前看 mtime 与尺寸,
  转换副本用带时间戳的新名字,别覆盖同名。
- UiDriver 只绑进程里第一个 App:ChildWindow 里的树驱动不到。要端到端
  驱动子窗口界面,拆成 View 控件(真实整棵树)+ 薄 ChildWindow 壳
  (`SetRoot(new View, null)`):探针把 View 挂进主窗口驱动全部交互,
  生产路径仍走子窗口壳,两边同源(微信模板通讯录管理窗,。
- **多窗口端到端验证用真实 Win32 点击驱动,别硬掰 UiDriver**:登录窗
  (独立泵)→主窗这种多窗口流,UiDriver 绑在第一个 App 上驱动不到主窗;
  改用 Win32 层驱动(SetCursorPos+mouse_event 客户区坐标+标题栏高度
  修正、PrintWindow 按 hwnd 截图、Stop-Process 收尾),打字走
  **剪贴板粘贴**(Set-Clipboard+^v)——机器只有中文 IME 时 SendKeys
  会把 "admin1234" 组成 "admin安德敏234"。粘贴中文文本的进程管道
  (bash→powershell)按 GBK 显示乱码是**终端显示问题**:
  `乱码.encode('gbk').decode('utf-8')` 还原后与服务端存储 byte 级比对,
  别当成输入 bug 修。
- **Win32 截图与点击统一物理坐标**：外部验证线程先设置 DPI awareness，再查询目标
  hwnd 的矩形和 DPI；`PrintWindow` 的设备像素与虚拟化矩形混用会截掉右侧并错点。
  按钮验收同时检查像素、最终几何和真实动作，进程退出成功不能证明按钮可见。
- **容器测量复用排布的盒模型**：CSS padding/gap、子项声明尺寸与 margin 必须同时进入
  intrinsic measure；按测得高度排布并断言末项仍在父内容区内，覆盖重复测量和随后显式设尺寸。
- **运行期文档使用真实装载入口**：约定式窗口调用 `Show()`；已有
  App 的页面调用 `Gui.Html.Load(app, html, handlers, baseDir)`，再挂到
  父树。没有生成的 AppHtml.Css/Build；CSS 单位与根高度按本文布局规则核对。
- **HUD 根按 CSS 排版**：满屏 HUD 用 Flex 列，中间层声明
  `flex-grow: 1; min-height: 0`，顶部/底部条 `flex-shrink: 0`；
  不使用 `data-dock` 或数字 dock 作为运行时停靠指令。
  用 UiDriver 布局树核对实际矩形，不能从旧停靠推导当前行为。
- **窗口与内容面板贴边纪律与圆角状态契约（Window Margin & Corner Invariant）**：
  ① 桌面窗口根节点（`body` 与 `.designroot`）默认必须 0 外边距与 0 内边距、100% 贴边撑满客户区；留白应由具体业务卡片/内联布局显式决定，根节点绝不强行内缩，禁止机械带出浏览器的 `body { margin: 8px }` 导致主界面悬空漏边；
  ② 通用容器/面板（`panel`）默认必须直角透明无内边距（`border-radius: 0; padding: 0; box-shadow: none`），填满窗口（Flex 增长项）时天然贴合无缝咬合；只有明确声明为展示卡片的独立部件（`card` / `panel.card`）才带圆角与投影，禁止普通面板默认带圆角导致贴边时四角切开漏底；
  ③ 窗口圆角与最大化状态严格联动：最大化（`SIZE_MAXIMIZED`）时铺满全屏，DWM 与异形遮罩必须自动取消圆角（直角平铺），防止屏幕四角漏出桌面背景；从最大化还原（`SIZE_RESTORED`）时必须完整恢复原本的圆角与阴影规格，严禁单向破坏不可逆。
- **自由画布动态像素标尺系统（Dynamic Pixel Rulers）与视口投影**：
  设计器画布支持视口平移（ox/oy）与光标中心缩放（psMilli）时，屏幕物理像素与文档设计逻辑像素（fx/fy/fw/fh）
  动态映射。顶部与左侧动态标尺必须依据逻辑逆映射 `minLx = (inX + rThick - ox) * 1000 / psMilli` 循环发射，
  并根据缩放档位阶梯自适应主副刻度步长（>=140% 为 50px/10px，<=50% 为 200px/50px，常规为 100px/20px），
  副刻度短线、主刻度长线带像素值标签。标尺需双向联动：主选中控件在标尺对应轴向投影半透明高亮跨度区间，
  鼠标光标所在像素线上于标尺槽内绘制高亮指示游标线（Cursor Indicator），实现专业级的像素距离感知反馈。
- **按固定间隙均匀重排（Uniform Gap Distribution）必须解除旧约束**：
  多选组件进行水平或垂直排版时，经典“水平均分 / 垂直均分”仅平分首尾组件间的剩余空间，无法满足设计系统
  对固定档位间距（如 8px / 12px / 16px）的一键重排需求。实现按固定间距重排时，首个元素作为起始锚点，
  后续元素在写入新坐标前必须先解除旧约束（`DesignMakeFloat(f)`），并在累加前一项实际渲染宽高（`LayoutW()` /
  `LayoutH()`）与指定间距 `gapPx` 之后写入 `f.fx`/`f.fy` 并重声明矩形（`DesignDeclareRect(f)`），确保在不同盒模型
  或内联尺寸下均保持严格像素级间距一致。
- **自由画布辅助参考线（Canvas Guide Lines）的标尺拖出交互与智能磁吸优先**：
  设计器支持标尺后，辅助参考线是从标尺直接延展的一等公民排版辅助工具。从顶部标尺（Y轴）或左侧标尺（X轴）
  按下拖出时，需实时以逆投影逻辑像素计算位置并在光标旁展示坐标浮层（Tooltip，如 `X: 120px`）；
  拖回标尺或拖离视口松开时自动删除对应参考线。在移动或拉伸组件的磁吸计算（`FreeSnapLines`）中，
  参考线坐标必须作为一等公民候选线并入，使得组件边缘与中轴线能够精准吸附到参考线上，实现工业级排版手感。
- **多选外包围盒统一变换（Multi-Selection Bounding Box & Group Transform）与等比约束**：
  自由画布多选时，单个组件再分别展示 8 个手柄会导致视觉重叠、手柄密集错乱且无法整体拉伸。
  规范做法是：多选时各子控件仅保留高亮选中边框，在外部统一计算多选最小包围盒（`GetMultiSelWorldRect`），
  仅由外包围盒发射 8 个外角/边缘控制手柄并附带顶部徽标（如 `3 项  240 × 120 px`）；
  拉动外手柄时记录全部成员初始相对坐标（`MultiResizeItem`），按总宽高变化率（`newW / origW`, `newH / origH`）
  同比例拉伸并重新映射每个成员的 `fx/fy/fw/fh`（按住 Shift 键时角手柄严格按宽高比等比约束）。
- **大纲树图层管理工具条与容器状态显式化（Outline Tree Toolbar & State Badges）**：
  当窗口文档包含深度嵌套的容器（Card/Tabs/Panel）或大量浮动/停靠组件时，画布容易出现层叠遮挡无法点击选中的问题。
  大纲树（Outline Tree）必须作为一等公民图层管理器：在树视图顶部配置紧凑快捷工具栏（上移一层 ▲、下移一层 ▼、
  锁定/解锁 🔒、删除 ✕、全部展开/折叠 +/-），免除繁琐的右键菜单跳转；在树节点标签上显式标注停靠方向（如 `[Top]`、`[Fill]`）、
  浮动状态（`[Float]`）、锁定状态（`[🔒]`）以及当前接收新加入控件的容器（`[★ Active]`），提供一目了然的层级与状态反馈。
- **键盘方向键微调（Nudging）与容器相对坐标纪律**：
  在设计器中使用方向键进行像素微调时，严禁使用组件绝对渲染坐标（`LayoutX()` / `LayoutY()`）进行累加后直接写回 `fx`/`fy`，
  因为嵌套在容器内的子组件 `fx`/`fy` 必须始终保持相对于父容器内部的局部坐标；直接累加绝对渲染坐标会导致组件跳变瞬移出父容器。
  正确做法是以局部坐标 `f.fx + dx` / `f.fy + dy` 进行增量偏移，并在微调时自动调用 `DesignMakeFloat(f)` 解除流式/停靠约束、
  `DesignDeclareRect(f)` 持久化至设计文档。步长设定遵循标准规范：常规方向键 1px 像素级微调，Shift + 方向键大步长（8px 或网格尺寸），
  Alt + 方向键按相同步长微调组件尺寸（`fw`/`fh`），并同步作用于全部多选未锁定组件。
- **多选对齐与统一尺寸（Alignments & Make Same Size）的局部坐标与约束解除**：
  设计器中对多选组件做对齐（左/右/顶/底/居中）时，基准虽然是主选中项的全局逻辑坐标（`DesignWorldX(sel)` / `DesignWorldY(sel)`），
  但写回各从属组件时，必须减去目标所在容器的编辑原点偏移（`f.fx = targetWorldX - this.DesignEditOriginX(f)`），
  切忌直接把绝对渲染坐标 `LayoutX` 赋给 `fx`，否则嵌套容器内的组件将发生跳变脱离父容器；
  在执行“等宽”、“等高”或“等尺寸（宽高同时匹配）”时，必须自动调用 `DesignMakeFloat(f)` 解除流式/停靠约束，
  并调用 `DesignDeclareRect(f)` 持久化进设计文档（`designSource`），避免重载后尺寸丢失。
- **F2 原地快捷重命名（Inline Rename HUD）的视口组件自适应锚定**：
  原地重命名浮层绝不能简单固定在设计器视口/画布的静态绝对位置（如固定在左上角），而应在每帧渲染覆盖层（`RenderDesignOverlay`）
  中实时缓存主选中项在视口中的屏幕几何（`lastSelViewRect`）；原地重命名浮层动态计算并水平居中锚定于组件上方，
  遇到视口顶部边界时智能翻转至组件下方，并对视口边缘做严格钳制，提供就地编辑的自然交互，并配合确认/取消双操作与回车/Esc 响应。
- **画布缩放重置与视口自适应归位（Zoom Reset & Fit to Window Viewport Reset）**：
  在设计器中提供 100% 原始缩放（`Ctrl+0`）和适应窗口（`Ctrl+1` / `Fit to Window`）时，不能仅仅更新缩放比例 `winZoom`，
  必须同步重置抓手平移偏移量（`freePanX = 0; freePanY = 0;`）。如果只改缩放比例而保留旧平移量，会导致画布内容缩放后飞出当前视口，
  用户需要再次盲目拖拽抓手寻找设计内容。重置平移量后能确保设计窗口瞬间精确居中于当前工作区。
- **多选批量属性编辑与高频批处理（Multi-Select Batch Inspector & Quick Actions）**：
  在多选状态下，属性检查器必须显式展示多选批量编辑提示卡片（表明当前已选 N 项，尺寸、内外边距与定位修改将批量同步），
  并提供高频批量操作工具栏（批量切换锁定/解锁、一键清空外边距、一键清空内边距、批量切换流式/浮动），
  彻底消除多选时用户对“改动是否会生效到其他项”的不确定性，提升工业级排版与样式批量微调效率。
- **组件创建副本（Duplicate）的局部坐标与批量克隆纪律**：
  在实现 Ctrl+D（Duplicate 创建副本）时，严禁使用组件绝对渲染坐标（`LayoutX() + 16`）赋给新组件局部坐标 `fx`，
  否则父容器内部组件会跳出容器飞出视口；必须严格基于原组件局部坐标 `orig.fx + 16`、`orig.fy + 16` 进行偏移。
  同时，当处于多选状态时，Ctrl+D 必须支持多选整组批量克隆（保留各组件父级归属与相对坐标），并将克隆出的一组新组件设为新的选中组，
  支持无缝连续克隆排版。
- **多选成组与解组的公共宿主归属与矩形声明纪律（Group & Ungroup Container Scoping）**：
  对多选组件执行成组（`GroupSel` / `Ctrl+G`）时，若所有子项来自同一公共父容器（`commonParent`），新生成的包装 Panel 必须归入该父容器（`commonParent.kids.Add(grp)`），局部坐标直接基于其局部几何运算；若跨容器才折算世界坐标提升至根窗口。解散成组（`UngroupSel` / `Ctrl+Shift+G`）提取子组件时，必须正确折算偏移并对所有子项与新容器调用 `DesignDeclareRect`，确保修改完整持久化到源码，杜绝重载后层级倒流或坐标归零。
- **左侧面板即时搜索过滤框（Palette / Outline Quick Filter）的常驻呈现**：
  拥有庞大组件库与大纲树的设计器左侧面板，必须在顶层 Tab 下方常驻即时搜索输入框（`filterInput`），联动树视图的 `WithFilter` 机制，支持输入拼音/英文/汉字关键字（如 "button", "table", "tab", "按钮"）毫秒级过滤匹配项，避免用户在几十个折叠分组中反复翻找。
- **大纲树节点激活重命名与状态栏实时几何指示（Outline Activation & Status Live Geometry）**：
  设计器中组件大纲树（`TreeView`）应挂载 `OnActivate` 回调：当用户在已选节点上再次点击或回车激活时，即时就地触发 F2 原地重命名（`StartInlineRename`），免除用户在树节点与右键菜单之间往返切换。同时，底部状态栏应动态显示当前选中组件（或根窗口）的实时逻辑位置与宽高（如 `'btnSave' [120, 80  100×32]`），并在多选时标注附加项数，为像素微调和对齐校验提供毫秒级直接反馈。
- **设计器双击防误跳代码机制**：共享输入层负责有效主键 Click、双击时间与
  位移容差、拖拽/取消排除；画布只消费本次 `e.isDoubleClick` 与 `e.modifiers`，
  不再维护另一套计时、坐标或组件点击历史。文案编辑、组件打开与显式代码导航
  按“设计器画布双击与代码跳转防误触机制”选择，容器与静态展示项不自动跳代码。
- **全流式排版高度自动撑满（Fill Remaining Height）一键快捷动作**：
  在全流式（Flex/Flow）布局下，组件撑满剩余高度的规范语义是 `position = 0`、`flexGrow = 1` 且 `fh = 0`（由弹性主轴自动分配撑满余量空间）。
  若仅提供抽象的 `flexGrow` 整数输入，用户极难联想到高度填满需要将固定像素高度置 0。
  工业级设计器必须在属性检查器（单选流式组件与多选批量编辑卡片）中直接提供显式的 `[ ↕ 自动撑满高度 (Fill) ]` 与 `[ 0 内容自适应 (Auto) ]` 快捷动作，
  并在 Height 属性提示中清晰注明，一键消除认知障碍。
- **画布多选外包围盒常驻悬浮排版与尺寸统一工具条（Quick Align & Size HUD）**：
  在可视化画布中多选组件后，用户最高频的排版操作是对齐、均分间距与统一尺寸。若强制用户每次都要在右侧属性面板或右键菜单中寻找这些命令，操作路径过长且割裂视线。
  规范做法：在多选外包围盒（`RenderMultiSelBounds`）顶部（视口越界时自适应置于底部）常驻渲染半透明微型悬浮排版工具条（HUD），集成完整 10 键排版矩阵：
  1. 四向对齐：`[ ⇤ 左对齐 | ⇥ 右对齐 | ⤒ 顶对齐 | ⤓ 底对齐 ]`；
  2. 均分分布：`[ ⇋ 水平均分 | ⇅ 垂直均分 ]`；
  3. 规范间距重排：`[ ⇹ 水平 8px 间隙 | ⇳ 垂直 8px 间隙 ]`；
  4. 尺寸统一：`[ ↔ 等宽 (Match Width) | ↕ 等高 (Match Height) ]`。
  无需往返属性表，多选组件一键就地完成对齐、分布、间距和尺寸规范化。
- **自由画布跨容器拖拽重排与吸附高亮（Container Reparenting & Drop Feedback）**：
  在自由画布拖拽移动组件时，用户常需要将组件移入某个 Panel/Card 容器，或从子容器拖出提升回窗口根层。
  规范做法：
  1. 拖拽过程中动态探测指针下方的承载容器（排除自身及其所有子树，防止循环嵌套）；
  2. 目标容器实时给予半透明高亮填充、外边框及浮动徽标（如 `"↳ 移入容器: Panel1"`），拖出容器至根层时高亮画布边框并展示 `"⇪ 移回窗口根层"`；
  3. 鼠标松开（Drop）时自动更新父子归属（`pc.kids.Remove` 与 `cont.kids.Add` 或 `fields.Add`），并以新宿主原点精准折算相对逻辑坐标 `DesignDeclareRect`，保证绝对视觉位置无缝承接。
- **容器专属排版快捷工具栏与常用间距档位（Container Quick Layout & Gap/Padding Presets）**：
  当用户选中容器类组件（Panel, Card, GroupBox 等）时，排版流向与间距是核心高频属性。
  若将流向（`flexDir`）、间距（`gap`）和内边距（`padding`）淹没在冗长抽象的属性网格中，用户需要反复翻找并手动输入数字。
  规范做法：在属性检查器顶部常驻容器排版快捷卡片，集成「⬇ 纵向 (Column) / ➔ 横向 (Row)」单选切换，以及 Gap（0, 4, 8, 12, 16）与 Pad（0, 8, 12, 16, 24）常用规格一键快捷按钮，配合撤销记录与实时重绘，实现秒级排版定型。
- **智能 Alt 测距之父容器内缩四周边距（Alt Parent Inset / Padding Guides）**：
  按住 Alt 测量组件间距时，除两个独立组件之间的间距连线外，当光标悬停在空白处或父容器上时，应自动测量当前选中组件到其父容器（或根窗口）四边（Top, Bottom, Left, Right）的内缩距离，
  并绘制高亮参考边框与带像素数值的半透明数字徽标。这与 Figma/Sketch 行业标杆体验无缝对齐，消除目测与心算容器边距的成本。
- **常用界面骨架复合模板（Starter Layout Presets）**：
  从零拼凑容器层级、手动配置工具条 Dock.Top、状态栏 Dock.Bottom 以及主工作区 Flex.Fill 是界面设计初期的主要心智负担，且极易因手动设置疏漏导致浮动遮挡或无法自动撑满高度。
  工业级设计器应在画布右键菜单（空白处与容器节点）及快速插入（Quick Insert Ctrl+I）中提供常用骨架复合模板一键生成能力：
  1. **经典主窗口骨架 (Classic App Skeleton)**：置顶 ToolStrip (Dock.Top) + 主工作区 (Dock.Fill / Flex.Fill) + 状态栏 (Dock.Bottom)；
  2. **左右双栏工作台 (Split Workspace)**：外层 Fill 容器 + 左侧导航栏 (Dock.Left, 宽220) + 右侧主工作区 (Dock.Fill)；
  3. **标准水平表单行 (Standard Form Row)**：横向流式行，内置 80px 标题标签 + 自动撑满余量输入框 (Fill) + 确认按钮；
  4. **对话框底部操作栏 (Dialog Action Buttons)**：底部容器 (Dock.Bottom)，横向靠右居中排布标准规格的「取消」与「确定」按钮。
  一键生成完整规范的父子结构、停靠边、弹性填充、内外边距与间隙，从根本上杜绝布局畸变并提升排版效率。
- **单选组件对齐到父容器（Align to Parent）与一键全选同类组件（Select All of Same Type）**：
  1. **单选对齐到父容器**：在自由排版或混合布局中，单选单个组件在父容器内的居中与贴边（水平居中、垂直居中、靠左/靠右/靠顶/靠底）同样属于高频操作。若右键菜单仅在多选时展示对齐选项，单选时完全隐藏，用户将被迫手动计算坐标或拖拽对齐，极易出现 1~2px 视觉漂移。规范做法是在单选右键菜单中提供「对齐到父容器」系列命令（`Align to Parent: Center H / Middle V / Left / Right / Top / Bottom`），自动抓取父容器内容矩形（`DesignContentRect`）并贴边/居中；
  2. **一键全选所有同类组件**：用户经常需要对同一类组件（如所有 Button、所有 Input）进行批量尺寸统一或样式调整。单选右键菜单中提供「全选所有同类 (Select All of Type: X)」，递归遍历整张文档或容器树将所有同类组件自动加入多选组（`freeExtra`），无缝衔接 HUD 10 键排版或属性批量修改。
- **流式布局键盘流与同级兄弟调序（Reorder Sibling via Ctrl+Arrow）**：
  在自由画布和流式排版中，方向键在绝对定位模式下用于微调像素位置，但在流式模式（Flex / `position == 0`）下由于视觉位置完全由兄弟节点顺序决定，纯像素位移无效且用户无任何反馈。
  规范做法：
  1. 全局支持 `Ctrl + ↑ / ←`（向前调序一位 `MoveSel(-1)`）与 `Ctrl + ↓ / →`（向后调序一位 `MoveSel(1)`），并在右键菜单中提供「同级调序: 向前移动一位 / 向后移动一位」与快捷键指南说明；
  2. 在流式模式下，普通按方向键（无 Ctrl、无 Alt）直接作为顺应文档流方向的同级前后调序，杜绝“按了按键毫无反应”的体验断层。
- **多选对齐与尺寸统一之基准项（Key Object / Anchor）视觉辨识**：
  多选组件执行对齐（居左/居中/居右/居顶/居底）或尺寸统一（等宽/等高）时，算法必然以某一个组件为基准锚点（主选中项 `sel`）。
  若画布上所有多选组件外边框完全相同，用户无法预知究竟以谁为基准，导致对齐方向与预期偏离。
  规范做法：在多选绘制（`RenderDesignOverlay`）中，对主选中项（`sel`）绘制双层高亮边框并显示醒目的 `[基准]` / `[Key]` 角标徽标，与其他附加项清晰区隔，使用户在点击 HUD 工具条时对锚点一目了然。
- **容器内流式拖拽精确定位与插入指示线（In-Container Insertion Indicator & Precise Drop）**：
  在自由或流式排版中，当用户将组件从工具箱拖入已有的容器（Panel, Card 等）或在容器间移动时，若仅将容器整体高亮并将新组件生硬地追加（Add）到容器末尾，用户无法控制组件在兄弟元素中的相对次序。
  规范做法：
  1. 探测宿主容器的流向（横向 Row / 纵向 Col）；
  2. 动态比较光标指针坐标与容器各子节点的视觉包围盒中轴位置，实时计算精准的插入插槽索引 `dropIndex`；
  3. 在相邻两个子组件之间绘制高亮端点指示线（带左右/上下端点凸起提示）；
  4. 在鼠标释放（Drop）时直接调用 `kids.Insert(dropIndex, item)` 精确插槽落位。
- **属性检查器常用尺寸规格快捷档位（Quick Size Presets Card）**：
  高度 `H` 与宽度 `W` 是组件最频繁调整的物理几何属性。若强迫用户每次双击 PropertyGrid 文本框手工输入纯数字，操作成本高且极易违背设计系统的基线网格。
  规范做法：在属性面板顶部常驻紧凑的尺寸规格卡片：
  1. 高度 `H`: 提供常用的 `[Auto: 0]`, `[24]`, `[28]`, `[32]`, `[36]` 档位快捷切换；
  2. 宽度 `W`: 提供常用的 `[Auto: 0]`, `[80]`, `[120]`, `[160]`, `[200]` 档位快捷切换；
  3. 配合撤销事务记录、当前规格按钮高亮与即时重绘，消除重复手工输入成本。
- **Shift 拖拽正交轴向平移锁定（Orthogonal Axis Constraint via Shift+Drag）**：
  在自由画布上拖拽移动组件时，人工手部移动很容易伴随微小颤动或斜向漂移。
  规范做法：检测 `Shift` 修饰键，计算 X 与 Y 轴的相对位移绝对值，保留位移较大的一侧为主平移方向，将另一轴位移严格置零，实现纯水平或纯垂直的正交锁定移动，配合状态栏明确提示（如 `Shift: 锁定水平平移` / `Shift: 锁定垂直平移`）。
- **Alt+拖拽就地克隆副本并连续平移（Alt+Drag Clone on Move）**：
  在需要快速排列多个相同或相似组件（如一系列并列按钮、数据列标签）时，传统的先 Ctrl+C / Ctrl+V 再拖开操作割裂视线。
  规范做法：在拖拽产生真实位移时检测 `Alt` 键，原地克隆当前选中项（或多选组），将新副本直接无缝切换为当前拖拽对象继续移动，松开鼠标时原组件保持不动、新组件已在目标位置就绪。
- **画布双击智能区分原地编辑显示文本与后台代码跳转（Double-Click Inline Text vs Code Navigation）**：
  在可视化画布中，用户快速双击或连击组件时，过去曾无差别触发跳转后台代码（`RequestOpenCodeBehindHandler`），导致焦点丢失，且无法直观修改按钮/标签文案。
  规范做法：
  1. 双击时优先通过 `HasDisplayText(sel)` 判定是否为带有界面展示文本特性的组件（如 Button, Label, Checkbox, Radio, Title 等），若有则就地激活 F2 原地编辑浮层（`StartInlineRename`），自动聚焦输入框并全选文案；
  2. 代码后置事件导航须由本次 Click 快照的 `Modifiers.HasCtrl(e.modifiers)` 或属性面板“定位代码”显式触发；不能因控件没有展示文本就自动跳转。`compRef` 的组件设计稿打开走独立组件入口。
- **流式组件拖拽保护与容器内精准插槽调序（Flow Drag Preservation & In-Container Slot Reordering）**：
  在自由画布或混合排版模式下，过去 `DesignBeginMove` 曾无差别对所有拖拽组件调用 `DesignMakeFloat`，导致在流式容器或流式表单里的组件一拖动就被破坏性降级为浮动绝对定位（`position = 1`），不仅破坏 Flex 流式自适应特性还会引发图层遮挡；同时，在同容器内拖拽松手时因 `pc == cont` 判定直接 `continue` 跳过，无法通过拖拽进行子项排序。
  规范做法：
  2. 拖拽悬停于容器上方时，始终激活 `FlowDropTarget` 探测流向与子节点包围盒，实时渲染插入线；
  3. 松手 `FreeReparentSel` 中识别同容器内部拖拽（`pc == cont`），结合 `dropIndex` 实现 `kids` 精确插槽调序，无论在容器内还是跨容器均完美保持流式属性。
- **属性检查器多选批量外边距与内边距档位矩阵（Batch Margin & Padding Matrix in Inspector）**：
  在多选批量编辑卡片（Batch Editing Card）中，集成 Row 2 外边距 `Mg (px)` 与 Row 3 内边距 `Pad (px)` 快捷档位矩阵（0/4/8/12/16/24px），使选中的多个组件能够一键批量统一并规范外边距与内边距，配合高亮按钮与实时重绘，消除逐个反复修改的机械重复。
- **全局快捷键均分分布与撤销/重做语义动作跟踪（Global Distribution Shortcuts & Semantic Undo Action Tracking）**：
  1. 全局支持 `Ctrl+Shift+H`（水平均分）与 `Ctrl+Shift+V`（垂直均分）快捷键，无缝衔接多选排版流水线；
  2. 撤销/重做系统（Undo/Redo）维护动作语义栈（`undoActionStack` / `redoActionStack`），在压栈时同步记录具体操作类型（如“对齐组件”、“水平均分”、“批量外边距”、“锁定/解锁”等），撤销或重做时在状态栏精准呈现具体操作描述与剩余步数，并在工具栏按钮上展示实时步数徽标，消除心智盲区。
- **外壳控件智能默认Dock停靠与检查器停靠矩阵（Smart Docking on Creation & Quick Dock Matrix）**：
  在自由或混合排版中，外壳控件（ToolStrip, StatusBar）如果被默认赋予绝对浮动坐标（Float），后续添加的流式容器（Panel, Form, GroupBox）会从 (0, 0) 开始排版并将工具条覆盖遮挡。
  规范做法：
  2. 属性检查器单选排版卡片常驻提供 `Dock: [None 0] [Top 1] [Bot 2] [Left 3] [Right 4] [Fill 5]` 胶囊切换按钮矩阵，一秒在常用停靠与铺满余量间切换，并自动同步坐标与重算布局。
	- **大纲树同级调序方向与视图闭环联动（Outline Sibling Reordering & Immediate Refresh）**：
	  在组件大纲树（Outline TreeView）等纵向层级树视图中，列表物理索引为从上至下（第 0 项在最顶部，第 Count-1 项在最底部）。
	  规范做法：
	  1. 大纲树工具条中 `▲`（向上移动）应对应兄弟列表索引减 1（`MoveSel(-1)`），`▼`（向下移动）对应索引加 1（`MoveSel(1)`），与树节点在视觉列表中的物理位移直觉严格保持一致；
	  2. 触发调序、锁定/解锁或删除后，必须立即触发 `EnsureOutline()` 与 `RequestRedraw()`，使大纲树节点物理顺序与高亮焦点无缝跟随，杜绝视图滞后或焦点跑偏；
	  3. 大纲树激活双击（`OnActivate`）时智能区分容器与展示组件：具备文本属性的控件直接呼出原地编辑框，非文本控件与容器避免误弹重命名浮层。
	- **设计器持久化与尺寸微调之布局模式保护（Layout Mode Preservation in DesignDeclareRect & Resize）**：
	  过去 `DesignDeclareRect` 曾错误硬编码 `position = "1"` 与 `dock = "0"`，导致任何通过检查器修改属性或微调尺寸的流式/停靠组件，一被持久化或刷新就强制降级为绝对浮动（`position = 1`）；同时 `DesignMakeFloat` 在调整尺寸手柄时也无差别将流式组件降级为浮动。
	  规范做法：
	  2. `DesignMakeFloat` 在检测到组件为流式（`f.position == 0`）时，拖动手柄调整尺寸仅更新 `fw/fh` 推荐像素，保留 `position == 0` 流式属性，绝不强行降级为绝对浮动；
		  3. 画布右键上下文菜单（`CanvasMenuLabels` & `HandleCanvasMenu`）同步完备集成 `Dock`（Top/Bottom/Left/Right/Fill/None）与 `Flow: Fill Height`（撑满剩余高度 `flexGrow=1, fh=0`）/ `Flow: Auto Height` 一键命令，消除全流布局填满高度的心智门槛。
	- **设计器右键上下文菜单（ContextMenu）精简规范与事件防穿透门控**：
	  对标工业级 IDE（如 Visual Studio 设计器规范）：
	  1. 上下文菜单项数必须精简克制（单选 10~15 项，多选 15~18 项，空白根 8~10 项），严禁将模板插入、底层排版流等杂项平铺进右键菜单导致菜单高达上千像素溢出屏幕被截断；
	  2. 通用 ContextMenu 必须标准化识别 `"-"`、`""`、`"---"` 分隔线，制表符 `\t` 或双空格后的快捷键（accel）必须自动剥离并两端右对齐渲染，单项行高不低于 26px 并配备悬停圆角底衬，确保留白舒适；
	  3. 裸指针事件防穿透门控：设计器画布、绘图区等直接读取底层裸事件（`app.EventKind()`、`mouseX`、`mouseY`）的组件，当存在浮层弹窗、ContextMenu 或帮助浮层时，必须建立联合锁定门控（`locked = BigEditorOpen || canvasMenuOpen || quickInsertOpen || keymapHelpOpen`），并在鼠标抬起（`EventKind == 3`）、双击跳转、标尺拖拽等关键路径全量施加 `!locked` 门控，彻底封死在菜单项上点击时穿透到底层画布篡改组件或误跳代码的历史顽疾。
		- **属性检查器窄面板下密集按钮网格排布（Inspector Grid Adaptability in Narrow Panels）**：
		  在属性检查器（宽 200~300px）中，当操作选项多于 4 项时（如 Dock 的 6 种停靠方式：None/Top/Bottom/Left/Right/Fill），严禁在单行硬塞 6 个按钮导致文字严重截断挤压与视觉畸变；规范做法是拆分为标准 3+3 两行等宽网格排布，垂直与水平间距遵循 4px 阶梯，行高宽裕舒适，彻底根治窄面板下按钮变形的顽疾。
		- **无边框窗口边框拖拽手势与客户区光标切换纪律（Border Resize Cursor vs Client Cursor Synchronization）**：
		  无边框自定义窗口通过 `WM_NCHITTEST` 将边缘映射为系统缩放手柄（HTLEFT/HTRIGHT/HTTOP/HTBOTTOM 等）时，系统底层会在鼠标经过边缘时由 `DefWindowProcW` 派发 `WM_SETCURSOR` 自动设置调整大小光标（双向拖拽手势）。
		  若光标进入窗口客户区（`HTCLIENT`）后仍残留拖动手势，典型根因有二：
		  1. `WM_SETCURSOR` 捕获到 `HTCLIENT` 时直接 `return 1` 但未调用 `SetCursor`，导致 Win32 维持上次的光标手势；
		  2. 底层应用层缓存了 `currentCursorKind`（如进入边框前本就是 0 默认箭头），鼠标回客户区后 App 再次设置 0 被 `kind == currentCursorKind` 短路跳过，系统 API 从未被触发。
		  规范做法：
		  1. 状态双轨分离：分离 `desiredCursorKind`（应用期望的目标光标）与 `appliedCursorKind`（Win32 实际生效的光标）；
		  2. 非客户区失效标记：在 `WM_SETCURSOR` 处理中，当 `hit != HTCLIENT`（鼠标在非客户区时），将 `appliedCursorKind` 标记为 `-1`（失效），放行给系统设置拖拽光标；
		  3. 客户区即时重置：当 `hit == HTCLIENT` 时，立即无条件调用 `SetCursor(CursorHandleOf(desiredCursorKind))` 并更新 `appliedCursorKind` 返回 1，使光标在跨过边框的第一时间恢复默认/目标光标，消除滞留延迟。

	- 跑 GUI 程序别用 `Start-Process -WindowStyle Hidden` 启动:STARTUPINFO 的
  SW_HIDE 会传给子进程,Zan 窗口创建即隐藏、事件循环立刻返回,症状像
  "窗口创建失败/进程秒退";这次被它带偏,顺着去查机器环境半小时。直接
  `Start-Process exe` 本体,要静默就最小化到任务栏。

- **离屏像素用例与开合动效（2026-12 起）**：弹层（popover/datepicker/colorpicker/select/`.menu-pop`）、
  `card.modal-surface`、`panel.drawer-surface.from-*`、`message` 轻提示带 CSS 入场关键帧（150–240ms，
  不透明度从 0 起），Tooltip 120ms 淡入、CollapseItem 200ms 高度展开、Input 光标 530ms 闪烁。
  冻结时钟后**打开当帧取样会拿到透明/未展开**：要么 `FreezeAnimClock(t + 400)` 再渲一帧，要么只验几何时
  `app.reducedMotion = true`（一律直接落终态、光标常亮）。逐帧断言中间帧的写法见
  `tests/gui/overlay_motion_test.zan`、`tests/gui/visual_transitions_test.zan`。
- **控件样式类型看 `StyleType()`，不是构造参数**：`base("message")` / `InitControl(n)` 的字符串是控件
  `name`；样式选择器类型名来自 `StyleType()`（默认取类名小写）。自定义 Control 想吃 `message {}` 规则
  必须 `override string StyleType() { return "message"; }`，否则 `Box(app).bg == 0`、表面什么都不画。
