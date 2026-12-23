# zan-model

用 Zan 生成与检验参数化多部件三维模型、数字孪生场景与机械制造资产，支持水密 2-流形 / 欧拉亏格 / 壁厚 / BVH 装配接触图质检门禁，以及 STEP AP214 解析实体、3MF 多部件增材制造包、SVG 四联消隐工程蓝图、GLB 与 OBJ 一键导出。核心引擎位于 `Zan.Modeling`（`Zan.Modeling.Pipe`、`Zan.Modeling.MeshOps`、`Zan.Modeling.Inspection`、`Zan.Modeling.Exchange`）。

在已构建 `build/zanc`（Windows 为 `build/zanc.exe`）的仓库根目录编译并运行：

```bash
# macOS / Linux（若依赖包位于同级 zan-packages-split 目录，附带 --pkg-dir）
build/zanc tools/zan-model/ModelTool.zan tools/zan-model/Studio.zan tools/zan-model/StudioVertex.zan --auto-stdlib --pkg-dir ../zan-packages-split -O2 -o build/zan-model

# 1. 拓扑流形、欧拉亏格、壁厚与装配接触图质检
build/zan-model inspect tools/zan-model/vase.pipe
build/zan-model qa part_assembly.pipe --craftsmanship
build/zan-model qa part_assembly.pipe --summary

# 2. STEP AP214 解析实体、3MF 制造包与 SVG 四联消隐工程蓝图导出
build/zan-model step part_assembly.pipe build/assembly.step name=PrecisionMount
build/zan-model 3mf part_assembly.pipe build/assembly.3mf
build/zan-model blueprint part_assembly.pipe build/assembly.svg title="PRECISION MOUNT" dwg=ZAN-MNT-01
build/zan-model inspect build/assembly.3mf --strict

# 3. 预览、透视摄影棚、GLB/OBJ 导出与外包尺寸核验
build/zan-model preview tools/zan-model/vase.pipe build/vase.png
build/zan-model render tools/zan-model/hairpin.pipe build/pin.png
build/zan-model studio tools/zan-model/crh380a.pipe build/train.png
build/zan-model studio tools/zan-model/hairpin.pipe build/overhead.png 35 60
build/zan-model detail tools/zan-model/crh380a.pipe build/nose.png
build/zan-model glb tools/zan-model/crh380a.pipe build/train.glb
build/zan-model export tools/zan-model/crh380a.pipe build/train.obj
build/zan-model verify tools/zan-model/crh380a.pipe 3.38 3.7 26.5 0.001
```

## 质检门禁与工业制造导出命令

