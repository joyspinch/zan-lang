---
name: zan-debugging
description: How to diagnose a failing Zan program — compiler diagnostics, ARC leak reports, zan-lsp and zan-dap over stdio. Use when a build fails, a program misbehaves, or memory looks wrong.
---

# Debugging Zan

Escalate in this order; most problems die at step 1 or 2.

## 1. Compiler diagnostics

```
zan_build_project        # MCP: {ok, exitCode, diagnostics[], raw}
zan_compile(content)       # MCP: same, for one snippet
build/zanc.exe <entry.zan> --auto-stdlib -o build/app
```

Fix the **first** diagnostic first — the rest are often its fallout. Each one
carries file, line, column and message.

For a machine-readable loop, compile with `--diag=json`: one JSON object per
diagnostic, and many carry `fixits[]` — byte-offset patches you can apply
directly (apply from the highest `offset` down). Typos in member/method/type
names come back as "did you mean 'X'?" with a replacement patch (only when one
candidate is clearly closest), a missing `;` as an insertion, `=` in
a condition as `==`, and a class-to-class reference cycle (W2111) as `weak `. When a diagnostic surprises you, cut the
construct down to a few lines and `zan_compile` that: a minimal snippet tells you
whether your assumption or the code is wrong.

Common ones:

* "can return null; accessing … faults at runtime" → store the value, check for
  null (or `?.`) before using it.
* unknown member → the API does not exist as written: `zan_api_search` it.
* "cannot concatenate 'string' and 'X'" → the operand is a class/enum, not a
  primitive: call `.ToStr()` (or read the field) and concatenate that. Same
  family: "cannot apply unary '~' to 'Enum'" → cast to int first
  (`(int)flag`), or use the type's own `UnsetFlag` helper.

### `ref` and `out` overloads

Use `f(x)`, `f(ref x)` or `f(out x)` to select the matching method or
constructor. `ref` and `out` require the exact storage type. Check E3106
for a missing modifier, a mismatched modifier or a different storage type.
If declaration order changes the result, reduce it to `ref_out_exact_types`.

## 2. Runtime behaviour

Build and run it: `run_command("build/app")`. Print state at the boundary you
suspect (`Console.WriteLine`) — cheap and decisive. Note that `Console.Error`
does not exist; use `Console.ErrorWriteLine(string)` for stderr. `Console.WriteLine`
writes to stdout, so it must not replace stderr in protocols or golden-output tests.

### 字符串、原始字节与可空元数据

- **检 NUL 要在解码前检查原始字节**：Zan 的 `Contains("\0")` 经 C 字符串搜索时，
  needle 在 NUL 处终止，等同搜索空串，会匹配正常文本；不能用它判断输入是否含零字节。
  对文件、归档或协议载荷，按实际数据长度检查 `byte[]`，再解码，防止 NUL 后缀被隐藏。
- **C 字符串与字节缓冲区分别验证边界**：按实际调用的实现和契约确认终止符、显式长度、
  编码及切片范围；字符串视图能承载字节，不代表后续搜索、拼接或发送仍保留全部字节。
  涉及两种表示互转时验证 NUL 前后内容与消费长度，不能把某个 API 的结论泛化到所有 API。
- **业务可空元数据先判空再取成员**：数据库或外部输入中的可选字符串先检查 `!= null`，
  再读 `.Length` 或调用字符串方法；仅在业务契约允许时把缺席映射为空串或默认值。
  历史行与 ORM 可空列可能保留 null，构造时赋过默认值也不能证明读回后非空。

### `await` 原生调用每次 10–40ms：先怀疑完成唤醒丢了，不是调用本身慢（rt_io_dns 实测，2026-11-23）

`await extern(...)` 走运行时阻塞卸载：工作线程跑完后经唤醒通道通知 reactor。唤醒
丢了不会挂死——20ms 扫描（`ZAN_IO_SWEEP_MS`）照样收割——只表现为每次往返稳定的
十几毫秒，极易被当成「SQLite/驱动慢」。判据：同一调用同步版只要微秒级。最小探针
`await getpid()`（或跨平台的 `sqlite3_libversion_number`）应在几十微秒内。pipe 型唤醒
通道（kqueue/select）读端登记轮询器、**写端**才可写；写读端 EBADF 静默失败。eventfd
（Linux）一个 fd 读写皆可，IOCP 用投递包，均不受这类错影响——只在 macOS/BSD 复现。

**代价补充：** 卸载本身不是免费的——旧运行时每个阻塞作业新建一个 OS 线程，SQLite
`QueryAsync` 又每行 await 一次 `sqlite3_step`，20 行一页 = 21 次建线程 + 线程往返。逐行
FFI 不要逐次卸载：首个（重活）卸载、后续按时间片内联，并让作业复用常驻线程。

