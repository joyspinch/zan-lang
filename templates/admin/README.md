# Zan 全栈企业级 Admin 后台模板（Zan.Mvc + Zan.Gui 2.0 + DataTable）

基于 **`Zan.Mvc`**（统一企业后端）+ **`Zan.Gui` 2.0** + **`Zan.Gui.DataTable`** + **`Zan.Json`** + **`Zan.Gui.Native.HostHttp`** 构建的通用企业管理后台模板。

## 架构特点：后端通用，前端可自由切换

- **统一 `Zan.Mvc` 后端（AdminUI v1.2 JSON 协议）**：内置 SQLite/ORM 自动迁移、RBAC 权限与菜单树、会话认证、用户/角色/部门/字典/定时任务/操作与登录日志/系统设置/运行监控/接口文档，并附带 `BizOrder` 示例业务模块（`CrudScreenController` 自动生成筛选、分页、动态表单、保存与批量操作接口）。
- **前端可随时切换**：`server/config/app.json` 通过 `spaUrl: "/"` 与 `spaDir: "../client/dist"` 同源托管前端静态目录。同一套后端接口可直接对接：
  - **Zan.Gui 桌面客户端**（原生窗口 `AdminClient`）
  - **Zan.Gui Wasm 网页版**（默认托管 `client/dist/app.wasm`）
  - **标准 Web 前端（AdminUI / Vue / React）**——只需把 `spaDir` 指向对应 Web 构建目录，后端零改动。
- **跨平台异步网络（`HostHttp`）**：`ApiClient.zan` 在 Wasm 下通过 `Zan.Gui.Native.HostHttp` 桥接浏览器 `fetch()` 发送同源请求，在桌面端通过 `HostHttp.CustomSender` 在后台线程独立发起 `HttpClient` 请求并由 `Window.Dispatch` 回到 UI 线程；所有业务页面零 `#if WASM32`。
- **直接复用 `Zan.Gui.DataTable` (`DataGrid`) 与原生浮层**：多列排序、勾选批量操作、行内筛选、高级筛选构建器 (`OpenFilterBuilder`)、列配置 (`OpenColumnChooser`)、底部汇总行、右键菜单、双击详情抽屉 (`Drawer` + `Descriptions`)、动态弹窗表单 (`Modal`) 与 CSV 导出 (`GridExport.ToCsv`)。

## 编译与运行（在 `zan-lang` 仓库根目录执行）

macOS（Homebrew LLVM/LLD）需先确保环境变量包含 LLVM/LLD：
```bash
export PATH="/Users/qq/.homebrew/opt/llvm/bin:/Users/qq/.homebrew/opt/lld/bin:$PATH"
export DYLD_LIBRARY_PATH="/Users/qq/.homebrew/opt/llvm/lib"
```

### 1. 编译并启动服务端（默认端口 `8088`，同时托管 Wasm 前端）
```bash
ZAN_NO_PULLIN_FILTER=1 ./build/zanc \
  templates/admin/server/src/main.zan \
  templates/admin/server/src/Model/BizOrder.zan \
  templates/admin/server/src/Controller/OrdersController.zan \
  --pkg-dir /Users/qq/Desktop/zan-packages-split \
  -o templates/admin/server/AdminServer

cd templates/admin/server && ./AdminServer
```

### 2. 编译并启动桌面客户端
```bash
ZAN_NO_PULLIN_FILTER=1 ./build/zanc \
  templates/admin/shared/*.zan \
  templates/admin/client/src/*.zan \
  templates/admin/client/src/Core/*.zan \
  templates/admin/client/src/Layouts/*.zan \
  templates/admin/client/src/Overlays/*.zan \
  templates/admin/client/src/Pages/*.zan \
  templates/admin/client/src/Pages/Builtin/*.zan \
  --pkg-dir /Users/qq/Desktop/zan-packages-split \
  -o templates/admin/client/AdminClient

./templates/admin/client/AdminClient
```

### 3. 编译并浏览 Wasm 网页版
```bash
ZAN_NO_PULLIN_FILTER=1 ./build/zanc \
  --target wasm32 --wasm-platform=web \
  templates/admin/shared/*.zan \
  templates/admin/client/src/*.zan \
  templates/admin/client/src/Core/*.zan \
  templates/admin/client/src/Layouts/*.zan \
  templates/admin/client/src/Overlays/*.zan \
  templates/admin/client/src/Pages/*.zan \
  templates/admin/client/src/Pages/Builtin/*.zan \
  --pkg-dir /Users/qq/Desktop/zan-packages-split \
  -o templates/admin/client/dist/app.wasm

gzip -kf templates/admin/client/dist/app.wasm
```

启动 `AdminServer` 后，在浏览器直接访问 `127.0.0.1:8088/` 即可同源使用 Wasm 版后台。

- **默认演示账号**：`admin`
- **默认演示密码**：`admin-demo-2027`（可在 `server/config/app.json` 的 `auth.bootstrapPassword` 中修改，空库初始化要求不少于 12 位）
