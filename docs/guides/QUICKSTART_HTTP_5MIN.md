# 5 分钟上手：零依赖原生 HTTP 服务

本指南带你用 `Zan.Net` + `Zan.Json` 构建一个原生编译、无 GC 停顿、带在线 ARC 内存诊断的 HTTP 服务。

## 1. 编写服务（`Server.zan`）

```csharp
using System;
using System.Diagnostics;
using Zan.Net.Http;
using Zan.Json;

class HealthResp {
    public string status = "ok";
    public long uptimeMs = 0L;
}

class ApiServer {
    static int Main() {
        var server = new HttpServer("127.0.0.1", 8080);

        server.Get("/health", (HttpRequest req, HttpResponse res) => {
            var payload = new HealthResp();
            payload.uptimeMs = Environment.TickCount64;
            res.Json(200, Json.Serialize(payload));
        });

        // 长驻服务在线 ARC 堆与孤儿环快照（无需退出进程）
        server.Get("/_admin/arc-snapshot", (HttpRequest req, HttpResponse res) => {
            string snapFile = "/tmp/zan_api_arc.json";
            ArcDiagnostics.DumpSnapshot(snapFile, true);
            res.Json(200, System.IO.File.ReadAllText(snapFile));
        });

        Console.WriteLine("Listening on 127.0.0.1:8080");
        server.Start();
        return 0;
    }
}
```

## 2. 编译与运行

```bash
# 开发态运行
zan run Server.zan

# 生产发布（体积优化 + 符号剥离）
zan publish Server.zan -o dist/api_server
```

## 3. 生产运维内置能力

- **请求走私防护**：`HttpRequest.Parse` 默认按 RFC 9112 拒绝 `Content-Length` + `Transfer-Encoding` 并存、重复冲突 `Content-Length`、缺失/重复 `Host`（返回 `400`/`413`）。
- **零停机堆诊断**：启用 `--check-leaks` 或调用 `ArcDiagnostics.EnableTracking(true)` 后，可通过 `ArcDiagnostics.DumpSnapshot(path, true)` 随时导出 `zan-arc-snapshot-v1` JSON（含活跃对象/字节数、Top 分配点与不可达环统计）。
- **结构化崩溃反解**：部署时设置 `ZAN_CRASH_JSON=/var/log/api_crash.json`，发生未捕获异常或信号崩溃后，用 `zan symbolicate -s <symbols> /var/log/api_crash.json` 离线定位源码栈。