### 多 worker 吞吐上不去、CPU 却很高：先看锁等待归因（Web 压测实测，2026-11-23）

`sample <pid> 5` 的「Sort by top of stack」里 `__psynch_mutexwait` 占大头时，把调用图里
`pthread_mutex_lock` 的上一帧按采样数聚合，直接得出是谁在抢锁。本仓库实测两例：只返回
常量指针的 `zan_rt_soft_scratch`、只读计数的 `zan_rt_defer_pending`，都在每次调用时拿全局
锁，而它们被编译器插进几乎所有函数/release 出口——单把锁吃掉 40% CPU。修法：已发布值
acquire 无锁读，写方锁内原子更新。另：对比基准务必用干净树（HEAD + 自己的改动）构建，
共享 build/zanc 会带上并行会话未提交的运行时改动，热点会被别人的半成品改写。
锁本身之外还要看锁里做什么：协程任务登记表在全局自旋锁下按帧指针**线性**查找，
O(活跃协程数) × 每次创建/销毁，并发越高越慢；自旋时间算在调用方自身采样里（如
`zan_task_child`），sample 里看不到 mutexwait，要看调用方 self time 异常高。
**并发翻倍吞吐反降**（list 32 连接 4.1k < 8 连接 9.7k）就是这类"代价随在途量涨"的信号：
编译器在**每个异步帧完成**处插 `zan_timer_cancel_delay`，它曾持全局定时器锁全堆扫描+重建；
连接池排队时每次门等挂 250 ms 看门狗，堆常驻上千条 → 每次帧完成扫上千条。改帧索引后
32 连接 4.1k → 8.3k。同轮第二例：`co_run` 每步末尾只要有非 worker 线程在 `co_ext_wait`
（服务端主线程终身在等根任务）就拿锁广播；改成只在刚跑的帧正是被等的帧时广播。排查法：
对 `zan_` 运行时入口按"每步/每帧完成/每次 await 都会调"过一遍，凡在锁里做 O(n) 或
无条件拿锁的都是嫌疑；用"并发 ×1 与 ×4"两档对比暴露。

**测试自身的数据竞争也会表现成"运行时偶发挂死/崩溃"**（2026-11-23 两例）：M:N 调度下
同一程序里的多个协程跑在不同 OS 线程上，`static int done; done = done + 1` 会丢更新
（`while (done < 4)` 永远转，tdengine_pool ~5% 挂死）；共享 `List.Add` 并发扩容会空指针
（db_pool CloseWakesWaiters ~15% SIGSEGV）。先在原运行时上复现（A/B 同样失败即非回归），
再加探针打印卡住时的计数——"服务端全部应答了、计数却差 1"即丢更新。修法：`AtomicInt`
计数、`lock (list) { ... }` 包住共享集合写。

### 多路复用尾延迟：请求/应答头里互打单调时钟戳拆单程，再看读循环是停泊还是积压（h2 实测，2026-11-23）

单连接多流 p99 远高于单流、服务端各阶段（派发→处理→发送）计时又都不慢时，延迟在两端
之间。同机两进程的 `Stopwatch.GetMicroseconds()` 是同一单调钟：客户端在请求头塞发出时刻、
服务端在应答头塞发出时刻，各自在对端收到处比对，直接得出慢的是哪个方向。再在读循环里记
"读到这一帧前等了多久"：等得久 = 停泊没被唤醒（查运行时唤醒）；几乎没等 = **串行读循环积压**，
帧在套接字里排队。本仓库实测是后者：`ReadExactAsync` 以 `FillTo(count)` 每次只收恰好 count
字节（帧头 9 字节、载荷各一次接收），加上客户端每个 DATA 帧回一个 WINDOW_UPDATE、服务端
HEADERS 与 DATA 分两次发——修后 8×8 p99 59 → 13 ms。探针只在一次性构建里加，别带进提交。

### sample 顶栈落在运行时小函数上：先怀疑锁，用计数探针量"每请求几次、几成争用"（协程注册表实测，2026-11-23）

`sample` 的 "Sort by top of stack" 里 `zan_task_child`/`zan_task_frame_config` 这类几行的
运行时函数占几百上千样本，不是函数慢，是内联进去的**忙等锁**在转。一次性构建里给锁加三个
原子计数（总获取、首次失败、自旋次数）+ 构造函数起线程每 3 s 打到 stderr，压一轮即得
"每请求获取次数 × 争用率"：本仓库全进程注册表锁每 HTTP 请求约 110 次、47% 争用——换更好
的锁也到顶，只能分片。分片时把跨条目的反向边换成"子帧化身戳"校验，让每个操作只持一把
分片锁；改后同探针复测争用 0.2%。探针别带进提交。

