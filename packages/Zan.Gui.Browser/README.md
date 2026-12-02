# Zan.Gui.Browser

Shared browser view contract and host base (`IBrowserView`, `BrowserBoxBase`, `BrowserNativeEntry`, `BrowserNativeLoop`, `BrowserUrl`) for Zan.Gui browser packages.

Concrete browser engines are split into independent packages so applications only pull the engine and native drivers they actually use:

- `Zan.Gui.WebView` (`Gui.Component.WebView`) — OS WebView (`WebView2` / `WKWebView` / `WebKitGTK` / Android WebView), with `WebView2Loader.dll` bundled in its own `drivers/`.
- `Zan.Gui.Cef` (`Gui.Component.CefBrowser`) — Chromium Embedded Framework (CEF), powered by an in-package pure-Zan C-API engine with no native driver binaries.
- `Zan.Gui.Firefox` (`Gui.Component.FirefoxBrowser`) — Embedded Firefox (Gecko).
