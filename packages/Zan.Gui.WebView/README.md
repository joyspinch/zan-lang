# Zan.Gui.WebView

通过 `using Zan.Gui.WebView;` 使用 `WebView` 或 `WebViewBox`。基础抽象 `IBrowserView` 与 `BrowserBoxBase` 位于 `Zan.Gui.Browser`。Windows 使用随包提供的 WebView2Loader，macOS 使用系统 WKWebView，Android 使用系统 WebView。

## macOS 快速使用

在首次挂载前设置 `Options` 和事件。`WebViewBox` 负责原生视图的布局、轮询和释放。下例的 `box` 为已创建的 `WebViewBox`。

```zan
WebView view = box.View();
view.Options.GesturesEnabled = true;
view.UrlChanged.Add(() => { Console.WriteLine(view.CurrentUrl()); });
view.NavFailed.Add(() => { Console.WriteLine(view.LastError); });
view.ProgressChanged.Add(() => { Console.WriteLine(view.GetProgress()); });
view.CookieChanged.Add(() => { Console.WriteLine("网站数据已更新"); });
view.Navigate("https://example.org/");
```

在异步方法里读取应用自己的站点数据。示例仅显示条数。

```zan
List<WebCookie> cookies = await view.GetCookieListAsync("https://example.org/");
Console.WriteLine(cookies.Count);
string result = await view.EvalWithResultAsync("document.title");
```

- 非异步操作在 GUI 线程调用。带 `Async` 且返回结果的操作通过 GUI 调度器发起，视图必须已挂载且事件循环正在运行。`EnsureReadyAsync()` 检查引擎和委托是否就绪。页面加载结果请看 `NavComplete`、`LastError` 和 `LastStatus()`。
- `NavRequest(url)` 返回是否放行主框架导航。`NavStart`、`NavRedirected`、`NavigationResponse(url, status)` 和 `NavComplete` 对应原生导航过程，失败时先发 `NavFailed`。HTTP 404 等仍可能正常完成页面加载。`UrlChanged` 与 `TitleChanged` 还覆盖同一文档内的属性变更。`GetProgress()` 为 0 到 100。`HistoryChanged` 反映前进或后退可用性变化。
- `NewWindowRequested(url)` 返回是否在当前视图打开 HTTP(S) 新窗口请求，未订阅时默认在当前视图打开。`CloseRequested` 和 `ProcessTerminated` 分别通知关闭请求和内容进程退出。全屏状态有 `FullscreenChanged`、`EnterFullscreen` 和 `ExitFullscreen`。

## 网站数据

空 `profileId` 使用系统默认存储。`new WebView("work")` 按名称隔离，同名视图共享。macOS 14 起使用持久化 UUID 存储，旧版本只在同名视图存活期间共享临时存储。`Options.PrivateMode = true` 始终使用独立临时存储。

`GetCookiesAsync(url)` 返回请求头格式，`GetCookieListAsync(url)` 保留名称、值、域、路径、过期时间、HttpOnly 与 Secure，`GetCookieDetailsAsync(url)` 返回制表符分隔的名称、值、域、路径。列表的空 URL 表示当前视图数据仓的全部 Cookie。传 URL 时按主机、路径和协议过滤，不模拟完整的浏览器请求策略。`GetCookies(url)` 只读最近的异步快照，首次查询或刚写入时请优先用异步接口。`SetCookie` 在首次挂载前登记的写入会先于挂起的导航完成。

- `view.Tools.ClearBrowsingDataAsync(scope)` 支持 `all`、`cache`、`cookies`、`local`、`indexed`。`ClearBrowsingData()` 和 `ClearCookies()` 发起清理后立即返回。
- `Tools.GetWebsiteDataRecordsAsync()` 列出 WebKit 站点显示名。`Tools.ClearSiteData(site)` 按显示名清理。`Tools.DeleteCookie(url, name)` 删除匹配 URL 和名称的项目。后两项成功返回表示已发起。
- `Tools.GetProfilesAsync()` 返回 WebKit 持久化数据仓的 UUID。`Tools.DeleteProfileAsync(name)` 接收创建时的名称。删除前需关闭该名称的所有视图，从另一个视图发起操作。

## 脚本、消息与权限

`EvalWithResultAsync` 返回 JSON 文本，字符串结果包含 JSON 引号。WebKit 没有同步求值，`Eval` 立即返回空串，结果由 `ScriptResult` 回调通知。`ScriptError` 接收求值错误。`EvalAsync` 只执行脚本。`Tools.CallJsAsync(name, argument)` 调用页面全局函数并传一个字符串。`Tools.PostMessage(message, targetOrigin)` 发送字符串消息，请明确指定接收方来源。

