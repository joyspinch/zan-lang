# 视觉质感、光学细节与微交互编排（gui-design 附册）

> **超越“工整不重叠”，把界面做到顶级设计工程水准。** SKILL.md 守住对齐与合规底线；本册管几何光学、信息降噪、物理动效手感与非正常态体验。每条规则均基于 `Zan.Gui` 真实令牌与 `Gui.Animation` / `base.css` 能力，可直接落地。

---

## 一、光学几何与表面质感（Optical Geometry）

### 1. 同心圆角法则（Concentric Radii）
- **动作**：容器内嵌子卡片、输入区或按钮时，严格满足 **`外圆角 = 内圆角 + 内边距`**（按 `--radius-*` 阶梯取最近似值）；若外容器 `padding: var(--padding-medium)`（12）配 `border-radius: var(--radius-large)`（12），内嵌子件必须退回 `--radius-small`（4）或直角，禁止内外同时套 `--radius-large`。
- **理由**：同半径嵌套会导致四角出现“外紧内松”的视觉月牙空隙，破坏面板的精密加工感。
- **边界**：仅对带明显背景填充或边框的嵌套可视盒生效；无底无框的透明流式容器无需设圆角。

### 2. 光学居中与比例平衡
- **动作**：单图标钮内的不对称方向字形（播放三角 ▶、右箭头、折角 chevron）与 `Badge`/数字胶囊，视觉重心优先于几何边界框（必要时预留 1–2px 视觉偏移或收紧单侧字距）；常规文字按钮保持**水平内边距 ≥ 1.4 × 垂直空间**（直接消费 `--button-pad-*` 与 `--height-*`），避免做出“矮胖方块”。
- **理由**：人眼对尖角/三角形的质心判断偏重底边，几何绝对居中在视觉上会显歪。
- **边界**：对称图标（`+`、`×`、设置齿轮）保持几何居中，不人为偏置。

### 3. 表面分层克制顺序（Elevation Discipline）
- **动作**：建立界面的表面层级按以下优先级递进，**绝不一步跳到重边框 + 重投影**：
  1. **明度差 + 留白**（`--bg-primary` 画布底 → `--bg-secondary` 卡片面 → `--bg-tertiary` 凹槽/输入区）；
  2. **1px 极淡边界或折光棱**（`1 var(--border-secondary)` 或暗色皮肤 `border: 1 #20ffffff` + `-zan-sheen`）；
  3. **Contact + Ambient 双层轻影**（仅用于浮起卡片与弹层：`card`、`select::popup`、`dialog::surface`、`toast`、`drawer-surface`）。
- **理由**：满屏 1px 深框 + 到处加投影会让页面失去“前中后景”，退化为嘈杂线框图。
- **边界**：`--brutal: 1` 粗野/波普风格除外（其语法本身依赖统一粗框与单层硬影）。

---

## 二、排版层级与信息降噪（Typographic Craft）

### 1. 三维拉差建立主次（少放大号，多调对比）
- **动作**：用 **“字色阶（`--text-primary/secondary/tertiary`）+ 字重（400/600/700）+ 字号”** 三维共同拉出层级；禁止只靠放大字号或全屏 `font-weight: 700` 抢焦点。副标签、单位、时间戳、分隔符一律退回 `--text-tertiary` 与 `--font-size-small/tiny`。
- **理由**：只放大号会让版面松散、行高失控；只加粗会让整屏失去呼吸感。
- **边界**：同一视觉区块内标题与正文层级最多 3 档（引导小标 → 主标题/主数值 → 副说明）。

### 2. 指标数值与高密度数据排版
- **动作**：指标卡采用 **“Eyebrow 引导小标 → 核心大数 + 弱化单位 → 简短趋势”** 结构：
  - Eyebrow：`font-size: var(--font-size-tiny); color: var(--text-tertiary);`（英文/编码可 `text-transform: uppercase; letter-spacing: 1px;`）；
  - 主数值：`font-size: var(--font-size-huge)` 或 `var(--font-size-display)` + `font-weight: 600` + `--text-primary`；
  - 表格与表单数字列右对齐、标题列左对齐，避免数值小数点左右跳动。
