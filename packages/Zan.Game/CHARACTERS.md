# 从轮廓到骨骼动画

[完整可运行示例](../../tests/conformance/game_character_pipeline.zan)从两张小型蒙版生成网格，计算蒙皮权重，用 IK 驱动关节，在不同骨长的角色之间传递动作，并检查软件渲染结果。以下模块可以分别导入。

| 导入 | 用途 |
| --- | --- |
| `Zan.Game.Animation` | `Skeleton`、绑定姿势、`LayeredAnimator3D` 和两骨 IK |
| `Zan.Game.Animation.Rigging` | `LimbConstraint3D`、`Contact3D` 和 `PoseRetargeter3D` |
| `Zan.Game.Render3D.Characters` | `SilhouetteLoft3D` 和 `EnvelopeBinder3D` |
| `Zan.Game.Render3D.Characters.Universal` | `CharacterSkin3D` 连接 `SkinnedMesh3D` 与 `UniversalSkinnedRenderer3D` |
| `Zan.Game.Animation.Rigging.Humanoid` | 身材参数、图纸标注、23 关节骨架和四肢 IK |
| `Zan.Game.Render3D.Characters.Reference` | 轮廓部件对齐、自动蒙皮与变形检查 |
| `Zan.Game.Render3D.Modeling.Strands` | 曲线扫掠、分束、弧长采样与链式蒙皮 |

## 由参考图生成可动部件

[运行用例](../../tests/conformance/game_character_pipeline.zan) 的 `Drawing`、`ReferenceRig` 展示完整输入。已有尺寸时可直接从 `new BodyDimensions3D(1.68f)` 开始，默认值是造型起点。肩宽、髋宽都是左右关节中心的全宽，`Foot` 为脚踝至趾端的水平距离。所有长度使用同一单位，肘膝屈曲限制用度。修改尺寸后重建骨架和绑定。

1. 选直立、接近正交的正面图。手工在 `BodyLandmarks3D` 上填写头顶、鞋底、下巴的 Y 坐标，左右肩、左右髋及同一侧的肘、腕、指尖、膝、踝坐标。像素坐标向右、向下增加。`Shoulder`、`Hip` 指被量取的一侧，`OtherShoulder` 和 `OtherHip` 提供对侧 X。左右按对称体型生成。遮挡的关节需要人为定点。
2. 可选同姿势侧视图，补同侧标注和趾端 `Toe`，水平轴朝向任选。两图按头顶和鞋底校准比例，对应关节的纵向误差超过身高的 4% 会拒绝配准。`front.Measure(height, side)` 用正面的 XY 和侧面的水平差推算骨长。`side` 为 `null` 时只量投影长度，脚长采用身高的 12%，可修改。屈腿拉直后骨架全高可能改变。透视照片、坐姿或被遮挡的背面需要额外信息。
3. 部件图在独立透明图层上沿骨链拉直，骨轴位于图层水平中线，正面向右为 +X，侧面向右为 +Z。保留轮廓两侧的透明像素，调用 `SilhouetteLoft3D.FromArgb`。`ReferencePart3D` 的关节顺序对应图层从上到下，要求关节相邻且绑定姿势共线。宽度由部件高度和蒙版像素比例确定。单视图 `depthRatio` 是厚度与宽度之比，双视图直接采用侧面轮廓。`blendRadius` 使用场景单位。

```zan
BodyDimensions3D size=front.Measure(1.68f,side);
HumanoidRig3D actor=new HumanoidRig3D(size);
BodySide3D arm=actor.Left;
int[] chain=new int[] {arm.Shoulder,arm.Elbow,arm.Wrist};
SilhouetteLoft3D mask=SilhouetteLoft3D.FromArgb(pixels,width,height,128);
ReferencePart3D sleeve=new ReferencePart3D(actor.Bones,chain,mask,null,0.8f,0.055f,48,32);
arm.Arm.Solve(target,pole,1.0f);
SkinDeformation3D report=new SkinDeformation3D(sleeve.Skin,actor.Bones);
```

`Rest` 是对齐后的网格，`Skin` 可交给 `CharacterSkin3D`。`SkinDeformation3D` 用当前骨骼矩阵重新计算所有顶点，适合离线验收。`MinAreaRatio`、`MaxAreaRatio` 对应 `MinTriangle`、`MaxTriangle`，三角形编号从 0 起。`Collapsed` 统计面积小于绑定姿势 1% 的面。面积指标无法证明没有翻面或穿插。`actor.Reset()` 恢复绑定姿势并清除 IK 历史。`other.RetargetFrom(actor)` 按骨名建立旋转映射，逐帧 `Apply(1.0f)`，目标保留自己的骨长。

## 用一条曲线生成一组发束

`StrandKnot3D` 依次指定中心点、两个截面半径和扭转弧度。`Strand3D(knots, widthAxis, steps, sides)` 对每段做三次插值，沿曲线平行移动截面。端环开口，发尖保留正半径。`guide.Branch(startAngle,endAngle,lift,radius,sides)` 按主发束表面生成细束，角度用弧度，抬升和半径用模型单位。弯曲半径过小仍可能自交。

