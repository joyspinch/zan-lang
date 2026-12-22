---
name: zan-modeling
description: 用 Zan 做 3D 程序化与参数化 CAD 建模、多部件道具、模块建筑、机械制造件与场景资产，或执行水密流形/装配质检、Mesh3D 修复及 STEP/3MF/SVG/GLB 导出验收时使用。数据表与存档建模用 data-modeling。
---

# Zan 程序化与参数化三维建模

把三维资产写成可复用的 Zan 生成函数或 `.pipe` 参数化脚本，无需依赖 Blender 中转即可完成几何构建、拓扑/装配质检、多视角渲染与工业制造格式交换。已有角色蒙皮骨架或指定外部管线时，先核对目标格式能保留的信息。

## 管线选型与核心纪律

1. **区分游戏运行期轻量管线与全量参数化 CAD 管线。**
   - 游戏运行期动态生成纯基本体与变换、且无需布尔切削或 CAD 曲面标签时，调用 `Zan.Game.Render3D.Modeling.ModelPipe.Evaluate(source, colors, materials)`（传入两个独立的空 `List<int>` 读取部件颜色与材质槽，`-1` 表示未指定），避免运行期引入重型拓扑与制造交换开销。
   - 参数化多部件装配、布尔开孔、半边语义倒角、工程蓝图或 STEP/3MF 制造导出，统一调用 `Zan.Modeling.Pipe.ModelingScript.EvaluateParts(source)`（返回带 `CadSurfaceTag[]` 解析曲面标签与物理单位的 `List<PartRecord>`）或 CLI `zan-model`。完整语法与 API 见 [网格与管线](references/mesh.md)，CLI 示例见 `tools/zan-model/README.md`。
2. **多部件装配一律用相对空间贴合（`on` / `align` / `cut_at`），禁止手算半高魔法坐标。**
   - 用具名语句（`base_plate = ...` 自动注册 `@base_plate`）定义基准件，子部件叠放、边缘对齐与阵列贯穿孔统一使用 `on(@anchor, [face="top"], [offset=0])`、`align("x|y|z|xz|...", "min|center|max", [@anchor|val], [offset=0])` 与 `cut_at(@cutter, x1, z1, ...)`，禁止手写 `move(0, h1*0.5 + h2*0.5, 0)` 半高拼接。手算浮点半高在改厚或缩放时极易产生亚毫米悬空微缝（`NEAR_GAP`）或穿插（`INTERSECTING`），`on(..., offset=0)` 则直接执行 IEEE-754 `float32` 精确位贴合；仅单件全局原点摆位或有意悬空结构才直接用 `move`。
   - `align` 的 `offset` 是**沿该轴的有符号坐标偏移**：相对 `max` 边界向内缩进必须传负值（如 `-12`），传正值会向边界外侧探出。
3. **局部倒角一律走半边拓扑语义选择器，严守先主体圆角后开孔倒角工序。**
   - 局部平倒角与圆角统一用 `chamfer("selector", width)` 和 `fillet("selector", radius, [segs=4])`（代码侧 `EdgeBeveler.Apply`），通过 `vertical`、`horizontal`、`top_rim`、`bottom_rim`、`outer_rim`、`inner_rim`、`convex`、`concave` 及 `&`、`+`/`|`、`!` 组合选边，禁止硬编码顶点或边下标。布尔切削与 T 接缝缝合会改变三角剖分索引，只有焊接半边拓扑与二维有向环面积才能稳定区分外轮廓与内孔口并透传解析曲面标签；选择器仅适用于水密 2-流形实体（单面薄片不可调用），匹配 `0` 条特征边或倒角宽度超出邻边净空时会直接抛出 `ArgumentException`。
   - 工序顺序固定为：**主体包络与 `on`/`align` 贴合 → 外轮廓主圆角（如 `fillet("vertical", r)`） → 贯穿开孔（`cut_at` / `csg_sub`） → 孔口或顶底缘局部倒角（如 `chamfer("top_rim & inner_rim", c)`）**，防止大半径外圆角挤压既有孔边导致环路自交。