- **`inspect <input.pipe|.3mf|.obj|.glb> [--strict] [--craftsmanship] [--contacts|--no-contacts] [--parts] [--all-pairs] [--summary] [contactTol=...] [gapTol=...]`**：输出兼容原版 `parts`、`vertices`、`triangles`、`sizeXYZ` 的 JSON，并完整附带 `MeshInspector` 拓扑物理指标（`unit`、`watertight`、`weldedVertices`、`uniqueEdges`、`boundaryEdges`、`nonManifoldEdges`、`shells`、`eulerGenus`、`volume`、`surfaceArea`、`minWallThickness`、`medWallThickness`）、逐部件明细 `partDetails` 以及 2–64 件装配体的 `AssemblyInspector` 接触图（`cleanCraftsmanship`、`contactCount`、`nearGapCount`、`intersectingCount`、`floatingParts`、`contacts`）。
- **`qa <input.pipe|.3mf|.obj|.glb> [--craftsmanship] [--summary]`**（别名 `check`）：默认开启严格水密 2-流形门禁（`BoundaryEdges == 0 && NonManifoldEdges == 0 && ReversedFaces == 0`）；加 `--craftsmanship` 时进一步要求零穿插（`IntersectingCount == 0`）、零微缝（`NearGapCount == 0`）且零悬空件（`FloatingParts.Count == 0`）。门禁通过返回 `0`，检出几何/装配缺陷输出报告并返回 `3`。
- **`step <input.pipe|.3mf> <output.step|.stp> [name=AssemblyName]`**：基于 `PartRecord` 与 `CadSurfaceTag[]` 将共曲面三角簇聚合升级为 ISO 10303-21 STEP AP214（`AUTOMOTIVE_DESIGN`）`MANIFOLD_SOLID_BREP` 闭合实体（支持 `PLANE`、`CYLINDRICAL_SURFACE`、`CONICAL_SURFACE`、`SPHERICAL_SURFACE`、`TOROIDAL_SURFACE` 与 `CIRCLE` / `LINE` 拓扑共享边及 `COLOUR_RGB` 部件颜色），写出后自动调用 `StepExporter.ReadSummary` 核验所有 `#id` 引用与 `.T.`/`.F.` 半边配对闭合性。
- **`3mf <input.pipe|.3mf> <output.3mf> [--raw-yup] [--no-verify]`**：生成带 IEEE 802.3 CRC-32 校验的标准 PKWARE ZIP 3MF Core v1.3.0 + Materials 多部件增材制造包，按三维位置焊接流形网格并默认通过保手性旋转映射到 Z-up 切片打印床（`ZUpFromYUp`），写出后默认执行 `ThreeMfExporter.ImportParts` 内存回读校验。
- **`blueprint <input.pipe|.3mf|.obj|.glb> <output.svg> [title=...] [dwg=...] [size=WxH] [--dark] [--no-hidden] [--iso-hidden] [--no-dims] [--no-centers]`**（别名 `svg`）：生成统一正交比例尺的 `FRONT VIEW`、`TOP VIEW`、`RIGHT VIEW` + 35.26° `ISOMETRIC VIEW` 四联工程蓝图，含精确射线遮挡消隐（实线可见边 + 虚线隐藏边）、解析圆孔十字中心线、`Nx ØD` 孔径引线、三向总包络尺寸线与含 `WT: PASS (G=...)` 质检徽章的标题栏。
- **`export <input.pipe|.3mf> <output.obj|.glb|.step|.stp|.3mf|.svg>`**：按输出扩展名自动分发至 OBJ、GLB、STEP AP214、3MF 或 SVG 工程蓝图导出器。

## 三视图生成静态网格

`views` 读取正面、朝左的侧面、从背后看的背面。三张图应为相同姿态、近似正交、同一像素比例且等高，先把对应部位对到相同的行。按画布高度缩放，图像首尾两行的间距为 1。模型 Y 向上，正面朝 +Z。输出目录需已存在，文件名前缀不能含空格或 `#`，已有结果不会覆盖。导入 OBJ 时保留同目录的 MTL 和所有 PNG。

```bash
build/zan-model views front.png left.png back.png auto build/object
build/zan-model views front.png left.png back.png tools/zan-model/pink.views build/character
```

- 第一列为侧面贴图混合权重（0 到 1）。其后每七个数描述一个截面，依次为共用行号、正侧背三张图中各自从左到右的边界。坐标单位为像素，左上为原点，行号严格递增。轮廓中心取自正面，宽度按正背 3∶1 混合，前后深度取自侧面。
- 第二段可省略，默认 `40,24,0`，依次为高度环数、每环边数（至少 8 的偶数）、向前偏移的像素数。背面被遮挡时可加第四项 `1`，仅使用正面宽度并以正面颜色代替背面。第三段可添加多组正面局部起伏，每组为中心 x、y、横纵影响范围和有符号深度，均用像素。

## `.pipe` 参数化建模语法（v2）

每条语句以基础几何体、寄存器实例化 `use(@reg)`、参数化宏或 `for(...)` 循环开始，支持行尾 `|` 或行首 `|` 多行管道续行，空行与 `#` 注释自动跳过。

