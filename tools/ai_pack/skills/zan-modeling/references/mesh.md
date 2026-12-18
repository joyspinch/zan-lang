# Zan 网格生成与验证

先定位游戏使用的网格类型。`Zan.Modeling` 直接生成 `Zan.Game.Render3D.Mesh3D`。`Zan.Render3D`、`Zan.Gui.Cad` 有各自的数据类型。SDK 版本不同时查签名、实现及调用方。工具列表没有模型工具时可在本地用同包的 CPU 接口，不要求安装 Blender。

## 剖面与硬表面

引入 `Zan.Modeling` 和 `System.Numerics`。以下 `Shapes` 静态方法各返回一个网格。无效参数、塌陷或超过 65535 顶点抛出 `ArgumentException`。先用小分段看轮廓，确认后按镜头距离加密。

| 调用 | 输入约定 |
|---|---|
| `Shapes.BeveledBox(1.8f, 0.6f, 0.9f, 0.02f)` | XYZ 全尺寸，居中，最后一项为平倒角宽。零为普通箱，正值小于最短边的一半。 |
| `Shapes.Extrude(outline, height)` | `Vector2[]` 表示 XZ，沿 +Y 从零拉伸并封盖。3–1024 点简单凹凸轮廓，首尾隐式相连，避免重复点、相邻共线、自交与孔洞。 |
| `Shapes.Revolve(profile, 32)` | `Vector2[]` 为半径和高度，绕 Y 轴。高度严格递增，仅端点允许半径为零。 |
| `Shapes.SweepTube(path, radius, 16)` | `Vector3[]` 为开放折线，等半径圆管，急弯斜接不超过 4 倍，短段要留够斜接长度。非相邻管段自行检查自交。 |

旋转和扫掠至少三个径向分段，末尾可传 `false` 取消端盖。`BeveledBox` 仅为箱体平倒角。复杂孔洞、任意边倒角和布尔运算先核实项目能力。

## 按形状选入口

| 需要 | 入口与约束 |
|---|---|
| 独立基本体 | `Primitives3D.CreateCube(sizeX, sizeY, sizeZ)`、`CreatePlane(width, depth, subdivX, subdivZ)`、`CreateCylinder(radius, height, radialSegments)`、`CreateSphere(radius, latBands, lonBands)`。尺寸为正，分段先检查上下限。 |
| 重复箱体 | `InstanceBuffer.Box(cx, cy, cz, sx, sy, sz, argb)` 接收中心和完整尺寸。多次复用缓冲时 `Clear()`，持有方在最后一次消费后 `Dispose()`。 |
| 固定框架 | `StaticMeshBaker.BakeBoxes(boxes, uvSize, tintMix)` 返回 `List<Mesh3D>`。全部遍历。每箱 24 顶点、12 三角形，默认每块最多 60000 顶点。大量建筑可查 `BakeBoxesChunked`，按实例中心分桶，跨区长墙留意实际包围盒。 |
| 自定义轮廓 | `Mesh3D.Vertex(px, py, pz, nx, ny, nz, u, v)` 返回索引。`Triangle(a,b,c)` 或 `Quad(a,b,c,d)` 组面，四边形沿 a-c 切分。凹面先三角化。硬边和 UV 缝按法线与纹理坐标拆顶点。 |
| 外部模型 | `GltfLoader.LoadFile` 读取 glTF/GLB，静态道具查 `PropLibrary`。`CharacterRig.Init` 选首个蒙皮图元，多部件角色先核对加载覆盖范围。导入成功不能证明能够导出。 |

## 网格数据与材质

- 同一网格统一用 `Vertex` 或 `VertexC`。后者追加线性 RGBA。用 `StrideFloats()` 读实际步长，普通顶点 8 个 float，带色 12 个。`VertexArray()` 和 `IndexArray()` 提供副本，适合离线验证，避免每帧取回。修改副本不会改原网格。
- `Triangle` 写入时直接转为 `ushort`。生成前检查原始索引非负且小于顶点数。大网格保留 `int[]` 索引，先用 `LargeMeshPartitioner3D.PartitionStaticMesh32(vertices, vertexCount, colored, indices32, maxVerticesPerChunk)` 分块，再提交各块。截断后检查无法找回原索引。
- `AppendFrom` 只拼接数据，输入须在同一坐标空间。非空网格颜色布局冲突或总顶点数超过 65535 会返回 false。拆批后重试当前件，单件已超限则从原始数据拆分。保留每块材质与包围盒。
- 箱体烘焙按世界平面投影，`uvSize` 是每次重复的世界长度，使用正值和可重复纹理。`tintMix` 为 0 时忽略实例色，为 1 时乘全量实例色。烘焙还会按高度压暗底部。需要多种贴图时先按材质分组。
- `PbrMaterial` 中 `Albedo`、`Normal`、`Orm` 分别对应底色、法线、遮蔽/粗糙度/金属度。`Bind` 设置后续绘制状态，底色贴图沿绘制调用传入，结束后按项目惯例 `Unbind`，避免后续物体继承状态。

