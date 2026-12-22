# Zan 网格生成、参数化管线与制造验证

先定位宿主使用的网格类型。`Zan.Modeling` 直接生成 `Zan.Game.Render3D.Mesh3D` 与携带解析曲面元数据的 `Zan.Modeling.Pipe.PartRecord`。`Zan.Render3D`、`Zan.Gui.Cad` 有各自的数据类型，跨包消费时先查签名、实现及调用方。无外部三维软件时可直接用同包 CPU 接口与 `zan-model` CLI 完成建模、质检、渲染和工业交换。

## `.pipe` v2 参数化建模与相对贴合（`Zan.Modeling.Pipe`）

`ModelingScript.EvaluateParts(source)` 解析 `.pipe` v2 脚本并返回 `List<PartRecord>`（含部件名 `Name`、`Mesh`、`Color`、`MaterialSlot`、逐三角面解析曲面标签 `CadSurfaceTag[]` 以及 `Unit` / `UnitScaleToMeters`）；仅需裸 `Mesh3D` 与颜色/材质槽时可调用 `ModelingScript.Evaluate(source, colors, materials)`。游戏运行期若只需基础图元与变换且不依赖布尔/倒角/CAD 标签，用轻量级 `Zan.Game.Render3D.Modeling.ModelPipe.Evaluate`。

脚本支持 `#` 注释、行尾 `|` 或行首 `|` 多行管道续行：

| 语法 / 算子 | 契约、理由与适用边界 |
|---|---|
| `units("mm"\|"cm"\|"m"\|"in")` | 声明模型物理单位（默认 `"m"`），同步写入 `PartRecord`、STEP AP214（自动换算为毫米）、3MF `<model unit>` 与 SVG 蓝图标注。 |
| `let name = expr` | 标量参数声明，支持 `+ - * /`、括号、`pi`、`sin`、`cos`、`abs`、`sqrt`（三角函数为角度制），使长宽高、壁厚与孔距单源派生。 |
| `def macro(p1, p2=0) = ...` | 局部作用域参数化宏（最大嵌套深度 16），复用法兰、筋板、紧固座等标准结构件。 |
| `for(i, [start], stop, [step], pipe)` | 确定性循环生成阵列部件（上限 1024 步），替代重复粘贴管道行。 |
| `@cutter = ...` / `part = ...` | `@reg` 定义不落场的辅助寄存器（如切削刀具）；`part = ...` 定义具名落场部件并自动注册 `@part` 供后续贴合或布尔引用。 |
| `on(@anchor, [face="top"], [offset=0])` | 六向贴合面 `top/bottom/left/right/front/back`：切向轴未手动偏移时自动居中；`offset == 0` 时对贴合面顶点执行 IEEE-754 `float32` 精确位对齐，从根源消除多部件叠放的 `NEAR_GAP` 悬空微缝。 |
| `align(axes, mode, [@anchor\|val], [offset=0])` | `axes` 支持 `"x"`/`"y"`/`"z"`/`"xz"`/`"xy"`/`"yz"`/`"xyz"`，`mode` 为 `"min"`/`"center"`/`"max"`。注意 `offset` 为**沿该轴的有符号坐标偏移**（相对 `max` 向内缩进写负值如 `-12`，写正值会向边界外探出）。 |
| `cut_at(@cutter, x1, z1, x2, z2, ...)` | 自动将刀具 Y 中点对齐宿主 Y 中点并在多组 `(x, z)` 坐标批量执行布尔减法，同步透传圆柱/圆锥孔壁 `CadSurfaceTag`。 |
| `csg_union(@r)` / `csg_sub(@r)` / `csg_intersect(@r)` | 调用 `MeshBoolean.ApplyPartsTagged`（AABB 局部化 + 共线 T 接缝水密缝合的双精度 BSP 布尔），跨切削完整保留水密 2-流形与解析曲面标签。输入与刀具均须为闭合实体。 |

```text
units("mm")
let plate_w = 100
let plate_t = 14
@bolt_hole = cylinder(5, 40, 32)

base_plate = box(plate_w, plate_t, 70)
  | align("y", "min", 0)
  | fillet("vertical", 8, 6)
  | cut_at(@bolt_hole, -34, -20, 34, -20, -34, 20, 34, 20)
  | chamfer("top_rim & inner_rim", 1.2)
  | rgb(72, 118, 178)

boss = cylinder(18, 22, 40)
  | on(@base_plate, "top")
  | cut_at(@bolt_hole, 0, 0)
  | chamfer("top_rim & outer_rim", 1.5)
  | rgb(198, 206, 216)
```