```zan
Strand3D guide=new Strand3D(knots,Vector3.UnitX,8,16);
Strand3D fine=guide.Branch(0.2f,0.7f,0.004f,0.001f,6);
StrandRig3D rig=new StrandRig3D(bones,-1,"braid",guide.Anchors(5));
rig.Append(batch,guide,0,0xa6bce9,15,218);
rig.Append(batch,fine,0,0xddeeff,15,218);
rig.Rotate(2,Quaternion.FromEulerDegrees(0,0,8));
rig.Update();
rig.WritePairs(palette,0,Transform3D.Identity);
```

`Anchors` 按中心线弧长取点，返回模型坐标。骨链挂在父骨骼时需先把锚点转入父骨骼绑定空间，网格仍用模型坐标。每行在相邻两个关节之间平滑插值。每条五关节链使用四个矩阵对，调用方需为每对保留 32 个 float，材质和区域编号由绘制方约定。建模时 `Append` 一次，姿势变化后 `Update` 一次，再用 `WritePairs` 上传或 `Deform` 计算 CPU 顶点。见 [鹅娘发束](../../video/catch/Hair.zan)。

## 生成部件

`SilhouetteLoft3D.FromArgb(pixels, width, height, 128)` 接受 `Zan.Drawing.Imaging.ImageCodec.CopyArgb` 取得的顶行优先 ARGB 像素，去掉首尾空行。直接传 8 位 alpha 数组时先裁掉空行。正面图横向对应 +X，侧面图横向对应 +Z，+Y 向上。两张正交图需要同姿势、相同的上下裁切范围、方形像素，中心线位于各自图像水平中央。

`front.Build(side, 1.0f, 0.7f, 64, 48)` 沿高度取 64 圈，每圈 48 段，网格高度为 1 个场景单位。侧图为空时假定前后厚度等于该行宽度的 0.7 倍。每圈按椭圆拟合，图像底部对应 Y=0。UV 接缝和端盖使用独立顶点。降低圈数和每圈段数可以生成远景网格，交由 `LodGroup3D` 选档。

单行只能有一个连续实心区间。请先拆分有缝隙的四肢、发饰和其他部件。该方法适合形体初稿，无法推断遮挡处的细节、凹陷、孔洞或纹理。带姿势变化的插画需要重新配准或手工建模。已有带蒙皮的 glTF 资产可以直接走原有导入管线。

## 绑定和更新

1. 在同一模型空间建立 `Skeleton`。传入各骨段的子关节编号和半径。`EnvelopeBinder3D` 在绑定时缓存父子坐标，按点到线段的距离分配父骨骼影响，保留最多四个不同父骨并归一化。左右袖子分开指定骨段，可防止相邻躯干误绑。`Bind` 接受普通 8 浮点顶点的 `Mesh3D`，保留索引、法线和 UV。半径和碰撞净距都用场景单位。
2. 初始化渲染器后调用一次 `CharacterSkin3D.Bind`，自动生成法线贴图使用的切线和镜像符号。每个实例绑定一个渲染器当前网格。骨架上限为 256，超过时需按子网格拆分骨骼表。调用方管理设备、材质、贴图和释放。旧的 64 骨骼绘制路径维持原有上限。
3. 每帧先采样基础动作。`PoseRetargeter3D` 使用按目标顺序排列的源骨骼下标，−1 保留该关节本地姿势。两套骨架共用世界轴，按绑定时的世界旋转差修正姿势。目标骨长、平移和缩放保持原值。根位移和脚底锁定由应用处理。重新绑定后重建映射和包络。
4. 在同一个世界空间调用 `Contact3D.OutsideCapsule` 求出位置，再用 `LimbConstraint3D.Solve` 求腕部或脚踝。关节须直接相连，使用统一缩放。弯曲角单位为度，伸直是 0，最大值小于 180。权重为零时保留原动画。不可达目标投影到允许范围，返回成功表示解算完成。检查最终位置可判断是否够得着。接触是单点投影，快速运动、多个障碍和衣料需要额外碰撞处理。
5. 调用 `UploadPose()` 更新骨骼矩阵，随后绘制。每个角色独占可变姿势与求解器。跳切或乱序采样时先恢复基础姿势并 `ResetHistory()`，避免上一帧的弯曲平面影响退化目标。

## 比例、轮廓与换装

`Zan.Game.Animation.Rigging.Humanoid.BodyProportions3D` 的默认值是一组可编辑的设计比例。`Heads` 是身高除以头顶到下巴的距离，`ThighShare` 是大腿占髋至踝长度的比例。其余值相对身高。肩宽和髋宽用左右关节中心距离，不能把衣物外边缘直接当成关节。`Resolve(height)` 在给定身高内计算各段骨长，非法次序和负长度会报错。

