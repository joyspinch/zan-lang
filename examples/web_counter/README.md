# 发布静态 HTML、CSS 和 WebAssembly

`Counter.html` 提供浏览器直接显示的首屏，`Counter.css` 负责样式。`Counter.zan`
中的 `Form` 处理点击和输入。编译器生成浏览器端的 JavaScript 和 WASM，
无需手写 JavaScript 或运行应用服务器。

## 从解压后的 SDK 试用

在 SDK 根目录执行。示例把网页写到 SDK 旁边的 `counter-site` 目录，请使用空目录。

Windows PowerShell

```powershell
.\toolchain\zanc.exe .\examples\web_counter\Counter.zan --auto-stdlib --target web --publish -o ..\counter-site
python -m http.server 8080 --bind 127.0.0.1 --directory ..\counter-site
```

Linux 和 macOS

```sh
./toolchain/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish -o ../counter-site
python3 -m http.server 8080 --bind 127.0.0.1 --directory ../counter-site
```

从源码仓库运行时将编译器路径改为 `build/zanc`。自己的项目可在任意目录调用
SDK 编译器的绝对路径，把输入换成自己的 `.zan` 入口。`-o` 指向输出目录。

打开 <http://127.0.0.1:8080/>，点击加号，修改计数名称，勾选锁定后确认按钮禁用，
解除锁定后清零。Python 仅用于本地预览。`file://` 会受到浏览器模块和来源限制。

## 改成自己的页面

- 入口声明一个 `partial class` 继承 `Form`，视图采用同名 HTML 或 `[HtmlView("...")]`，
  同名 CSS 自动发布。把首屏文字直接写进 HTML，下载 WASM 期间页面仍能阅读。
- `bind` 双向同步字段，`:text` 和 `:disabled` 根据字段更新元素。
  `@click` 连接无参或单 `string` 参数方法，`data-arg` 指定参数。
  `Main` 和事件方法应及时返回。平台专用代码用 `#if WEB` 和 `#if !WEB` 区分。
- 一个字段可以绑定多个元素。事件结束时 WASM 只传变化值，输入框和标题会同步更新。
  单页表单也支持异步请求和文本列表。依赖自有绘制循环的 Canvas 应用沿用
  `--target wasm32` 和对应宿主。

## 扩展为阅读记录

在 `Counter.html` 的 `main` 内加入以下两行，在 `assets/` 放入 UTF-8 文本文件 `note.txt`。

```html
<button @click="LoadNote">加载阅读记录</button>
<ol :items="notes"></ol>
```

在 `Counter.zan` 顶部加入 `using System.Collections.Generic;`，将以下成员放进 `Counter` 类后重新发布。

```zan
private List<string> notes = new List<string>();
private async void LoadNote() {
    WebRequest request = new WebRequest("assets/note.txt");
    request.TimeoutMs = 5000;
    WebReply reply = await Form.SendAsync(request);
    if (reply.Status == 200) { this.notes.Add(reply.Body); }
    else { this.notes.Add("请求失败 " + Convert.ToString(reply.Status)); }
}
```

浏览器按页面地址解析相对路径。等待期间仍能点击计数按钮。网络或跨域失败时状态为 `0`，
主动调用 `request.Cancel()` 为 `-1`，超时为 `-2`。HTTP 响应保留状态码和文本。
回调写法也可用 `Form.GetText(url, this.OnReply)`，方法签名为 `void OnReply(int status, string body)`。
每个请求对象只发一次。`request.Header(name, value)` 添加请求头，`request.Json(json)` 设置 JSON POST。
静态站点上的 POST 需要另有服务端接口支持。

对象列表可用 `<template data-for="books" data-key="Id"><li :text="Title"></li></template>`。
`books` 为 `List<Book>` 字段，公开成员 `Id` 是稳定的唯一主键，`Title` 为文本。
每行一个根元素，行内事件默认传入主键。布尔成员可通过 `:if` 控制节点的插入与移除。

## 增加导航

从[书店发货台](../../templates/web/web-orders/README.md)开始，或在页面加入
`<a href="#/orders">订单</a>`，给各区域设置 `data-route="/"`、`data-route="/orders"`
和 `data-route="*"`。刷新或前进后退时，浏览器按路径显示相应区域，无需服务器重写。
`OnRoute(string route)` 会收到 `/orders?open=1` 这样的完整路径，`Form.Navigate("/orders")`
可在事件里切换页面。静态 HTML 在接管前应保留有意义的首屏，见模板的 `Orders.css`。

## 可选的离线安装

在 SDK 根目录运行 `./toolchain/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish --pwa -o ../counter-pwa`。
将整个目录部署到独立的 HTTPS 路径，或在回环地址预览。首次联网访问并等待 Service Worker 激活后，
目录首页、`index.html` 和 `#` 路由可离线打开。浏览器提供安装入口时可安装到桌面。
使用 `<title>` 设置应用名称，可用 `assets/icon-192.png`、`assets/icon-512.png` 替换对应尺寸的默认图标。

清单 `manifest.webmanifest` 使用 `application/manifest+json`，`zan-sw.js` 使用 JavaScript MIME 和
`Cache-Control: no-cache`。缓存包含页面、CSS、脚本、WASM、清单、图标及全部 `assets/`，请控制大小。
网络接口、自定义查询串和外链不保证离线可用。保持产物字节不变，整套切换。更新校验失败时旧版仍可使用，
成功后关闭所有应用窗口和标签页再打开。要停用，在原 PWA 输出目录去掉 `--pwa` 重新发布，
在原 URL 保留此次生成的 `zan-sw.js`，让回访用户自动注销旧服务。更多操作见[发货台示例](../../templates/web/web-orders/README.md)。

## 上线与排查

1. 每次发布到新的空目录。输出包括 `index.html`、`app.css`、`zan-web.js`、
   `app.wasm` 和 `assets/`。所有资源都对访客公开。只上传输出目录的内容，
   用相对地址引用 `assets/`，可整体部署到网站子路径。
2. 使用 HTTP(S) 静态托管，`.js` 提供 JavaScript MIME 类型，`.wasm` 使用
   `application/wasm`。发布器自动为 CSS、JS、WASM 和 HTML/CSS 引用的本地图片添加内容版本。
   让 CDN 按完整查询串区分缓存，`index.html` 建议用 `Cache-Control: no-cache` 配合 ETag。
   文件名固定，整套产物一起切换。代码中的 `GetText` 地址和自带查询串的资源自行管理缓存。
3. `--publish` 给四个入口文件额外生成同名 `.gz` 文件。保留原文件，页面继续请求原 URL。
   支持预压缩的服务器按 `Accept-Encoding` 选择 gzip，对压缩响应设置 `Content-Encoding: gzip`，
   对两种响应都设置 `Vary: Accept-Encoding`，保留原文件的 MIME 类型。Nginx 可启用
   `gzip_static on` 和 `gzip_vary on`。Python 预览服务器直接发送原文件也能运行。
   `application/wasm` 启用浏览器流式实例化，缺少流式 API 或 MIME 不匹配时自动读取完整响应。
4. 需要支持 ES 模块和 WebAssembly 的浏览器。无需跨源隔离、Worker 或共享内存。
   页面能显示却不能交互时，查看 `<html data-zan="ready">` 是否出现。
   `data-zan="error"` 表示启动失败。检查浏览器控制台和网络面板，确认脚本及
   WASM 返回正确文件，未被站点的 HTML 回退规则替换。
