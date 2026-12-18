---
name: zan-development
description: The fixed workflow for Zan coding tasks — orient, look the API up, edit, compile, run — plus language facts and exact commands. Use for any Zan coding task.
---

# Writing Zan code

## 0. Orient (one call)

MCP connected: `zan_start_here` → layout, entry point, build/test commands,
which optional tools this installation actually has.
No MCP: read `AGENTS.md` and `tools/ai_pack/docs/AI_ONBOARDING.md` (or `AI_ONBOARDING.md` at the SDK root).

For 3D reconstruction from reference images, use the [Zan reference modeling workflow](../zan-modeling/references/reference-fit.md) before generating geometry.

## 1. Locate before you read

* `search_text(query)` for a symbol or string; `find_files(pattern)` for a name.
  Both answer with `path:line`, which is the address you edit at.
* `read_file(path, from_line, max_lines)` — the numbered window around that
  line, not the file. (`offset`/`limit` reads bytes, for binaries.)

Reading a whole tree "to understand the project" is what `zan_start_here` and
the symbol index exist to replace — and reading the same window twice is worse
still: a tool result stays true until you change it, so use the one you have
instead of asking again.

* **自举只走纯 Zan 种子**：Stage0 C 编译器与全部 `src/*_c/` 已于 2026-12-10 删除；配置构建必须给 `ZAN_BOOTSTRAP_SEED`（或复用上次的 `build/zanc`，CMake 会自动拷出来当种子），种子来源见 `docs/BUILD_TOOLCHAIN.md`「自举与交叉链接」。编译器主干在 `src/compiler/`。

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

Without MCP the same index is a file: `knowledge/symbols.json` next to the SDK
(one JSON record per line: name, kind, file, line, sig) — grep it.

## 3. Language facts that decide whether it compiles

* Static types, C#-like syntax, **ARC** — no GC and no manual free.
* Static members are reached through the class: `Foo.Bar`, including inside
  `Foo` itself.
* Nullability is enforced: `x.Get("k").Put(...)` is an error when `Get` may
  return null. Store it, check for null, then use it (or use `?.`).
* `await` also works in synchronous methods, where the caller waits for
  completion. Keep blocking work off the GUI thread. Import `Zan.Gui.Tasks`
  and use `UiWorkQueue.Submit(window, work, completed)` for UI delivery.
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
  `[DllImport("crt", EntryPoint = "...")]`.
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
build/zanc.exe <entry.zan> --auto-stdlib --publish -o app   # release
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

`run_command("build/app")`, or the project's own test entry point if it has one
(`zan_start_here` reports it when present). In the SDK repo itself the tiers are
`scripts/test.ps1 smoke | standard | full` — take the smallest tier that covers
the change.

