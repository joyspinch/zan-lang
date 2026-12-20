# Zan 官网与生态管理台

`zan-site` 采用**单轨统一 `Zan.Mvc` 架构**，基于独立包仓库的 `Zan.Mvc`（`zan-packages-split/zan-mvc`）与统一后台前端 `AdminUI`（`frontend/admin-ui/dist`）。前后端共用同一个原生服务进程与同一套接口规范，不再维护独立的 SSR 视图层或双端口反代：

- **公开前台（Zan 官网展示）**：由 `SiteFrontend` 将构建后的官网前端产物（`build/zan-site`，可用 `ZAN_FRONTEND_DIR` 指定）直接托管在 `/`，所有动态数据统一通过 `Zan.Mvc` 的 `ApiController` JSON 接口获取：
  - `GET /api/v1/site/summary`：官网首页与生态汇总统计（`{code, msg, data}` 标准信封）
  - `GET /api/v1/packages.json`、`GET /api/v1/packages/{name}`：公开包目录筛选与单包详情
  - `GET /api/v1/publishers/{id}`：发布者主页资料与已发布扩展包列表
  - `GET /api/v1/courses.json`、`GET /api/v1/courses/{slug}`：公开课程目录与课程详情
  - `GET/POST /api/v1/submissions`、`GET/POST /api/v1/reports`、`GET /api/region`：开发者投稿、举报与地区识别
- **管理后台（生态治理）**：由 `Zan.Mvc` 挂载统一 `AdminUI` SPA（`/ui`，访问 `/admin/*` 自动跳转至 `/ui/admin/*`），零手写后台 HTML 模板，所有管理屏基于 `CrudScreenController` 配置驱动：
  - `/admin/catalog/releases`：包版本与上下架状态管理
  - `/admin/catalog/submissions`：开发者投稿审核（支持批准 / 驳回）
  - `/admin/catalog/reports`：包举报与合规处理（支持结案）
  - `/admin/catalog/publishers`：发布者资料与官网主页管理
  - `/admin/learn/courses`：学习中心双语课程管理

作者签名和维护者审核流程见 [包中心与开发授权](../docs/PACKAGE_CENTER.md)。

## MVC 源站（单进程单端口）

在完整仓库运行，需要 `build/zanc`、`build/zan-mvc`（可用 `ZANC_PATH` / `ZAN_MVC_PATH` 指定）、独立包目录（默认自动探测 `packages/` 或 `../zan-packages-split`，也可用 `ZAN_PKG_DIR` 指定）以及 `frontend/admin-ui/dist`（可用 `ZAN_SPA_DIR` 指定）。

直接编译原生服务（`framework` 模式会一并注册 `Zan.Mvc` 框架内置的鉴权、RBAC、菜单、监控与系统管理路由，以及 `zan-site/mvc` 的前后台业务路由）：

```sh
./build/zan-mvc ./build/zanc framework zan-site/mvc --pkg-dir ../zan-packages-split --auto-stdlib -o build/zan-site-mvc/site
```

若使用 Node.js 20+ 流水线，运行 `npm --prefix zan-site run dev` 会构建前端产物、编译原生服务并直接在单端口（默认 `4174`，可用 `PORT` 或 `MVC_PORT` 指定）同时提供前台 `/`、公开接口 `/api/v1/*` 与后台 `/ui`。运行时数据库（`data/zan-site.db`）和日志（`logs/`）均落在 `build/zan-site-mvc/` 下，不会污染 `zan-site/mvc/` 源码树。首次启动需设置 32 位以上 `ZAN_AUTH_SECRET`（或修改 `config/app.json` 中的 `auth.secret`）和至少 12 位的 `ZAN_BOOTSTRAP_ADMIN_PASSWORD` 初始化 `admin` 账号，空库启动时会自动从 `zan-site/snapshots/` 导入初始官方发布者、包目录与课程数据。

如仍需部署至纯静态 Cloudflare Workers/Pages（无原生进程），可使用 `npm --prefix zan-site run deploy` 托管静态资产，并通过 `ZAN_MVC_ORIGIN` 指向独立的 `Zan.Mvc` 源站；管理后台 `/ui` 与 `/admin/*` 应通过内网或独立鉴权域名访问。

## 学习中心与外部课程