### 压测数字低：先剖析**客户端**——标准库客户端自己就可能是瓶颈（协议压测实测，2026-11-23）

压测端也是 Zan 写的、走标准库客户端时，数字同时量的是客户端。两例：WebSocket 回显只有
HTTP/1.1 的 1/3，`sample` 压测端进程，top-of-stack 是 `__read_nocancel`/`__open_nocancel`——
每帧 4 字节掩码经 `RandomNumberGenerator.Fill`，POSIX 实现每次 `fopen` + stdio 整块缓冲
`fread` + `fclose` /dev/urandom（修后 4.6k → 15.6k msg/s）；h2 客户端等流完成用
`Task.Delay(2)` 轮询，单流每请求 ≥2 ms 底（改等流的门后 3.0k → 15.7k rps）。判据：
单连接延迟远高于同机 HTTP/1.1 裸套接字客户端，且服务端 CPU 大半在 kevent 空等。排查：
`grep -n "Task.Delay" ` 查客户端等待循环；每消息调用链上找 open/read 系统调用。另：
`sample` 时别在同一 shell 里裸 `wait`（会连服务端一起等），只 `wait` 采样作业的 PID。

### 同步上下文 `await` 每次 ~1ms、有定时器在途时卡到定时器截止：worker 停泊收不到唤醒（rt_io_co_sched 实测，2026-11-23）

M:N 调度器 worker 空闲停泊必须阻塞在**可被 `co_notify` 叫醒**的原语上：POSIX 是本分片
kqueue/epoll（wake fd 登记其中），Windows 是 IOCP。曾在无登记 I/O 时退化成裸
`nanosleep(下一个定时器截止)`——主线程注入的任务要等定时器到期才被取走（Delay(60000)
在途时同步 await 像挂死 60s）；空闲判停的观察窗口用 `Sleep(1)` 同理。非 worker 线程
`zan_co_sched_run_until` 等 DONE 用 `Sleep(1)` 轮询，每个 await 固定 ~1ms，现改条件变量
（`co_run` 每步后有登记等待者才广播）。最小探针：主线程循环 100 次 await 两层 async，
起 0/4/32 个 `Task.Delay` 后台协程，应都在 ~1ms 量级且与定时器无关。另：任何"唤醒在途"
计数（曾有 `g_co_wake`）都会漂——改认领式（CAS `w->parked` 1→0 再写它的 wake fd）。
池重启计数 `g_co_pool_out` 不可在建线程后整体改写（先起的 worker 可能已 retire 扣过），
否则池子标着 live 却无线程：lldb 看 `g_co_pool_live=1 g_co_pool_out>0 g_inj_len>0` 且无 worker 线程即此症。

### `[DllImport]` 绑定变参 C 函数（fcntl/ioctl/open/printf…）：Apple arm64 上静默错参（套接字阻塞实测，2026-11-23）

Apple arm64 ABI 的变参一律走栈；按普通 N 参 extern 声明调用时实参放在寄存器里，被调方
从栈上读到垃圾。`fcntl(fd, F_SETFL, flags|O_NONBLOCK)` 照样返回 0，`O_NONBLOCK` 却没设上——
x86-64/Linux 上同样写法恰好能跑，所以只在 macOS/iOS arm64 现形。症状绕得很远：监听套接字
阻塞 accept 卡死一个调度 worker → 它负责的 IO 分片事件无人收割 → keep-alive 连接 1/4 的后续
请求永不应答。判据：调用后用无变参的 `F_GETFL` 读回校验。修法：变参函数只经运行时 C 包装
调用（如 `zan_io_set_nonblocking`），Zan 侧绝不直接 DllImport 变参 libc 函数。

### macOS 外部工具按 locale 选编码；用例写死平台命令（2026-11-24）

- `pbcopy`/`pbpaste` 按 locale 环境变量决定文本编码。ctest、launchd 和 IDE 起的子进程常常
  **没有 `LANG`**，于是工具退回 `__CF_USER_TEXT_ENCODING` 里的旧系统编码（中文系统是
  MacChineseSimp），UTF-8 正文在写-读往返里被改写或读回空串：`clipboard_roundtrip` 只在
  `SetText→GetText` 两步红。复现时**清掉 LANG** 再跑（`env -u LANG …`）；交互 shell 里设了
  UTF-8 locale 就复现不了。修法：库里调这类工具时显式带 `LC_ALL=en_US.UTF-8`（见
  `Clipboard.PasteboardLocale`），不要指望继承来的环境。