## 半边语义选择器与局部水密倒角（`Zan.Modeling.MeshOps.EdgeBeveler`）

`.pipe` 算子 `chamfer("selector", width)` 与 `fillet("selector", radius, [segs=4])`（代码侧 `EdgeBeveler.Apply(src, srcTags, selectorExpr, width, segments, isFillet, ref nextGroupId, out outTags)`）先按三维位置焊接水密半边网格并聚类共面簇，再按特征边几何与平面环路有向面积筛选目标边，重构水密倒角带/球面角片并合成解析 `Plane`/`Cylinder`/`Cone`/`Torus`/`Sphere` 标签：

- **原子选择器**：`all`（或 `sharp`，全部锐边）、`vertical`（竖直棱边，适合箱体/法兰四角圆角）、`horizontal`（水平棱边）、`top_rim`（别名 `top`，邻接顶向平面）、`bottom_rim`（别名 `bottom`，邻接底向平面）、`outer_rim`（平面簇正面积外轮廓环）、`inner_rim`（别名 `hole`/`holes`，平面簇负面积内孔环，适合沉头孔倒角）、`convex`（外凸棱）、`concave`（内凹根部棱）。
- **布尔组合**：支持 `&`（与）、`+` 或 `|`（或）、`!`（非）与圆括号，例如 `"top_rim & inner_rim"`（仅顶面所有孔口沉头倒角）、`"vertical & convex"`、`"(top_rim | bottom_rim) & outer_rim"`。
- **失败即报错（Fail-Loud）边界**：输入含开放边界边或非流形边时抛 `InvalidOperationException`；选择器命中 `0` 条锐边、倒角宽度吞没邻边净空或导致平面外环/孔环反转自交时直接抛 `ArgumentException`，调用方需缩小倒角半径或调整开孔与圆角先后顺序。

## 剖面与硬表面代码入口

引入 `Zan.Modeling` 和 `System.Numerics`。以下 `Shapes` 静态方法各返回一个 `Mesh3D`，无效参数、塌陷或超过 65535 顶点抛 `ArgumentException`。先用小分段看轮廓，确认后按镜头距离加密。

| 调用 | 输入约定 |
|---|---|
| `Shapes.BeveledBox(1.8f, 0.6f, 0.9f, 0.02f)` | XYZ 全尺寸，居中，最后一项为全棱平倒角宽。零为普通箱，正值小于最短边的一半；局部选边倒角改用 `EdgeBeveler.Apply`。 |
| `Shapes.Extrude(outline, height)` | `Vector2[]` 表示 XZ，沿 +Y 从零拉伸并封盖。3–1024 点简单凹凸轮廓，首尾隐式相连，避免重复点、相邻共线与自交；带内孔拉伸结合 `MeshBoolean` 或 `.pipe` `cut_at`。 |
| `Shapes.Revolve(profile, 32)` | `Vector2[]` 为半径和高度，绕 Y 轴。高度严格递增，仅端点允许半径为零。 |
| `Shapes.SweepTube(path, radius, 16)` | `Vector3[]` 为开放折线，等半径圆管，急弯斜接不超过 4 倍，短段留够斜接长度。非相邻管段自行检查自交。 |

旋转和扫掠至少三个径向分段，末尾可传 `false` 取消端盖（取消端盖后为开放壳体，不可直接进严格水密门禁或 STEP 导出）。

## 按游戏场景选网格入口

| 需要 | 入口与约束 |
|---|---|
| 独立基本体 | `Primitives3D.CreateCube(sizeX, sizeY, sizeZ)`、`CreatePlane(width, depth, subdivX, subdivZ)`、`CreateCylinder(radius, height, radialSegments)`、`CreateSphere(radius, latBands, lonBands)`。尺寸为正，分段先检查上下限。 |
| 重复箱体 | `InstanceBuffer.Box(cx, cy, cz, sx, sy, sz, argb)` 接收中心和完整尺寸。多次复用缓冲时 `Clear()`，持有方在最后一次消费后 `Dispose()`。 |
| 固定框架 | `StaticMeshBaker.BakeBoxes(boxes, uvSize, tintMix)` 返回 `List<Mesh3D>`，必须全部遍历。每箱 24 顶点、12 三角形，默认每块最多 60000 顶点；大量建筑查 `BakeBoxesChunked`。 |
| 自定义轮廓 | `Mesh3D.Vertex(px, py, pz, nx, ny, nz, u, v)` 返回索引。`Triangle(a,b,c)` 或 `Quad(a,b,c,d)` 组面，四边形沿 a-c 切分。凹面先三角化，硬边和 UV 缝按法线与纹理坐标拆顶点。 |
| 外部模型 | `ThreeMfExporter.LoadFile` 回读 `.3mf` 多部件制造包；`GltfLoader.LoadFile` 读取 glTF/GLB，静态道具查 `PropLibrary`。`CharacterRig.Init` 选首个蒙皮图元。 |

