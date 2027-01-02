# Zan Admin 标准配置驱动后台解决方案

单项目包含 **端云共享协议 (`shared/`) + 纯 Zan 服务端 (`server/`) + 单轨同源客户端 (`client/`)**，零 `#if WASM32`、零 `DesktopHttp.zan`，客户端直调 `Zan.Net.Http.Client.HttpClient`，服务端基于 `Zan.Web` 下发 2 级分组菜单、通用列表页与通用功能页 Schema。

## 目录结构

```text
templates/admin/
├── shared/
│   └── *.zan（MenuItem/ListSchema/FeatureSchema/SchemaParser 等）              # 端云共享协议（2 级菜单、列表/功能页 Schema 与解析器）
├── server/                     # 纯 Zan HTTP 服务端（Zan.Web）
│   ├── zan.proj
│   ├── zan.pkg
│   └── src/
│       └── main.zan            # /api/login、/api/menu、/api/schema/*、CRUD 示例接口
└── client/                     # Zan.Gui 客户端（桌面端 & Wasm 单轨同源）
    ├── zan.proj
    ├── zan.pkg
    └── src/
        ├── AdminTemplateApp.zan # 壳层（BlankLayout + BaseLayout + 可折叠 2 级菜单 + 多标签）
        ├── Core/
        │   └── ApiClient.zan    # 单轨直调 Zan.Net.Http.Client.HttpClient
        ├── Layouts/
        │   └── ThemeDrawer.zan  # 主题抽屉（浅色/深色、紧凑密度、主色预设）
        ├── Overlays/
        │   ├── ConfirmDialog.zan
        │   ├── DetailDrawer.zan
        │   ├── FormModal.zan
        │   └── ToastBar.zan
        └── Pages/
            ├── SchemaListPage.zan    # 通用列表页（筛选 + 工具栏 + 表格 + 行操作）
            ├── SchemaFeaturePage.zan # 通用功能页（KPI + KV + 表单 + 动作栏）
            └── Builtin/
                ├── LoginPage.zan
                └── ErrorPage.zan     # 403/404/500 占位
```

## 2 级菜单协议

`GET /api/menu` 每行返回 6 列（兼容旧 5 列无 `group` 格式）：

```text
id|group|label|route|pageType|schemaId
```

示例：

```text
dashboard|工作台|概览仪表盘|#/dashboard|feature|dashboard
orders|业务中心|订单列表|#/orders|list|orders
users|业务中心|用户管理|#/users|list|users
settings|系统管理|系统设置|#/settings|feature|settings
```

测试账号：`admin` / `zan123`

## 编译与运行

### 1. 编译并启动服务端（纯 Zan）

```bash
./build/zanc templates/admin/server/src/main.zan \
  templates/admin/shared/*.zan \
  -I ../zan-packages-split/zan-web/src \
  -I ../zan-packages-split/zan-json/src \
  -I ../zan-packages-split/zan-net/src \
  -I ../zan-packages-split/zan-security/src \
  -I ../zan-packages-split/zan-io/src \
  -I ../zan-packages-split/zan-diagnostics/src \
  -I ../zan-packages-split/zan-text/src \
  --no-strict-null --no-strict-tasks --strictness learn --auto-stdlib --stdlib-path stdlib \
  --runtime-dir build/pure-zan-rt/macos-arm64 \
  -o templates/admin/server/AdminServer

./templates/admin/server/AdminServer
```

默认监听 `127.0.0.1:8088`（支持 `HOST` / `PORT` 环境变量）。

### 2. 编译客户端（桌面端）

```bash
./build/zanc templates/admin/client/src/AdminTemplateApp.zan \
  templates/admin/shared/*.zan \
  templates/admin/client/src/Core/*.zan \
  templates/admin/client/src/Layouts/*.zan \
  templates/admin/client/src/Overlays/*.zan \
  templates/admin/client/src/Pages/*.zan \
  templates/admin/client/src/Pages/Builtin/*.zan \
  -I ../zan-packages-split/zan-gui/src \
  -I ../zan-packages-split/zan-drawing/src \
  -I ../zan-packages-split/zan-textlayout/src \
  -I ../zan-packages-split/zan-net/src \
  -I ../zan-packages-split/zan-security/src \
  -I ../zan-packages-split/zan-io/src \
  --no-strict-null --no-strict-tasks --auto-stdlib --stdlib-path stdlib \
  --runtime-dir build/pure-zan-rt/macos-arm64 \
  -o templates/admin/client/AdminClient
```

### 3. 编译客户端（Wasm 网页版）

```bash
./build/zanc templates/admin/client/src/AdminTemplateApp.zan \
  templates/admin/shared/*.zan \
  templates/admin/client/src/Core/*.zan \
  templates/admin/client/src/Layouts/*.zan \
  templates/admin/client/src/Overlays/*.zan \
  templates/admin/client/src/Pages/*.zan \
  templates/admin/client/src/Pages/Builtin/*.zan \
  -I ../zan-packages-split/zan-gui/src \
  -I ../zan-packages-split/zan-drawing/src \
  -I ../zan-packages-split/zan-textlayout/src \
  -I ../zan-packages-split/zan-net/src \
  -I ../zan-packages-split/zan-security/src \
  -I ../zan-packages-split/zan-io/src \
  --target wasm32 --wasm-platform web --publish \
  --no-strict-null --no-strict-tasks --auto-stdlib --stdlib-path stdlib \
  -o templates/admin/client/dist/app.wasm
```
