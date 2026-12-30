---
name: zan-development
description: The fixed workflow for Zan coding tasks — orient, look the API up, edit, compile, run — plus language facts and exact commands. Use for any Zan coding task.
---

# Writing Zan code

## 0. Orient (one call)

MCP connected: `zan_start_here` → layout, entry point, build/test commands,
which optional tools this installation actually has.
No MCP: follow the project instructions and `tools/ai_pack/docs/AI_ONBOARDING.md`.

For 3D reconstruction from reference images, use the [Zan reference modeling workflow](../zan-modeling/references/reference-fit.md) before generating geometry.

## 1. Locate before you read

* `search_text(query)` for a symbol or string; `find_files(pattern)` for a name.
  Both answer with `path:line`, which is the address you edit at.
* `read_file(path, from_line, max_lines)` — the numbered window around that
  line, not the file. (`offset`/`limit` reads bytes, for binaries.)

Use the index to locate the relevant code. Verify the declaration when versions, build flags or concurrent edits could have changed the result.

* **事务持久化需按依赖顺序同步，重命名可见不等于屏障成功**：写并关闭临时文件
  → 文件同步 → 重命名 → 父目录同步；跨目录重命名同步源/目标目录。恢复快照、
  journal 及目录项先于发布授权，所有替换屏障先于提交；提交重命名后屏障失败应
  返回不确定失败并保留材料，恢复先重新确认提交再清理。清理快照/journal 后同步
  目录，再删除并同步 phase，最后删除状态目录并同步父目录。恢复中内容已匹配
  仍需恢复模式并同步；新建目录链和删除缺席路径的重试也要覆盖目录项同步。
  故障注入用每事务内部对象，分别在操作前/后失败；检查事件存在再断言全部前序
  事件早于后序事件。Windows 缺目录屏障、旧事务未同步历史和真实断电验收须明确
  单列，不能用缓存读回、进程退出或软件注入代替。判定器：`app_update_persistence`。
* **WAL 的依赖先同步，检查点成功后才退休日志**：逐项检查完整写入、截断和同步
  结果；blob 偏移进入 WAL 前，先同步 blob 数据与头。数据或索引检查点失败时
  保留 WAL，锁存首个错误并拒绝后续写入，Close 释放资源且保留诊断。重开已有
  路径仍须确认文件及父目录屏障，不能把文件存在视作过去同步成功。Windows
  字节锁会阻止第二个句柄读取，即使文件为空；备份应在持锁检查点确认 WAL 与
  缓冲均为空后创建目标空 WAL，不能为复制而释放源锁。判定器：
  `zandb_recordtable_io_failures`、`zandb_wal_directory`、`zandb_backup`。

## 2. Look up every API you are about to call

```
zan_api_search("File.ReadAllText")   → static string ReadAllText(string path)
zan_api_search("Http")               → the surface of the HTTP client/server
zan_example                        → catalog of shipped, build-verified programs
zan_example("server-mvc")            → files of one of them, verbatim
```

Copy the shape from an example; adapt names, not structure. Guessing a
signature that "should" exist is the top cause of a broken build here.

Without MCP, check `knowledge/symbols.json` in the SDK when available, then verify the signature against the installed source or a small compile probe.

### Resolve a missing package

1. Check the exact `namespace` declaration, target conditions and dependency manifest. `using Zan.Net.Http.Simple;` imports that namespace only. A parent import does not include descendants.
2. For an existing lock, run `zan-pm install --frozen` and `zan-pm verify` in the project. Keep local changes out of `.zan-packages/` before restoring.
3. For a new dependency, verify the author and source first. For example, `zan-pm add Zan.Xml "^1.0.0" --source "github:joyspinch/zan-xml#main"` writes the manifest. Run `zan-pm install` and `zan-pm verify`, then review the manifest and `zan.lock` together. A branch can move. The lock records the resolved commit and content digest.
4. For an intentional project-wide upgrade, preview with `zan-pm outdated`, run `zan-pm update --all`, verify and test the resulting lock. Edit package source in its development repository.

## 3. Language facts that decide whether it compiles

* Static types, C#-like syntax, **ARC** — no GC and no manual free.
* Static members are reached through the class: `Foo.Bar`, including inside
  `Foo` itself.
* Nullability is enforced: `x.Get("k").Put(...)` is an error when `Get` may
  return null. Store it, check for null, then use it (or use `?.`).
* `await` also works in synchronous methods, where the caller waits for
  completion. Keep blocking work off GUI threads. In Zan.Gui 2.x use
  `Window.RunAsync` for background work and `Window.Dispatch` to post results
  to the owning window. Check cancellation and discard stale results.
* For one-off HTTPS text requests, `using Zan.Net.Http.Simple;` exposes
  `Http.Get(url)` and `await Http.GetAsync(url)`. When building requests
  from `ExternalTarget`, use `RequestPath()` because `Query()` already
  includes the leading `?`. Read borrowed response headers before consuming
  or reusing the receive buffer.