- 跨平台用例里写死 `cmd.exe /c …` 在 POSIX 上必然失败，看起来像 Process API 坏了
  （`res_ok=false`/`async_ok=false`）。先用 `/bin/sh -c` 写一个探针单跑同一 API：通了就是用例
  不可移植，用 `#if WINDOWS` 选平台 shell（`process_lifecycle_api` 的 `Shell()/ShellArgs()`），
  别改金样、也别在库里把 `cmd.exe` 翻译成 sh。
- `#if WINDOWS` 守卫要包住**所有**引用 Win32 extern 的私有辅助函数：辅助函数漏在守卫外，
  非 Windows 目标直接报 `E2084 has no method 'WinXxx'`，整个包在 macOS/Linux 编译不过。

### Crashes with no symbolized stack (the `0xC0000005` ritual)

A native crash (Windows: `build/zan_crash.log` with register dump; `rcx` =
`DEAD0000...` means ARC use-after-free) may print only bare addresses — the
toolchain does not bundle `addr2line`/`objdump`. Do **not** do what one session
did: 4 blind compile-run-probe rounds (v3→v6) guessing at the culprit. Instead:

1. **Read the crash log first**: the register dump plus the faulting address
   often identifies the poison (`DEAD0000DEAD0000` = freed memory reused).
2. **Bisect with probe output, not rebuilds**: put `Console.WriteLine` markers
   between suspicious statements so one run localizes the fault, rather than
   one rebuild per hypothesis.
3. **Suspect type mismatches across `await`**: a stdlib method that returns
   `int` assigned to an object variable compiles silently (compiler defect —
   report it with a `zan_compile` snippet) and dereferences the integer as a
   pointer on first use. Check the real return type in the stdlib source
   before debugging anything downstream.

### 跑可能挂死的 exe：必须带超时保护

- 前台 `& exe` 一旦撞上死循环就**永久挂住会话**，而且看不到任何输出
  （stdio 缓冲在进程被杀时全丢，连已经打印的 PASS 行都不剩）。
- Windows 上包一层超时保护再跑：`Start-Process -PassThru -RedirectStandardOutput
  <file>` → `WaitForExit(ms)` → 超时则 `Kill()`。这样挂死只花掉一次超时，
  而不是把整个会话拖死。
- 实例：WFC 求解器的传播循环判据写错（拿"允许集大小"当"是否收紧"的
  判据），相邻两格无限乒乓，exe 永不退出。换成"交集比当前域小"之后
  正常坍缩——先怀疑**循环的重入判据**，再怀疑算法本身。

### gdb 定位协程/异步崩溃：能拿到源级回溯，但硬件观察点会静默失效

- TDM-GCC 自带 gdb，对 `-g` 构建的 Zan 程序能给出**带 Zan 源文件行号的
  回溯**（`gdb -batch -ex run -ex bt --args app.exe`）——协程崩溃第一时
  间先拿回溯，别靠猜。
- **Windows gdb 的硬件观察点（`watch`/`awatch`）对新起线程的写入不可靠**：
  协程调度器 worker 线程晚于观察点创建时，写入不触发、也不报错——观察点
  "全程未命中"**不能**当作"没人写"的证据（本会话两次被它误导）。要对"谁
  改了这块内存"下结论，改用：断点抓好值 → 崩溃点/下次到达再读值对比。
- 汇编绕不出来时直接上 IR：`zanc --emit-ir > ir.ll`，按崩溃地址的指令
  （常量偏移、GEP 索引）回 IR 找对应语句——IR 里的类型/索引比反汇编直读
  可靠得多。实例（A549）：`eh.pending[7]` 数组被写死索引 11，越界 16 字节
  踩进相邻槽位的高 32 位，指针值呈"低 32 位不变、高 32 位变 1"的形状——
  这种"半截指针"直接指向**重叠写入**，是帧/槽位布局账目错了的指纹。

## 3. Memory / ARC

```
build/zanc.exe <entry.zan> --auto-stdlib --check-leaks -o build/app
build/app
```

At exit it reports objects still reachable and the `file:line:col` of the `new`
that allocated each one. An unbroken reference cycle is the usual cause — ARC
does not collect cycles.

The report then runs trial deletion over the leftovers and prints every
**orphan cycle** as a path to break — mark one field on it `weak`, unsubscribe
the handler, or Dispose:

```
cycle: Node@a.zan:5:35 .Next -> List<Node>@a.zan:3:57 [0] -> Node@a.zan:5:35
```

