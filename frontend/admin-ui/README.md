# Zan AdminUI

`Zan.Mvc` 官方统一管理后台 SPA 外壳（Vue 3 + Vite 7 + TypeScript + Naive UI + UnoCSS + `ZanGrid`）。
所有基于 `Zan.Mvc` 的服务端模板（`server-collab`、`server-licensing`、`server-iot` 及业务工程）共享这一套零 iframe、协议驱动的现代管理台，不再各自维护平行后台 CSS/JS。

## 协议与架构

前端通过唯一协议契约层 [`src/service/protocol.ts`](./src/service/protocol.ts) 对接后端 [`github:joyspinch/zan-mvc`](../../github:joyspinch/zan-mvc)：

- `/api/shell/meta`：站点品牌、协议版本、能力自描述、多租户上下文与外部认证扩展
- `/api/shell/menu`：按当前账号 RBAC 权限动态下发的路由与菜单树（统一 `view.vlist`）
- `/api/shell/dict`：全局字典映射
- `/api/shell/login` / `/api/shell/refresh` / `/api/shell/logout` / `/api/shell/me` / `/api/shell/prefs`：会话、401 单飞静默续期、MFA 与主题偏好同步
- `PUT <route>/conf`：各业务控制器声明页面形态，由 [`src/components/zan-grid/page-type-registry.ts`](./src/components/zan-grid/page-type-registry.ts) 统一注册与分发（`crud` 表格、`dashboard` 看板、`bi` 驾驶舱、`form` 表单、`api-docs`、`wiki`、`media`、`coder`、`workflow`）
- 纯正 Zan 原生底座：零外部脚手架子包与路由代码生成器依赖，内置原生 sRGB/HSV 11 阶色板引擎（[`src/theme/color.ts`](./src/theme/color.ts)）、静态/动态路由转换器（[`src/router/routes/zan-routes.ts`](./src/router/routes/zan-routes.ts)）、单实例请求客户端（[`src/service/request/client.ts`](./src/service/request/client.ts)）与工作台布局原语（`ZanWorkbenchLayout` / `ZanPageTab` / `ZanScrollbar`），全部源码目录严格满足 `≤ 15` 生产文件的容量治理门禁
- 安全基线：富文本预览经由 [`src/utils/sanitize-html.ts`](./src/utils/sanitize-html.ts) 严格标签/属性白名单消毒；任务 SSE 流（[`src/store/modules/task/index.ts`](./src/store/modules/task/index.ts)）改用 `fetch` + `Authorization: Bearer` 流式解析与指数退避重连，不在 URL 查询串暴露令牌

## Zan 工作台

登录页和启动页使用仓库 `assets/brand/` 中的 Z-Goose 标志和赞宝立绘。站点与租户名称仍由 `shell/meta` 决定。默认瓷白和高密度预设使用 Zan Volt，切换暗色时默认蓝色调整为 Zan Sky，已保存的自定义色不变。