```zan
BodyProportions3D style=new BodyProportions3D();
style.Heads=7.5f;
BodyDimensions3D size=style.Resolve(1.65f);
HumanoidRig3D actor=new HumanoidRig3D(size);
LandmarkMap3D leg=new LandmarkMap3D(new double[] {0,14,72,130},
    new double[] {0,size.AnkleHeight,size.AnkleHeight+size.Shin,size.HipHeight});
double seamHeight=leg.Map(28);
double drawingRow=leg.Project(seamHeight);
```

### 成人预设与场景接触

`BodyProportions3D.AdultFemale()` 和 `AdultMale()` 返回独立可调的美术模板。两者共享 23 个节点、骨骼名称和动作限制。模板没有统计学或医学含义。`StandingMeasures3D` 只要求身高，其他值为零时沿用预设。高度从足底向上量，宽度指关节中心距，`Foot` 是踝关节中心到脚趾的水平前向距离。肘、膝屈曲以度为单位，0 表示伸直。颈长等于身高减头高再减肩高。

```zan
using Zan.Game.Animation.Rigging.Humanoid;
using Zan.Game.Animation.Rigging.Humanoid.Seating;

BodyProportions3D templateBody=BodyProportions3D.AdultFemale();
StandingMeasures3D measures=new StandingMeasures3D(1.65f);
measures.HipHeight=0.895f;
measures.KneeHeight=0.475f;
BodyDimensions3D body=templateBody.Fit(measures);
HumanoidRig3D rig=new HumanoidRig3D(body);
SeatFit3D seated=Seat3D.Chair(1).Fit(body,0.045f,0.09f,0.02f);
```

`Seat3D.Chair(1)`、`Bench(1)` 使用米，厘米场景传 100。可替换高、深、宽。坐姿假设大腿水平，原点在座面后缘中心正下方的地面，+Z 向前。依次输入髋关节高出座面的距离、距后缘的前向距离、鞋底厚度。返回髋中心、右膝和右踝目标点，镜像 X 得到另一侧。`InRange` 仅表示膝弯曲角在设定范围内。`FootrestHeight` 为脚踏高度，`KneeClearance` 和 `SideClearance` 是关节中心距离，应用时另扣除体表和服装厚度。这里没有生成家具网格或自动执行碰撞求解。

### 参考图与轮廓

`LoftProfile.Softened(intervals)` 生成均匀三次 B 样条近似，保留首尾截面。较小的区间数会丢失细节，内部标点可以移动。优先用于皮肤等连续曲面。需要准确过点的工业构件、衣缘和接缝继续使用原始轮廓。用 `MaxErrorPixels` 检查平滑前后的偏差。

有站姿标点时可用 `BodyProportions3D.FromStanding(front,side,0.02f)` 替代默认模板。容差相对图中身高，检查两侧肩髋高差和腿伸直后的身高变化。`side` 可以为空。通过这些检查仍不能排除透视缩短、被遮挡的关节或相机俯仰。坐姿照片不适合直接量站高。`LandmarkMap3D` 输入坐标严格递增，目标坐标可以严格递减，越界使用端部线性外推。

`Zan.Game.Render3D.Characters.Reference.ReferenceStrip3D` 从透明图上每行的种子向两边取一个连续区间。构造参数依次为 ARGB、宽、高、首行、末行后一行、每行种子列、横向原点和 alpha 阈值。`Stations(side,height,depthRatio,count)` 生成可编辑的 `LoftProfile` 控制点。`MaxErrorPixels` 在每一行重新投影并报告最差边缘偏差。轮廓误差无法判断背面细节。可运行的 [图片转代码示例](../../examples/image_to_profile/README.md) 使用这组接口。

`Zan.Game.Render3D.Characters.Reference.ReferencePatch3D` 用三对不共线标记点求局部仿射变换。构造时先传入直通 alpha 的 ARGB 像素、宽、高，再传入三个模型平面点和对应的三个图片点（均为 `Vector2`）。图片左上角像素中心是 (0, 0)。`Project(x,y)` 计算像素坐标。`SampleRgb(x,y,fallback)` 先按透明度合成再双线性采样，在图外返回备用色。输入数组由调用者维护，采样期间保持不变。变换会延伸至三角形以外，建议逐区指定混合权重，排除遮挡、轮廓外的像素和独立活动部件。此方法只能对齐可见局部，照片中的光影也会进入颜色。用白模检查几何，避免将投影出来的明暗误认为深度。

`Zan.Game.Render3D.Characters.Wardrobe.Outfit3D` 按从外到内的顺序组装。每个项目约定区域位，例如长靴内脚掌为 1，小腿为 2。`Cover(1)` 后 `Visible(3)` 仍为真，只有所有位都被覆盖时才隐藏。0 永远可见，适合活动边缘。可在生成时跳过隐藏部件，也可以在换装时调用 `Compact(mesh,triangleRegions)` 一次，重建可见三角面和顶点索引，保持 UV、法线和骨骼权重。结果没有顶点时跳过绑定和绘制。保留原始网格用于下次换装。覆盖规则由模型提供，透明布料、开衩裙摆和极端姿势需要保留安全余量。它不会自动检测遮挡或取消骨架更新。