If the process ends through `Environment.Exit` (before `Main` returns), frames
and statics are still alive, so only orphan cycles count and the header says
`in unreachable cycles at exit`. A strict "nothing left" verdict needs a normal
return from `Main`.

For an ownership probe, combine `--arc-guard --check-leaks` with `ZAN_RT_HARD=1`
for the test process. A guard violation then exits with code 70. Without strict
mode a double release can print a warning and still exit successfully. Inspect
stderr and `ZAN_LEAK_LOG` even when the final destructor count looks correct.

Runtime guards are on by default (e.g. integer division by zero traps with a
source location); `--no-runtime-checks` turns them off, so keep them on while
debugging.

## 4. Semantic questions: `zan-lsp`

`build/zan-lsp.exe` speaks **LSP over stdio with `Content-Length`
framing**. Point your editor's language client at it (`command: zan-lsp`,
`transport: stdio`, language id `zan`) and use hover / go-to-definition /
references / completion instead of reading the standard library by hand.
It advertises: diagnostics (on open/change/save), completion, hover, signature
help, definition, references, rename, workspace and document symbols, code
actions, `workspace/executeCommand`.

There is no MCP wrapper around it: it is a protocol server, so it is the editor
(or a client you drive yourself) that talks to it.

## 5. Stepping: `zan-dap`

`build/zan-dap.exe` speaks **DAP over stdio with `Content-Length`
framing**, and drives a real native session through gdb: the bundled
`toolchain/debugger/bin/gdb`, else `ZAN_GDB`, else a system gdb. If the bundle
omitted gdb (it is not always relocatable), set `ZAN_GDB` to a gdb you have.

Supported: `initialize`, `launch`/`attach`, `configurationDone`,
`setBreakpoints` (conditional, hit-count, logpoints), exception and function
breakpoints, `threads`, `stackTrace`, `scopes`, `variables`, `setVariable`,
`evaluate`, `exceptionInfo`, `continue`, `next`, `stepIn`, `stepOut`, `pause`,
`terminate`, `disconnect`.

VS Code launch config:

```jsonc
{ "type": "zan", "request": "launch", "name": "Debug Zan program",
  "program": "${workspaceFolder}/build/app.exe" }
```

Build with debug info (default build, i.e. no `--publish`) before stepping.

## Honesty rule

Report what you observed — the diagnostic text, the leak report, the variable
value. A hypothesis you did not check is a hypothesis, and must be labelled as
one.

## GUI 窗口能绘制但无法操作

先用 `ZAN_UI_DUMP` 或 `UiDriver` 的 `dump tree` 核对窗口输入根、控件位置和滚动视口。`RenderInside` 只负责布局和绘制，交互控件应挂到 `Form`，交给 `Form.Run()` 处理输入。虚拟列表要限制视口高度，例如在列布局中配合 `Grow()` 和 `flex-basis: 0`。回归至少检查点击后的选中项或标题、滚动后的行内容以及图表区域像素，系统消息响应本身无法证明控件可点击。实例见 `tests/gui/charts_gallery_input.py`。

## GUI 小字号文字发虚

固定字号和前景色，在明暗背景上分别截取原尺寸中英文。Windows 下另起进程设置 `ZAN_GUI_NO_DWRITE=1`，对照原生和 Zan 轮廓光栅化。若两路浅边都偏重，检查 `GlyphGamma` 的 CPU 查表和 GPU 公式。旧曲线把覆盖率 64 和 191 的两列灰度差压小，端点和单调性检查仍会通过。比较各亮度档的两列差值，同时检查半像素细线和亚像素间距。像素对比时分开不同文本，重叠区多次混合会累积舍入误差。回归见 `tests/gui/text_quality_test.zan`。

缩放后的字宽正确仍可能发虚。分别以 125%、150%、175%、200% 绘制 12 px 文字，逐像素对照直接绘制的 15、18、21、24 px 文字。另用 14 px × 125% 检查 17.5 px 与 18 px 字形缓存是否混用。旋转叠加缩放时，比较画布变换与目标字号旋转直绘，录制后再改矩阵以检查回放。小字号汉字可取“三”字中心列对比横笔覆盖率，同时核对整字总覆盖量和步进。上下沿单独对齐可能把细横笔变粗。

## 弹层透底或定时加载时出现空白帧

弹层完全展开后，冻结同一帧，分别清成黑底和白底再渲染。对照面板两侧避开文字和圆角的像素，实底颜色应相同，外围半透明遮罩应保留差异。只查合成后的 alpha 会漏掉玻璃主题中已经半透明的背景色和渐变色标。