## 网格内存布局与材质

- 同一网格统一用 `Vertex`（步长 8 float）或 `VertexC`（追加线性 RGBA，步长 12 float），用 `StrideFloats()` 读实际步长。`VertexArray()` 和 `IndexArray()` 返回离线检查用副本，帧循环内禁止调用。
- `Triangle` 写入时转为 `ushort`，生成前确保索引在 `0..65534`。超大静态网格保留 `int[]` 索引，先经 `LargeMeshPartitioner3D.PartitionStaticMesh32` 分块。`AppendFrom` 仅在同一坐标空间、相同颜色布局且总顶点数不超过 65535 时返回 `true`。
- 箱体烘焙按世界平面投影，`uvSize` 为每次纹理重复的世界长度，`tintMix` 控制实例色混合比例。`PbrMaterial` 的 `Albedo`、`Normal`、`Orm` 分别对应底色、法线、遮蔽/粗糙度/金属度，绘制结束后按项目惯例 `Unbind`。

## 水密流形、欧拉亏格与装配接触图质检（`Zan.Modeling.Inspection`）

- **单件与合批拓扑物理检查**：`MeshInspector.Check(parts)` 检查有限坐标、法线长度、退化面与绕序，并自动按空间哈希焊接顶点统计 `WeldedVertices`、`UniqueEdges`、`BoundaryEdges`（开放边界边）、`NonManifoldEdges`（非流形边）、`DisconnectedShells`（连通壳体数）、`EulerGenus`（闭合流形欧拉亏格 $g = S - \chi / 2$，例如无孔单壳体 $g = 0$、贯穿 $N$ 个互不相交圆孔的单壳体 $g = N$）、闭合有向体积 `Volume` 与 BVH 射线采样最小/中位壁厚 `MinWallThickness` / `MedWallThickness`。`MeshInspector.CheckStrict(parts)` 将开放边、非流形边与翻面升级为硬错误。
- **多部件装配接触图与悬空检查**：`AssemblyInspector.InspectParts(records, contactTol, nearGapTol, strictManifold)` 为每个部件构建扁平三角形 BVH，将部件对分类为 `Contact`（正常贴合）、`NearGap`（疑似漏贴合的亚毫米/毫米级微缝）、`Intersecting`（体积穿插）与 `Disjoint`（正常分离），并从接地的基准件（接触全局 `MinY` 底面）做 BFS 支撑图遍历找出全部无支撑悬空件 `FloatingParts`。`CleanCraftsmanship()` 要求严格水密 2-流形且零穿插、零微缝、零悬空。
- **CLI 质检门禁与预览快照**：
  - `zan-model inspect <in.pipe|.3mf|.obj|.glb> [--strict] [--craftsmanship] [--contacts] [--parts] [--summary]`：输出拓扑指标、逐部件明细与接触图 JSON（或单行摘要）。
  - `zan-model qa <in.pipe|.3mf|.obj|.glb> [--craftsmanship] [--summary]`：水密与装配门禁，全部达标退出码为 `0`，检出缺陷输出完整报告并返回退出码 `3`。
  - 本地软件光栅预览用 `ModelPreview.Render(parts, 384)` 或 `zan-model preview` / `studio`；MCP 工作区可用 `MeshDocument.Encode(parts)` 配合 `zan_model_validate` 与 `zan_model_snapshot`（单格 `size` 128–512）。

## 工业制造与工程蓝图导出回读（`Zan.Modeling.Exchange`）

