# 从部件蒙版生成 Zan 曲面代码

从仓库根目录构建。输入是一张正面透明 PNG 和一张可选的侧面透明 PNG。把待测部件上下裁齐，所有行的中列都要落在部件上。两图需要对应相同的上下截面，正面横向朝 +X，侧面横向朝 +Z。中心线可弯曲的部件可直接调用 `ReferenceStrip3D` 并传入每行种子。

```powershell
pwsh -File scripts/build_gate.ps1 -Command 'build/zanc.exe examples/image_to_profile/ImageToProfile.zan --auto-stdlib -O3 -o build/image_to_profile.exe'
& build/image_to_profile.exe front.png side.png 0.8 0.7 16 build/Calf.zan
& build/image_to_profile.exe front.png - 0.8 0.7 16 build/Single.zan
```

最后四个参数依次为模型高度、缺少侧图时采用的深宽比、截面数和未占用的源码路径。截面数在 2 和正面图高度之间。工具报告每个视角两侧轮廓的最大误差，单位为原图像素。增加截面数可以保留局部轮廓，也会保留蒙版噪声。把生成的 `.zan` 与调用方一起编译，在 `using Zan.Game.Render3D;` 下调用 `Mesh3D part=ImageProfile.Create().Build(40,32);` 生成网格。

模型按椭圆截面放样。需要提前分割背景、遮挡和交叠部件。普通不透明照片会被拒绝，程序不会自动推断人体骨架、背面或真实材质。