定时层需要在到期前连续渲染，检查提示文字所在区域和运行时诊断。`Layer.Load` 曾按期关闭却从第二帧起读到已释放的配置对象。`Spin.Tip` 是 `Binding<string>`，赋可写字段会借用其所有者。只需要初始文字时可对新建控件的常量绑定调用 `Tip.Set(text)`。回归见 `tests/gui/overlay_motion_test.zan` 的 `PopupSkins` 和 `LayerService`。

## GUI 折叠或样式动画触发渲染同步

先用普通构建对照纯色、渐变、内外阴影，再让两个带圆角的折叠项互切。核对样式像素及各项高度，避免选择器没有命中或动画没有运行。分开记录切换、测量、排列、绘制和帧首间隔。`RenderThreadSyncCount()` 统计请求交回上下文的次数，不能据此推算等待时长。GL 时间戳之间也可能包含提交间隙。

逐控件增长的同步先查后端查询和未录制的绘制调用。仅在动画期间每个圆角容器多出 8 次同步，检查四角的保存与恢复。快照和还原要按顺序包住子树绘制，跨批次也要保留快照。用同一后端直接绘制和排队绘制比对像素，CPU 与 GPU 分别验证。回归见 `tests/gui/render_perf_caches_test.zan`。

如果只在正文首次出现时同步，分别检查测量和绘制。提交首批后用信号量让工作线程暂停，再测从未绘制过的字符串和字号，检查同步增量及交回上下文后的宽高与基线。默认字体可直接读取已加载的字形映射、水平度量、字距表，不能并发修改字形页或 GPOS 缓存。遇到缺字或复杂整形要用完整路径重新测量整段。回归见 `tests/gui/native_window_size_test.zan` 和 `tests/gui/text_quality_test.zan`。

## 多画布切换时内存峰值升高

用不同的 `GuiSurface` 编号交替绘制大小画布，检查透明混合的快照纹理是否逐次重建。两参数构造默认编号均为 0，直接共用后端会混淆缓存。核对两幅画面的不同底色、读回像素和拷贝次数，再比较峰值工作集。图集扩容前先提交旧批次，验证空闲释放后重新绘制。见 `gui_rhi_premul_cmdbuf` 和 `gui_vector_draw`。

## GUI 小区域动画仍消耗整帧 GPU 时间

用 `frame_pipeline.zan` 的 `scene` 模式和 `rect` 负载，分别对照绘制、复制、交换返回间隔。检查首个不透明底色有没有被计入下一帧的前景脏区。只读回局部会掩盖脏区外的错误，另将目标整幅复制到新表面逐像素比较。D3D12 局部上屏要保留完整视口，让裁剪框与 `Present1` 使用相同的左上原点矩形，失败后重新绘制整帧。切换到嵌入式 GL 后再验证销毁回调，注册状态随设备实例失效。

## GUI 一次迟到后连续出现慢帧

排查渲染拥塞时，用信号量暂停工作线程，在固定动画时钟下连续切换折叠状态。同步次数为零也可能一直保留旧画面。恢复后同时检查呈现次数、正文最终像素和自定义回调次数。只有同窗同表面的完整重绘可以替换尚未取走的纯绘制帧，增量、跨批裁剪和自定义作业需保序。回归见 `tests/gui/native_window_size_test.zan`。

检查显示信号漏唤醒时，先预约一帧，等它就绪后用 `PollEvent()` 排空窗口消息。依次做限时、零超时和无限等待，最后再 `TakeDisplayFrame()` 两次。三次等待应立即返回，只有第一次取帧成功。用后台 `Wake()` 防止测试挂死，单独记录保护唤醒是否触发，不能把保护时间当作动画延迟。回归见 `tests/gui/native_wait_wake_test.zan`。

用 `ZAN_FRAME_TRACE` 分开记录取事件、布局绘制、提交和交换缓冲。自然样本与主动延迟样本分开统计。可在测试窗口收到显示信号后、消费前延迟 6 ms，检查紧接着的几帧是否多等了一次超时。绘制入口间隔只能说明应用侧节奏，不能当作物理上屏时间。

`RunScene` 慢帧先看 `layer_first_us` 和 `layer_signal_us`。后到者只能解释两路信号配齐前的最后一段。两路均未到达的超预算部分记为 `both_inputs_late`，曾有 19.181 ms 中仅 34 µs 是单独等显示。对照 `layer_dispatch` 分开看通知后的恢复时间。Windows GL 再核对 `submit_cycles` 与交换耗时，线程周期数不能换算成精确阻塞时长。

