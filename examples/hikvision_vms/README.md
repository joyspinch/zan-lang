# HikvisionVms - 海康威视多路摄像头监控中心 GUI 示例

基于 `Zan.Gui` + `Zan.Sdk.Hikvision`（零海康 DLL 纯 Zan 协议栈）构建的桌面安防监控工作台（类 iVMS-4200 / NVR 多画面监控墙）。

## 核心特性

- **真实 25fps 视频流解码播放**：集成 `Zan.Gui.Media.VideoPlayer` + `Zan.Media.VideoDecoder`（后台多线程解码、双缓冲零阻塞上屏）：
  - 启动自动通过内置纯 Zan Y4M 引擎播放 25fps 多场景动态视频流（零外网与 FFmpeg 依赖）；
  - 填入真实海康摄像头 IP/账号/密码点击 **「连接真机」**，先连 ISAPI 读取设备信息并自动升级为 **真机 RTSP 主码流 25fps 实时播放**（RTSP 不可达时自动降级为 ISAPI JPEG 实景轮询）；
  - 支持在左侧流地址栏直接输入任意 `rtsp://` / `http://` / 本地 `.mp4` / `.y4m` 地址点 **「拉流」** 即刻播放。
- **经典多画面分屏模式**：支持 **1 画面（单屏放大）/ 4 画面（2×2）/ 9 画面（3×3）/ 16 画面（4×4）** 一键切换，点击任意画面格或左侧通道列表实时切换高亮选区，切页/隐藏槽位自动暂停解码节省资源。
- **零自绘标准组件**：整窗采用声明式 HTML/CSS 与标准 `VideoPlayer`、`Image`、`Button`、`Input`、`Panel`、`StatusBar` 控件，遵循 `gui-design` 令牌规范并支持标题栏实时换肤（默认深色 `obsidian` 皮肤）。
- **零海康 DLL 全协议控制**：后台异步 SADP 扫描、PTZ 8 向方向盘/变倍/预置点、远程开门与实时告警事件流。

## 编译与运行

在仓库根目录执行（使用纯 Zan 自举编译器 `build\zanc2.exe`）：

```powershell
.\build\zanc2.exe examples\hikvision_vms\src\HikvisionVms.zan examples\hikvision_vms\src\CameraChannel.zan examples\hikvision_vms\src\CameraSceneSvg.zan examples\hikvision_vms\src\DemoStreamGenerator.zan examples\hikvision_vms\src\CameraBackend.zan --auto-stdlib --embed examples\hikvision_vms\src\HikvisionVms.html=src/HikvisionVms.html --subsystem windows --link-lib ws2_32 --link-lib mswsock --link-lib psapi --link-lib advapi32 --link-lib dwmapi --link-lib gdi32 --link-lib imm32 --link-lib user32 --link-lib rpcrt4 --link-lib ole32 --link-lib dwrite -o _scratch\hikvision_vms.exe
.\_scratch\hikvision_vms.exe
```
