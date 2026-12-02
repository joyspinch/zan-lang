# Zan.Gui.Cef

基于 Chromium Embedded Framework (CEF) 的嵌入式浏览器控件包，支持版本化运行时下载、Cookie、AI Agent 自动化与指纹管理。`using Gui.Component.CefBrowser;` 即可。

- 公共浏览器抽象基类位于 `Zan.Gui.Browser`（`IBrowserView` / `BrowserBoxBase`）。
- 原生桥接源码与各平台驱动位于 `src/Gui/Component/CefBrowser/native/` 与 `drivers/`。
