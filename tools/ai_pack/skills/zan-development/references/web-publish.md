# 浏览器静态网页发布

单个声明式 `Form` 可用 `zanc Counter.zan --auto-stdlib --target web --publish -o dist/web`。
从项目目录调用 SDK 的 `toolchain/zanc`。浏览器先显示 HTML/CSS，再由 WASM 接管 `bind` 和 `@click`。
`bind` 先于同一输入事件的方法执行，事件结束后按字段增量同步。`<ul :items="notes"></ul>` 或 `ol`
绑定已初始化的 `List<string>`，按下标更新纯文本行。`Form.GetText(url, this.OnReply)` 异步 GET，
回调 `void OnReply(int status, string body)` 按完成顺序执行，处理非 2xx 及状态 0 的网络错误。
`async void` 事件或 `OnLoad` 中用 `WebReply reply = await Form.SendAsync(request)`，避免同步等待。
`new WebRequest(url)` 每次新建，可调 `Header`、`Json`（POST），设置 `TimeoutMs`，调用 `Cancel()`。
取消返回 -1，超时返回 -2。`<template data-for="books" data-key="Id"><li :text="Title"></li></template>`
绑定 `List<Book>`，每行一个根元素，主键稳定且唯一。行内事件传主键，`:if` 插入或移除节点。
发布器为 CSS、JS、WASM 和常规 `assets/` 引用加内容版本，CDN 缓存键须保留完整查询串。
静态多页签用 `<a href="#/orders">` 和 `data-route="/orders"`，`*` 兜底。`OnRoute(string route)`
收到含查询串的路径，`Form.Navigate("/orders?open=1")` 写入历史。见 `templates/web/web-orders/README.md` 或 `zan_example` 的 `web-orders` 主题。
`--publish` 另生成四个 `.gz` 副本。保留原文件，按 `Accept-Encoding` 协商并返回 `Content-Encoding: gzip`
和 `Vary: Accept-Encoding`。`.wasm` 使用 `application/wasm` 以启用流式实例化。
可复用组件见 `examples/web_components/README.md`（`zan_example` 主题 `web-components`）。先用
`--target web --publish --web-component book-tracker -o build/tracker` 编译 `WebComponent` 和 HTML 片段，
再为父页面加 `--web-module build/tracker`，多个目录可重复传入。部署父页面输出目录，保留 `modules/`。
`param-step="5"` 和 `:param-title="title"` 通过 `OnParameter` 传字符串，挂载用 `OnMount()`，
`Emit(message)` 对应父页面 `@message`，移除时在 `OnUnmount()` 做同步清理。`loading="lazy"` 可见时加载，
`loading="manual"` 点击 `data-zan-load` 加载，下载失败后同一按钮可重试。PWA 接管后需联网加载一次该模块才能离线使用。

局部标准控件用 `--target web --web-canvas --publish`，见 `examples/web_canvas/README.md`（`zan_example` 主题 `web-canvas`）。
`<canvas :surface="ring">` 在模板外独占一个 `WebCanvas` 字段，`OnLoad()` 中用 `new WebCanvas(control)` 初始化。
CSS 明确宽高，DOM 保留输入和文字。事件中更新控件后调用 `Invalidate()`，动画用 `Animate(this.Tick)`，
`bool Tick(int elapsedMs)` 只更新控件并返回是否继续。用高分屏和禁用 Canvas 2D 两种环境验收。
离线安装用 `--target web --publish --pwa`，示例见 `templates/web/web-orders/README.md`。在独立的 HTTPS
目录或本机回环地址部署。名称取 `<title>`，可提供 `assets/icon-192.png`、`assets/icon-512.png`。
`zan-sw.js` 保持原 URL 并设置 `Cache-Control: no-cache`，清单使用 `application/manifest+json`。
离线缓存包括入口、清单、图标及全部 `assets/`。业务请求仍需联网。首次联网激活后断网重开 `#/orders`，
验收更新时关闭全部旧标签页再打开。停用时在原 PWA 输出目录去掉 `--pwa` 重发，保留生成的注销脚本。
在异步事件或异步 `OnLoad` 中 `await WebStorage.GetAsync(WebStore.Local, "view")`，同样可用
`SetAsync(store, key, value)` 和 `RemoveAsync(store, key)`。`WebStore.Session` 保存标签页状态，
`WebStore.IndexedDB` 按键保存记录。项目清单声明 `Native` 以调用宿主等待接口。读取 `WebReply.Status`
区分成功 200、缺键 404、类型错误 422、不可用 503、配额不足 507。失败时提示未保存，禁止存放凭证。
首屏文字直接写进 HTML。用 HTTP(S) 预览并验证输入、点击、禁用状态。整体部署新输出目录，
`assets/` 仅放公开文件。整页 GUI 或游戏主循环继续用 `--target wasm32`。
完整示例见 SDK 的 `examples/web_counter/README.md` 或 `zan_example` 的 `web-counter` 主题。