慢返回先核对 `entry_interval_us + duration_change_us`。稳定帧之间的正常空档可能是最长阶段，不能按最长阶段判定卡顿来源。Windows D3D12 可加 `--dxgi-stats` 对照系统报告的显示编号和刷新序号。只在相邻显示编号连续时分析跨越的刷新次数，重复读到同一编号或编号跳跃都不足以判定掉帧。

Windows GL 交换返回不均时，按帧号对齐交换入口间隔、返回间隔和 `--fences` 的上一帧完成状态。绘制入口已完成的标记只覆盖上一帧到窗口拷贝为止的命令。私有桌面的 `--flush-only` 对照不显示画面，差值不能直接算作桌面合成耗时。命令见 `tests/perf/gui/README.md`。

桌面 GL 的 `--gpu` 在 `slow_returns` 中记录 `next_frame` 的绘制和窗口拷贝跨度。将 `gl_blit_span_us` 与 CPU 的 `blit`、`swap` 分开比较，再关掉采样复核。画布内部滚动另查 `BlitSurface`，用 `RenderThreadSyncCount()` 和回读计数区分交还上下文与像素回传，校验像素前先记下计数，避免把测试读回混入绘制。

混合显卡电脑先确认主屏接在哪张卡。用 `--backend d3d12 --workload rect --dxgi-stats` 测默认路径，再用 `--dxgi-adapter` 分别测各张卡。保持同一刷新率和缓冲数量，交替多轮对比 `swap`、`slot_wait`、返回间隔与连续显示编号跨过的刷新次数。按独立显存选卡可能引入跨卡呈现，增加交换链缓冲数也可能只改变排队深度。回归见 `tests/gui/text_gpu_backend_test.zan`。

D3D12 即使 `Present` 按时返回也要检查 `--gpu` 的 `slow_gpu`。按相邻帧的 CPU 提交间隔、提交至 GPU 首标记耗时变化、GPU 执行跨度变化拆解末标记间隔。`slot_wait` 用实际栅栏编号关联等待目标，不按固定帧距猜测。`--flush-only` 保留命令提交，跳过交换，限私有桌面对照。两组都慢时继续检查 GPU 调度，不能凭时间戳把延迟全部算给着色器或合成器。回归见 `tests/gui/frame_trace_test.py`。

D3D12 折叠动画先按显示刷新率测，再单独连续提交压测。分开记录 `Present` 和命令分配器复用时的栅栏等待。检查等待期间待取帧能否被替换，可在复用分配器前暂停渲染线程，连续更新展开高度，恢复后核对提交次数、终态像素与 UI 同步次数。

Windows 的 `ZAN_FRAME_TRACE` 构建由探针显式选择渲染线程，避免共享采样槽被覆盖。验证自动启用时应使用普通构建，同时记录界面线程提交耗时、`RenderThreadPresentCount()` 和 `RenderThreadSyncCount()` 的增量。快速入队不能证明 GPU 已经完成绘制。

测折叠动画起步时，让窗口静止后在事件分发阶段触发标题的 `Click`，改变点击相对刷新周期的时机。绘制中改 `ActiveIndex` 会额外请求重绘，可能掩盖丢失首拍的问题。分别比较切换后前四个帧间隔和正文高度首次变化时间，缓动取整可能让首拍仍保持原高度。

平台会合并显示预约。记录首次预约属于哪一帧，消费信号时清除。静止后新预约的首拍、迟到帧之后的下一拍都可能早于 80% 周期。输入或超时先开帧时，合并预约不能把上一帧的迟到回调标为新信号。回归见 `tests/gui/frame_cadence_test.zan`。

折叠动画会移动后续控件和滚动条。局部重绘需覆盖固定尺寸的整个裁剪视口，并保留下帧布局。用相同动画时刻逐帧比对全量绘制的像素，再分后端计时。软件光栅可减少写入，GPU 局部帧可能增加裁剪开销，还会失去整帧替换能力。

## GUI 动画帧间隔稳定，布局却跳动

分开记录点击、绘制入口、控件首次位移和提交时间。若首次布局仍显示旧高度，检查动画是否到布局时才开始计时。一次切换中的展开与收起应共用切换时刻，首帧按已过时间采样。

等高折叠项互切时，逐帧检查两项总高和下一标题的纵坐标。曾有面板每帧约 16.7 ms，重复缓动却让总高从 170 增至 206 像素再回落。每帧只缓动一次，遍历 0..1000 检查进度单调。

再测动画中途切到第三项。已标为收起的正文可能仍占高度，漏算曾使下一标题上移 34 像素再回落。按当前可见高度重新同步所有参与项，展开项按收起项实际让出的整数像素增长。等高切换检查总高恒定，不等高检查总高单调，重复写入同一索引检查动画按原定时间结束。回归见 `tests/conformance/collapse_lifecycle.zan` 和 `tests/gui/animation_phase_test.zan`。