4. **水密流形与装配工艺硬门禁（`qa --craftsmanship`）。**
   - 交付 CAD 实体、3D 打印件、布尔切削件或多部件刚体装配时，导出前必须通过 `zan-model qa <input.pipe|.3mf> --craftsmanship`（代码侧 `AssemblyInspector.InspectParts(parts, -1.0f, -1.0f, true)` 断言 `CleanCraftsmanship()` 为 `true`），确保零开放边界边、零非流形边、零翻面、零穿插、零微缝且零悬空件（CLI 通过返回 `0`，检出缺陷输出诊断 JSON 并返回 `3`）。开放边、微缝或悬空件会导致 CAD 内核拒收 STEP `CLOSED_SHELL` 或切片软件分层断裂；仅游戏纯视觉单面薄片（叶片、贴花、远景面片）豁免水密门禁，改用基础 `MeshInspector.Check`。
5. **双通道视觉复核与工业格式回读闭环。**
   - 几何门禁通过后，用 `zan-model blueprint <in> <out.svg>` 生成统一比例尺的正/顶/右三视图 + 等轴测四联消隐工程蓝图（核对虚线隐藏边、圆孔十字中心线、`Nx ØD` 孔径标注与标题栏 `WT: PASS (G=...)` 欧拉亏格），配合 `zan-model studio <in> <out.png> 28 54` 检查透视光影、用 `zan-model verify <in> <X> <Y> <Z> <容差>` 核对外包尺寸。
   - 机械 CAD 交换用 `zan-model step <in> <out.step> [name=...]`（`StepExporter.SaveFile`，自动经 `StepExporter.ReadSummary` 核验 `#id` 引用完整性与 `.T.`/`.F.` 半边配对）；增材制造切片用 `zan-model 3mf <in> <out.3mf>`（`ThreeMfExporter.SaveFile`，默认保手性旋转至 Z-up 打印床并执行 `ThreeMfExporter.ImportParts` 回读，可再跑 `zan-model qa <out.3mf>` 复验）；实时渲染交付 `glb` / `obj` 或直调 `Zan.Modeling.Shapes` 生成 `Mesh3D`。

## 领域参考与构造路径

- **几何 API、`.pipe` v2 算子、质检与交换接口**：读 [网格与管线](references/mesh.md)。组合箱体最小可运行闭环可从 [货架示例](./examples/Shelf.zan) 的 `Shelf.Build` 开始；MCP 环境可用 `zan_model_validate` 与 `zan_model_snapshot` 检查 `MeshDocument.Encode` 产物。
- **比例推导、参数拆件与装配工艺**：做道具、柜体、模块建筑、机械壳体或 LOD 时读 [造型与装配](references/design.md)。
- **工业厂房、装卸区与米制 PBR 材质**：先查 `Zan.Modeling.Industrial`，组件包络、开洞、手工/世界投影 UV（`IndustrialAssembly.PlaceUv` / `Place`）与 GPU 材质绑定见 [工业构件与材质](references/industrial.md)。
- **人物设定图、照片或三视图还原**：处理角色轮廓放样、地标回投误差与 `views` 初模时先读 [素材确认、生成与回投对比](references/reference-fit.md)。接入游戏帧循环、GPU 或场景相机截图时同时使用 `game-dev`。

## 从需求到交付

1. **锁定尺度、单位与基准。** 对照项目既有资产确认单位（`.pipe` 显式声明 `units("mm"|"cm"|"m"|"in")`）、上轴、朝向与原点。新建独立游戏道具默认米制、Y 向上、底面中心为原点；机械与 3D 打印件默认毫米制（`units("mm")`），单图无法确定的深度标出推断值并留成参数。
2. **扁平参数门面与单源派生。** 每个资产封装为接收具名标量参数的扁平生成函数或 `def` 参数化宏，**禁止**为单一模型造 `*Builder / *Factory / *Request` 空壳类；渲染网格、开孔坐标、碰撞盒与交互锚点从同一组尺寸真源派生。静态件在初始化期一次构建并缓存紧凑 `Mesh3D`，帧循环内零网格重分配。
3. **按交付类别分级验收。** 写代码遵循 `zan-development` 与 `zan-dev-standards`，跑正常、极值与非法输入并加 `--check-leaks` 确认零内存泄漏。明确区分 CPU 拓扑/装配门禁（`qa --craftsmanship`）、工程蓝图（`blueprint`）、光栅渲染（`studio` / `preview` / 游戏实机截图）与交换格式回读（`StepExporter.ReadSummary` / `ThreeMfExporter.LoadFile`），无渲染条件时如实标注视觉未验证。