- **理由**：让视线在 0.3 秒内先锁住数字本身，再读单位和维度名称。
- **边界**：展示型大数（`--font-size-display/hero/mega`）全屏保持克制，不把每张普通卡片都做成巨型数字牌。

### 3. 状态点代替“彩色胶囊海”（Status Dot > Pill Soup）
- **动作**：列表/表格/监控面板中的常规状态（运行中、在线、待同步、已归档）优先用 **6–8px 语义色小圆点 + 中性 `--text-secondary` 文案**；实底或带框 `Tag` 每行/每卡控制在 **≤ 1–2 个**，只留给高价值分类或需要视觉告警的异常态。
- **理由**：满屏高饱和彩色胶囊会彻底淹没主操作按钮与异常提示。
- **边界**：筛选条件区（允许逐个点击移除的已选 Tag 列表）可连续排布，但需用柔和浅底或中性灰框。

### 4. 可读行宽与快捷键角标
- **动作**：长文说明、弹窗正文、空状态引导限制最大行宽（`max-width: 480`–`560`，按设计逻辑像素约束）并设宽松行距；命令面板或菜单项右侧的快捷键提示（Keycap）统一用 `font-size: var(--font-size-tiny)`、`background: var(--bg-tertiary)`、`border: 1 var(--border-secondary)`、`border-radius: var(--radius-small)`、`color: var(--text-tertiary)`。
- **理由**：超宽窗口里不限宽的正文会拉成极长单行，扫视回行极易错行；高对比快捷键会喧宾夺主。
- **边界**：仅限说明文本与引导段落限宽；数据表格、代码区与工作画布应吃满可用宽度。

---

## 三、物理动效编排与微交互手感（Motion & Tactile Feel）

> 引擎能力边界：`Css.zan` / `StyleSheet.Effect.zan` 原生支持 `spring` / `spring-snappy` / `spring-smooth` / `spring-bouncy` / `spring-gentle`、`spring(bounce)` 及 `transform: translate/scale/rotate`；代码侧提供可中途打断速度连续的 `Gui.Animation.SpringAnim` 与零分配瞬态属性 `Control.ScalePct / SetMotionOffset / SetMotionTransform`（`Gui/Core/Control/Control.Style.zan`）。

### 1. 触觉按压反馈（Tactile Press）
- **动作**：`base.css` 已为标准按钮内置 `:active { transform: scale(0.975); }`；若自建可点击卡片、磁贴或自定义开关容器，配 `transition: var(--anim-fast)` + 微缩 `scale(0.985)`（或配合 `-zan-sheen` / 阴影同步微收，表现“按下贴近底面”的实体阻尼）。
- **理由**：视觉位移 + 光影回落共同构成“按下去”的物理确定感，比单纯换背景色更有手感。
- **边界**：**菜单项（`.menu-item`）、下拉选项（`.select-option`）、列表行、Tab 关闭钮及 `:disabled` 控件严禁做缩放**，避免密集文本在点击瞬间抖动模糊。

### 2. 非对称进出场与物理弹簧选型
- **动作**：遵循 **“进场有质感、退场干脆快”**：
  - 开关/切换/即时反馈：CSS `transition: var(--anim-fast) spring-snappy;`（`k=420, c=28`）或 `SpringAnim.Snappy(...)`；
  - 浮层/抽屉/展开区入场：`var(--anim-medium) spring-smooth`（`k=220, c=26`），退场切回 `var(--anim-fast) ease-in`（快速让路，不拖慢下一步操作）；
  - 连续拖动松手或可打断手势回弹：用 `SpringAnim.Retarget(newTarget)` 保留当前速度平滑转向，禁止直接新建补间覆盖导致瞬时停顿。
- **理由**：用户打开面板时关注出现轨迹，关闭时只想它立刻消失；固定线性或对称慢速退场会让人觉得界面迟钝。
- **边界**：**所有 CSS `transition` / `animation-duration` 必须用 `var(--anim-fast/medium/slow)`**（由 `scripts/style_audit.py` 硬守门），不得手写 `150ms`、`240ms` 等裸毫秒值。

