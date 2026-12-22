# DigitalTwinMonitor — 纯原生 Zan.Gui 工业数字孪生三维监控台

基于 `Zan.Modeling.Factory`、`SceneBuilder.PickRay` / `ApplyTelemetry` 与 `Zan.Gui` 标准桌面控件库构建的智能制造车间三维数字孪生桌面监控窗口：

- **零自绘标准控件架构**：全界面由 `Form`、`Panel`、`Card`、`Button`、`Tag`、`ScrollColumn`、`Slider`、`Drawer`、`Image` 与 `StatusBar` 组合而成，根节点零外边距满幅贴边。
- **异步非阻塞实时 3D 视口**：双 `SceneBuilder` 内存隔离（UI 线程独占毫秒级 `PickRay` 与 `ApplyTelemetry`，后台渲染线程独占 `GpuPbrSceneRenderer.RenderSceneArgb` 驱动 Apple Metal GPU 1x 交互帧与静止后 2x2 SSAA + PCSS + SSAO 高清收敛），单次 UI 事件响应严格低于 1 ms。
- **三维相机环绕缩放与预设工位**：左键拖拽环绕旋转、右键拖拽平移视角、鼠标滚轮无级缩放，并内置全局鸟瞰、1 号机械臂单元、五轴 CNC 工位、桥式天车与立体库、AGV 物流通道五组工位镜头预设。
- **毫米级三维设备射线拾取与实时遥测抽屉**：单击三维设备经 `GpuPbrSceneRenderer.ComputeFocusCameraRay` 与 `SceneBuilder.PickRay` 精确命中语义装备（自动排除拖拽与浮层遮挡防穿透），三维视口同步点亮选中装备高亮并滑出右侧 `Drawer` 实时遥测抽屉，支持在线切换 CNC 三色 HDR Andon 灯塔状态与一键聚焦。
- **15+ 自由度运动学滑块实时驱动**：侧栏 `Slider` 实时拖动 `ROB_01..03` 六轴串联机械臂（`J1..J6` + 平行气动夹爪）、`HALL_01_CRANE_01` 双梁桥式天车（大车 `BridgeZ`、小车 `TrolleyX`、吊钩 `HoistY`）及厂房卷帘门、CNC 防护滑门与 AGV 顶升机构。

## 编译与运行

```bash
DYLD_LIBRARY_PATH=/Users/qq/.homebrew/opt/llvm/lib \
  ./build/zanc $(find examples/digital_twin_monitor/src -name "*.zan") \
  --no-stdlib -I ./stdlib --pkg-dir /Users/qq/Desktop/zan-packages-split \
  -o build/digital-twin-monitor

# 启动桌面交互窗口
./build/digital-twin-monitor

# 运行自动化交互与多分辨率布局自检并导出双状态整窗截图
./build/digital-twin-monitor --self-test /tmp/twin_overview.png /tmp/twin_drawer.png
```
