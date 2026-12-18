# Zan.Gui.Testing

`Zan.Gui` 的脱窗 UI 测试与自动化驱动包（`UiTest`、`UiDriver`、`UiCheck`、`UiExpect`、`UiProbe`）。使用 `using Zan.Gui.Testing;` 导入。

## 验证窗口缩窄和恢复

在启用 `UiDriver` 的原生窗口中，`resize W H` 按显示器当前 DPI 设置客户区逻辑宽高，等待重绘后再执行下一条命令。若系统最小尺寸等限制导致客户区或画布与请求不符，驱动记录 `COMMAND ERROR`。验收时核对 `command_errors=0`。`client-dev W H` 仍只用于首帧前指定物理像素。

```text
resize 1280 820
dump tree wide.json
resize 800 600
dump tree narrow.json
dump pixels header.zpx 0 0 640 160
resize 1280 820
dump tree restored.json
quit
```

树坐标、点击位置和截图区域使用物理像素。每次换尺寸后重新读取控件位置。对照文字所需尺寸、同级控件边界、滚动末项与恢复后的输入状态。悬停测试时让实体指针停在测试窗口外，避免系统移动事件改变悬停目标。

离屏测试可用 `app.SetOffscreenViewport(800, 600, 125)` 独立改变缩放比，再调用 `form.CaptureSnapshot()`。用同一控件树检查断点两侧和宽度恢复后的第一帧。
