# Zan · 让灵感运行

48 秒的中文品牌短片。一颗金星在大肥鹅身边亮起，赞宝提出创意，星光随一行 Zan 表达式起伏。片尾两位吉祥物一起出场，金星落回官方标志。全片采用屏内文字和原创立体声配乐，无旁白。

## 分镜与依据

| 时间 | 内容 |
| --- | --- |
| 0–4 秒 | 大肥鹅特写从[官方双人原画](../../assets/brand/mascot/zanzi-hero.png)沿外轮廓裁出，设备屏幕复用同一纹理，配色与字标遵循 [Zan VI](../../assets/brand/VI.md) |
| 4–8 秒 | [赞宝与大肥鹅](../../assets/brand/mascot/zanzi-hero.png) 引出需求，展示 [Zan MCP](../../zan-site/agent-guide.md) 的 API 查询和编译工具 |
| 8–12 秒 | [Pulse.zan](Pulse.zan) 的表达式驱动星体、波形和读数 |
| 12–20 秒 | 芯片和轨道示意 [LLVM AOT 与 ARC](../../zan-site/docs/overview.md) 的原理 |
| 20–26 秒 | Windows、Linux、macOS、Android、iOS、鸿蒙和 WebAssembly，目标说明见 [zanc 命令行文档](../../docs/ZANC_CLI.md) 第 3 节与第 8.2 节 |
| 26–30 秒 | 同一份源码在 Windows x64 与 WebAssembly/WASI 的实际输出对比 |
| 30–34 秒 | 齿轮装配示意游戏和 CAD 共用的 [Zan.Render3D](https://github.com/joyspinch/zan-render3d/blob/main/README.md) |
| 34–38 秒 | 用真实波形的四个采样值示意 [Xlsx 公式计算](https://github.com/joyspinch/zan-xlsx/blob/main/README.md) 和 [Office 多人协作](https://github.com/joyspinch/zan-office-collab/blob/main/README.md) |
| 38–42 秒 | 自举编译器的[实际入口](../../src/compiler/Driver/Program.zan) |
| 42–48 秒 | 金星回到官方标志，[赞宝和大肥鹅](../../assets/brand/mascot/zanzi-hero.png) 邀请观众访问 [Zan 官网](https://www.zanlang.top/) |

设备、齿轮和协作表格采用概念动画。实测范围限于 `Pulse.zan` 的 120 个缩放系数，按百万分之一取整后逐项比对。两份二进制分别在 Windows 和 Node.js WASI 下运行。该片没有测量各平台吞吐量，也没有在每种设备上实机运行。

## 重新出片

从 Windows 仓库根目录运行。需要已构建的 `build/zanc.exe`、仓库的 wasm32 工具链、PowerShell 7、Python 3 与 NumPy、Node.js 22 与可解析的 `playwright` 模块、支持 WebGL 2 和 WebCodecs 的 Chrome、FFmpeg 和 FFprobe。字体使用微软雅黑、Consolas 与 Segoe UI。

```powershell
node video/pulse/render.mjs prepare
node video/pulse/render.mjs proof 2.5 6.5 10.5 14.5 18.5 24 29 32 36.6 40 45.5
node video/pulse/render.mjs proof tall
node video/pulse/render.mjs export
node video/pulse/render.mjs export tall
```

`prepare` 通过共享构建锁编译两个目标，执行对比并合成 48 kHz 双声道配乐。`measure` 可复用上次编译的二进制重新校验、生成音轨。修改 Zan 源码后需重跑 `prepare`。`proof` 的抽帧和中间文件在 `build/zan-pulse/`。布局和文字由 `film.html` 控制，三维几何、材质和光效在 `scene.frag`。

`export/` 中的横版与竖版各有 MP4、封面和嵌入音轨的独立 HTML。Chrome 首次打开 HTML 需等待本机着色器编译完成，单击画面或按空格播放、暂停。地址尾部加 `?shot=10.5` 可定位单帧。MP4 使用 WebCodecs 逐帧编码，FFmpeg 封装音视频，每版 2880 帧。横版另有 1080p 的轻量副本。