* Import `Zan.Net.Http.Typed` for `await Http.GetJsonAsync<T>(url)` and
  `await Http.PostJsonAsync<TRequest, TResponse>(url, data)`. The typed entry
  point includes the text helpers and checks for HTTP success before decoding.
* `using Zan.Configuration;` supports `config.GetSection("App").Get<Settings>()`
  and `Config.Load<Settings>(path, "App")`. Bind public fields and use
  `[Required]` for keys that must exist.
* Platform-specific code: `#if WINDOWS` / `#else`; native symbols via
  `[DllImport("crt", EntryPoint = "...")]`. See [native callbacks and host startup](references/native-interop.md) for platform integration.
* Strings concatenate with `+`; `Convert.ToString(n)` for numbers.

The full fact list — cast/`is` semantics, generics, strings, collections,
async, numerics and every "it doesn't compile" trap — lives in
[references/language-facts.md](references/language-facts.md). Read it when
code will not compile or a value comes out wrong.

## 4. Edit

`edit_file(path, old, new)` (MCP) replaces an exact snippet in place — the
default, because it needs the snippet and not the file. `old` must occur once,
so extend it with neighbouring lines until it is unique; the call refuses a
fuzzy match rather than guessing. `write_file(path, content)` is for a new file
or a wholesale replacement.

Make the whole change in one call per site — edit, re-read, edit the next line
is how a five-minute fix becomes twenty. Match the surrounding style; prefer
extending an existing class over adding a parallel one.

## 5. Compile — every time, before any claim

```
zan_build_project            # whole project, structured diagnostics
zan_compile(content)           # one snippet in an isolated dir
```

Direct:

```
build/zanc.exe <entry.zan> --auto-stdlib -o build/app
build/zanc.exe <entry.zan> --auto-stdlib --publish -o build/app   # release
build/zanc.exe <entry.zan> --auto-stdlib --check-leaks -o build/app
```

**多文件项目必须枚举全部 .zan 源**（实证）：`--auto-stdlib` 只自动
发现 stdlib/包命名空间，**不拉取同项目的兄弟 .zan**——单入口
`zanc src/main.zan ...` 报 `unresolved call 'X': X is not a known variable,
type, or namespace`（X 是项目内另一文件的类）时，先数源文件齐不齐：
`zanc $(find src -name "*.zan") --auto-stdlib ...`（模板 e2e 套件就是这么
枚举的）。别急着判编译器回归。

Read `diagnostics[]` (file, line, column, message) and fix from the first one
down: later errors are usually fallout.

## 6. Run / test

Run the actual executable or the project's test entry point. Record the exit status, output and observable behavior. Check stderr for leak diagnostics even after exit code zero. Give each probe a distinct output path and confirm the run used the intended build.

主仓默认用探针和受影响单例收口。包回归在独立仓，SDK 集成需启用 `-Sdk`。`zan-sdk-agent` 仅供主仓工作区使用。GUI 包的测试选择见 [组件验收](../gui-design/references/gui-verification.md)。

**`System.Threading.Timer` 构造后不自启**（实证）：`new Timer(50, cb)`
只是注册，必须再调 `t.Start`，否则共享泵根本不投 tick——全程无任何报错，
依赖它的轮询/消息泵整个静默失效（gui-webapp 模板的桥消息泵就因此死过，
前端 RPC 与窗口控制全无响应）。构造后紧跟 Start，并实跑验证回调确实在触发。

## 7. Choose the UI path

- For desktop `Zan.Gui` 2.x, compile the Zan window class. The package generator reads matching HTML and CSS. See [desktop HTML and CSS](references/html-windows.md).
- For a browser DOM page, reusable Web component, embedded control or PWA, use [Web publishing](references/web-publish.md). Verify the published directory over HTTP(S). A `wasm32` build alone does not exercise DOM events.

## 8. Report

State the command you ran and what it printed. Separate "compiled", "ran" and
"not verified". Never present an unverified change as working.

## Traps

* Do not invent APIs — look them up (step 2). A stdlib method's real return
  type is part of the API: check it before assigning to anything but `var`
  (assigning an `int` to an object variable once crashed a port on its first
  request — silent at compile time, poison-value pointer at runtime).
* `HttpClient.GetAsync/PostAsync` 只返回响应体，**拿不到 HTTP 状态码**——
  把 403/429 映射成领域异常的 SDK 必须走 `SendAsync`（返回解析好的
  `HttpResponse`，statusCode/body 一次拿全）。不要拿 body 再
  `HttpResponse.Parse` 一次：GetAsync 返回的已经是剥掉头部的正文，
  二次解析 statusCode 恒 200、body 变空。
* `JsonValue.Get`/`PathGet` 可空性是编译期强制的：`x.Get(k) != null &&
  x.Get(k).AsInt` 这种"调两次"写法直接编译错误，必须先存局部变量再判
  （每处一次 `Get` + null check）。
