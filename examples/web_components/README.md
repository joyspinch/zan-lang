# 阅读手账 · 静态页面与独立 WASM 组件

`Board` 是普通 HTML 表单。进入阅读页后，两个 `book-tracker` 共用一份编译好的 WASM，各自持有页数、事件和样式。可在 SDK 中用 `zan_example` 读取 `web-components` 主题。

## 构建和部署

在 SDK 根目录执行以下命令。源码仓库中将 `toolchain/zanc` 换成 `build/zanc`，先按[构建说明](../../docs/BUILD_TOOLCHAIN.md)准备编译器与 `cross_sysroots`。

```sh
toolchain/zanc examples/web_components/Tracker.zan --auto-stdlib --target web --publish --web-component book-tracker -o build/tracker
toolchain/zanc examples/web_components/Board.zan --auto-stdlib --target web --publish --web-module build/tracker --pwa -o dist/web-components
python -m http.server 8080 --directory dist/web-components
```

打开 `http://localhost:8080/`。只部署 `dist/web-components/`，保留 `modules/book-tracker/` 子目录。用 HTTPS 提供静态文件，`.wasm` 的 MIME 类型设为 `application/wasm`，保留资源 URL 的版本查询参数。使用预压缩副本时正确设置 `Content-Encoding: gzip` 和 `Vary: Accept-Encoding`。

第一步生成 `component.html`、`app.css`、`app.wasm`，请将三者作为同一版本保存。第二步读取可信的组件目录，检查 CSS 与 WASM 的 SHA-256，将片段放入页面的 `<template>`，为模块资源生成版本 URL 和 gzip 副本。可重复传入 `--web-module` 注册不同标签。更新组件后按原顺序重新构建，在干净目录中生成并一起上线整个站点。去掉 `--pwa` 可发布普通静态站点。

## 参数与生命周期

```html
<book-tracker loading="lazy" :param-title="title" param-step="5" @message="Recorded">
  <button data-zan-load>加载第一本书</button>
</book-tracker>
```

- 组件继承 `WebComponent`，视图为同名 HTML 片段，CSS 在 Shadow DOM 中生效。样式中可用 `:host`。CSS 中的相对 URL 以模块目录为基准，HTML 中的相对 URL 以页面为基准。公共资源放在父页面的 `assets/`，组件不会另行收集资源。
- 先按属性调用 `OnParameter(string name, string value)`，再调用 `OnMount()`。`param-step` 传入 `step` 和字符串 `5`，`:param-title` 跟随父页面字段变化。参数删除时收到空串。组件自行解析并校验值。
- `this.Emit(message)` 在本次调用结束后向父页面发送字符串，由 `Recorded(string message)` 接收。每个实例拥有自己的 WASM 内存，站点存储仍按页面目录共享。
- 路由由父页面管理。收起阅读页只隐藏组件，保留页数。取消勾选第二本书会通过 `:if` 移除组件，调用 `OnUnmount()`，再次勾选会创建新实例。卸载时仅做同步清理，宿主停止计时器、取消未完成的请求并移除观察器。

## 加载与离线验收

默认连接时加载。`loading="lazy"` 在接近可见时加载，缺少 `IntersectionObserver` 时直接加载。`loading="manual"` 等待点击内部的 `data-zan-load` 元素或调用元素的 `load()`。`data-zan` 显示 `idle`、`loading`、`ready` 或 `error`。下载失败时保留原有内容和重试按钮。浏览器需支持自定义元素和 Shadow DOM，建议在标签内保留可读的静态说明。

1. 清除站点数据后打开首页。等待 Service Worker 接管，网络面板应没有 `modules/` 请求。
2. 点击“开始记录”，检查模块 WASM 只下载一次。分别点击两本书的按钮，页数为 5 和 2。修改书名应立即同步。取消勾选再勾选，页数应变为 5 和 0。
3. Service Worker 接管后首次联网请求模块时，校验完整摘要并缓存 CSS 和 WASM。断网刷新 `#/read` 后仍能点击。未缓存的模块需要联网加载，安装首页不会预取它们。示例只在内存中记录页数，刷新会清零。
