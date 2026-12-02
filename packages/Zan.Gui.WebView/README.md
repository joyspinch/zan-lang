# Zan.Gui.WebView

基于系统原生 WebView 引擎（Windows WebView2 / macOS WKWebView / Linux WebKitGTK / Android WebView）的嵌入式浏览器控件包。`using Gui.Component.WebView;` 即可。

- 公共浏览器抽象基类位于 `Zan.Gui.Browser`（`IBrowserView` / `BrowserBoxBase`）。
- Windows 原生加载器 `WebView2Loader.dll`（`win-x64` / `win-arm64`）随本包 `drivers/` 按需打包。