| 语句 / 算子 | 参数含义 |
| --- | --- |
| `units("mm"\|"cm"\|"m"\|"in")` | 声明模型物理单位（默认 `"m"`），透传至 `PartRecord`、STEP AP214、3MF 与 SVG 蓝图 |
| `let name = expr` | 标量变量声明，支持 `+ - * /`、括号、`pi`、`sin`、`cos`、`abs`、`sqrt`（角度制三角函数） |
| `def macro(p1, p2=0) = ...` | 参数化局部作用域宏定义（最大嵌套深度 16） |
| `for(i, [start], stop, [step], pipe)` | 确定性循环生成阵列部件（上限 1024 步） |
| `@reg = ...` / `part = ...` | `@reg` 定义不直接落场的中间寄存器（如切削刀具）；`part = ...` 定义具名场景部件并同时注册 `@part` |
| `box(x,y,z)` / `bevel_box(x,y,z,b)` / `rounded(x,y,z,r,n)` | 长方体、平倒角箱体与全圆角箱体（自动绑定解析平面/圆柱/球面标签） |
| `cylinder(r,h,sides)` / `cone(rb,rt,h,sides)` / `sphere(r,u)` / `torus(R,r,u,v)` | 圆柱、圆台/圆锥、球体与圆环（自动绑定解析 `Cylinder`/`Cone`/`Sphere`/`Torus` 标签） |
| `extrude(h, x0,z0, ...)` / `revolve(segs, r0,y0, ...)` / `annulus(segs, r0,y0, ...)` | 二维多边形拉伸、旋转体与环形旋转体 |
| `rim(...)` / `dome(...)` / `band(...)` / `loft(...)` / `sweep(...)` / `hull(...)` / `wrap(...)` | 超椭圆框、穹顶、半椭圆带、多截面放样、二次贝塞尔扫掠与列车流线型壳体/贴带 |
| `csg_union(@reg)` / `csg_sub(@reg)` / `csg_intersect(@reg)` | AABB 局部化 + 共线 T 接缝水密缝合双精度 BSP 布尔运算，跨切削透传 `CadSurfaceTag` |
| `on(@anchor, [face="top"], [offset=0])` | 六向面（`top/bottom/left/right/front/back`）自动居中与 IEEE-754 `float32` 精确位贴合，消除装配微缝 |
| `align("xz", "min\|center\|max", [@anchor\|val], [offset=0])` | 单轴或多轴组合包络对齐，`offset` 为沿该轴的有符号坐标偏移（如相对 `max` 向内缩进写负值 `-12`） |
| `cut_at(@cutter, x1, z1, x2, z2, ...)` | 对齐宿主 Y 中点批量贯穿开孔并透传孔壁解析曲面标签 |
| `chamfer("selector", width)` / `fillet("selector", radius, [segs=4])` | 基于半边拓扑语义选择器（`all`、`vertical`、`horizontal`、`top_rim`、`bottom_rim`、`outer_rim`、`inner_rim`、`convex`、`concave` 及 `&`、`+`/`\|`、`!` 组合）的局部水密倒角与圆角 |
| `move(x,y,z)` / `scale(x,y,z)` / `pitch(deg)` / `yaw(deg)` / `roll(deg)` | 平移、正比例缩放与三轴旋转（同步变换解析曲面标签） |
| `mirror(x)` / `repeat(n,dx,dy,dz)` / `radial(n)` | X 镜像复制、线性阵列与绕 Y 轴环形阵列 |
| `rgb(r,g,b)` / `material(slot)` | 部件颜色（0–255）与本地材质槽（0–255），透传至 STEP `COLOUR_RGB`、3MF `<basematerials>`、GLB 与 OBJ |

## 和谐号 CRH380A 头车习作

采用八编组列车的头车，单位为米。X 沿车宽，Y 从轨面向上，Z 从贯通端指向车鼻。车长 26.5、车宽 3.38、车高 3.7、转向架轴距 2.5，数据参考[中文车型资料](https://zh.wikipedia.org/wiki/和谐号CRH380A型电力动车组)与[英文车型资料](https://en.wikipedia.org/wiki/CRH380A)。当前样例含 176 件、50,468 个顶点和 93,580 个三角面，外包尺寸可以用 `verify` 命令核对。