## 最小可运行检查

[货架示例](../examples/Shelf.zan) 包含生成函数和独立 `Main`。将 `ZANC` 设为编译器路径，`SKILL_DIR` 设为本技能目录。在已有的空临时目录用 PowerShell 运行，避免复用旧产物。

```powershell
& $env:ZANC (Join-Path $env:SKILL_DIR 'examples/Shelf.zan') --auto-stdlib --check-leaks -o ./shelf.exe
if ($LASTEXITCODE -ne 0) { throw 'Shelf build failed' }
& ./shelf.exe ./shelf.mesh.json ./shelf.png
if ($LASTEXITCODE -ne 0) { throw 'Shelf check failed' }
```

要求输出 `PASS shelf bounds, indices, triangles and invalid inputs`，并检查运行日志无泄漏。五层规格为 19 个箱体、228 个三角形，两层规格为 10 个箱体、120 个三角形。无参数时只跑几何检查，第一个路径写网格，第二个路径写预览。迁入项目只取生成逻辑，沿用项目入口。

## 模型检查与四视图

- 本地传入 `List<Mesh3D> parts`。`Zan.Modeling.Inspection` 中 `MeshInspector.Check(parts)` 返回报告，查 `Valid()` 和 `Error`，用 `ToJson()` 记录统计。`MeshDocument.Encode(parts)` 生成检查用 JSON，`MeshDocument.Decode(bytes)` 返回 `Parts` 与 `Report`。文件只保存顶点和索引，变换需预先应用，材质贴图、绑定和动画另由游戏检查。
- `Zan.Modeling.Preview` 的 `ModelPreview.Render(parts, 384)` 直接返回 PNG 字节。渲染复用软件光栅器，按正、右、顶、斜视排列，每格独立等比取景，使用顶点色。先检查模型再生成图。超出投影采样预算时先缩小单格，必要时按空间分块查看。
- MCP 使用工作区相对路径。将前述示例产物放在当前工作区时，调用 `zan_model_validate({"file":"shelf.mesh.json"})` 并检查 `valid`。错误定位从零计数，非单位法线数和面朝向与法线相反的数量是警告。调用 `zan_model_snapshot({"file":"shelf.mesh.json","size":384})` 返回统计及 PNG 图片。`size` 为单格像素边长，范围 128–512，默认 320。两者只读数据，不编译 `.zan` 文件。

## 交付前的验证顺序

1. 用标称值、最小合法值和越界值验证生成器。汇总所有块的外包尺寸、接地高度和三角形数。测分块时在独立测试进程把 `StaticMeshBaker.MaxVertsPerMesh` 设为 48，要求至少两块且总几何不变。共享进程不要改全局上限。
2. 自定义网格还要查非有限数、零面积、索引数能否被 3 整除、法线长度。用 `(b-a) × (c-a)` 和预期面法线点积查绕序，镜像变换留意翻面。非均匀缩放用逆转置变换法线并归一化。仅对需要封闭的实体检查每条几何边双面相接，先考虑硬边和 UV 缝造成的重复位置。
3. 复用现有场景或预览宿主。已加载的 `PropAsset` 可查 `ModelThumbnail.Draw`，裸网格沿项目的网格上传或 `SoftRenderer3D.RegisterMesh` 路径。记录种子、视角、光照和分辨率，固定曝光。先看正面、侧面和斜视白模，再看材质与实际相机。检查截图像素含目标物，不能凭文件存在判定通过。
4. 缺面先核对分块提交、索引截断、绕序和剔除。接缝发黑查法线和重面。贴图发糊查 UV 密度与采样。大量重复物体卡顿时分别测生成、上传、绘制和整帧耗时，记录当前可见实例与批次数，优化后用同一视点复测。