中文入口为 `/zh-cn/learn/`，英文入口为 `/learn/`。可以直接分享某门课，例如 `/zh-cn/learn/#course-web-counter`。页面在浏览器内按关键词、分类和免费或付费筛选。章节勾选保存在当前浏览器，同一站点的中英文页面共用进度。清除站点数据会清空进度。勾选与外部平台的订阅、观看记录和扩展包授权相互独立。

1. 按下文「本机审核后台」启动服务，进入「课程管理」，新建课程或编辑已有课程。课程标识用于分享链接，创建后固定。填写双语标题和简介，选择分类和收费方式，可以先保存为草稿。
2. 添加 1 至 40 个章节并调整顺序。文档小节按英文标题锚点记录，构建时映射到两种语言的对应章节。可填写 SDK 中 `examples/` 或 `templates/` 下的项目目录及包中心已收录的包名。构建后已下架的包会从关联扩展中隐藏。
3. 视频课填写小鹅通等平台的公开课程页，可选填封面和各节的外部页面。付费课程发布前必须填写订阅入口。先在未登录状态核实链接、域名和访问权限。播放、收费与订阅验证均由外部平台负责。只填写可公开的 HTTPS 链接，禁止填入带令牌的地址、临时签名、私有播放源或兑换码。
4. 选择「发布」或「下架」并保存。维护后台写入 `zan-site/snapshots/courses.json`，若其他编辑者已更新目录则拒绝覆盖。检查差异，运行 `npm --prefix zan-site run check` 和 `npm --prefix zan-site run build:mvc`，预览两种语言后提交目录。部署构建产物并重启 MVC 后生效。草稿和已下架课程保留在源码仓库中，公开页面与接口仅包含已发布课程。

`GET /api/v1/courses.json` 返回 `schema: 1` 和双语 `courses` 数组。章节的 `href.zh` 和 `href.en` 分别相对中文和英文学习中心页面解析，外部章节则使用完整 HTTPS 地址。

## 扩展详情和发布者主页

包中心展开后点「查看扩展详情」，或从课程的关联扩展进入，例如 `/zh-cn/packages/Zan.Gui.Charts/`。详情页列出固定提交的下载和安装命令、许可协议、直接依赖、版本记录和相关课程。依赖锁定旧版本时，链接定位到对应发行记录。付费包在作者的网站购买。关注和举报仍由包中心处理。

`GET /api/v1/packages.json` 中的 `publisherId` 用于拼接 `/zh-cn/publishers/<publisherId>/`。英文页面去掉 `/zh-cn` 前缀。官方目录使用 `official`，第三方使用原始 65 字节签名公钥的 SHA-256 小写十六进制指纹。第三方页面按相同签名公钥聚合，原始作者署名仅供参考，不代表已核实的真实姓名。公钥变更不会自动合并主页。

公开的扩展与课程由构建器自动关联。维护者可以在 `snapshots/showcase.json` 补充已核实的资料，核对来源后随站点发布。

- `profiles` 以 `publisherId` 为键，值包含 `zh`、`en` 双语简介及选填的 `website` 公开 HTTPS 网址。
- `screens` 每项填写 `publisherId`、`name`、`gitCommit`、仓库内的 `path` 和 `zh`、`en` 图片说明。图片支持 PNG、JPEG 和 WebP。只显示与当前发行提交完全匹配的记录，浏览器从固定提交的 GitHub 原始文件地址加载图片。发布前应检查访问权限和图片内容。
- 构建会移除下架的详情和没有公开扩展的发布者页面。部署静态资产时也须同步移除旧文件，刷新 CDN 缓存并更新 MVC 实例。管理后台的包审核与课程编辑流程保持独立。

## 本机扩展制作工具

