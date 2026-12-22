# Zan 官网与生态管理台 (`zan-site`)

`zan-site` 是标准的原生 `Zan.Mvc` 应用程序项目（顶层包含 `zan.proj`、`zan.pkg`、`config/app.json`、`src/`、`views/`、`wwwroot/`），基于独立包仓库的 `Zan.Mvc`（`zan-packages-split/zan-mvc`）与统一后台前端 `AdminUI`（`frontend/admin-ui/dist`）。前台双语 SSR 视图、Markdown 文档协商、公开生态 API 与后台治理共处于同一个原生进程，零 Node.js / Bun 运行时包装。

作者签名、加密模块与维护者审核规范见 [包中心与开发授权](../docs/PACKAGE_CENTER.md)。

## 项目结构

- `zan-site/zan.proj` / `zan-site/zan.pkg`：标准 `Zan.Mvc` 可执行项目清单（`type = console`，`entry = src/main.zan`）。
- `zan-site/config/app.json`：服务监听地址、SQLite 数据源、`views` 模板目录、`wwwroot` 静态资源目录、RBAC 鉴权与请求限流配置。
- `zan-site/src/`：遵循服务端四层规范的纯 Zan 源码：
  - `zan-site/src/main.zan`、`zan-site/src/AppSchema.zan`：应用启动入口、表结构自动迁移与空库幂等种子注入。
  - `zan-site/src/Model/`：强类型实体模型（`SitePackageRelease`、`SitePackageSubmission`、`SitePackageReport`、`SitePublisherProfile`、`SiteCourse`）与 `PackageCatalog` 依赖可见性聚合。
  - `zan-site/src/Services/`：基于 `Zan.Security.Cryptography` 的 P-256 ECDSA-SHA256 发行签名校验（`SiteCrypto`）、纯 Zan 快照与多语言种子导入（`SiteSeed`）、双语 SSR 视图模型构建（`SiteViewBuilder`）及路径解析（`SiteHost`）。
  - `zan-site/src/Controller/`：前台双语 SSR 控制器（`HomeController`、`PackagesController`、`DevelopersController`、`LearnController`、`DocsController`），使用 `Zan.Web.View` 渲染实时数据库状态并支持 `Accept: text/markdown`（`SmartViewOf`）内容协商与旧 `/en/*` 301 重定向。
  - `zan-site/src/Controller/Api/SiteApiController.zan`：公开生态 JSON 接口（`/api/v1/site/summary`、`/api/v1/packages.json`、`/api/v1/packages/{name}`、`/api/v1/publishers/{id}`、`/api/v1/courses.json`、`/api/v1/courses/{slug}`、`GET/POST /api/v1/submissions`、`GET/POST /api/v1/reports`、`GET /api/region`）。
  - `zan-site/src/Controller/Admin/`：基于 `CrudScreenController` 的后台治理模块（`Catalog` 下的 `ReleasesController`、`SubmissionsController`、`ReportsController`、`PublishersController`，以及 `Learn` 下的 `CoursesController`）。
- `zan-site/views/`：12 个双语 `Zan.Web.View` SSR 模板（`Home.Index.{en,zh}.html`、`Packages.Index.{en,zh}.html`、`Developers.Index.{en,zh}.html`、`Learn.Index.{en,zh}.html`、`Showcase.{en,zh}.html`、`NotFound.{en,zh}.html`）。
- `zan-site/wwwroot/`：品牌与前端交互静态资产（`assets/`、`src/`、`zh-cn/src/`、`docs/`、`zh-cn/docs/`、`ads.txt`、`llms.txt`、`llms-full.txt`）。
- `zan-site/docs/`、`zan-site/i18n/`、`zan-site/snapshots/`：双语技术文档 Markdown 源文、多语言词典与官方包/课程/发布者初始快照账本。

## 编译与运行

在 `zan-lang` 根目录使用 `build/zanc` 直接编译（传入 `--no-pullin-filter` 以保留 `Zan.Mvc` 框架内置的健康检查、RBAC 鉴权、菜单壳层与仪表盘控制器路由，`Zan.Mvc` 包声明的 `generator = "zan-mvc"` 会在编译期自动生成 `MvcRoutes`）：

```sh
./build/zanc --no-pullin-filter $(find zan-site/src -name "*.zan" | sort) \
  --pkg-dir ../zan-packages-split --auto-stdlib \
  -o build/zan-site/zan-site
```