- `Ctrl+K` 或 `⌘K` 打开搜索。菜单在本地匹配，最近访问仅在当前会话内保留菜单键。配置 `globalSearchUrl` 后，输入至少两个字符可同时查业务记录。
- 概览页的「继续工作」可返回已打开的页签、恢复最小化窗口或查看运行中和失败的任务。动态路由仍以服务端下发的首个业务页为入口。
- 列表按可用宽度保留一至三个常用筛选。选中记录后展示行操作，关闭已选数量标签即可取消选择。动态表单支持 `Ctrl+S` 或 `⌘S` 保存当前分组，保存后回读只更新该组。启用 `submitAllTabs` 时会依次校验全部分组，定位首个错误后停止提交。
- 点击行号后，按住 `Shift` 点击另一个行号，可跨屏选择当前页内的连续记录。再次按住 `Shift` 点击会从最初的行号调整范围。按住 `Ctrl` 或 `⌘` 点击可逐行增减。刷新失败时保留原列表和选择，成功替换列表后清空选择，避免把批量操作带到新结果中。
- 选中单元格后，用方向键移动，`Home` / `End` 跳到本行首末数据列，配合 `Ctrl` 或 `⌘` 跳到当前页的首末单元格。宽表会自动滚动，让目标单元格显示在两侧固定列之间。可编辑单元格支持 `F2` 进入编辑，按 `Esc` 取消并返回原单元格。
- 同一编辑窗口内，接口和依赖参数相同的下拉框共享一次请求。依赖变化后，旧响应不会覆盖新选项。保存时会排除未激活分支中的旧字段，保留记录元数据和显式提交映射。
- 配有分类的列表在可用宽度小于 840 px 时，将左栏收进顶部选择栏。选中分类或按 `Esc` 后焦点回到选择栏。分类搜索支持名称、副标题和标识值，树形结果保留上级路径。普通分类列表支持方向键、`Home` / `End` 和回车选择。
- 刷新分类失败时保留上次结果，可直接重试。查询无匹配时可重置查询条件并保留当前分类。表头筛选无匹配时可单独清除列筛选。
- 编辑窗口支持 `Ctrl+Enter` 提交。重置会恢复打开窗口时读到的值。取消、按 `Esc` 或从任务抽屉关闭窗口时，若有修改会提示继续编辑或放弃。最小化保留当前输入，关闭页面或刷新浏览器后草稿不会保留。
- 表头的「集合筛选」可搜索候选值。全选和反选只影响搜索结果，之前勾选的其他值会保留。焦点在候选项时，用上下方向键移动，`PageUp` / `PageDown` 翻页，`Home` / `End` 跳到首尾，空格切换勾选。
- 在表头拖动列、调整宽度或从菜单固定和隐藏列。工具栏的「显示列」支持按列名、字段搜索和逐列设置固定位置。「仅显示匹配列」保留操作列原有的显示状态，清空搜索后可选「显示全部」。「恢复默认布局」会还原当前表的列配置和排序，保留筛选条件与皮肤设置。
- 列布局与排序只保存在当前浏览器，按账号、用户、租户、业务上下文和列表区分。新增列沿用服务端配置。切换皮肤或表格密度不会清除布局。
- 在工作台标签间切换时，仍在缓存中的列表会保留查询栏草稿、已选行和横纵滚动位置。切走会取消尚未松手的调宽和填充操作，后台表格会暂停全局事件监听和尺寸测量。关闭标签后再打开会重新读取列表。
- 工作区最多保留 10 个页面实例，点「刷新页面」只重建当前标签。菜单启用 `meta.multiTab` 后，同一路径下的不同查询可分别保留草稿。普通标签记录最后一次访问的查询条件。
- 开启「刷新后恢复标签」后，浏览器重新加载会按当前菜单恢复标签和固定状态。草稿只保留在内存中。切换用户或租户时会清空旧工作区，包括固定标签。
- 客户端大表在后台排序时，可以继续筛选或切换排序列。表格只显示与当前数据和条件匹配的排序结果。连续操作时，尚未开始的排序只保留最后一次。
- 列表、BI 表格和详情共用字典状态样式。选项可显式指定 `type`，例如 `{ value: 1, label: '待复核', type: 'warning' }`。可选值为 `default`、`primary`、`info`、`success`、`warning` 和 `error`，远程详情分组中的字典项使用 `tone`。未指定时按完整标签和已知状态码判断，无法识别时显示中性色。可用 `default` 强制显示中性色。
- 折叠的筛选项在展开或窗口变宽后才挂载。收起后保留已填写的条件。日期控件随字段加载，图标选择器和弹窗在首次打开时加载。
- 同一页面配置中，多个下拉筛选可共用一个 `OptionsUrl`，按各自的 `OptionsLabelField` 和 `OptionsValueField` 显示、提交不同的值。已配置固定选项或字典时跳过远程请求。更换配置或业务上下文会清空选项缓存。
- 行内编辑和开关按提交顺序保存。保存失败时恢复该单元格上一次保存成功的值，保留行选择。刷新列表后，旧请求的失败响应不会改写新结果。
- 需要复用表格筛选时，在表格右键菜单中选择「保存筛选」，下次通过「应用筛选」手动加载。内置存储按用户隔离，旧版未标明归属的记录保留在本地，升级后需重新保存。自定义筛选提供器继续管理自己的数据归属。

`dashboard` 概览的 `summary` 响应可在 `stats` 中给业务指标设置 `path`，点击后带着查询条件进入当前账号已注册的路由。未配置路径或目标不可用时只显示数值。业务接口仍需自行校验数据权限。

```json
{
  "stats": [
    { "label": "待审核", "value": 36, "tone": "warning", "path": "/admin/orders?status=pending" }
  ]
}
```

