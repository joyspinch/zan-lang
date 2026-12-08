# Zan AdminUI

`Zan.Mvc` 官方统一管理后台 SPA 外壳（Vue 3 + Vite 7 + TypeScript + Naive UI + UnoCSS + `ZanGrid`）。
所有基于 `Zan.Mvc` 的服务端模板（`server-collab`、`server-licensing`、`server-iot` 及业务工程）共享这一套零 iframe、协议驱动的现代管理台，不再各自维护平行后台 CSS/JS。

## 协议与架构

前端通过唯一协议契约层 [`src/service/protocol.ts`](./src/service/protocol.ts) 对接后端 [`packages/Zan.Mvc`](../../packages/Zan.Mvc)：

- `/api/shell/meta`：站点品牌、协议版本、能力自描述、多租户上下文与外部认证扩展
- `/api/shell/menu`：按当前账号 RBAC 权限动态下发的路由与菜单树（统一 `view.vlist`）
- `/api/shell/dict`：全局字典映射
- `/api/shell/login` / `/api/shell/logout` / `/api/shell/me` / `/api/shell/prefs`：会话、MFA 与主题偏好同步
- `PUT <route>/conf`：各业务控制器声明页面形态（`crud` 表格、`dashboard` 看板、`bi` 驾驶舱、`form` 表单、`api-docs`、`wiki`、`media`、`coder`）

## Zan 同源皮肤预设

内置 6 套与桌面端 [`packages/Zan.Gui`](../../packages/Zan.Gui) 同源的皮肤预设（[`src/theme/preset/`](./src/theme/preset)），表面色、卡片、表单、弹窗与 `ZanGrid` 数据表全部联动：

| 预设 | 模式 | 适用场景 |
|---|---|---|
| **瓷白 Porcelain**（默认） | 浅色 | 清透浅灰画布 + 钴蓝点缀（与 `Zan.Gui` 默认皮肤 1:1 对齐） |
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

# 类型检查与单元测试
pnpm run typecheck
pnpm run test
```

## 同步到服务端工程

在仓库根目录执行：

```powershell
# 构建并同步到指定服务端工程的 wwwroot/ui
pwsh -File scripts/sync_admin_ui.ps1 -Target templates/server/server-iot

# 或一次同步到全部内置服务端模板（wwwroot/ui 已 git-ignored）
pwsh -File scripts/sync_admin_ui.ps1 -AllTemplates
```

开发期也可直接设置环境变量 `ZAN_SPA_DIR=../../../frontend/admin-ui/dist`，无需复制文件即可在 `/ui` 挂载最新产物。
