---
name: zan-modeling
description: 用 Zan 直接做 3D 程序化建模、参数化道具、模块建筑和场景资产，或修复 Mesh3D 网格、法线、UV、材质、LOD 和模型比例时使用。覆盖参考图拆解、几何检查与多视角验收。数据表与存档建模用 data-modeling。
---

# Zan 程序化三维建模

把模型做成可复用的 Zan 生成函数。优先沿用项目的网格类型、资产加载和预览入口。规则形体可直接生成并交给游戏使用，无需安装 Blender 或中转 GLB。已有角色骨架、复杂曲面或指定交换格式时，先查目标管线能保留哪些信息。

多部件道具、曲面外壳或 Sculta 风格管线可用 `zan-model` 的 `.pipe` 子集。工具可用时先 `zan-model inspect item.pipe`，用 `zan-model studio item.pipe item.png 28 54` 检查透视，再用 `zan-model verify item.pipe <X> <Y> <Z> <容差>` 核对外包尺寸。局部间隙、贴图和粗糙度另在目标渲染器检查。源码仓示例见 `tools/zan-model/README.md`。

预览与游戏共用 `.pipe`。确认 `Zan.Game.Render3D.Modeling.ModelPipe.Evaluate(source, colors, materials)` 可用后，传入两个独立的空 `List<int>`，按部件读取颜色和材质槽，−1 表示未指定。`rounded` 生成圆角箱，`material` 分配槽。宿主映射贴图，`IndustrialAssembly.PlaceUv` 保留手工 UV，`Place` 使用世界投影。MCP 网格快照使用网格 JSON，先转换几何。

参数化几何优先查 `Zan.Modeling.Shapes` 的平倒角箱、轮廓拉伸、旋转成型和扫掠管。验证和预览用 `zan_model_validate`、`zan_model_snapshot` 读取 `MeshDocument.Encode` 生成的文件。未提供这些工具时直接用 `MeshInspector.Check` 和 `ModelPreview.Render`。接口、支持范围和示例命令见 [网格与预览](references/mesh.md)。

工业建筑、装卸区和货架先查 `Zan.Modeling.Industrial`。组件包络、开洞、米制 UV 和 GPU 材质接法见 [工业构件与材质](references/industrial.md)。独立项目自带素材和来源记录，避免生成脚本或运行时依赖另一个游戏目录。

从人物设定图或照片还原、修正相似度时，先读 [素材确认、生成与回投对比](references/reference-fit.md)。

## 从需求到可用资产

1. **确定用途和尺度。** 在项目中找一个同视角的现有资产，确认单位、上轴、朝向、枢轴、材质和镜头距离。新建独立游戏道具可默认米制、Y 向上、底面中心为原点，说明假设。用户给定的外尺寸包含边框和突出件，除非另有约定。单张图不能确定深度，标出推断值，留成参数。
2. **先识别轮廓，再拆件。** 从参考图提取长宽高比、负空间和能辨认物体的两三个特征。先做主体白模，再做承重结构、连接与分缝，最后按屏幕可见大小决定倒角、贴花和磨损。做道具、建筑、材质或变体时读 [造型与装配](references/design.md)。
3. **选择实际可用的路径。** 写代码遵循 `zan-development` 和 `zan-dev-standards`。先核对使用方命名空间与 SDK 签名，再读 [Zan 网格与验证](references/mesh.md)。组合箱体可从 [货架示例](./examples/Shelf.zan) 的 `Shelf.Build` 开始。需要接游戏帧循环、GPU、输入或场景截图时同时使用 `game-dev`。
4. **扁平参数门面与同源派生（保持可编辑，拒绝套娃）**。将每个资产封装为接收具名标量参数的扁平生成函数，**禁止**为单一模型配套多层 `*Builder / *Factory / *Request` 空壳包装类；碰撞盒、交互锚点与渲染网格从同一组尺寸真源直接派生（单源声明，拒绝两份硬编码坐标）。重复件用局部坐标阵列，变体保留确定性种子；静态件按材质与空间分组在初始化期一次构建并缓存紧凑 `Mesh3D` 缓冲，帧循环内零网格重分配、只更新必要变换。
5. **按交付内容验证。** 几何函数跑正常、边界和非法输入，检查所有分块。交付画面时用同一生成函数做白模和材质预览，实际查看截图，再放回目标镜头检查。可动件检查闭合、运动中、全开三态。若发现比例或穿插问题，改参数后用相同机位复查。

## 交付

给出生成入口、可调参数与单位、已运行的测试及结果。画面任务附实际截图与发现，性能任务给测试场景和测量值。区分 CPU 网格、渲染、游戏交互和导出验证。没有渲染条件时明确标注视觉未验证。只在请求涉及资源交换时制作导出，并在目标程序回读核对尺度、朝向、部件和材质。
