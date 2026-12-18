# Zan.Render3D Universal Cross-Platform AAA 3D Showcase

纯 Zan 零 C 胶水跨平台 3D 渲染引擎全硬件自检与实时基准示例，演示一套业务代码如何无缝自适应：

- **Vulkan 1.4**（NVIDIA / AMD / Intel / Qualcomm / MoltenVK）
- **Direct3D 12**（NVIDIA / AMD / Intel / Microsoft WARP）
- **Apple Metal 2.x**（macOS / iOS Apple Silicon）
- **CPU 多线程 SIMD `SoftRaster3D`**（零 GPU / 无头 CI / 嵌入式兜底）

每个活跃后端会依次验证并输出 720p 实时帧率与像素校验结果：
1. **前向硬件实例化 PBR + 2048²/1024² PCF 阴影 + 4-Pass Compute 后处理（Bloom / FXAA / ACES）+ `GuiRuntime.BlitPixels` 位图桥接**；
2. **3-MRT 延迟 PBR + 16×16 共享内存分块 1,024 动态点光源 + 4-Pass Compute 后处理**（Vulkan / Direct3D 12 原生零拷贝，其余平台自动回落）；
3. **256 骨骼 4 权重蒙皮（GPU LBS / CPU LBS 同构切换）**。

## 编译与运行

```powershell
build\zanc.exe examples\render3d_universal_showcase\Render3DUniversalShowcase.zan --auto-stdlib -o _scratch\render3d_showcase.exe
_scratch\render3d_showcase.exe
```
