# Zan.Gui.Cef

基于 Chromium Embedded Framework (CEF) 的嵌入式浏览器控件包，支持版本化运行时下载、Cookie、AI Agent 自动化与指纹管理。`using Gui.Component.CefBrowser;` 即可。

- 公共浏览器抽象基类位于 `Zan.Gui.Browser`（`IBrowserView` / `BrowserBoxBase`）。
- 底层采用纯 Zan CEF C-API 引擎（`CefEngine` / `CefAbiLayout` / `CefPlatform` / `CefBrowserSlot`），直接对接官方 `libcef`，内置 15101（当前）与 109（旧版 Windows）双版本 ABI 布局并强校验 `cef_api_hash`，无需任何外部 C 驱动或预编动态库。
- macOS `.app` 包如需独立子进程可执行文件，可直接用 `zanc` 编译 `helper/CefHelper.zan`（见 `scripts/build_macos_cef.sh`）。
