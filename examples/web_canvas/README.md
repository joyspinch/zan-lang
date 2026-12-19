# 今日阅读 · 在 HTML 中嵌入 Zan.Gui 控件

页面的标题、数字、滑块和清零按钮都是原生 HTML。WASM 启动后，`Progress.Ring()`
在数字周围显示进度环。浏览器禁用 Canvas 2D 时仍能用滑块和按钮更新数字。

在源码仓库根目录执行

```powershell
build/zanc examples/web_canvas/Reading.zan --auto-stdlib --target web --web-canvas --publish -o dist/web-canvas
python -m http.server 8080 --directory dist/web-canvas
```

解压 SDK 后，在 SDK 根目录执行

```sh
./toolchain/zanc examples/web_canvas/Reading.zan --auto-stdlib --target web --web-canvas --publish -o ../reading-site
python -m http.server 8080 --directory ../reading-site
```

访问 <http://localhost:8080/>，拖动滑块或按方向键，确认数字立即变化、进度环跟随，点击清零可中止动画。
发布时整体上传输出目录。需要离线重开时加 `--pwa`，首次联网等待 Service Worker 激活。
缓存只保存网页资源，刷新后示例从 40 页开始。静态托管和压缩配置见[发布指南](../web_counter/README.md)。

## 接入自己的页面

1. 在视图文件中导入 `Zan.Gui`、`Zan.Gui.Widget`、`Zan.Gui.Graphics` 和 `Zan.Gui.Markup.Forms`。
   每个 `<canvas :surface="ring">` 对应一个独立的 `WebCanvas` 字段，放在列表模板外。
2. 在 `OnLoad()` 中用 `new WebCanvas(control)` 绑定标准控件，明确用 CSS 设置宽高。
   浏览器按设备像素比放大位图，最高 4 倍，每边不超过 4096 像素，总计不超过 4194304 像素。
3. 在 DOM 事件中修改控件后调用 `ring.Invalidate()` 请求一次呈现。连续更新用 `ring.Animate(this.Tick)`，
   `bool Tick(int elapsedMs)` 返回 `true` 继续，返回 `false` 显示最后一帧后停止。`ring.Animate(null)` 取消并刷新。
   回调仅更新控件。HTML 字段在表单事件中同步。输入和无障碍文字保留在 DOM 中。
4. 控件在浏览器主线程用 CPU 排版和呈现。避免大面积持续刷新。`data-zan-canvas="ready"` 表示已显示，
   `error` 表示该区域不可用。检查浏览器控制台和尺寸，调整后可重新请求刷新。