作者可从 `zan-lang` 根目录运行 `npm --prefix zan-site run studio`。使用 Node.js 20+、Git、`build/zan-pm` 和 `build/zanc`，按[作者指南](../docs/PACKAGE_CENTER.md#本机扩展制作工具)设置私有工作区。制作工具和维护者审核后台各自使用本机随机端口及独立访问令牌。请勿将两者接入线上 MVC、Worker 或公网代理。官网开发者发布中心提供启动说明和 `release.json` 投稿入口。

## 开发者投稿收件箱

`GET /api/v1/submissions` 返回 `enabled` 状态。未配置存储或限流时默认关闭在线投稿，页面提供手动提交 GitHub 议题的入口。开启后，`POST /api/v1/submissions` 接受至多 16 KiB 的签名 JSON。首次入队返回 HTTP 202，重复投稿返回 HTTP 200 和相同回执。收件接口不接受源码归档、私钥或客户授权文件。线上页面需要 HTTPS 才能使用浏览器验签。

在本地从仓库根目录启动，可用以下 PowerShell 命令启用测试收件箱。只允许监听 `127.0.0.1`。收件箱须用绝对路径，放在仓库外的私有目录或 `_scratch/` 下的测试子目录。每分钟最多接收 10 次投稿和举报请求。测试结束后清理临时目录并取消该环境变量。

```powershell
$env:ZAN_RELEASE_INBOX = (New-Item -ItemType Directory -Force -Path _scratch/zan-site-inbox).FullName
npm --prefix zan-site run dev
```

生产环境由 Worker 单独接收。先准备私有 R2 存储桶，禁用公开访问，限制读取和清理权限。将下列字段加入部署环境的 Wrangler 配置，替换为实际桶名与该账户中独立的数字命名空间 ID。限流键使用访问者 IP，计数按 Cloudflare 节点执行。

```json
{
  "r2_buckets": [{"binding": "RELEASE_INBOX", "bucket_name": "<私有桶名>"}],
  "ratelimits": [{"name": "RELEASE_LIMITER", "namespace_id": "<数字ID>", "simple": {"limit": 10, "period": 60}}]
}
```

Worker 把签名投稿写到 `pending/<回执号>.json`，把私密举报写到 `reports/report-<回执号>.json`。本地预览将两类文件直接写入收件箱根目录。`/api/v1/reports` 的 GET 返回收件状态，POST 校验包名、当前版本、举报类别和最多 800 字的问题描述。重复内容共用回执。两类接口均无公开列举、读取或批准操作。

## 本机审核后台

在可信的维护者电脑使用 Node.js 20+ 和 `build/zan-pm`。从仓库根目录启动，使用仅维护者有权读写的私有目录。正式审核记录应定期备份。

```powershell
$env:ZAN_RELEASE_INBOX = (New-Item -ItemType Directory -Force -Path "$HOME/zan-review").FullName
npm --prefix zan-site run admin
```

打开终端打印的本次启动链接。独立服务只监听 `127.0.0.1` 的随机端口。链接含有本次访问凭据，切勿分享、转发端口或接入公网代理。关闭服务即失效。管理页面和接口不进入静态站、MVC 或 Worker。使用 Ctrl+C 结束。

1. 使用同一个本地测试收件箱时点「刷新」。线上维护者从私有 R2 下载选中的 JSON，再用「导入 JSON」批量导入。公开议题中的签名 JSON 也可保存成文件导入。导入时会校验格式并按内容生成文件名，签名错误或超限的文件不会入队。R2 不会自动同步或删除。
2. 在「待审版本」比对仓库、公钥、条款、提交内容和依赖。先独立核实仓库控制权，再展开安装命令，用另一个 PowerShell 7 终端在 `zan-lang` 根目录运行，设置相同的 `$env:ZAN_RELEASE_INBOX`。每个回执使用单独的 `checks/<回执号>` 验证项目和缓存。仅运行后台生成并自行核对过的命令。
3. 「验证安装」只读。批准时填写同一 GitHub 仓库的议题、PR、提交或发行页链接，确认人工核验并说明理由。后台会再次检查独立安装和签名。链接只作为人工审核依据，后台不验证 GitHub 账号或远程页面内容。驳回需记录理由。已结案的相同回执不会重新入队，作者应修订发行内容后重新签名。
4. 「举报」显示原文，处理后单独结案。需要下架时从举报跳转至「第三方包」，核实后执行下架或恢复。官方包交 SDK 维护者处理。下架保留包名和签名历史，并隐藏涉及该包的版本和经依赖链受影响的版本。恢复后仍受其他下架影响的版本继续隐藏。
5. 「处理记录」对应私有的 `decisions.json`，包含本机审核人、时间、核验依据和说明。不要提交或公开此文件。批准只向 `snapshots/releases.json` 追加签名，第三方包的上下架只向 `snapshots/moderation.json` 追加包名、版本、操作和时间。检查这两个文件的差异，提交后重新构建、部署并更新 MVC。构建会复核签名、版本顺序和上下架状态。涉及这些记录的拉取请求还检查历史只能追加。

审核中断若留下 `decisions.pending`，后台暂停新决定。先停服务，备份私有收件箱和两份目录记录。对照 `decisions.json` 核对待写文件只多出最后一条记录。批准应能在 `releases.json` 找到同一回执对应的发行内容，上下架应在 `moderation.json` 找到相同包名、版本、动作和时间。确认对应变更已写入，或确认仅涉及驳回、结案且决定有效后，将 `decisions.pending` 更名为 `decisions.json` 替换原文件。若确认公共变更未写入，将待写文件移出收件箱保留备查，重启并重新审核。若目录记录旁还有 `.pending` 文件，先比对正式记录和备份，确认没有其他写入者后移出待写文件，再恢复服务。

## 本地预览

在 `zan-site/` 内运行 `npm run dev`，或在完整仓库根目录运行：

```sh
npm --prefix zan-site run dev
```

命令先构建并启动 MVC（`MVC_PORT` 默认 4174），再启动 `http://127.0.0.1:4173/`。通过 `PORT` 环境变量可更换端口。服务统一读取 `build/zan-site/`，保证本地与部署后的文档、包目录、AI 导出一致。修改源码后重新运行构建并刷新页面；没有热更新。

已构建时只启动预览：

```sh
npm --prefix zan-site run preview
```

## 检查与构建

```sh
npm --prefix zan-site run check
npm --prefix zan-site run build
```

`check` 执行脚本语法检查、站点构建、多语言一致性检查，并在完整仓库中继续执行 `tests/site/docs.test.mjs`（测试需要主仓）。站点检查不替代使用目标 SDK 编译运行 Zan 程序。

输出位于仓库 `build/zan-site/`。**务必部署构建后的 `build/zan-site/` 目录，绝不要直接上传或托管未构建的源码目录 `zan-site/`**（否则 `/assets/*`、`/src/package-catalog.js`、`/docs/*.html` 与 `/llms-full.txt` 会全部 404）。

## 多语言维护

英文为默认语言（`/`、`/docs/`），简体中文为 `/zh-cn/`、`/zh-cn/docs/`。本地服务和 Cloudflare Worker 将旧的 `/en/` 链接永久重定向到对应英文页。同一页的不同语言可直接访问，不依赖客户端翻译。右上角切换器使用普通链接，JavaScript 额外负责记住偏好、建议语言和映射章节锚点，不强制跳转。

- `i18n/locales.json`：语言、原生名称和路径。空路径为默认语言，其他项使用单层目录。`source: true` 仅标记翻译源（中文），与默认路径无关。新增语言时复制 `i18n/en/` 资源结构，翻译完成再登记。路径不要与 `src/`、`assets/`、`docs/` 等已有目录重名。
- `index.html` 是共享模板，文案写成 `{{heroTitle}}` 一类键；`i18n/<语言>/home.json` 提供纯文本，构建时自动转义。`ui.json` 用于交互文案，由构建生成对应语言的 `src/messages.js`。键名应保持稳定，译文不要包含 HTML，插入 `innerHTML` 的文字需按上下文转义。
- `docs.json` 提供文档导航、搜索、目录与 404 等公共文字。中文章节正文仍在 `docs/*.md`；英文在 `i18n/en/docs/*.md`。英文是保留原章节及示例的精简技术说明，不是逐段直译。各语言保持相同的标题层级和顺序，构建器按顺序关联各自的标题锚点，旧的 `/docs/` 中文标题锚点由 JavaScript 定位到对应的英文标题。改标题时检查站内引用，尤其是 `home.json` 的 `licenseLink`。
- 中文元数据沿用 `src/documentation.js`、`src/capabilities.js` 和 `src/package-guide.js`。译文分别在 `documents.json`、`capabilities.json`、`packages.json` 和 `package-descriptions.json`，按固定 ID、包名或技术标签关联。仅翻译说明；代码、API 名称、参数、命名空间和许可标识保持原样。包清单原文另行保留，不翻译。
- 每种语言都生成静态 HTML、Markdown、搜索索引、包清单和 `llms-full.txt`。共用英文 `agent-guide.md` 和 `llms.txt` 索引，后者在构建时增加各语言全文链接。生产构建或设置 `SITE_URL` 后才生成 canonical、双向 hreflang、x-default 和合并的 sitemap。

在 `zan-site/` 内运行：

```sh
npm run i18n:status                       # 按资源组和 Markdown 章节列出源文变化
npm run i18n:check                        # 重新构建，检查键、示例、章节、搜索、包和内部链接
SITE_URL=https://example.org/zan/ npm run i18n:check  # 同时检查子路径下的 SEO 标签
npm run i18n:status -- --lang=en --record # 完成翻译和复核后才更新来源哈希
```

`source-hashes.json` 仅记录源文基线，不代表人工审校通过。检查和构建均不调用翻译 API、不上传源文件。新增章节时还要更新 `llms.txt`。启用新语言后应在手机和桌面分别测试导航、搜索、交互预览和菜单切换。

### 地区识别

首页与文档异步请求同源 `GET /api/region`。`scripts/worker.mjs` 只返回 Cloudflare 根据访问 IP 推断的国家或地区代码（如 `{"country":"CN"}`），不缓存、不保存 IP，也不请求设备定位权限。语言菜单显示本地化地区名。代理和 VPN 会影响准确性。

只在无锚点的英文首页提示切换语言：优先使用已保存的手动选择；否则 `CN` 提示简体中文，其他地区保持英文。无法识别时隐藏地区，改用浏览器语言判断是否提示，不据此猜测国家。关闭提示即记住英文。

`npm run dev` 默认返回未知地区。可用 `ZAN_COUNTRY=CN PORT=4174 npm run dev` 或 `ZAN_COUNTRY=US PORT=4174 npm run dev` 模拟。仅发布静态目录（如 Pages）不会运行 Worker，需另配地区接口和旧路径重定向；站点本身仍可正常阅读和切换语言。

### Cloudflare Workers / Pages 部署（`https://www.zanlang.top/`）

- **本地一键构建与部署（Workers Static Assets）**：
  ```sh
  npm --prefix zan-site run deploy
  ```
  `build:prod` 默认以 `SITE_URL=https://www.zanlang.top/` 生成 `sitemap.xml`、canonical、Open Graph 绝对 URL、UTF-8 `_headers`（保证 `.md` / `llms.txt` / `.json` 不乱码）与 `404.html`，再通过 `zan-site/wrangler.jsonc` 将 `../build/zan-site` 发布到 `zanlang` Worker。
- **Cloudflare Pages / Workers Git 自动构建**：
  - Root directory：仓库根目录 `.`（不要设为 `zan-site`，因为构建需要 `tools/sdk_packages/zan.lock`，可选读取 `packages/` 与 `assets/brand/`）
  - Build command：`npm --prefix zan-site run build:prod`
  - Deploy / Build output directory：`build/zan-site`

需要覆盖 canonical 与 sitemap 根地址时，构建前设置 `SITE_URL`：

```powershell
$env:SITE_URL = "https://example.com/zan/"
npm --prefix zan-site run build
```

未配置时不推测域名，仍生成 `robots.txt` 和全部文档入口。配置时生成匹配子路径的 `sitemap.xml`、canonical 和 Open Graph URL。静态托管请按扩展名提供 HTML、Markdown、TXT、JSON、XML 的正确 MIME 类型，并保留真实 404。

## 内容来源与生成关系

- `docs/*.md`：人工维护的语言、入门、库、工具与 AI 文档正文。
- `src/documentation.js`：章节顺序、摘要、分类和关键字。
- `src/capabilities.js`：首页与文档共享的平台实现、运行记录与交付边界。
- `src/ecosystem.js`：包的场景分类与核心标准库摘要；包名、版本、状态与许可来自构建读取的清单。
- `src/package-guide.js`：首页、文档与搜索共享的中文包标题和已核实的导览修正；完整目录另外保留清单描述原文。
- `scripts/generate-docs.mjs`：生成 HTML、Markdown、完整包目录、搜索语料、文档清单和 AI 全文。包命名空间从 `.zan` 的实际声明读取，不能由目录推断。
- `scripts/markdown.mjs`：本项目文档使用的受限 Markdown 渲染器，支持标题、段落、代码围栏、列表、表格、引用和链接；正文中的 HTML 会转义。
- `src/docs.css`、`src/docs.js`：可直接阅读的文档布局与渐进增强全文搜索。
- `src/content.js`、`src/app.js`、`src/explore.js`：首页展示和搜索；指南入口直接导航到文档页。
- `agent-guide.md`、`llms.txt`：英文 AI 入口与主题索引。

所有生成内容只进入 `build/zan-site/`，包括 `src/package-catalog.js`。构建优先读取上级仓库 `packages/` 和 `assets/brand/`。仅在对应目录不存在时，独立站点使用 `snapshots/` 的同版本官网快照；包数据核对日期与 `documentationDate` 不一致时会中止。完整仓库的正式发布应使用实际源码重新核实。

## 品牌与视觉

网站直接使用 `assets/brand/VI.md` 配套的官方鹅标、白色路径字标、赞宝与大肥鹅主视觉，以及官方 PNG 分享横幅。`scripts/build.mjs` 从仓库品牌目录复制这些资产，映射见 `assets/README.md`；站点不维护另一套 Logo 副本。

首页与所有文档共享 `src/theme.css` 的深蓝、电光蓝、金色点缀及字体变量。首页的布局与组件适配在 `src/brand.css`，文档的阅读布局在 `src/docs.css`；最后加载的 `src/controls.css` 统一下拉框、滚动条、焦点、搜索与禁用状态。下拉框保留原生选择语义：支持 `appearance: base-select` 的浏览器使用配套弹出面板，旧浏览器保留系统选择器；浅色应用演示使用独立的控件色板。

修改主题时应同时检查桌面和手机：首页首屏、交互演示、搜索、示例卡片、包目录与 FAQ，以及文档正文、侧栏、代码块和表格。真实示例与模板入口指向发行仓库中已有的公开目录；包卡片直达对应文档锚点。`src/package-guide.js` 为全部当前包提供中文用途摘要，更新时保留实验性、迁移中与许可边界。

## 发布后的文档入口

- `docs/index.html`：文档目录与全文搜索；关闭 JavaScript 仍能阅读全文。
- `docs/<topic>.html` 与 `docs/<topic>.md`：相同正文的网页和 Markdown。
- `llms.txt`：推荐读取顺序与所有主题链接。
- `llms-full.txt`：英文 agent guide、全部主题与完整包目录；适合检索或上下文导入。正文相对链接调整为以全文文件为基准，代码示例保持原样。
- `docs/manifest.json`：schemaVersion、核实日期、页面/Markdown 地址、来源和内容 SHA-256。
- `docs/packages.json`：当前全部包的清单元数据与实际命名空间。
- `docs/search.json`：与已发布正文一致的全文检索语料。

`llms.txt` 是检索入口，不保证所有模型自动读取，也不等于训练模型。编程时仍须查询安装的 SDK 并编译运行。

## 内容维护约定

事实以当前实现和回归用例为依据，引用文档前检查是否过时。每篇有核实日期、版本范围与“核实来源”；来源中的仓库路径不是发行仓库的公开下载地址。维护证据见 `CONTENT_NOTES.md`。

文档完整程序使用 `zan` 围栏；需要上下文、不能单独运行的片段使用 `zan-fragment`，并在正文说明。修改示例后重新编译运行。不要把代码展示、AI 调用动画或 ARC 动画说成在线编译结果。

新增文档时同时登记 `src/documentation.js` 并更新 `llms.txt`。正文内部使用相对 Markdown 链接，构建器转为网页链接；网站根资源使用 `../`。渲染器不接受任意 Markdown 扩展，新语法应先增加有意义的检查。

平台状态必须分别说明编译、运行、GUI、交付。模拟器、WSL、QEMU 与实体设备区分记录；实现存在不等于全平台验收。包状态只采纳清单显式标记，未标记时称“源码可用”，不推断生产成熟度。

工具链根许可为 ZCSL，含 Runtime & Output Exception；包清单各自声明许可。首页不再用 MIT 概括整个语言。对外下载统一指向 `https://github.com/joyspinch/zanlang`，按其当前 README 与发行文件选择；不维护“Releases 永远为空”等会过期的事实。