## GUI 程序挂死在事件泵里：先排除运行时对象代际错配（chatview 回归实测）

- 症状：窗口创建成功且"已响应"，stdout 零输出、UiErrorLog 无异常
  （异常被 PumpSafe 吞进内存环），进程停在 `App.PumpGuarded` 内部。
- 当年的根因是 exe 配了过期的提交版 C 驱动 `zan_gui.dll`。GUI/图像/音频
  现已全部是 `packages/` 里的纯 Zan 源码、随程序一同编译，**不再有任何
  驱动 dll/静态库可以错配**；同类问题如今只剩一处来源：交叉目标的预编译
  运行时对象 `toolchain/<target>/*.o`（C 时代遗留，已无重建配方）被用作
  兜底。有运行时源码时交叉目标优先从 `src/runtime/*.zan` 现编（需 PATH 上能
  找到 `llvm-ar`，否则静默退回这些旧对象）；先确认链接回显（`ZAN_LINK_ECHO=1`）
  用的是 `rt_cache/<target>/` 而非 `toolchain/`，再怀疑用户代码或 stdlib/包布局。

## 协议双端联调挂死：服务器先证伪、客户端文件级打点、警惕僵尸监听进程（协议驱动联调实测）

- 两端都可疑时先用脚本语言原始字节客户端（如 Python `socket + struct`）
  把 mock 服务器整个跑通，再查 Zan 客户端——先证明服务器端正确，
  把问题域砍掉一半。
- 挂死时往 stdout 打点是靠不住的：`timeout` 杀进程时 stdio 缓冲全丢，
  连已经执行到的 PASS 行都不剩。进度用 `File.WriteAllText` 落盘——
  写完即在磁盘上，进程被杀也不丢；每步覆盖写正好留下「最后到达点」。
- Windows 上 kill 掉监听进程后必须 `netstat` 确认端口真的释放：
  `SO_REUSEADDR` 在 Windows 允许新进程与没死干净的旧进程同时 bind
  同一端口且不报错，客户端连接随机落到其中一个——表现为「客户端明明
  发了 N 字节、服务器却收不到」，两端日志互相矛盾，其实是两个服务器
  进程把日志混写进了同一文件。taskkill 之后核对监听消失再开测。
- 二进制协议的长度域必须回填实际写入量，不能拍脑袋估算：估算差一字节，
  服务器按声明的长度等一个永远不来的尾字节、客户端按实际发完等一个
  永远不来的回复——双端死锁且无任何报错。定式：长度域先 `put32(0)`
  占位，消息体写完后把总长（含长度域自身）回填 `buf[0..3]`
  （PG StartupMessage 实测：估算 79、实际 77，两字节之差=互等挂死）。

## 服务端 HTTP 全被 RST、访问日志无记录：先查控制端口被谁占着（Zan.Net master/worker 实测）

- 症状：master 打印 `Start success`、路由表有 N 条，但每个 HTTP 请求发出去
  就被 RST（"Connection was aborted"），**服务端访问日志里根本没有这次
  请求**；换成单 worker 模式一样失败。这时查业务代码没有意义——请求压根
  没进到应用层。
- 先看端口归属：控制端口默认是业务端口 + 10000。用
  `Get-NetTCPConnection -LocalPort <ctlPort>` 找出 Established 连接的
  `OwningProcess`，再 `Get-CimInstance Win32_Process -Filter "ProcessId=<pid>"`
  看是哪个 exe 占着——实测是**另一个项目**两天前残留的服务进程。
- 机制：master 认领控制端口前先探测一次，"连上了但应答不是本应用的
  PING/PONG 协议"**不是"空闲"**。旧实现把它判成空闲，于是用
  `SO_REUSEADDR` 再绑一次同一端口——Windows 允许与在监听的端口并存
  绑定，于是本应用的 worker 把 HELLO/CHAN 握手发给外来的占用者，
  master 永远等不到通道，master 受理的每个请求都被直接 RST。
- 定式：控制端口上"连得上但应答不是 PONG" = **被占** → 改用邻近端口，
  绝不复用（实现见 `packages/Zan.Net/src/System/Net/Worker.zan` 的
  `ProbeControlPort`；回归用例 `tests/conformance/ctl_port_foreign.zan`
  把这条语义钉死）。
- 这类故障没有别的证据面：服务端没有日志、客户端只见 RST，靠
  `ZAN_WORKER_DEBUG=1` 打 master/worker 交接轨迹（ctl accepted /
  ctl handshake / worker sent CHAN）才定位得到。
