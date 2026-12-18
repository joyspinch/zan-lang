# Zan.Gui.ActiveX

在 Zan.Gui 的 `NativeWindowHost` 中嵌入同架构、已注册且可以原地激活的 Windows ActiveX 控件。依赖 Windows 系统的 `ole32`、`oleaut32` 和 `atl.dll`。只加载可信组件，进程内 OCX 会在应用进程中运行。

## 运行系统监视器示例

```powershell
build/zanc.exe examples/activex/SystemMonitorDemo.zan --auto-stdlib -o build/monitor.exe
build/monitor.exe
```

[完整示例](../../examples/activex/SystemMonitorDemo.zan) 使用 Windows 的 `Sysmon` 控件。在已有窗体中可按下列方式添加。

```zan
using Zan.Com;
using Zan.Gui.ActiveX;

ActiveXHost monitor = new ActiveXHost("Sysmon");
monitor.SetProp("style", "width:100%;height:100%");
monitor.Ready = (ActiveXHost host) => {
    ComObject obj = host.Automation;
    if (obj != null) { obj.Set("ShowLegend", true); }
};
form.Add(monitor);
```

`ControlFactory` 注册名为 `ActiveXHost`，属性面板使用 `progid`。`ProgId` 也接受 CLSID。宿主在 GUI 线程首次可见且有可用尺寸时创建。`Ready` 在激活后触发，未实现 IDispatch 的控件仍可显示，此时 `Automation` 为空。`Automation` 和 `WindowHandle()` 都由宿主管理，不要手动释放。使用 [Zan.Com.Events](../Zan.Com/README.md) 订阅时，在切换控件或关闭窗体前释放订阅。

修改 `ProgId` 会销毁旧窗口并重新激活。激活失败时检查 `LastError` 或设置 `Failed` 回调，修正安装或注册后可调用 `Reload()`。尺寸、裁剪、浮层输入和控件移除由 Zan.Gui 原生窗口机制处理。切换标签只隐藏控件，移除或停止窗口循环会释放它。

- 需要 Windows STA 窗口线程和相同架构的控件。64 位进程无法直接加载 32 位 OCX。未提供 x86 代理或自动注册。
- 不接收 OCX 路径、HTML 或 URL 作为宿主内容。按厂商流程安装组件及其依赖。`0x80040154` 通常表示当前架构未注册该类。需要运行时授权密钥、持久化初始化数据或专用容器的组件尚未覆盖。
- 非 Windows 平台不会创建原生控件。自动化和类型库 API 会抛出 `PlatformNotSupportedException`。

[Windows 回归测试](../../tests/conformance/activex_host.zan) 验证真实子窗口、图例属性、错误恢复和退出销毁。
