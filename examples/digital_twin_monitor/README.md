# 数字孪生设备监控台

这个 Zan.Gui 2.0 示例用 Zan.Industrial 的标准控件展示本地模拟数据。单击“采样一步”刷新主轴温度、负载率、转速和趋势图。报警列表支持确认。设备列表和资产抽屉展示示例档案，不连接现场设备。

从 zan-lang 仓库根目录编译运行。若使用已恢复的 SDK 包，可省略 `--pkg-dir ../zan-packages-split`。

```bash
build/zanc examples/digital_twin_monitor/src/DigitalTwinMonitor.zan --auto-stdlib --pkg-dir ../zan-packages-split -o build/digital-twin-monitor
build/digital-twin-monitor
build/digital-twin-monitor --self-test build/twin-overview.png build/twin-compact.png
```

自测可省略两个文件名。提供文件名时，自测将两次采样后的控件树分别渲染为 1240 × 760 和 800 × 600 的 PNG，便于比较宽屏和紧凑布局。