* `JsonValue.Put` 是**追加不去重**，`Get` 命中返回**第一个**同名键——
  更新已存在的键必须用 `Set`（替换或追加）。"整表重写后 Put 回对象"
  （如 extra["columns"] 数组重排）会留下重复键，之后所有 Get 都读到
  旧值，表现为"明明写进去了、读回来还是旧的"。Put 只用于确认首次
  创建的键。
  **坑在类型化助手**：`PutStr` / `PutInt` / `PutBool` / `PutDouble` 内部
  走的都是 `Put`，所以它们**同样不能用来更新已有键**——写第二遍就多一个
  同名成员，而读取首键胜，于是"设进去的值读回来还是第一次那个"。
  要覆盖就写 `obj.Set(key, JsonValue.NewStr(v))`（自己拼 `JsonValue.NewXxx`）。
  实测（`Zan.Game.Common` 的 profile 存档）：`SetInt("gen", 1)` 后
  `SetInt("gen", 2)`，存盘读回得到 1——换成 `Set` 才对。
* Steam 等 64 位 ID 的 JSON 约定是**字符串形态**（"76561197960287930"），
  且个别字段文档写数字、线上回字符串（如 AuthenticateUserTicket 的
  `result:"OK"`）——解析层两种形态都要接住。
* 需要本地 HTTP 假网关自测的 SDK（微信/京东/Steam 同款套路）：
  `HttpServer` 回放官方 JSON 形态 + `ExternalCallPolicy.Default
  .AllowLocalHttp` 放行 loopback。曾有的坑（stdlib 已修，旧工具链仍会
  踩）：TLS 客户端对明文服务器握手会永久挂死——`TlsStream.PumpInAsync`
  对 `Recv<0` 不退出循环重挂 `ReadReady`，而 shutdown 后 readiness 只有一
  次；给 SDK 留 `PlainHttpMode` 之类的明文开关是防御性设计。
* `HttpClient` 请求行的 `path` 会原样进报文：调用方可控的 path 里带
  CR/LF 就能把一行撕成多行走私第二个请求（与 `SetHeader` 的头注入同一
  族）。stdlib 已修（`BuildRequestHead` 拒 CR/LF/SP/NUL/DEL，下载通道
  同步把关）；自建 HTTP 客户端或旧工具链要自己校验。
* 并行会话共享工作树时，"测试+stdlib 成对"的修复批**必须核对 stdlib 侧
  文件真的进了提交**：实测某提交只带上了三个 conformance 测试而配套的
  stdlib 半（HttpFramer/CookieJar/HttpClient 防线）全部留在工作树，TASKS
  却记"已修"——`git log -S "<新增符号>"` 全历史查一遍 + `git show
  <commit>:<stdlib文件> | grep <符号>` 是 30 秒的事，漏了就是标准库
  裸奔一个版本周期。
* Do not hard-code hosts, ports, credentials or business limits: they belong in
  the project config (`config/app.json` for server projects), read at run time.
* Do not hand-draw GUI widgets: use the standard library's components
  (`zan_example("gui-window")`, `zan_example("gui-form-components")`).
* Do not leave probes in the project: `_scratch/` for throwaway work, `build/`
  for output.
* If the compiler itself looks wrong, reduce it to a minimal snippet with
  `zan_compile` and report the snippet — do not contort the code around it.
* 给 `Binding<T>` 属性赋值（`Label.Text = ...` 同族）时，右值**别用裸字段左值**（`someObj.field`）：会合成活绑定逐帧读源对象，源是本次调用里新建的临时就活不过返回，绑定的 target 悬空，下一帧 MeasureText 读坏串崩（gui-wechat 名片页点击路径 30-50% 概率崩实测）。**先快照进局部变量再赋**——局部 → 常量绑定；右值本就被持有（`data[i]`、`cur = c`）则安全。
* 对 `out` 的写回有疑问时，用局部、实例字段与失败分支分别验证。查清调用约定再判断编译器是否有缺陷。
* `TryGetValue(key, out v)` **未命中时不写 out 参数**——调用后 `v` 还是调用前的旧值（未初始化则是 null），拿它当"没找到"的信号必错。定式：调用前先赋哨兵值（`string v = "";`），命中与否用返回布尔判断，别用 out 值判空。
* **lambda 不得捕获方法或构造器的 `ref/out` 形参**（E3043），同步与 async 都适用；不是可依赖的“捕获副本、不回传”语义。回调里累计到普通局部变量，回调完成后再写回 `out` 形参。普通局部在调用点用作 `out` 实参不改变其捕获资格，闭包内外仍共享同一单元。回归：`closure_ref_capture` / `closure_out_capture`、`async_closure_ref_capture` / `async_closure_out_capture`、`closure_constructor_ref_capture`。
* `Dictionary.Keys` 和 `Values` 每次返回新的列表。键排序后按键查值，批量遍历时避免反复生成列表。
* Instantiate templates through their generator to expand `{{NAME}}`, then compile the generated project with a task-specific output path.
* Zan 不支持 `~X()` 析构器。需要确定性释放时实现 `IDisposable` 并使用 `using`，或在 `finally` 调用相应的 `Dispose` / `Close`。