**ctest green ≠ 当前工作区已验证**（实证）：conformance 用例的
`run_case.cmake` 有 up-to-date check——STDLIB_STAMP 不变就复用旧 exe 直接
回放，工作区**未提交**的 stdlib 改动不碰 stamp，于是出现"ctest passed 但
同一源文件手编失败"的假绿。多会话并行的仓库里，凡结论依赖"刚改过的东西
过没过"，必须手编直跑（`build/zanc.exe <case>.zan --auto-stdlib -o
_scratch/x.exe && _scratch/x.exe`）当真值，ctest 只当台账。

**同一个 OUT_EXE 连跑多个用例 = 比对的是上一个用例的程序**（实证）：手工调
`tests/run_case.cmake` 批量回归时，若多个用例共用 `-DOUT_EXE=<同一个路径>`，
up-to-date check 只看「产物比 SRC 新」——SRC 更旧就**直接复用上一个用例编出来的
exe**，于是 A 用例的输出被拿去和 B 用例的 golden 比，报出与 A 毫无关系的
"output mismatch"。每个用例必须用**各自的 exe 路径**（ctest 里是
`conf_<name>.exe`，天然唯一），并且批量跑之前先把旧 exe 删掉。

**stdout 抓不到 ≠ 程序没输出**（实证，Windows）：Zan 程序在**有控制台**时
直接写控制台，PowerShell 的 `> file` 与 `$out = & exe` 都抓不到——重定向
文件 0 字节，终端却打出了字（未改动的 conformance 用例同样如此）。要比对
输出必须走 `tests/run_case.cmake`（cmake `execute_process` 用管道，子进程
无控制台，捕获正常）或直接 `ctest -R <case>`；拿 PowerShell 重定向判"用例
没输出"会把通过判成失败。**生成 golden 也只能走这条路**：PowerShell 写文件
拿到的是 0 字节，得用一段 `cmake -P` 脚本 `execute_process(... OUTPUT_VARIABLE
...)` 捕获后再 `file(WRITE ...)` 落盘（harness 自己就是这么比对的）。

**`System.Threading.Timer` 构造后不自启**（实证）：`new Timer(50, cb)`
只是注册，必须再调 `t.Start`，否则共享泵根本不投 tick——全程无任何报错，
依赖它的轮询/消息泵整个静默失效（gui-webapp 模板的桥消息泵就因此死过，
前端 RPC 与窗口控制全无响应）。构造后紧跟 Start，并实跑验证回调确实在触发。

## 浏览器静态网页发布

单个声明式 `Form` 可用 `build/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish -o dist/web`。
浏览器先显示 HTML/CSS，再由 WASM 接管 `bind` 和 `@click`。首屏文字直接写进 HTML。
`bind` 先于同一输入事件的方法执行，事件结束后按字段增量同步。`<ul :items="notes"></ul>` 或 `ol`
绑定已初始化的 `List<string>`，按下标更新纯文本行。`Form.GetText(url, this.OnReply)` 异步 GET，
回调 `void OnReply(int status, string body)` 按完成顺序执行，处理非 2xx 及状态 0 的网络错误。
`async void` 事件或 `OnLoad` 中用 `WebReply reply = await Form.SendAsync(request)`，避免同步等待。
`new WebRequest(url)` 每次新建，可调 `Header`、`Json`（POST），设置 `TimeoutMs`，调用 `Cancel()`。
取消返回 -1，超时返回 -2。`<template data-for="books" data-key="Id"><li :text="Title"></li></template>`
绑定 `List<Book>`，每行一个根元素，主键稳定且唯一。行内事件传主键，`:if` 插入或移除节点。
发布器为 CSS、JS、WASM 和常规 `assets/` 引用加内容版本，CDN 缓存键须保留完整查询串。
静态多页签用 `<a href="#/orders">` 和 `data-route="/orders"`，`*` 兜底。`OnRoute(string route)`
收到含查询串的路径，`Form.Navigate("/orders?open=1")` 写入历史。见 `templates/web/web-orders/README.md`。
`--publish` 另生成四个 `.gz` 副本。保留原文件，按 `Accept-Encoding` 协商并返回 `Content-Encoding: gzip`
和 `Vary: Accept-Encoding`。`.wasm` 使用 `application/wasm` 以启用流式实例化。
可复用组件见 `examples/web_components/README.md`（`zan_example` 主题 `web-components`）。先用
`--target web --publish --web-component book-tracker -o build/tracker` 编译 `WebComponent` 和 HTML 片段，
再为父页面加 `--web-module build/tracker`，多个目录可重复传入。部署父页面输出目录，保留 `modules/`。
`param-step="5"` 和 `:param-title="title"` 通过 `OnParameter` 传字符串，挂载用 `OnMount()`，
`Emit(message)` 对应父页面 `@message`，移除时在 `OnUnmount()` 做同步清理。`loading="lazy"` 可见时加载，
`loading="manual"` 点击 `data-zan-load` 加载，下载失败后同一按钮可重试。PWA 接管后需联网加载一次该模块才能离线使用。

局部标准控件用 `--target web --web-canvas --publish`，见 `examples/web_canvas/README.md`（`zan_example` 主题 `web-canvas`）。
`<canvas :surface="ring">` 在模板外独占一个 `WebCanvas` 字段，`OnLoad()` 中用 `new WebCanvas(control)` 初始化。
CSS 明确宽高，DOM 保留输入和文字。事件中更新控件后调用 `Invalidate()`，动画用 `Animate(this.Tick)`，
`bool Tick(int elapsedMs)` 只更新控件并返回是否继续。用高分屏和禁用 Canvas 2D 两种环境验收。
离线安装用 `--target web --publish --pwa`，示例见 `templates/web/web-orders/README.md`。在独立的 HTTPS
目录或本机回环地址部署。名称取 `<title>`，可提供 `assets/icon-192.png`、`assets/icon-512.png`。
`zan-sw.js` 保持原 URL 并设置 `Cache-Control: no-cache`，清单使用 `application/manifest+json`。
离线缓存包括入口、清单、图标及全部 `assets/`。业务请求仍需联网。首次联网激活后断网重开 `#/orders`，
验收更新时关闭全部旧标签页再打开。停用时在原 PWA 输出目录去掉 `--pwa` 重发，保留生成的注销脚本。
在异步事件或异步 `OnLoad` 中 `await WebStorage.GetAsync(WebStore.Local, "view")`，同样可用
`SetAsync(store, key, value)` 和 `RemoveAsync(store, key)`。`WebStore.Session` 保存标签页状态，
`WebStore.IndexedDB` 按键保存记录。项目清单声明 `Native` 以调用宿主等待接口。读取 `WebReply.Status`
区分成功 200、缺键 404、类型错误 422、不可用 503、配额不足 507。失败时提示未保存，禁止存放凭证。
用 HTTP(S) 预览并验证输入、点击、禁用状态。整体部署新输出目录，`assets/` 仅放公开文件。
整页 GUI 或游戏主循环继续用 `--target wasm32`。见 `examples/web_counter/README.md`。