| 目标格式 | 代码入口与 CLI 命令 | 导出契约、回读校验与适用边界 |
|---|---|---|
| STEP AP214（`.step` / `.stp`） | `StepExporter.SaveFile(records, path, asmName)`；CLI：`zan-model step <in> <out.step> [name=...]` | 将带 `CadSurfaceTag[]` 的水密部件聚合升级为 ISO 10303-21 `MANIFOLD_SOLID_BREP` 闭合实体（`PLANE`、`CYLINDRICAL_SURFACE`、`CONICAL_SURFACE`、`SPHERICAL_SURFACE`、`TOROIDAL_SURFACE` + 共享 `CIRCLE`/`LINE` `EDGE_CURVE` + `COLOUR_RGB`）。输入必须水密流形；导出后用 `StepExporter.ReadSummary(stepText)` 断言 `IsValidClosedBrep()`（`UnresolvedRefs == 0 && UnpairedEdgeCurves == 0`）。 |
| 3MF 制造包（`.3mf`） | `ThreeMfExporter.SaveFile(records, path, zUpBuildPlate=true)`；CLI：`zan-model 3mf <in> <out.3mf> [--raw-yup]` | 纯原生 PKWARE ZIP（STORE + IEEE 802.3 CRC-32）封装 3MF Core v1.3.0 + `<basematerials>` 多部件颜色，三维焊接顶点保证切片器流形识别，默认保手性旋转至 Z-up 打印床（`ZUpFromYUp`）。导出后默认经 `ThreeMfExporter.ImportParts` / `LoadFile` 无损回读校验。 |
| SVG 四联工程蓝图（`.svg`） | `SvgBlueprintExporter.SaveFile(records, path, options)`；CLI：`zan-model blueprint <in> <out.svg> [title=...] [dwg=...] [--dark]` | 生成统一正交比例尺的 `FRONT` / `TOP` / `RIGHT` 三视图 + $35.26^\circ$ `ISOMETRIC` 等轴测图，含二维分桶精确三角遮挡消隐（实线可见边 + 虚线隐藏边）、解析圆孔十字中心线、`Nx ØD` 孔径引线、三向总包络尺寸线与 `WT: PASS (G=...)` 质检标题栏。 |
| GLB / OBJ 实时交换 | CLI：`zan-model glb <in> <out.glb>` 或 `zan-model export <in> <out.ext>` | `export` 按扩展名自动路由至 `.obj`、`.glb`、`.step`、`.stp`、`.3mf` 或 `.svg`。面向游戏引擎交付时在宿主核对尺度、朝向与 PBR 贴图槽。 |

## 最小可运行检查

[货架示例](../examples/Shelf.zan) 包含生成函数和独立 `Main`。将 `ZANC` 设为编译器路径，`SKILL_DIR` 设为本技能目录，在空临时目录编译运行并开启 `--check-leaks`：

```powershell
& $env:ZANC (Join-Path $env:SKILL_DIR 'examples/Shelf.zan') --auto-stdlib --check-leaks -o ./shelf.exe
if ($LASTEXITCODE -ne 0) { throw 'Shelf build failed' }
& ./shelf.exe ./shelf.mesh.json ./shelf.png
if ($LASTEXITCODE -ne 0) { throw 'Shelf check failed' }
```

要求输出 `PASS shelf bounds, indices, triangles and invalid inputs` 且 stdout/stderr 无 `memory leak detected`。五层规格为 19 个箱体、228 个三角形，两层规格为 10 个箱体、120 个三角形。

## 交付前的验证顺序

1. **参数极值与泄漏检查**：用标称值、最小合法值和非法越界值测试生成函数或 `.pipe` 宏，开启 `--check-leaks` 确认零内存泄漏。测试大网格分块时仅在独立测试进程临时下调 `StaticMeshBaker.MaxVertsPerMesh`。
2. **拓扑与装配工艺门禁**：闭合 CAD 实体、3D 打印件和多部件装配体运行 `zan-model qa <in> --craftsmanship`，核对 `watertight == true`、预期欧拉亏格 `eulerGenus`、最小壁厚 `minWallThickness` 及零 `NEAR_GAP` / `INTERSECTING` / `floatingParts`；游戏开放网格运行 `MeshInspector.Check` 核对绕序、非有限数与法线。
3. **工程蓝图与多视角渲染对拍**：查看 `blueprint` 四联 SVG 的正交对齐、内部隐藏孔道虚线与孔径尺寸，再查看 `studio` / `preview` 或目标游戏机位下的白模与材质截图，禁止仅凭输出文件存在判定视觉通过。
4. **交换格式回读验证**：交付 `.step` 时核验 `StepSummary.IsValidClosedBrep()` 与解析曲面计数；交付 `.3mf` 时回读运行 `zan-model qa <out.3mf>` 确认部件数、水密性与包络尺寸一致。