### 3. 联合过渡与动效克制红线
- **动作**：浮层、通知卡（`toast`/`notification`）与折叠区展开优先使用 **透明度 + 小幅位移（8–12px）或微缩放（0.96 → 1.0）** 联合过渡，避免从 0px 生硬弹开或全屏飞入；高频工具条按钮、表格滚动单元格、输入框光标移动**禁止附加位移或弹跳动画**；同一屏幕内循环氛围动效（`glow`/`breath`/`shimmer`）≤ 1–2 处。
- **理由**：小位移配透明度在视觉上最自然且重绘面积小；高频路径动画只会制造延迟感。
- **边界**：实时游戏场景与粒子特效节奏另见 `game-dev` 手感曲线规范。

---

## 四、非正常态与渐进披露（Edge States & Progressive Disclosure）

### 1. 空状态（Empty State）标准配方
- **动作**：列表、画布或搜索无结果时，优先使用标准 `Empty` 控件（`packages/Zan.Gui/src/Gui/Widgets/Empty.zan`）：
  - 图标：单色弱化图标（`empty-icon` 降对比度）；
  - 结论：`empty-title` 写明具体原因（如“暂无匹配记录”，不写空洞的“这里什么都没有”）；
  - 引导：`empty-desc` 用一行 `--text-secondary` 说明下一步怎么补救，限制行宽；
  - 出口：通过 `extra` 槽放 **最多 1 个** 明确动作按钮（如“新建规则”或“清除筛选”）。
- **理由**：空状态是产品质感最容易露怯的地方；清晰的“原因 + 唯一出口”能消除用户迷失感。
- **边界**：嵌入狭小卡片或侧栏的局部空提示用 `empty.tiny` / `empty.small`，不塞大图和长文。

### 2. 渐进披露与低频收纳
- **动作**：把低频高级选项、次级调试参数、危险重置操作收敛进 `Collapse` 折叠区、右侧 `Drawer` 详情抽屉，或列表行悬停才显现的紧凑操作组；主视图首屏只保留 20% 高频核心动作与当前上下文必须可见的字段。
- **理由**：把所有控制权一次性摊平在 Inspector 或主面板里，是桌面工具“看起来像上世纪软件”的首要元凶。
- **边界**：核心高频开关与当前阻断性必填项禁止藏进折叠面板。

### 3. 校验错误与反馈就近呈现
- **动作**：表单校验错误用 `input.error` + `input::error` 紧贴字段下方展示具体可修复原因；异步长操作触发后立即给局部反馈（禁用重复提交或显示进度），严禁弹窗打断连续输入流。
- **理由**：顶部一闪而过的 Toast 会让用户回头找不到哪个字段错了；破坏输入连续性的模态窗会打断心流。
- **边界**：仅全局性不可恢复错误或不可逆销毁确认才升格为 `Dialog` / `AlertBox`。

---

## 五、交付前“一眼高级感” 10 秒审美自检

在通过 `gui-overlap = 0`、`gui-lint = 0` 与 `style_audit.py` 后，逐条快查：

1. **眯眼测试（重心唯一）**：把屏幕看模糊，第一眼是不是能直觉落到唯一主动作或核心内容区，而不是被一排框线/彩色标签打散？
2. **去框测试（表面层级）**：把卡片/分区外框减淡一半，靠底色明度阶梯和留白节奏是否依然能分清区块归属？
3. **同心圆角检查**：所有卡片内嵌按钮/子框的角落弧度是否顺滑同心，没有“外圆内尖”或“内外一样圆挤出黑角”？
4. **文字三阶检查**：页面上是否真的同时拉开了主正文（`--text-primary`）、辅助说明（`--text-secondary`）、元信息/单位（`--text-tertiary`）三档灰度？
5. **交互跟手检查**：按钮悬停有没有微提亮/光泽，按下有没有轻回落与阻尼感，退场/关闭是不是比入场更快？
6. **边界态检查**：把列表清空、把文本填长到溢出、切到暗色皮肤与亮色玻璃皮肤，是否依然端正无破版？