## Zan 同源皮肤预设

点击顶栏调色板或头像菜单的「主题配置」打开皮肤面板。切换立即生效并缓存在本机。点「保存配置」同步到账号，若同步失败可直接重试。「撤销更改」恢复打开面板时或本次最后一次成功保存的设置，「重置配置」恢复系统默认值。

换肤保留导航模式、搜索和语言开关、水印及无障碍选项。进入和退出高密工作台时会切换顶栏、页签、侧栏与底栏尺寸和底栏显隐。未指定行高的列表在高密模式下默认 30 px，常规模式下为 36 px。业务配置的 `rowHeight` 始终优先。

内置 6 套与桌面端 [`github:joyspinch/zan-gui`](../../github:joyspinch/zan-gui) 同源的皮肤预设（[`src/theme/preset/`](./src/theme/preset)），表面色、卡片、表单、弹窗与 `ZanGrid` 数据表全部联动：

| 预设 | 模式 | 适用场景 |
|---|---|---|
| **瓷白 Porcelain**（默认） | 浅色 | 浅灰画布与 Zan Volt 主色 |
| **石墨 Graphite** | 暗色 | 中性低眩光深石墨工作台，适合长时间运营与数据作业 |
| **黑曜 Obsidian** | 暗色 | 深黑曜高对比暗色，适合监控与 IoT 运维看板 |
| **亚麻 Linen** | 浅色 | 温润暖纸质感 + 琥珀棕点缀，适合文档中心与审批阅读 |
| **黑金 Luxe** | 暗色 | 乌木底面配克制拉丝金点缀，适合高阶管理驾驶舱 |
| **高密工作台 Compact** | 浅色 | 压缩顶栏/页签留白并隐藏底栏，最大化多列数据表视野 |

## 常用命令

```bash
# 本地开发（默认代理至后端服务）
pnpm dev

# 构建 Zan.Mvc 同源嵌入包（VITE_BASE_URL=/ui/ → dist/）
pnpm run build:zan

# 统计 HTML 入口和 modulepreload 的脚本体积，检查是否提前加载表格、图表和 Excel 依赖
pnpm run analyze

# 构建生产版本并分析脚本体积
pnpm run build:analyze

# 类型检查与单元测试
pnpm run typecheck
pnpm run test

# 跨平台构建并同步到内置服务端模板
pnpm run sync:zan -- --all-templates
```

浏览器回归使用本地构建和模拟接口。先在 `frontend/admin-ui` 安装依赖并执行 `pnpm run build:zan`，再在 `frontend/bi-zan-grid/packages/zan-grid` 安装依赖并执行 `pnpm exec playwright install chromium`。回到仓库根目录运行 `node --test tests/admin_ui_workbench.test.mjs`，覆盖窄屏分类、长列表键盘操作、六套皮肤的状态标签对比度、列表与详情和 BI 的字典显示、筛选项按需加载与请求复用、行内保存失败和延迟响应、工作流画布（节点拖拽/属性编辑/撤销重做）、知识库 HTML 白名单消毒，以及监控看板 KPI 刷新。Grid 用例还检查万行列表的跨屏选择和刷新前后的勾选状态。表单用例覆盖跨组校验、条件字段提交、下拉选项联动，以及保存失败重试和回读时的草稿保留。

## 同步到服务端工程

推荐使用跨平台 Node 脚本（macOS / Linux / Windows 通用），在仓库根目录执行：

```bash
# 构建并同步到指定服务端工程的 wwwroot/ui
node scripts/sync_admin_ui.mjs --target templates/server/server-iot

# 或一次同步到全部内置服务端模板（wwwroot/ui 已 git-ignored）
node scripts/sync_admin_ui.mjs --all-templates

# 仅同步已有 dist 产物（跳过重新构建）
node scripts/sync_admin_ui.mjs --all-templates --skip-build
```

Windows 环境也保留 PowerShell 入口：

```powershell
pwsh -File scripts/sync_admin_ui.ps1 -Target templates/server/server-iot
pwsh -File scripts/sync_admin_ui.ps1 -AllTemplates
```

开发期也可直接设置环境变量 `ZAN_SPA_DIR=../../../frontend/admin-ui/dist`，无需复制文件即可在 `/ui` 挂载最新产物。