启动单进程服务（需设置至少 32 位的 `ZAN_AUTH_SECRET` 与首次初始化 `admin` 账号所需的至少 12 位 `ZAN_BOOTSTRAP_ADMIN_PASSWORD`）：

```sh
cd zan-site
ZAN_AUTH_SECRET="<至少32位随机密钥>" \
ZAN_BOOTSTRAP_ADMIN_PASSWORD="<至少12位管理员密码>" \
ZAN_SPA_DIR="../frontend/admin-ui/dist" \
../build/zan-site/zan-site
```

服务默认监听 `127.0.0.1:4174`（可通过 `config/app.json` 或环境变量覆盖）：

- **英文与中文官网前台**：`/`、`/zh-cn/`、`/packages/`、`/zh-cn/packages/`、`/packages/{name}/`、`/publishers/{id}/`、`/developers/`、`/learn/`、`/docs/`。
- **AI 与 Markdown 入口**：`/llms.txt`、`/llms-full.txt`、`/zh-cn/llms.txt`、`/docs/<topic>.md`，以及对首页和文档路由携带 `Accept: text/markdown` 时的 Markdown 直出。
- **管理后台 UI**：访问 `/ui`（访问 `/admin/*` 浏览器导航自动重定向至 `/ui/admin/*`）。

空库首次启动时，`SiteSeed` 会自动读取 `tools/sdk_packages/zan.lock`、`zan-site/snapshots/` 与 `zan-site/i18n/` 初始化官方发布者、110 个官方包与 7 门双语课程；后续所有审批、上下架与课程发布均通过 SQLite 实时驱动前台 SSR 页面与公开 API。

## 管理后台与生态治理

登录 `/ui` 后，后台左侧菜单提供两类业务治理屏幕（基于 `CrudScreenController` 与 `[Tx]` 事务仓储 `this.Repo<T>()` 实现）：

- **包生态治理（`/ui/admin/catalog/*`）**：
  - `submissions`（投稿审核）：接收 `POST /api/v1/submissions` 验签入队的签名 `release.json`（上限 16 KiB，按公开载荷计算确定性回执号，幂等防重并受每分钟 10 次写限流保护）。支持一键 `approve`（自动在同一事务内写入或升级 `site_package_releases` 与 `site_publisher_profiles`，前台包中心与详情页即时展示新包）或 `reject`（记录驳回原因）。
  - `releases`（包版本管理）：维护已收录包的版本与状态（`active` / `delisted`）。下架第三方包后，`PackageCatalog` 会实时将其及传递依赖它的版本从公开 SSR 目录、详情页与 `/api/v1/packages.json` 中隐藏。
  - `reports`（问题举报）：接收 `POST /api/v1/reports` 提交的版本举报（校验已收录包名、当前版本、类别与 800 字以内说明，按内容哈希幂等返回回执），支持审核后执行 `resolve` 结案。
  - `publishers`（发布者主页）：管理官方 `official` 与按 65 字节未压缩公钥 SHA-256 指纹聚合的第三方发布者双语简介与网站地址。
- **学习中心治理（`/ui/admin/learn/courses`）**：
  - 管理双语课程标题、简介、分类、免费/付费标记、外部订阅链接、关联包与章节 JSON。中文章节的文档英文锚点在服务端渲染 `/zh-cn/learn/` 时自动按标题序号映射为对应中文标题锚点；新建或修改 `published` 课程后，前台 `/learn/`、`/zh-cn/learn/` 与 `/api/v1/courses.json` 即时同步。

## 验证与回归测试

运行纯 Zan 进程内端到端与内存泄漏回归测试（覆盖空库种子注入、双语 SSR 渲染、Markdown 协商、P-256 真实签名投稿、后台审批上架 -> 前台即时可见 -> 下架即时隐藏 -> 课程新增即时渲染，以及 `/health` 与 `/admin/dashboard/summary` 框架路由）：

```sh
./build/zanc --no-pullin-filter tests/site/site_mvc_e2e.zan \
  $(find zan-site/src -name "*.zan" ! -name "main.zan" | sort) \
  --pkg-dir ../zan-packages-split --auto-stdlib --check-leaks \
  -o _scratch/site_mvc_e2e && _scratch/site_mvc_e2e
```

校验仓库快照账本（`snapshots/releases.json` 与 `snapshots/moderation.json`）的签名完整性、只追加约束与包可见性：

```sh
bun scripts/package-catalog-verify.mjs
```

校验文档中的仓库路径与锚点引用：

```sh
python3 scripts/check_doc_refs.py zan-site docs/PACKAGE_CENTER.md
```
