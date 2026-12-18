# zan-model

用 Zan 生成多部件网格，按顺序变换每个部件，查看统计、正交视图或透视效果，导出 OBJ。管线语法受 [Sculta](https://github.com/wrong-nebula/sculta) 启发。解析器和几何实现位于 `Zan.Game.Render3D.Modeling`，Zan 应用可直接调用 `ModelPipe`、`LoftProfile` 和 `SweepProfile`。当前子集不支持布尔运算、MCP 或 Sculta 项目文件。

在已构建 `build/zanc.exe` 的 Windows 仓库根目录运行以下命令。

```powershell
build/zanc.exe tools/zan-model/Main.zan tools/zan-model/Studio.zan --auto-stdlib -O2 -o build/zan-model.exe
build/zan-model.exe inspect tools/zan-model/vase.pipe
build/zan-model.exe preview tools/zan-model/vase.pipe build/vase.png
build/zan-model.exe render tools/zan-model/hairpin.pipe build/pin.png
build/zan-model.exe studio tools/zan-model/crh380a.pipe build/train.png
build/zan-model.exe studio tools/zan-model/hairpin.pipe build/overhead.png 35 60
build/zan-model.exe detail tools/zan-model/crh380a.pipe build/nose.png
build/zan-model.exe export tools/zan-model/crh380a.pipe build/train.obj
build/zan-model.exe verify tools/zan-model/crh380a.pipe 3.38 3.7 26.5 0.001
```

`preview` 与 `render` 分别生成正交四视图和单视图。`studio` 与 `detail` 使用透视投影，近似环境反射和接地阴影。`studio` 在输出文件后可加方位角（−360 至 360 度）和俯角（0 至 90 度），0° 方位位于 +Z，正角朝 −X。省略时保持原机位。预览采用 `rgb` 顶点色，实际贴图和粗糙度需在目标渲染器中检查。OBJ 按部件写出 `o part_N`，三角面以 `v/vt/vn` 索引位置、UV 和法线，带颜色的顶点使用 RGB 扩展，部分查看器会忽略颜色。`inspect` 输出部件数、顶点数、三角面数和 XYZ 外包尺寸。`verify` 依次接受 X、Y、Z 和绝对容差，匹配返回 0，超差返回 3，不检查自交、局部曲率或实物相似度。

## 三视图生成静态网格

`views` 读取正面、朝左的侧面、从背后看的背面。三张图应为相同姿态、近似正交、同一像素比例且等高，先把对应部位对到相同的行。按画布高度缩放，图像首尾两行的间距为 1。模型 Y 向上，正面朝 +Z。输出目录需已存在，文件名前缀不能含空格或 `#`，已有结果不会覆盖。导入 OBJ 时保留同目录的 MTL 和所有 PNG。

```powershell
build/zan-model.exe views front.png left.png back.png auto build/object
build/zan-model.exe views front.png left.png back.png tools/zan-model/pink.views build/character
```

`auto` 适合横截面近似椭圆的单个部件，逐行取外轮廓。优先用透明背景，纯 RGB 图按浅灰或白底估计，白色衣物容易漏检。遇到明显分离的轮廓时会报错。人物需按部位标注。[pink.views](pink.views) 针对一组 198×754、128×754、184×754 的特定裁切手工填写，换图需重标。原图不随仓库发布。

每行一个部件，最多 32 个。忽略空行和 `#` 开头的行。下面用两个截面示范语法。

```text
# blend,y,fL,fR,sL,sR,bL,bR,... | rings,sides,forward[,1] | x,y,width,height,depth,...
1,10,12,32,10,30,12,32,40,8,36,6,34,8,36 | 32,24,0 | 22,21,4,6,2
```

- 第一列为侧面贴图混合权重（0 到 1）。其后每七个数描述一个截面，依次为共用行号、正侧背三张图中各自从左到右的边界。坐标单位为像素，左上为原点，行号严格递增。轮廓中心取自正面，宽度按正背 3∶1 混合，前后深度取自侧面。
- 第二段可省略，默认 `40,24,0`，依次为高度环数、每环边数（至少 8 的偶数）、向前偏移的像素数。背面被遮挡时可加第四项 `1`，仅使用正面宽度并以正面颜色代替背面。第三段可添加多组正面局部起伏，每组为中心 x、y、横纵影响范围和有符号深度，均用像素。
- `ThreeViewLoft3D.Build` 根据截面插值生成网格，`Bake` 将图像颜色投到圆周 UV，左右共用同一侧视图。背面遮挡、前后位置与局部起伏需人工估计。贴图含原来的光影，可能重复头发、肩带等细节。用斜视图和无贴图白模检查体积与穿插。工具不推断关节、独立手指、衣服内层或遮挡面，也不生成动画绑定。

## `.pipe` 语法

每行从一个几何体开始。空行和以 `#` 开头的整行注释会跳过。`|` 后的操作按顺序应用在当前行生成的所有部件上。模型上限为 256 个部件和 262144 个顶点，每行最多 32 项。示例见 [花瓶](vase.pipe)、[发饰](hairpin.pipe) 和 [头车](crh380a.pipe)。

| 语句 | 参数含义 |
| --- | --- |
| `box(x,y,z)` / `panel(x,y,z)` | 长方体或圆角截面板件的三轴尺寸 |
| `rim(rx,rz,e,n,inner,depth,fillet)` | XZ 平面超椭圆空心框，Y 方向居中。`rx,rz` 为半轴，指数 `e` 为 2–8，周向段数 `n` 为 8–512 的 4 倍数。内圈按 `inner` 等比缩放（0 到 1 之间）。正圆角 `fillet` 小于深度和短轴处壁厚的一半，长轴方向按比例拉伸 |
| `dome(rx,rz,e,n,rise,thickness,rings)` | 轮廓参数同 `rim`。边缘在 Y=0，中心向 +Y 隆起 `rise`（可为零），平背位于 `-thickness`，厚度为正，径向 1–64 环。背面、侧壁、正面分别保留法线和 UV |
| `band(rx,rz,width,thickness,drop,n)` | 圆边半椭圆带，中心线为 `(rx*cos(t),-drop*sin(t),-rz*sin(t))`，t 从 0 到 π。竖直宽度与径向厚度均为正，半厚小于两条半轴，下垂量非负，4–512 段。UV 取中心线弧长与截面周长，两端独立封口 |
| `rounded(x,y,z,r,n)` | 居中的全尺寸圆角箱，12 条边和 8 个角连续过渡。半径大于零且小于最短半边。每 45° 分 1–16 段，建议从 1 开始。各面局部 UV 按生成尺寸投影，后续缩放不改变 UV |
| `cylinder(r,h,sides)` | 半径、高度和圆周分段数 |
| `loft(rows,sides, y,rx,frontZ,backZ,cx, ...)` | 环数和每环顶点数，接至少两组五元组。每组依次给出高度、横向半径、前深度、后深度和横向中心。高度严格递增，前深度大于后深度 |
| `sweep(rows,sides,depthRatio, x,y,z,r, ...)` | 二次贝塞尔路径的环数、周向分段和厚度比，接起点、控制点、终点三组坐标和半径 |
| `hull(divisions,sides,exponent, z,halfWidth,topY,baseY,centerX, ...)` | 每段细分数、周向分段数（4 的倍数）和超椭圆指数（1 至 16），接沿 Z 递增的至少两组截面 |
| `wrap(divisions,sides,offset, z,angle,halfAngle, ...)` | 在最近的 hull 上铺条带，接至少两组站位、中心角和半角。0° 指向车顶，正向转至 +X。使用壳体局部坐标，壳体后续变换不会传给条带 |
| `move(x,y,z)` / `scale(x,y,z)` | 平移或各轴正比例缩放 |
| `pitch(degrees)` / `yaw(degrees)` / `roll(degrees)` | 分别绕 X、Y、Z 轴旋转，单位为度 |
| `material(slot)` | 为当前行全部部件指定 0–255 的本地材质槽。`ModelPipe.Evaluate(source, colors, materials)` 接收两个独立的空 `List<int>`，按返回网格顺序写入颜色与槽号。未指定槽为 −1。OBJ 用 `g slot_N` 分组，无槽部件用 `g` 清除分组。材质和贴图由宿主映射，不生成 MTL |
| `rgb(r,g,b)` | 每通道 0 至 255 的整数 |
| `mirror(x)` | 保留原件，绕 X=x 平面镜像复制并反转三角形绕序 |
| `repeat(n,dx,dy,dz)` / `radial(n)` | 线性排列或绕 Y 轴环形排列，总数含原件 |

## 和谐号 CRH380A 头车习作

采用八编组列车的头车，单位为米。X 沿车宽，Y 从轨面向上，Z 从贯通端指向车鼻。车长 26.5、车宽 3.38、车高 3.7、转向架轴距 2.5，数据参考[中文车型资料](https://zh.wikipedia.org/wiki/和谐号CRH380A型电力动车组)与[英文车型资料](https://en.wikipedia.org/wiki/CRH380A)。车鼻各截面、玻璃、接缝及底部部件根据外形估算。当前样例含 176 件、50,468 个顶点和 93,580 个三角面，外包尺寸可以用上面的命令核对。精确复刻还需要原厂截面或实测数据。