`AddMessageHandler(name)` 注册页面消息通道。订阅 `MessageReceived(name, body)` 后由事件消费消息，未订阅时沿用 `TakeMessage()` 队列。macOS 11 起还可设置 `ScriptRequest(url, name, json)` 并调用 `Tools.AddScriptWithReply(name)`。页面的 `postMessage` 得到 Promise，宿主返回字符串，返回 null 表示拒绝。仅主框架接受带回复的请求，应用仍应检查来源。

`AlertRequested`、`ConfirmRequested`、`PromptRequested` 接管网页对话框。未处理时分别关闭、拒绝和取消。`FileChooserRequested` 可提供单个文件的绝对路径，未接管时使用系统选择器。`MediaCaptureRequested` 和 `PermissionRequested` 返回 `WebPermissionDecision.Prompt`、`Grant` 或 `Deny`。未处理时交给系统询问。具体权限受系统版本和应用授权约束。

## 可选工具

通过 `view.Tools.Supports(feature)` 检查已挂载视图的运行时能力。未支持的异步操作返回 false、null 或空结果。普通文件写入错误按 `File.WriteAllBytesAsync` 抛出异常。

| 能力键 | 调用与限制 |
|---|---|
| `cookies`、`persistentProfiles` | WKHTTPCookieStore 需 macOS 10.13，持久化命名仓需 14 |
| `proxy` | 创建前设置 `Options.ProxyHost` 和 `ProxyPort`，使用 HTTP CONNECT。macOS 14 起按数据仓配置，同名视图共享。未命名时改用临时仓以免修改默认仓。无法应用时创建失败 |
| `inspectable` | macOS 13.3 起 `SetDevToolsEnabled` 控制可检查状态。`OpenDevTools()` 允许在 Safari 开发菜单中检查，没有公开接口强制弹出检查器 |
| `reply` | `Tools.AddScriptWithReply` 需 macOS 11 |
| `find` | `Tools.FindTextAsync(text, backwards)` 支持向前或向后循环搜索 |
| `snapshot` | `Tools.CaptureAsync()` 返回可见区域 PNG 字节，也可传 x、y、宽、高，单位为点 |
| `pdf`、`archive`、`print` | `Tools.SavePdfAsync(path)`、`SaveWebArchiveAsync(path)`、`Print()` |
| `downloads` | macOS 11.3 起，设置 `Options.DownloadFolder` 或由 `DownloadRequested(url, filename)` 返回目标绝对路径，默认取消。事件为 `DownloadProgress`、`DownloadCompleted`、`DownloadFailed`。`Tools.CancelDownloadAsync(path)` 取消，`ResumeDownloadAsync()` 使用最近一次可用的恢复数据 |
| `media` | `Tools.PauseMedia()`、`SetMediaSuspended(bool)`、`GetMediaStateAsync()`，状态为 WKMediaPlaybackState 枚举值，失败返回 -1 |

其他配置包括 `Options.JavaScriptEnabled`、`AutoPlayEnabled`、`GesturesEnabled`、`ContentMode`、`UserAgent`。`Tools.GetUserAgent()` 读取自定义值，空串表示使用系统默认值。运行时可通过 `SetUserAgent`、`SetMagnification`、`SetBackgroundColor` 调整。右键菜单开关通过主文档脚本控制。

`Tools.NavigateWithHeaders` 和 `NavigatePost` 设置首次 HTTP(S) 请求。`Tools.SetContentRulesAsync` 编译并安装 WebKit 内容规则。`Tools.LoadFile(path, folder)` 以指定目录为读取范围。创建前将 `Options.LocalScheme` 设为 `zan-local`、`LocalFolder` 设为专用静态目录，使用 `zan-local://app/index.html` 加载。只应映射可信的静态资源目录。WebKit 保留 HTTP(S) 协议，因此 Windows 的 `SetVirtualHostNameToFolderMapping` 在 macOS 返回 false。`NavigationResponse` 提供主文档响应信息，WebKit 公开 API 无法提供任意 HTTP(S) 子资源的响应正文，`ResourceResponse` 仍为 Windows 专用。

## 验证

`conformance_gui_webview_interop` 覆盖跨平台纯逻辑。macOS 桌面环境下运行 `ctest --test-dir build -R "^case_gui_webview_macos$" --output-on-failure`，会打开临时窗口，在私有数据仓中使用内联 HTML 检查地址、标题、消息、Cookie、JS 返回值、查找和截图。该用例要求 macOS 11 或更新系统。