## 6b. Writing windows in HTML (Gui P5)

Windows can be described in plain HTML + CSS instead of hand-built control
trees — use it whenever the user says "用网页/HTML 写界面" or the layout is
web-shaped. One path (the compile-time HTML channel was removed; zanc
rejects `.html` input with a targeted error):

- **Runtime**: `Control root = app.LoadHtmlWith(html, handlers, baseDir);`
  (fragments are fine — a missing body gets an implicit one). Ship the
  markup inside the exe: publish with `--embed <file>=<alias>` — payloads
  are compressed+encrypted and read back in memory (no loose files, no
  temp extraction).

Protocols: containers map to `Element` (UA stylesheet supplies web defaults
— never write `display: block` by hand), `button`/`textarea`/`input`/`img`
map to real widgets, `select` is a placeholder box. Events:
`data-on-click="save"` wires the handler registered as
`handlers.Add("save", ...)`; unknown names silently no-op by design.
Handler args: `data-arg="apple"` on the same node passes the literal
`"apple"` to an `handlers.AddArg("save", (string a) => ...)` entry
(creation-time value snapshot — row identity goes through `data-bind`,
not the arg; template rows share the prototype's arg).
`style` attributes become `.zgen-N` class rules (class-level specificity,
not browser inline specificity). Idempotent pitfalls: Button routes "Click"
to its dedicated `Click` field — assert `((Button)b).Click.Count`, not
`b.On.Click`; engine ledgers (inline x stepping ±3px, line-height rounding,
block strut font-size) apply — write explicit `line-height`/`font-size`
in fixtures. Lists and conditional visibility are declarative too
(P8): `<template data-for="items">` clones its element children per array
item (rows inserted right after the template; row binds scope to the item
first, so `<span data-bind="name">` shows `item.name` — Element's default
bind property is `text`), and `data-if="flag"` toggles `SetShown` by the
path's truthiness (null/false/0/"" are false). Both are **consumed only by
a model-hosting ChildWindow** (`SetRoot(tree, model)` + `Wire`); without
a model they are inert (prototype stays hidden, conditions stay visible).
Nested templates are not supported v1.
Full spec: the gui-design skill's `references/html-window.md` and `references/css-dialect.md`.

## 6c. Designer documents are .html (Gui P7a)

The visual window designer's storage format is HTML — a doc whose
`<body>` carries the bare `data-zan-design` marker. Every shipped
GUI form template uses .html (the compile-time HTML
channels were removed entirely: zanc rejects .html input with a targeted
error; convert with `DesignerHtml.FromJsonDoc`, the canonical
.html→.html converter); the JSON doc model is an internal
representation (undo/redo snapshots, the JSON drawer, the LSP
feed) — don't hand-write it, and write new designs as .html.

- **Load channel**: every design doc is projected at runtime —
  `FormBuilder.BuildWith`/`ProjectInto` for windows and designed
  controls, `App.LoadHtmlWith` for pages. Publish bakes docs via
  `--embed` (compressed+encrypted, in-memory).
- **Round-trip is key-faithful** (tested): doc-level keys become body
  `data-<kebab>` attrs, `on<Event>` becomes `data-on-<kebab>` (Pascal
  restored on read), pass-through objects (`props`, `columns`) ride
  `data-x-<kebab>` as compact JSON. Bare attributes mean `true` on read.
- **Designer API**: `Designer.SaveHtml` / `LoadHtmlText(text)`. Loading
  a non-design HTML imports it (tags fall back to kinds) — HTML has no
  "corrupt" form, so `loadError` is nearly unreachable for .html input.
- **Zan trap hit here**: `((char)c).ToString` returns the code point
  ("M" -> "77") — capitalize via `char + string` concatenation instead
  (`(char)(c - 32) + rest`).

## 6d. Per-control inline CSS (Gui P7b)

Any control takes inline CSS declarations via `ctl.SetProp("style",
"background:#c00; padding:8px; border-radius:6px")` — one call applies them
immediately (visual keys win over class rules; colors/functions reuse the
full CSS parser). `GetProp`-driven docs and the HTML `style` attribute land
on the same channel. Designer fields carry the same thing as the `style`
key / element `style` attr, editable line-by-line in the Inspector's STYLE
section.

- **Design geometry owns layout**: for designer-placed fields the emitted
  `logW`/`Prefer`/`logPad` (from X/Y/W/H, span, dock rows) is re-applied
  every measure, so `width`/`height`/`x`/`y`/`dock`/`gap`/`pad` inside
  `style` only stick where the design is silent. Visual keys (background/
  color/border/border-radius/box-shadow/font-size/transition) always win
  over class rules. Don't fight this by re-applying style after geometry.

## 7. Evidence discipline (the anti-rework rules)

Two real projects (a 420-file gateway port, a 634-file WinForms port) lost days
to the loops below. These rules are what closed them.

**Success must leave an artifact on disk.** A claim of "the repro passed" or
"the server responded" is false until a log file with content, a screenshot, or
a marker file proves it. One project burned hours on 8 repro variants whose
logs were all empty — the "success" was assumed, then "fixes" were built on it.
Before you treat a run as evidence, check the log is non-empty; before you fix
based on a failure, make sure the failure is the one you think.

**Compile after every coherent unit — not in batches.** A 600-file port that
compiles only once per batch spends a whole unverified epoch per batch; when a
build breaks there, every edit since the last green build is suspect at once.
Compile per module/window and fix forward immediately. If a build is blocked by
a file you must not touch (concurrent session, frozen stdlib), surface the
blocker and stop changing that batch — do not "keep editing, compile later."

**One command template, kept correct.** In one session `zanc` failed 4 times in
a row with `cannot open file 'src/App.html'` because the working directory had
drifted to `build/`. Commands that compile your project are project assets:
keep the exact working form in the project's AGENTS.md/README and always paste
it, including the `cd`, instead of retyping it from memory. Same for tool
quirks: a `File has not been read yet` error is a full wasted round trip — read
the window first, then edit.

**Search the file, not the memory of the name.** 5 consecutive greps for a
class that turned out to be named differently is 5 lost rounds. `find_files`
for the file name first, read it, and take the API shapes you need from a
sibling file that already does the same thing.

**Claiming a compiler defect has a price tag.** If code compiles silently but
is wrong (e.g. an `int` returned from a stdlib call assigned to an object
variable, then dereferenced — crashes with a poison-value pointer), the defect
itself is in scope: reduce it to a minimal snippet with `zan_compile` and
report it. Do not spend session hours tiptoeing around an unreported defect;
each later session re-pays the same discovery cost.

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
* `out` 实参的目标是**实例字段**时（`Fill(out v)`），编译干净但字段没被写穿，后续读它 = 空指针崩。定式：先给字段赋值，再把字段当普通实参传。
* `TryGetValue(key, out v)` **未命中时不写 out 参数**——调用后 `v` 还是调用前的旧值（未初始化则是 null），拿它当"没找到"的信号必错。定式：调用前先赋哨兵值（`string v = "";`），命中与否用返回布尔判断，别用 out 值判空。
* **lambda 不得捕获方法或构造器的 `ref/out` 形参**（E3043），同步与 async 都适用；不是可依赖的“捕获副本、不回传”语义。回调里累计到普通局部变量，回调完成后再写回 `out` 形参。普通局部在调用点用作 `out` 实参不改变其捕获资格，闭包内外仍共享同一单元。回归：`closure_ref_capture` / `closure_out_capture`、`async_closure_ref_capture` / `async_closure_out_capture`、`closure_constructor_ref_capture`。
* `Dictionary.Keys` 返回的是**内部 List 本体**，不是副本——对它原地排序/增删会把键与值的配对打乱（排序后 `keys[i]` 对应的值还是旧槽位的）。需要排序先拷贝到新 List 再排。
* `.html` 的设计名（或文件基名）**别叫 `App`**：与 stdlib `Gui.App` 同名时 nsresolve 会把 Chart 全家的 `App` 形参引用改坏（100 个 `undefined type 'App'`，100% 复现，TASKS A311）。模板 raw 编译要把 `{{NAME}}` 占位符换成真实项目名。要和并行会话彻底隔离：`git archive HEAD stdlib` 解到快照目录 + 复制 `zanc.exe` 和 `build/zanrt_*.obj` 进去（stdlib 按 exe 相对定位），再把 `LOCALAPPDATA` 指到私有目录隔离生成器缓存。
* **析构器 `~X()` 不支持——声明即编译错误**（实证，2026-10-23）：它曾是死语法（binder/irgen 全程放行但从不发射、从不调用），1e4e7f7d7 起编译器当场拒绝并指路（ARC 释放链没有析构钩子）。确定性清理用显式 `Dispose`/`Close` 配 `using`；迁存量时直接删声明是零运行时差异（它们从未执行过），兜底逻辑保留在显式方法里。坑出处：编译器侧落地禁令时没迁调用点，仓内 29 处 `~X()` 让消费这些类型的应用重新编译失败——用户等修复等到以为「修复被回退」，实机报回归先对时间线（进程 StartTime + exe mtime vs 修复提交时间）。
* **原生回调 / ObjC 运行时类全用纯 Zan 写**（2026-12 macOS 平台层实证）：回调静态方法标 `[UnmanagedCallersOnly]`，用 `NativeMemory.FunctionPointer(Cls.M)` 取指针（裸 `(nint)Cls.M` 会被 E2040 拒），`class_addMethod` 注册即成 IMP；NSRect/NSPoint、NSRange 等结构参数/返回在 zanc2 与 Stage0 zanc 上都按目标 C ABI 降级（x86_64 SysV >16 字节 sret/byval，arm64 HFA 寄存器），`InvokeWithCC<Struct>` 同理；但 x86_64 上返回 >16 字节结构的消息必须走 `objc_msgSend_stret`（arm64 无此符号，回落 `objc_msgSend`），改完用 `arch -x86_64` 在 Rosetta 下实跑一次。UCO 方法不能再被 Zan 代码直接调用——把逻辑拆进普通 internal 方法两边复用。Gui 平台层（`Platform/*`）**不得向上引用 `Gui.Graphics`**（pre-commit 分层棘轮拦截）：要 GL 入口就从 GL 库直接 `Interop.Symbol` 解析；Gl 侧要平台配合时在 `Platform/Abstractions` 加可选接口、Gl 侧 `as` 探测。
* **大于 16 字节的非 HFA 结构按值传给原生函数：Stage0 `zanc` 曾错、zanc2 对**（2026-12 Metal 后端实证；Stage0 的 `NativeMemory.Invoke*`/UCO 已在 `fix(zanc): Stage0 … C ABI` 补齐同样降级，回归 `case_abi_struct_sysv_gen0{,_x64}`，下文副本指针写法可逐步撤回）：AAPCS64 要调用方拷一份副本、实参换成副本指针（SysV 走栈 byval），zanc2 的 `Codegen/MirCodegen.CAbi.zan` 已这样降级；冻结的 Stage0 把整块结构塞进寄存器，被调方把首字段当指针解引用即崩（MTLOrigin / MTLSize / MTLRegion / MTLViewport 这类 24/48 字节结构全中）。GUI ctest 仍用 Stage0 编，所以只在 arm64 编译的代码里显式传副本指针（`Graphics/Metal/MtlObjc.Triple`），有指针版 API 的优先用（`setViewports:count:`、`setScissorRects:count:`）；≤16 字节结构与 HFA（NSRect、MTLClearColor）两个编译器都对。
* **GPU 后端（GuiGlBackend，GL 与 Metal 共用）两条边界教训**（2026-12 CSS filter 实证）：① 批处理器的剪刀必须绑表面——`GuiGlBatcher.SetClip(surfaceId, …)`，全局剪刀会让图层（`Canvas.PushLayer` 的裁剪）出栈后漏到父表面和之后新建的表面上，症状是 GPU 下第二张画布只剩图层区域的内容、CPU 正常；② 半分辨率模糊结果贴回或 Kawase 采样要把 uv 夹到结果区最后一个纹素中心，否则边缘一行混进乒乓纹理里的残留（Metal 的新纹理是未初始化内容，表现为整条暗线，GL 常是 0 而看不出）。直接调 `IGpuDevice` 画局部视口的新操作，画完要还原整幅视口并 `batcher.InvalidateState()`。
* **宿主先于 Zan main 回调进 .so（Android NativeActivity 定式，2026-12）**：Zan 静态初始化只在生成的 `main` 里跑，宿主回调早于它时只碰**无初始化器**的 `nint` 静态字段（实证不会被 main 清零）和 `[DllImport("crt")]` 直链调用，不碰对象/字符串。要调生成的 `main`，**别**声明 `[DllImport(EntryPoint = "main")]`——同模块出现名为 main 的 extern 会让编译器跳过生成入口（链接报 `undefined symbol: main`）；用 dladdr(本库任一 UCO 指针) + dlopen(NOLOAD) + dlsym("main")。Android `--emit-apk` 已链 NDK `android_native_app_glue.o`（它导出 `ANativeActivity_onCreate`，Zan 再导出会重复定义），Zan 侧导出 `android_main`，见 `Platform/Android/AndroidGlue.zan`。用户 Main 前的准备放 `[ModuleInitializer]`（main 内调用，不依赖 .init_array）。
* **iOS UIKit 宿主入口**（2026-12）：`Gui.Platform.Ios` 导出 `[Export("zan_ios_host_main")] int HostMain(int argc, nint argv, nint userMain)`；zanc2 在 iOS 目标见到该导出时，`main` 做完运行时/静态初始化后改调它，`Main`（含 argv 数组与泄漏检查）落进内部函数 `zan.host.user_main` 由宿主线程调用（`MirCodegen.EmitHostHandoff`，用例 `case_ios_host_entry`）。主线程跑 `UIApplicationMain`，UIKit/CALayer 操作一律回主线程（`dispatch_sync_f` + `_dispatch_main_q` 数据符号 + UCO 蹦床）；冻结的 Stage0 不做这步改写，Stage0 编出的 iOS GUI 仍是无窗口退化。
* macOS AppKit 自动化坑：应用未激活（ctest 后台）时 NSApp **不按 keyWindow 派发按键、也不匹配菜单快捷键**；AppKit 启动会自建一个空应用菜单，"有无主菜单"要看有没有 `terminate:` 项；`NSTrackingArea` 的 `mouseExited` 也来自标题栏按钮等系统跟踪区，只认 `[[ev trackingArea] owner] == 内容视图`（合成时 `trackingNumber` 传跟踪区指针）。子 CALayer 改 contents/bounds 默认带隐式动画，包 `CATransaction setDisableActions:YES`。
