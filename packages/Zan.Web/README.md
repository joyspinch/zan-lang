# Zan.Web

服务端 Web 框架（纯 Zan，无原生依赖）。`using Zan.Web;` 按需拉入。

## 内容（服务端 Web 框架核心分层规划）

| 模块目录 | 内容 |
|---|---|
| `Http/` | WebApp / WebHost / WebServer 应用骨架与生命周期、HttpContext 请求上下文、HttpFormParser 表单/多部件解析器、HttpUploadStreamer 大文件流式落盘器、HttpSseStreamer SSE 流式传输器、Hooks 与 Filter |
| `Routing/` | Router / Route 路由表与匹配引擎、RouteTable 跨进程共享路由快照 |
| `Attributes/` | 统一特性标注（Attribute 基类、HttpGet/Post/Put/Patch/Delete、Route/RouteR、NonAction、ReadOnly 等） |
| `Controllers/` | Controller 控制器基型与 View 页面/片段视图渲染引擎 |
| `Security/` | AuthDelegates (AuthFn/PermissionFn)、Csrf 防护、RateLimiter 限流器、LockManager 排他锁、Sessions 会话、Validator 校验器 |
| `Seo/` | GeoAgent AI 爬虫识别、GeoMeta、GeoSchema、GeoSource、LlmsTxt (llms.txt)、RobotsTxt、Sitemap (sitemap.xml)、SeoRouter 协议路由与分发器 |
| `Static/` | StaticFiles 静态资源挂载与流式分发中间件 |
| `WebSocket/` | WebWs 握手升级装配与 WsSession 长连接会话 |
| `Navigation/` | MenuBuilder / MenuNode 动态导航树构建、ApiDocs 接口文档生成 |
| `Models/` | 领域传输与状态模型（ApiEnvelope、ApiError、Listing、LockLease、RouteStatEntry 等） |

## 标记层归位（Gui.Markup）

原 `DesignerHtml` / `HtmlParser` / `HtmlScope` 等设计器与 HTML 标记解析三件套已彻底归位至 `Zan.Gui`（`Gui.Markup` 命名空间），标准库 `stdlib/System/Web` 已彻底废除。

## 长连接和请求失败

自定义监听器把已接受的套接字交给 `WebApp.HandleConnection` 或 `HandleTlsConnection` 后，
由 WebApp 负责连接上限检查、关闭和归还计数。`MaxConnections` 按连接计数，同一连接上的
多个请求或 HTTP/2 流共用一个名额。满载时明文 HTTP 返回 503，TLS 在握手前关闭。

控制器用 `NeedInt` 等校验必填参数。格式或范围错误返回 400 和业务码 `0003`。
请求已完整读取且响应正常送达时，后续请求可以继续复用连接。传输错误或消息边界
无法确认时应丢弃该连接。业务回调须自行处理已经产生的副作用。

认证、授权、前置钩子或路由处理器抛出字符串时，框架清除未提交的响应并返回通用 500。
日志用 `non-Exception throw` 代替字符串内容。后置钩子失败会记录错误并继续执行下一个钩子。
已经发出的响应无法撤回，流式处理器需要自行管理中断和资源释放。

## 消费者

- `Zan.Gui`（Designer.Html/DesignExport/Markup.Html 的设计器-服务端桥）
- `Zan.Mvc`（ZanWeb 框架包）与 server-collab 模板同宇宙共存
- zan-mvc 监控/企业部署线（ServerMetrics 数据源在 `Zan.Diagnostics`）
