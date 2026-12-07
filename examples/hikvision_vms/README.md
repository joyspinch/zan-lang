# HikvisionVms - 海康威视多路摄像头监控中心 GUI 示例

基于 `Zan.Gui` + `Zan.Sdk.Hikvision`（零海康 DLL 纯 Zan 协议栈）构建的桌面安防监控工作台（类 iVMS-4200 / NVR 多画面监控墙）。

## 核心特性

- **经典多画面分屏模式**：支持 **1 画面（单屏放大）/ 4 画面（2×2）/ 9 画面（3×3）/ 16 画面（4×4）** 一键切换，点击任意画面格或左侧通道列表实时切换高亮选区。
- **零自绘标准组件**：整窗采用声明式 HTML/CSS（Flex + Grid）与标准 `Gui.Widget.Image`、`Button`、`Input`、`Panel`、`StatusBar` 控件，遵循 `gui-design` 令牌规范并支持标题栏实时换肤（默认深色 `obsidian` 皮肤）。
- **零 DLL 真机接入能力**：
  - **SADP 扫描**：后台异步调用 `Sdk.Hikvision.Discovery.SadpDiscovery.DiscoverAsync` 探测局域网海康设备；
  - **ISAPI 实时画面**：输入真实海康设备 IP/端口/账号/密码点击连接后，后台异步调用 `Sdk.Hikvision.Isapi.IsapiClient` 读取设备型号并周期抓取 JPEG 画面写入标准 `Image` 控件内存纹理；
  - **PTZ 云台与门禁**：8 向方向键 + 停止 + 变倍 + 预置点 1/2/3 + 远程开门，真机模式下直发 ISAPI 指令，无真机时自动运行高仿真多场景演示；
  - **实时告警流**：展示移动侦测（VMD）、周界越界、人脸通行等告警事件日志，并可按当前通道直接生成标准 `HikvisionRtsp` 拉流地址。

## 编译与运行

在仓库根目录执行（使用纯 Zan 自举编译器 `build\zanc2.exe`）：

```powershell
.\build\zanc2.exe examples\hikvision_vms\src\HikvisionVms.zan examples\hikvision_vms\src\CameraChannel.zan examples\hikvision_vms\src\CameraSceneSvg.zan examples\hikvision_vms\src\CameraBackend.zan --auto-stdlib --embed examples\hikvision_vms\src\HikvisionVms.html=src/HikvisionVms.html --subsystem windows --link-lib ws2_32 --link-lib mswsock --link-lib psapi --link-lib advapi32 --link-lib dwmapi --link-lib gdi32 --link-lib imm32 --link-lib user32 --link-lib rpcrt4 --link-lib ole32 --link-lib dwrite -o _scratch\hikvision_vms.exe
.\_scratch\hikvision_vms.exe
```
