# zanc 命令全解 —— 编译 · 发布 · 测试权威参考

一份把 zanc 的命令面说全的文档：全部参数、全部交叉目标、全部环境变量、
各场景的标准配方（可直接复制）、以及反复踩过的坑。会话里"命令搞不清"
时先查这里；本文与 `zanc --help` / `--list-targets` 同步维护，改了参数
解析（纯 Zan 驱动 `src/compiler/Driver/CompileOptions.zan`；历史 Stage0 C 宿主已于 `B-ID238` 退役）或帮助文本
必须同提交更新本文。

--------------------------------------------------------------------------------

## 0. 心智模型

zanc 一条命令 = **编译 + 标准库拉入 + 原生驱动链接**，直接产出可运行文件：

```bash
build/zanc <入口和源文件...> [options] [-o <输出>]
```

- 不需要先编 .o 再链接；也不用指定 -I/-l（stdlib 默认自动按需拉入，原生驱动按拉入面自动带出）。
- **输入是"文件集合"而不是"工程"**：zanc 只编译命令行上列出的 .zan（加上
  按需拉入的 stdlib/包命名空间）。多文件项目要把 `src/**/*.zan` 全部列上——
  或者**直接给目录**（`zanc src -o app.exe`），编译器自己递归展开 `*.zan`。
- 参数面围绕**两套开箱即用默认构建模式**收敛（与 `zanc --help` 一致）：**调试档**（`-g/--debug`：`-O0` + DWARF + 泄漏检查 + ARC 检疫 + 运行时守卫）与 **发布档**（`--publish`：`-Os` 分级 `minsize` + `unnamed_addr`/ICF + 闭世界裁剪 + strip + over-release 网 + 运行时守卫），配合常用输出/目标/打包选项；细粒度优化/运行期覆写/检视/二分旗标统一收归 `zanc --help-internal`（全部旧旗标 100% 向后兼容）。

## 1. 标准配方（复制即用）

### 1.1 日常开发循环

```bash
# Windows 单文件默认在源文件旁生成 main.exe，自动按需拉入标准库
build/zanc src/main.zan

# 指定输出路径
build/zanc src/main.zan -o _scratch/app.exe && _scratch/app.exe

# 多文件项目：把目录交给编译器（递归展开 *.zan，按路径排序，命令行恒长）
build/zanc src -o _scratch/app.exe

# 多文件项目：显式列出全部源（Git Bash）
build/zanc $(find src -name '*.zan' | sort | tr '\n' ' ') -o _scratch/app.exe

# Release 发布档（开箱即用：默认 -Os 分级 minsize + ICF + strip + over-release 网；追求极致吞吐可显式给 -O2/-O3）
build/zanc src/main.zan --publish -o app.exe
```

Windows x64 SDK 自带 `toolchain/zanc-selfhost.exe`。运行 `toolchain/zanc-selfhost.exe src/main.zan` 默认在源文件旁生成 `main.exe` 并使用 `-O2`。自举编译器通过同目录的 `zanc.exe` 生成 COFF 对象，由随包的 LLD、MinGW CRT 和 Zan 运行时链接，用户无需安装 Clang。开发环境可通过 `ZAN_CLANG` 显式选择已有的 Clang。生成可执行文件时，若可达的 `[DllImport]` 声明同目录下有 `drivers/driver.manifest`，自举驱动可按宿主平台选用导入库，并将 `.bundle` 中直接列出的 DLL 放到输出目录。使用 `--link-input <文件>` 时由调用方提供原生链接输入。`-o <文件.ll>` 可显式输出 LLVM IR。

### 1.2 GUI 程序

```bash
# 纯逻辑探针（Html.Parse、布局计算等）：与控制台程序无异，无窗口也能跑
build/zanc probe.zan -o probe.exe && probe.exe

# 带窗口的 GUI 程序：Windows 上自动推断 windows 子系统（无黑框终端，无需手动指定 --subsystem）
build/zanc src -o app.exe

# Zan.Gui 2.x 编译同名 HTML 所属的 Zan 窗口类
build/zanc src --auto-stdlib --strict-null -o build/app.exe
```

Zan.Gui 2.x 的 [包清单](https://github.com/joyspinch/zan-gui/blob/main/zan.pkg) 声明 `zan-gui-gen`。让生成器处理同目录的 HTML 与 CSS，输入仍为 Zan 文件或源码目录。`--no-pkg-gen` 会跳过包生成器，只有已经提供生成代码等情况才适用。升级包时确认编译器实际调用的生成器同版。浏览器 DOM 发布另见 `--target web`。

### 1.3 交叉编译与移动端

```bash
build/zanc --list-targets                 # 查看全部目标（见 §3）
build/zanc src/main.zan --auto-stdlib --target linux-musl -o app      # musl 静态
build/zanc src/main.zan --auto-stdlib --target android-arm64 --emit-apk app.apk \
    --apk-package com.example.app --apk-label 我的应用 -o app.so
build/zanc src/main.zan --auto-stdlib --target ios-arm64 -o app.ipa
# 或显式指定参数生成免证书可安装的 iOS IPA：
build/zanc src/main.zan --auto-stdlib --target ios-arm64 --emit-ipa app.ipa \
    --ipa-bundle-id com.example.app --ipa-name 我的应用
```

`--emit-apk` 一条命令完成 编译→打包 NativeActivity 壳→二进制 AXML→签名
（`--apk-package`/`--apk-label` 定应用 ID 与名称）。`zanc` 原生完成 APK
Signature Scheme v2（ECDSA P-256，调试密钥见 §8.2 移动端打包表），只有设置
`ZAN_ANDROID_KEYSTORE` 时才走 Java apksigner。同时支持 `--emit-ipa` /
`-o x.ipa`，以及鸿蒙 `--emit-hap` / `-o x.hap`（`--target ohos-arm64`，见 §8.2）。

**工程键（zan.proj）在所有构建路径一致生效**：`androidPackage`/
`androidLabel`/`androidPermissions`（逗号分隔，裸名自动补
`android.permission.` 前缀）只在缺省时被 CLI 覆盖项顶掉；`skins`/`skinlist`
控制 GUI 皮肤资源内嵌。`skins = 1` 时按 `skinlist` 选择皮肤包（逗号分隔，`-` 表示不选皮肤包）。
这组资源开关只作用于声明对应嵌入资源的包。Zan.Gui 2.x 的内置主题由 `zan-gui/src/Zan/Gui/Themes/theme.css` 生成，可选目录通过 `--theme-listed` 配置。详见 [组件手册](https://github.com/joyspinch/zan-gui/blob/main/docs/COMPONENTS.md)。

### 1.4 库与工具通道

```bash
build/zanc src/lib.zan --auto-stdlib --emit-lib -o foo.dll   # 共享库（.so/.dylib 同理；src/lib.zan 指你自己的源码）
build/zanc src/main.zan --auto-stdlib --emit-zmod -o mod.zmod  # 独立模块 .zmod 二进制制品（含 MODK/META/DEPS/OBJ0 段）
build/zanc src/main.zan --auto-stdlib --zmod mod.zmod -o app   # 消费 .zmod 制品参与链接
build/zanc --emit-symbols index.json src/...                 # 类型/成员索引（IDE 补全）后退出
build/zanc --gen-meta meta.json src/...                      # 编译单元元数据 JSON 后退出
```

`--emit-zmod` 生成明文 v1，META 含 `moduleTarget`、`moduleTriple`、声明和作者路径。商业包作者应在私有目录用 `--publish --emit-zmod` 编译，再按[受保护模块发布流程](PACKAGE_CENTER.md#发布无实现源码的商业包)加密、签名。消费方可直接 `using` 包内接口，或用 `--zmod` 加载受保护的 v2。两种入口都要求与目标和包版本匹配的开发凭证，`--check-only` 也会检查。试用证不能用于 `--publish` 或 `--release`。受保护模块不能打进静态库。

反射成员表采用宿主编译器的紧凑描述 ABI：TypeInfo 的 15 槽头部与公开 API
语义保持，字段、方法、构造器表改为共享记录池、payload 指针池和每类型 i32
成员索引。跨库传递 TypeInfo 时，消费 helper 使用该表携带的池基址。
**这是内部反射 ABI 变更，旧版预编译 Zan 库及消费方须以同一新版编译器重新构建**；
不能把“公开 API 未变”理解为可混用新旧二进制。当前没有库级反射 ABI 版本协商或
自动转换，旧平铺表与新索引表不可互读。自举编译器仍独立生成和消费其旧表示，
不支持与宿主紧凑表示跨模块交换 TypeInfo 或依赖该成员表的对象动态反射。

### CPU 要求（x86-64）

`--cpu-profile baseline|avx2` 显式选择 x86-64 的 CPU 要求，适用于宿主及
`--target` 指定的 x86-64 目标；其他架构传此选项会报错。

- 不传选项：保持历史默认，桌面 x86-64 使用 AVX2/FMA/BMI/AES 等扩展；
  Android x86-64 保持原来的 SSE4.2/POPCNT/CX16 ABI 基线。
- `baseline`：x86-64 SSE2 基线，关闭 AVX/AVX2/FMA/BMI/AES 等额外扩展。
  Vector128/Vector256 优先使用已有的通用向量和软件降级；不能降级的实际
  硬件 intrinsic 调用在代码生成前明确报错。仅导入标准库或保留未使用声明不报错。
- `avx2`：显式使用现有桌面扩展集合（含 SSE4.2/CRC32/AES/AVX2/FMA/BMI）；
  部署设备必须满足该集合。此选项不做运行时 CPU 自动分派。

```bash
build/zanc app.zan --auto-stdlib --cpu-profile baseline -o app.exe
build/zanc app.zan --target linux-x64 --cpu-profile avx2 --emit-ir > app.ll
```

主模块、优化器及 shard 的 TargetMachine 共用所选特性，`--emit-ir` 头部的
`zanc-target-cpu` / `zanc-target-features` 写出实际选择；外部 LLVM 工具应照用。

### 1.5 诊断三板斧（编译器/运行时排查）

```bash
build/zanc probe.zan --auto-stdlib --emit-ir > ir.ll   # 看 IR
build/zanc probe.zan --auto-stdlib --dump-ast          # 看语法树（--dump-tokens 同理）
build/zanc probe.zan --auto-stdlib --time              # 各阶段耗时
ZAN_LLVM_ARGS="-time-passes" build/zanc probe.zan --auto-stdlib -O2   # LLVM 逐 pass 耗时
```

`ZAN_LLVM_ARGS` 是空格分隔的额外 LLVM 命令行选项（最多 31 个），原样交给
`LLVMParseCommandLineOptions`，用于编译器自身的性能诊断（如 `-time-passes`）。

`--emit-ir` 落出的 IR **自述目标特性**（头部注释 `; zanc-target-cpu:` /
`; zanc-target-features:`），stderr 同时打印对应的 `llc` 命令行。消费方必须
用同样的特性，否则 256 位向量路径在 generic CPU 下无法合法化
（`LLVM ERROR: Do not know how to split this operator's operand!`）：

```bash
llc -mcpu=x86-64 -mattr=+sse3,+ssse3,+sse4.1,+sse4.2,+crc32,+aes,+avx,+avx2,+fma,+bmi \
    -filetype=obj ir.ll -o ir.o
```

（治本——让 IR 在 generic CPU 下也能合法化——尚未做，见项目台账 A438。）

调试构建（`-g`）会强制 `-O0`，并在**未同时给 `--publish`** 时自动开启
泄漏检测与 ARC 检疫（等于 `--check-leaks --arc-guard`），程序退出时报告
未释放对象并隔离悬垂指针。运行时守卫默认快速失败（`--strict-runtime` 在
Standard/Production 模式下默认开启，仅 `--strictness learn` 默认软失败；
且 `--publish`/`--release` 始终强制严格快速失败）。如需压回软模式，可显式传
`--no-strict-runtime` 或设置 `ZAN_RT_HARD=0`。
只需调试信息时，可用 `-g --no-arc-guard --no-check-leaks` 关闭这两项内存诊断。
`--publish` 下这两个诊断默认关闭，但 over-release 网默认开启（除非显式
给了 `--arc-guard` 或 `--no-arc-guard`）；`-g --publish` 仍会按发布链路
strip，通常拿不到可用调试信息，不建议组合。
ARC 检疫会保留已释放的块，内存占用随分配量增长，因此只用于诊断运行，
本地严格内存选项不覆盖任何平台的发布模式。

泄漏排查时再设环境变量 `ZAN_ARC_TRACE=1` 运行该程序，可打印每笔
ARC 事件（alloc/retain/release/release-dyn，含对象地址、分配站点索引、
事件后引用计数、调用点返回地址）；`--check-leaks` 构建才带此探针。
注意泄漏报表的 file:line 站点名按分配形状共享槽位（`-g` 才按
file:line 键控），同形状分配点会互相顶掉名字——定位持有人时以
trace 的事件序为准，不要顺着报表的站点名硬找。

退出报告还会对残留对象做试探删除（S13）：引用计数高于"来自其他残留对象的
强引用数"者是根（栈帧、静态字段、未登记对象持有），根可达的都不算；其余
孤儿只被孤儿引用——ARC 回收不了的环，逐条打印路径，例如
`cycle: Node@a.zan:5:35 .Next -> List<Node>@a.zan:3:57 [0] -> Node@a.zan:5:35`
（`.字段`、`[下标]`、Dict 的 `(key)`/`(value)`）。闭包也在图里：`closure@…`
经 `.this`、`.target`（方法组接收者）或 `.捕获变量名` 走到被捕获对象，捕获盒
显示为 `box@… .value`——"处理器列表 → 闭包 → this → 宿主"这类最常见的环能直接
看到路径。判定口径按退出方式分：
Main 正常返回（静态字段已释放）时残留对象一律算泄漏；`Environment.Exit` 等
在 Main 返回前退出时栈帧与静态字段仍活着，只有孤儿环才算泄漏，报表首行写明
`in unreachable cycles at exit`。

### 1.6 Windows 进程性能采集

[`profile_process.ps1`](../scripts/profile_process.ps1) 需要 Windows 和 PowerShell 7.2 或更新版本。它在进程外采样，适用于已运行的 Zan 服务和其他原生程序。多进程服务应选择实际执行请求的 worker PID。

| 档位 | 采集内容 | 环境 |
|---|---|---|
| `Counters` | 目标 PID 的用户态和内核态 CPU 时间、工作集、私有字节、虚拟字节、线程数和句柄数 | 普通终端可采集有权读取的进程 |
| `CPU`（默认） | 进程计数，加系统 ETW CPU 栈、线程切换和就绪事件 | 提升权限的 PowerShell、WPR |
| `CPU+VirtualAllocation` | 加采虚拟地址空间的保留与提交事件 | 同上，跟踪体积可能更大 |

```powershell
# 定时采集，替换为实际 PID
pwsh -File scripts/profile_process.ps1 -TargetPid 1234 -DurationSec 30 -Profile Counters

# 在提升权限的 PowerShell 中按负载采集，参数由已有的负载程序解释
./scripts/profile_process.ps1 -TargetPid $workerId -Profile CPU `
  -WorkloadExe $loadExe -WorkloadArgs @('-n', '100000', '-c', '4')
```

先预热服务。负载程序继承采集器的权限，退出前须将 UTF-8 JSON 写入子进程环境变量 `ZAN_PROFILE_RESULT` 指定的路径。`completed` 和 `errors` 是非负整数且至少有一次尝试，`elapsed_ms` 是大于零的实际请求窗口毫秒数。可以附带延迟分位数或直方图。

```json
{"completed":100000,"errors":0,"elapsed_ms":5000.0}
```

吞吐取自客户端窗口。进程 CPU 增量覆盖发起负载前到退出后的窗口，包含负载启动、收尾和目标进程同时间段的后台工作。只有全部请求成功时才计算每次完成的 CPU 成本。采样间隔由 `-SampleMs` 指定，默认 250 ms。失败退出时保留已采集的原始计数。

报告默认保存在 `build/profile/<id>`，可用 `-OutputDir` 指定输出根目录。

- `summary.json` 保存采样窗口、吞吐、CPU 时间及采到的内存峰值和私有字节变化。`process-resources.csv` 保存带时间戳的原始计数。工作集反映驻留页，私有字节反映私有提交，虚拟字节包括保留空间。进程内存峰值无法折算为每次请求的分配量。
- `workload.json` 保留客户端统计。`trace.etl` 保存系统范围的事件，可在 WPA 中同时查看 worker、数据库和负载客户端。
- 安装 Windows Performance Toolkit 的 `xperf.exe` 后，`trace-stats.txt` 提供事件及缓冲区丢失计数，`system-cpu.txt` 和 `system-scheduling.txt` 提供整个 ETL 的系统摘要。出现丢失时，重新采集后再比较热点。
- `target-cpu-stacks.html` 按 PID 和首尾资源采样的 UTC 时间筛选 CPU 栈。函数自身命中用于定位 CPU 热点，包含子调用的命中可查看调用路径，父子函数的包含命中会重叠。若没有命中，检查所选 PID、窗口和跟踪是否含 CPU 栈事件。
- `virtualalloc.txt` 在虚拟内存档提供同一 PID 和窗口的提交热点。应用分配器会复用已提交页，虚拟内存事件只记录操作系统看到的变动。

通过 `_NT_SYMBOL_PATH` 指定匹配的符号，通过 `_NT_SYMCACHE_PATH` 指定 xperf 缓存。在 WPA 的 **CPU Usage (Sampled)** 查看函数采样，在 **CPU Usage (Precise)** 查看切换、就绪延迟和等待相关栈。Zan `--publish` 会剥离符号，`-g` 会强制 `-O0`。保留采集用的原始优化构建和对应符号，比较时注明无法解析的帧。用同一构建、数据和负载比较采样开关下的吞吐和延迟，可测量采样扰动。

外部采样用于定位实际运行的 CPU 栈、线程等待和提交热点。要把跨线程、跨协程的工作归到一条请求，并取得每一步的精确起止时间或对象分配，需要可传递的请求 ID 及相应的请求、协程或分配事件。

### 1.7 Zan.Web 请求诊断

设置 `ZAN_REQUEST_PROFILE_CAPACITY=100000` 后启动服务，或在初始化 `WebApp` 时调用 `app.UseRequestProfiler(new RequestProfiler(100000))`。默认关闭。每个 worker 独立保留最近 1–100,000 条已完成请求，每条最多记录 48 个阶段。容量决定可导出的历史长度，覆盖和超限由 `overwritten` 和 `omitted_stages` 报告。采集会消耗 CPU 和内存，适合在预热后选取一个负载窗口进行详细诊断。删除环境变量或移除初始化调用后重启即可关闭。

常规 HTTP/1 采集从应用读到请求首批字节开始，记录接收、解析、路由、认证、限流、处理、发送和清理中实际走到的阶段。HTTP/2 从解码请求头后开始，额外记录正文接收和进入 Web 处理前的排队。HTTP/2 在进入 Web 处理器之前被重置或拒绝的流没有请求记录。MVC 还记录控制器钩子、业务动作、连接租借与释放、事务和经该连接 API 发出的 SQL 调用。`send` 的结束时间以服务端写入完成为准。

应用可在 `HttpContext.Trace` 上标记自己的阶段。请求未被抽样且未开启完整追踪时，该属性为 `null`。阶段名与失败代码用固定标签，避免写入请求内容、用户数据或异常原文。

```zan
RequestTrace trace = ctx.Trace;
int stage = trace == null ? -1 : trace.Begin("orders.lookup");
try {
    await LoadOrders(ctx);
} catch (Exception failure) {
    if (trace != null) { trace.Fail(stage, "lookup_failed"); }
    throw;
} finally {
    if (trace != null) { trace.End(stage); }
}
```

MVC 后台可在 **运行监控 → 请求诊断** 读取每个 worker 最近保留的请求。每页最多 100 条，支持按接口、动作和结果筛选，按总耗时排序，点击记录查看接收、路由、业务动作、SQL、发送和清理的实际时间线。**读取最新** 手动刷新，**更早记录** 使用当前采集的游标。若负载均衡转到其他 worker，页面保留原记录并提示重新读取。CPU 和 RSS 图表记录的是进程指标，阶段时间线使用实际经过时间。

MVC 启用 `[metrics]` 后，接口诊断默认每个 worker 约抽样 1/64，按注册方法与路由模板汇总已完成请求。启动前设置 `ZAN_ROUTE_DIAGNOSTICS_EVERY=0` 关闭接口抽样，设置为 `1` 抽样每次请求。该开关与完整追踪环独立，已写入的接口历史仍可查询。后台的 **接口诊断** 支持实时一小时和最长 30 天的滚动历史窗口，实际历史保留受 `[metrics].keepDays` 控制。

`GET /admin/monitor/route-diagnostics` 需要监控查看权限。`hours` 支持 `1`、`6`、`24`、`168`、`720`，省略过滤时返回有样本的接口目录。传入 `method` 和 `route` 可查询指定接口的阶段与趋势。窗口以 UTC Unix 分钟表示，包含 `from_minute`，到 `to_minute` 之前结束。实时查询合并共享指标库已提交的数据和应答 worker 的待刷新样本。样本数是实际记录数，`sample_every` 是当前 worker 的抽样配置。`local_dropped_samples` 记录应答 worker 的累计容量丢弃量。

阶段总耗时包含内嵌操作。**未覆盖耗时** 是请求总耗时减去已结束记录区间的并集，省略或尚未结束的阶段会影响覆盖。SQL 计数涵盖经过请求绑定连接的语句调用，独立于阶段容量，累计耗时包含驱动与 I/O，并行时可以超过请求总耗时。

启动前设置 `ZAN_REQUEST_PROFILE_RESOURCES=1`，可为入选请求采集 CPU 和分配字节。默认 HTTP/1 从读完请求头采到清理结束（`header-to-cleanup`），HTTP/2 从应用回调开始采到响应交还传输层（`application`）。Windows CPU 使用线程周期，支持线程 CPU 时钟的 POSIX 平台使用纳秒，请求总计缺测为 `-1`。分配字节是编译器插桩记录的分配流量。进程 RSS、存活对象和原生驱动分配有各自的统计口径。接口诊断按 `coverage` 和 `cpu_unit` 汇总请求级资源历史。

同时打开请求历史环和 `ZAN_REQUEST_PROFILE_STAGES=1` 可在请求诊断中查看各实际执行阶段的 CPU 和分配。阶段模式将 HTTP/1 的窗口提前到每轮读请求头之前（`read-loop-to-cleanup`），包括 `request_deadline` 和 `receive_head`。长连接等待下一次请求的空闲时间可能进入 `receive_head` 的墙钟。TCP 接入、TLS 握手、客户端完整接收和诊断发布在此窗口之外。HTTP/2 的正文接收和排队沿用事后记录的墙钟，应用窗口内的实时阶段可采集资源。

运行时将增量记到当前任务最内层的活动阶段。阶段随采集期间创建的子任务跨 worker 传播，子任务可以进入自己的阶段。已采集的阶段在 JSON 中包含 `cpu`、`allocated_bytes`，实际的零也会导出，缺省表示缺测。`resources.stage_resources` 表示阶段计量可用，`resources.residual_cpu` 和 `resources.residual_allocated_bytes` 记录域内未归属阶段的执行。阶段总计和残余可与请求总计核对。未走 Zan 任务计量入口的原生线程或阻塞作业存在覆盖缺口。阶段模式默认关闭，开启后需要额外结算和存储。

单条追踪最多保留 32 个实际挂起的 `await`，报告操作类型、源码位置、起点和恢复耗时，超限计入 `omitted_waits`。挂起到恢复包含调度排队，父任务等待可以和子任务的 I/O 或定时等待重叠。`unfinished_tasks` 记录收尾时尚未结束的继承任务数。其他 worker 正在运行的子任务可能来不及结算当前片段，CPU 和分配总量可能偏低。离线接口汇总用 `requests_with_unfinished_tasks` 报告受此限制的请求数。缺少 `elapsed_us` 表示采集结束时该等待尚未恢复。宿主编译器使用 `--hide-diagnostics` 构建时，仅在生成站点映射的情况下记录可离线解析的站点编号。删除资源开关后重启即可恢复常规采集。

调用 `app.RequestProfile().SnapshotJson(1000)` 导出首批记录。MVC 管理端也提供 `GET /admin/monitor/request-traces?limit=1000&before=0`，要求登录及监控查看权限。关闭时返回 HTTP 503。导出按完成顺序从新到旧返回，每页最多 1,000 条。将 `next_before` 作为下页 `before`，直到游标为 0。全程应访问同一个 worker 并核对页的 `pid` 和 `clock_mono_us`。已授权的导出请求不进入历史，分页期间其他流量仍可能覆盖旧记录。自定义导出处理器可以调用 `ctx.ExcludeRequestProfile()` 获得同样的行为。响应上的 `X-Zan-Request-Profile` 在有该响应头的路径上可关联服务端请求 ID，同一 ID 需要结合 worker 和采集时钟识别。记录在清理后才可导出。

[`analyze_request_profile.ps1`](../scripts/analyze_request_profile.ps1) 接受 JSON 页或每行一页的 JSONL，按采集时钟、进程实例和请求 ID 去重。累积测量时，在固定配置下重复发送同一个请求，导出完整窗口，再核对报告中的 `observed_requests`、`duplicate_rows` 和 `unobserved_requests`。在 `routes[].stages` 查看每个阶段的调用数、覆盖请求数、墙钟总计与均值，以及实测 CPU 和分配的样本数、总计与均值。`inclusive_total_us` 含嵌套阶段，`exclusive_total_us` 只计可唯一归属的墙钟。`routes[].stage_wall` 单列归属有歧义、未覆盖的时间，两者与全部独占时间相加等于请求墙钟。

```powershell
pwsh -NoProfile -File scripts/analyze_request_profile.ps1 -SnapshotPath pages.jsonl > report.json
```

报告的 `waits` 按源码等待点给出 `total_us`、`mean_us` 和记录数。父子任务的等待可能重叠，各点的累计时间不能直接相加为请求总耗时。可用 `request_key` 选取实际请求。省略 `-RequestKey` 时，`-TracePath` 导出最慢的一条，可载入 Perfetto 查看各阶段的真实相对位置和重叠关系。

`-ProcessSummaryPath` 为可选参数，按 PID 和时钟锚点估算请求与 §1.6 进程采样窗口的重叠。

在 Windows 宿主构建上，同时打开请求历史环、`ZAN_REQUEST_PROFILE_RESOURCES=1` 和 `ZAN_REQUEST_PROFILE_EXECUTION=1`，可为单条请求保留最多 64 个实际执行片段。每个片段包含 OS 线程 ID、QPC 换算的单调微秒起点和时长、CPU 周期及分配字节。超过上限的片段计入 `omitted_execution_slices`，请求总计仍包含它们。快照根字段 `process_start_unix_ms` 记录 Windows 进程的创建时间，供区分复用的 PID。该额外采集默认关闭。

`-CpuSamplePath` 接受外部采样器导出的 JSONL。每行需提供 `pid`、`process_start_unix_ms`、真实 `tid`、同一 QPC 时基的 `mono_us` 和从叶函数到根的 `stack`。同一进程实例和线程内的时间戳须单调不减。分析器仅将落在唯一执行片段内的样本计入接口和所选请求的函数热点，并报告未匹配与归属冲突的数量。执行片段含可能的 OS 抢占，函数热点取决于外部采样器给出的 on-CPU 样本。§1.6 的 WPR/xperf 入口仍导出进程级报告，接入 `-CpuSamplePath` 需要把采样事件和符号转换为上述格式。

排查内存增长时，可在同一 `--check-leaks` 构建的预热后、等量负载后及空闲期分别调用 `System.GC.WriteHeapSnapshot(path)`，比较各类型和源码分配点的存活数量、字节数。没有源码标签的分配记为 `<unknown>`。跨轮持续增长可以定位仍存活对象的分配位置，保留它们的引用仍需结合对象生命周期调查。短时锁住对象跟踪表的开销应计入诊断窗口。请求追踪的环形缓冲也会在填满前增长，排查业务内存时可关闭采集或先让缓冲区达到稳态。`System.GC.DetectCycles()` 能发现孤儿循环，仍被全局缓存等根对象引用的数据需要另查其生命周期。

### 1.8 机器可读诊断（`--diag=json`）

给 AI agent 与工具用的诊断通道（`docs/ZAN_STANDARD.md` S1）。stderr 只输出
JSON Lines，每行一个对象；文本格式（默认）不受影响、逐字节不变。

```bash
build/zanc tests/diag/diag_json_missing_semicolon.zan --diag=json -o out 2> diag.jsonl
```

实际输出（每个对象一行，此处为可读性折行）：

```json
{"kind":"diagnostic","severity":"error","code":"E0032","message":"expected ';', got 'int'",
 "file":"tests/diag/diag_json_missing_semicolon.zan","line":9,"col":9,"offset":338,
 "fixits":[{"file":"tests/diag/diag_json_missing_semicolon.zan","line":8,"col":18,"offset":329,"length":0,"text":";"}]}
{"kind":"summary","errors":1,"warnings":0,"suppressed":0}
```

字段契约：

| 字段 | 含义 |
|---|---|
| `kind` | `diagnostic` / `summary`；消费方遇到未知 `kind` 应忽略（向前兼容） |
| `severity` | `error` / `warning` / `note`；被 `--deny-warnings` 升级的告警为 `error` |
| `code` | 诊断编号如 `E0032` / `W2072`，字母按**发射时**级别；未编号为 `null` |
| `message` | 不含 `[E####]` 前缀的消息正文 |
| `file` `line` `col` `offset` | 位置：`line`/`col` 1 起，**`col` 按字节计**；`offset` 0 起字节偏移 |
| `end` | 诊断所在 token 的结束位置（不含）`{line, col, offset}`：按源码就地量出的标识符/数字/字面量/运算符长度；成员诊断落在 `.` 上时延到后面的成员名（区间覆盖 `.名字`）；量不出（跨行）时省略 |
| `fixits[]` | 机器可应用补丁：把 `[offset, offset+length)` 字节替换为 `text`，`length = 0` 即插入；可能为空数组 |
| `spec` | 指向对应规范条款或诊断表条目的锚点链接（如 `docs/SPEC.md#spec-arc-07`、`docs/DIAGNOSTIC_CODES.md#e0032`）；未编号诊断省略 |
| `conformance` | 指向锚定该诊断规则的 conformance / diag 测试用例路径（如 `tests/conformance/closure_cycle_warning.zan`）；无登记锚点时省略 |
| summary `errors` `warnings` `suppressed` | 计数；`suppressed` = 错误上限与单行级联帽丢弃的条数；进程退出前输出 |

当前带 fix-it 的诊断（文本格式的消息里同样带 "did you mean"，补丁只在 JSON 里）：

| 诊断 | 补丁 |
|---|---|
| E0032 缺 `;` | 插在上一个 token 末尾（上一个 token 是字符串或运算符等量不出长度时不给） |
| E2085 / E2084 成员或方法名不存在 | 换成类型（含基类）里拼写最近的同类成员：调用位置只看方法，取值位置看字段/属性/方法 |
| E1005 未定义的类型 | 换成作用域里拼写最近的类型名（类/结构/接口/枚举/委托） |
| E2073 条件里写成赋值 | 普通 `=` 换成 `==`（复合赋值不给） |
| W2111 类之间的强引用环（S11） | 在回指针字段的类型前插入 `weak ` |
| E2112 / E2113 / E2114 窗体标记里的处理器名 / 绑定路径 / 挂载字段不存在（S20） | 换成窗体类（含基类）里拼写最近的方法 / 字段或属性；补丁的 `file` 是那个 `.html`。同族的 E2115（`bind`/`:属性` 的值不是点分路径或属性名不是标识符）不给补丁 |

zan-lsp 同口径：诊断的 range 用同一个结束位置，带 `code`（如 `E2085`）；有补丁的
诊断在 `data.fix` 里带上补丁的 LSP range 与 `newText`，`textDocument/codeAction`
据客户端带回的诊断给出首选 quickfix（标题 "Change to 'X'" / "Insert …" /
"Replace with …"）。钉：`lsp_diag_fixit_quickfix`。

拼写建议取编辑距离最小的候选（相邻换位算一次；名字 ≤4 字符最多差 1 处，
更长最多 2 处），**最近的候选有两个就不给补丁**——猜错的补丁比没有更糟；
编译器合成的名字（`get_`/`set_`/`op_`/`__` 开头）不当建议。退出码语义与文本
格式相同。钉：`diag_json_fixit`、`diag_json_class_cycle`、`diag_fixits_apply`
（`tests/test_diag_fixits.py`：逐个夹具把补丁应用回源码再编译必须通过）。

### 1.7 接口摘要（`--summary`，S4）

`zanc <文件|目录...> --summary [--auto-stdlib]` 打印**命令行显式给出的源文件**的
公开面后退出（类型检查之后、不生成代码；有编译错误时不出摘要、退出码 1）。
`--auto-stdlib`/包发现拉进来的库只用于解析，不进摘要。供 AI 一次装入一个包的
接口，替代逐文件翻源码：

```
public class UiEvent  // 控件事件：单一订阅通道。
  // namespace Gui
  public static UiEvent op_add(UiEvent self, Action handler)  // 支持 event += handler（追加，多播）。
  public int Count()  // 全部订阅数（两种处理器形状合计）。
public class OrderLine  // A priced line in an order.
  public static string LoadPrices(string path)  [throws FileNotFoundException; uses File]  // Reads a price list.
```

- 每个类型一行头（修饰、种类、名字与类型参数、基类型）+ 一行 `// namespace`；
  每个公开成员一行 C# 形态签名（方法类型参数、`static`/`virtual`/`override`/
  `async`/`event` 修饰、属性的 `{ get; set; }`）。
- 列出：类型除显式 `private`/`internal` 外都列；成员只列 `public`/`protected`，
  接口与枚举成员全列。属性降解出的 `get_X`/`set_X` 不重复列。
- 文档：声明上方紧邻注释块（`//`、`///`，跳过 `[特性]` 行）的第一句，剥 XML
  标签，截到第一个 `。` 或 `. `。
- 契约与效果列 `[契约; throws …; uses …]`（有才出）：类型头与方法/构造器自动输出编译期契约标记（`ThreadSafe`、`UiThreadOnly`、`UiDispatch`、`Deterministic`（类型含命名空间继承）、`FrameHot`、`NoAlloc`、`~Copyable`）；方法与构造器同时沿用 §1.7a `--query` 口径输出可能逃出的异常类型（扣除沿途 catch，rethrow 不计）与用到的能力（Net/File/Process/Registry/Clipboard/Native）。分配不进摘要（几乎每个方法都分配，只是噪音）。
- 首行 `// zan-summary 1: …` 是格式版本；末行给类型/成员计数。
- 实测：独立包 `Zan.Gui` 源码 460 个类型、6350 个成员（1421 行带效果列），约 1.4 秒。
- 钉：`summary_surface`、`summary_contracts`（`tests/summary/`）。

### 1.7a 符号查询（`--query`，S2）

`zanc <入口...> --auto-stdlib --query <Type.Method | Type.Type | Type | Method>`
在类型检查通过后回答"这个方法会干什么"，不生成代码；每个匹配一行 JSON，末行
`{"kind":"summary","matches":N}`（无匹配退出码 1）：

| 字段 | 内容 |
|---|---|
| `symbol` / `file` / `line` | `Type.Name(参数)` 与声明位置 |
| `allocates` | 方法体里直接的分配：`new` 对象/数组、集合初始化、lambda 闭包 |
| `captures` | 每个 lambda 是否用到 `this`、捕获了哪些外层局部量/形参 |
| `throws` | `direct`：方法体里**没被本方法 catch 住**的 `throw`；`escapes`：可能逃出本方法的异常类型，每种一条真能逃出来的示例链（只走不收住它的调用点）；`escapes_truncated`：超过 32 种时为 true |
| `capabilities` | 可达调用里用到的能力（S7 口径）：`Net`、`File`、`Process`、`Registry`、`Clipboard`、`Native`（标准库之外的 extern/DllImport），每项一条证据链 |
| `calls` / `callers` | 直接调用的方法；全程序里解析到它的调用点（各最多 64 条，`callers_truncated` 标出截断） |
| `reachable_methods` | 经调用图可达的方法数 |

catch 扣除：只有 `try` 体受本 try 的 catch 保护（catch 体与 finally 不受）；catch
基类型也收（`catch (IOException)` 收 `FileNotFoundException`），裸 `catch` 与
`catch (Exception)` 全收；catch 体里 `throw;` 或把捕获变量原样抛出的不算收住。
lambda 体是委托被调用时才执行的代码：里面的调用与 throw 不算外层方法会抛，但
算它用到的能力。调用图来自类型检查写在调用节点上的解析结果；`new T(...)` 连到
T 的同元数构造器；调用解析到虚/抽象/接口方法时同时连到全部 `override` 与接口
实现（按名字 + 形参个数，沿基类与接口继承逐层找）；方法名当值用（`b.Click +=
OnClick`、`Action a = Save;`）按当前类型及基类的同名方法连 deferred 边，与 lambda
同口径。只有经委托变量的调用不连边（目标运行期才定）——所以 `escapes` 仍是上界。单名先当类型名
列出它的全部方法，没有该类型再按方法名找。实测 702 文件的 GUI 程序查询 < 1 秒。
钉：`query_symbol_facts`（`tests/test_query.py`）。

### 1.8 一条命令的检查报告（`zan-check`，S5）

`zan-check <入口.zan|目录...> [--zanc <路径>] [--timeout <秒>] [--no-run]
[--no-ui] [--no-replay] [--zanc-arg <参数>]... [--out report.json] [-- 程序参数...]` 依次跑完下面几步，向
stdout（与 `--out`）输出**单份 JSON 报告**；退出码 0 = 没有失败步骤（skipped 不算
失败），1 = 有失败，2 = 参数问题。`zan-check` 用 Zan 写（`src/check/ZanCheck.zan`），
随工具链发布在 `toolchain/` 下，不依赖 Python；不给 `--zanc` 时用同目录的 `zanc`，
其次 PATH 上的 `zanc`。程序在当前目录运行。

| 步骤 | 内容 | 失败条件 |
|---|---|---|
| `compile` | `zanc … --auto-stdlib --check-leaks --diag=json`：全部诊断原样收进 `diagnostics`（§1.6，含 fix-it 与 `end`），`errors`/`warnings` 计数；失败时附 `other_output`（非 JSON 输出的最后 20 行） | 编译失败 |
| `leaks` | 运行产物（默认 60 秒超时）并解析退出报告：`leaked`、`sites[{count,site}]`、`cycles[]`（S13 路径）、`mode`（`strict` = Main 正常返回，`early-exit` = 提前退出只计不可达环）；退出码非 0 时附 `output_tail` | 有泄漏、退出码非 0 或超时 |
| `ui` | S22 布局不变量：在输入里找 `class X : Form` 且同目录有 `X.html` 的窗体，生成检查程序（排在用户源文件之前，它的 `Main` 是入口）离屏装配每个窗体（`Gui.Testing.UiCheck`），100%/150%/200% DPI 各排一帧、再各做一遍伪本地化（静态文本拉长 40%）。问题种类：`truncated`（文字比首选尺寸窄/矮超过 2 逻辑像素，同 `Control.LayoutLint` 的裁剪容差）、`small_target`（可交互控件小于 24 逻辑像素且不满足 WCAG 2.5.8 间距豁免——以它为中心的 24px 圆碰到别的目标）、`overlap`（两个可交互控件相交且互不包含）、`offscreen`（出窗口，滚动容器内不算）、`collapsed`（可交互控件被挤成 0 宽/高）。禁用控件不算交互目标；挂了 `FreeLayout()`（标记 `free-layout` 属性）的子树不查重叠/尺寸——刻意叠放要明说；`<template>` 行模板不查；自己装载标记（`Html.Load`/`HtmlDocs.Read`）的窗体不走声明式装配，跳过。报告 `forms`、`issues`、`pseudo_issues` 与逐次 `checks[{form,scale,pseudo,issues}]`；没有窗体时 `skipped`，`--no-ui` 跳过。GUI 程序需要的 `--driver-dir` 等经 `--zanc-arg` 传 | 真实尺寸（非伪本地化）下有问题、检查程序编不过或没跑完；伪本地化的问题只计数（告警） |
| `replay` | S26/S27 回放即回归：在输入目录与其上一级找 `replays/*.replay`，按文件里的 `sim <类型名>` 生成检查程序，`Game.Foundation.Replay.Verify` 逐校验点重放、每帧查 `[Invariant]` 规则；仿真类有 `public static int Bot(DeterministicRandom, int)` 时再做机器人模糊（3 个种子 × 2000 帧）。报告 `replays`、`fuzz`、`failed` 与逐次 `runs[{kind,sim,file,seed,ok,frame,result}]`；没有回放时 `skipped`，`--no-replay` 跳过 | 分叉（`diverged at frame N`）、规则违反、崩溃，回放点名了输入里没有的仿真类，或检查程序编不过 |

编译失败时后续步骤记 `skipped` 并写明原因，报告形状不变：
`{"version":1, "ok":…, "inputs":[…], "steps":[{"name":…, "status":"pass|fail|skipped", …}]}`。
GUI 或常驻进程用 `--no-run` 只做编译诊断，或用 `--timeout` 给出运行上限（到点杀掉
直接子进程，leaks 步判失败并写明原因）。钉：`zan_check_report`
（`tests/test_zan_check.py`）。

## 2. 全参数表（与 `zanc --help` 同源）

> 分组与 `zanc --help` 一致：**常用 / 发布 / 调试 / 打包 / 内部（未稳定）**。
> 默认值与联动关系以纯 Zan 驱动 `src/compiler/Driver/CompileOptions.zan` 与
> `src/compiler/Driver/Program.zan` 的落值为准（历史 Stage0 C 宿主已于 `B-ID238` 退役）；标「(内部/未稳定)」的不是公共契约。

### 2.1 常用（Common）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `-o <file>` | — | 输出文件。**后缀决定产物类型**：`.dll/.so/.dylib`=共享库，`.a/.lib`=静态库，其余=可执行 |
| `--emit-lib` | 关 | 强制库输出（无 CRT/入口点）；与 `-o` 后缀推断并存时后缀仍决定 shared/static |
| `-O0..-O3/-Os/-Oz` | 默认 `-O2`（`--publish` 默认 `-Os`） | 优化档；未指定模式默认 `-O2`，`--publish` 默认 `-Os`（分级 `minsize` + 内部函数 `unnamed_addr` + `mergefunc` + ICF，兼顾发布体积与热循环吞吐），极限体积可用 `-Oz`，极致吞吐可显式 `-O2`/`-O3`。显式 `-O` 覆盖默认，但 `-g` 总是强制 `-O0` |
| `-fno-opt-<pass>` | 关 | 跳过单个自定义优化 pass（二分定位用）：`early/escape/arc/devirt/constfold/dce/inline/shrink`；未知 pass 名报用法错误 |
| `--early-passes=<list>` | — | 覆盖早期 LLVM pass 管线（如 `sroa,early-cse`），`none` 跳过整个早期阶段 |
| `--opt-pipeline=<text>` | — | 覆盖主 LLVM pass 管线文本，`none` 跳过 LLVM 管线 |
| `--codegen-level <0-3>` | 自动 | 覆盖后端 LLVM codegen 优化档（0=None/1=Less/2=Default/3=Aggressive）；未给时回退读 `ZAN_CODEGEN_LEVEL`（兼容既有脚本），显式 CLI 优先 |
| `--shard-opt` | 关 | 非 `--publish` 模式也对 shard 模块跑 LLVM pass 管线（`--publish`/`--obfuscate-strings` 下本就开启）；未给时回退读 `ZAN_SHARD_OPT`（逃生口），显式 CLI 优先 |
| ↳ 环境变量回退 | — | `-fno-opt-*` 未显式给出时回退读 `ZAN_NO_OPT_<PASS>=1`（shrink 回退 `ZAN_NO_UNWIND_SHRINK=1`），`--early-passes`/`--opt-pipeline` 未给出时回退读 `ZAN_EARLY_PASSES`/`ZAN_OPT_PIPELINE`（兼容既有二分脚本）；显式 CLI 优先 |
| `--target <name>` | 本机 | 交叉编译（§3 全表） |
| `--list-targets` | — | 列出全部目标后退出 |
| `--subsystem <console\|windows>` | 自动 | PE 子系统（仅 Windows）；GUI 程序自动推断 windows |
| `--prefer-high-performance-gpu` | 关闭 | 仅生成 Windows EXE 时导出值为 1 的 32 位变量 `NvOptimusEnablement` 和 `AmdPowerXpressRequestHighPerformance`。双显卡设备上的游戏或 3D 应用可用 `zanc main.zan --auto-stdlib --publish --prefer-high-performance-gpu -o game.exe` 请求高性能显卡。实际选择受系统和驱动设置影响，可能增加耗电。其他平台和库、对象文件忽略此选项。已有原生对象导出同名符号时请勿重复启用。 |
| `--stdlib-path <dir>` | 自动定位 | 指定 stdlib 根目录（测试门用；拉入仍按需） |
| `--auto-stdlib` | **开** | 自动定位 stdlib 与已安装包，**按需拉入**用到的命名空间；显式传等于重申默认 |
| `--no-stdlib` | — | 关自动 stdlib **和**包发现；`--no-packages` 只关包 |
| `--no-packages` | — | 只关包发现（stdlib 拉入照常）。回归锁 `conformance_gen_pkg_isolation`：包内库级调用不牵连父编译 |
| `--no-pullin-filter` | 关 | 关闭拉入过滤（调试用；未给时回退读 `ZAN_NO_PULLIN_FILTER`，显式 CLI 优先） |
| `--fast-alloc` | native 默认开 | 小对象分配器（纯 Zan 运行时 `src/runtime/mem/`）。ELF/PE 以 `--wrap=malloc/free/calloc/realloc` 接管全镜像；Apple（ld64 无 `--wrap`）改为把 Zan 生成代码的分配调用改名指向 `zan_mem_*`，C 运行时/驱动仍用 libc，跨界的 `free`/`realloc` 由注册的 `zan_mem` malloc zone 回送（交叉 macOS/iOS 在 `<zanc>/macos/<arch>/`、`ios/arm64/` 有 `zanrt_mem.o` 时同样改名链入）。其余交叉目标不链；目标无分配器对象时告警并回退 CRT |
| `--no-fast-alloc` | — | 原生回退 CRT malloc——排查堆问题、或块需交还外部 CRT/驱动边界时用；与 `--fast-alloc` 同现时后写的生效 |
| `-L<dir>` / `--libpath <dir>` | — | 追加原生库搜索目录（可重复） |
| `--driver-dir <d>` | 内建目录 | 覆盖内建原生驱动目录（测试门指向新编的 zan_gui） |
| `--link-lib <name>` | — | 额外 `-l<name>`；名字只允许 `[A-Za-z0-9._+-]`，路径请用 `-L`/`--libpath` |
| `--link-input <f>` | — | 额外链接对象/资源/库文件（可重复） |
| `--embed <p[=n]>` | — | 把文件/目录烤进可执行资源（可重复）；运行期读取**内嵌优先**——烤进的副本是权威，`File.ReadAllText/ReadAllBytes/ReadBytes/GetSize/Exists` 命中内嵌直接返回，盘上同名文件不再覆盖它（发布后界面/资源不落盘、不被旁路文件替换）；资源在 exe 内**加密存放**（压缩后按内容派生密钥流整体 XOR，`strings` 扒不到明文，读取时内存解密、不落临时文件；防静态提取，不对抗逆向专家）；传入 `--embed rodata:<p[=n]>`（或 `zan.pkg` `[embed]` 行附加 `rodata`、或编译期生成器写入 `<genOut>.rodata/**`）时则落为 8 字节对齐只读 `.rodata` 常量段（发布态不压缩不加密，`zan_embed_bytes` 零锁零拷贝直返）；GUI 程序自带 `skins/` 暂存时，仅当目录内含 base.css（完整替身）才跳过 stdlib 皮肤基线自动内嵌，pack-only 暂存照常内嵌基线且暂存包赢重名 |
| `--icon <f>` | 项目图标 → 内建图标 | 应用图标：Windows 可执行（PNG 或 ICO，PNG 自动包成单帧 ICO）；IPA/HAP（PNG 或 ICO）；APK（PNG 或 `mipmap-*` 目录）。所有目标共用同一解析顺序：`--icon` → 工程根的 `assets/icon.ico`/`assets/icon.png`（Windows 优先 ICO，移动端优先 PNG）→ 内建图标。显式路径不存在或格式不可用直接报错（Windows 为 K0005）；只有内建图标缺失才告警 K0004 |
| `--no-icon` | — | 关闭编译器为 Windows 可执行文件嵌入的图标，优先于 `--icon` 和 `--default-icon` |
| `--default-icon` | — | 仅为兼容保留：发布与调试构建都默认嵌入内建图标，无需该开关 |
| `--quiet, -q` | — | 静默 stdout 进度行（驱动装运、APK 打包、`Compiled N files` 汇总） |
| `--time` | — | 打印各阶段耗时与规模统计（含一行 `build cache:` 命中/未命中与耗时；分区后端另有一行 `partition:`：单元数、命中/编译数、搬出与留在剩余模块的指令数） |
| `--no-build-cache` | 缓存**开** | 关闭 LLVM 后端构建缓存（[`BUILD_CACHE.md`](BUILD_CACHE.md)）：优化前模块与最终模块按内容哈希记忆化优化结果和目标文件，重复构建跳过优化与后端，产物与关缓存逐字节相同。键含 zanc 二进制（路径/大小/mtime）、除 `-o`/`--emit-deps`/`--time` 外的全部参数与全部 `ZAN_*` 环境变量；`ZAN_BUILD_CACHE=0` 等效；`--emit-ir` 不走优化表 |
| `-D<name>[=v]` | — | 预处理符号 |
| `@<file>` | — | 响应文件（一行一个或空白分隔，带空格路径用引号，`#` 起注释，最多嵌套 8 层）——**超长命令行/含空格路径用它** |
| （位置参数，文件/目录） | — | `.zan` 文件，或**目录**（递归展开 `*.zan`，按路径排序）。目录输入跳过 `.` 前缀与 `.git/build/publish/bin/obj/node_modules/_scratch/dist/out/vendor/.zan-packages` 等目录；目录里没有 `.zan` 报 "no .zan source files under '...'"。**只收 `.zan`**：显式给 `.html`/`.htm` 会被 "the compile-time HTML channel has been removed" 拒绝——Zan.Gui 2.x 的同名 HTML 由包生成器读取，见 §1.2 |
| （无旗标，按目标自动） | — | Windows/Linux/macOS 的 x64/arm64 目标自动链入多 worker 协程调度器。工作线程数按调度器启动前的 `System.Threading.AsyncRuntime.SetWorkers` → `ZAN_CO_WORKERS` → 平台默认值的顺序选取。IO 分片与同步完成快路径同理由 `AsyncRuntime` 优先于 `ZAN_IO_SHARDS`/`ZAN_IO_SYNCFAST` |
| （默认，native） | — | Windows/Linux 原生默认链入小对象分配器（`src/runtime/mem/`：≤2048B 尺寸分级无锁缓存、跨线程 free 分 8 条带，`ld --wrap` 全图接管 malloc/free/calloc/realloc）。Apple 原生与交叉（bundle 有对象时）经发射期改名 `zan_mem_*` 链入（ld64 无 `--wrap`）；Apple 链接一律 `-dead_strip`，未用到异步的程序不再调 `zan_co_sched_init`、不带 M:N 调度器；Android 交叉永不链（bionic TLS bootstrap 崩溃）；linux-musl 交叉 sysroot 有对象即自动链。Windows 链接自动改走捆绑 GNU ld（lld 的 PE `--wrap` 改写导入槽，程序加载即死 exit 127）。实测 win-x64：spawn k=1 -26%~-31%，k=32 分片后不劣。调试：`ZAN_LINK_ECHO=1` 回显链接命令 |
| `--version, -v` / `--help, -h` / `--help-internal` | — | 版本 / 帮助；`-h/--help` 收敛展示两套默认构建模式（`-g/--debug` 调试档与 `--publish` 发布档）及常用项；细粒度优化/运行期覆写/检视/二分旗标收归 `--help-internal`（所有原有参数 100% 保持兼容）。`--version` 输出 `zanc X.Y.Z (gen0)`——代次标记（B-ID189）由自举差分门盖进报告指纹；自举驱动（gen1）同旗标输出 `(gen1)`，字面量由 `bump_version.ps1` 与 VERSION 同步，漂移即门失败 |

### 2.2 发布（Publish）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `--publish` | 关 | 发布档（开箱即用）：默认 `-Os`（分级 `minsize`：冷路径/析构/反射/守卫/初始化与大型函数打 `minsize`，紧凑热循环保留 `optsize`；非导出内部函数打 `unnamed_addr` 激活 `mergefunc` 零跳板折叠与链接器 `--icf=safe`；List 槽宽外提照常开启；需极致吞吐可显式 `-O2`/`-O3`，极致体积可 `-Oz`）+ 后端 codegen `-O3`、整模块优化（优化前分片默认关闭，`ZAN_SHARD=1` 显式开启并启用 shard 模块优化）、闭世界去虚化/nothrow 折叠、链接期 strip（同 `--strip-symbols`）；`--check-leaks`/`--arc-guard` 默认关（显式传入仍生效）；**over-release 网默认开**（未显式给 `--arc-guard`/`--no-arc-guard` 时）；**图标默认嵌入（与调试构建一致，`--no-icon` 可关）**；**默认启用防逆向与防篡改保护**（`--obfuscate-strings`、`--hide-diagnostics`、`--protect-fields=attr`、`--anti-tamper=throttle`，均可用对应 `--no-*` / `=off` 显式关闭）；**默认启用 `--strict-null`、`--strict-sendable`、`--strict-parse`、`--strict-bounds`、`--strict-arithmetic`、`--strict-string-throws`、`--strict-throws` 和 `--strict-tasks`**（可分别用 `--no-strict-*` 关闭） |
| `--strip-symbols` | 关 | 链接期 `-s` + ICF + 链接优化；`--publish` 已隐含；单独使用时只加 strip、不改优化档 |
| `--link-mode <shared\|static>` | shared | 发布时原生驱动链接方式：shared 拷驱动到 exe 旁，static 链进 exe |
| `--obfuscate-strings` / `--no-obfuscate-strings` | `--publish`/`--release` 默认开，其余关 | XOR 混淆用户字符串字面量（发布构建默认防 `strings` 扒取明文）；CLI 优先于环境变量 `ZAN_OBF=1` / `ZAN_NO_OBF=1`，同现时后写的生效 |
| `--hide-diagnostics` / `--no-hide-diagnostics` | `--publish`/`--release` 默认开，其余关 | 剥离运行时守卫中的源码位置与接收者变量名，防止泄露源码路径与符号线索（编译期诊断不变）；`--no-hide-diagnostics` 可在发布档显式保留 |
| `--protect-fields[=off\|attr]` / `--no-protect-fields` | 默认 `attr`（`--publish`/`--release` 开） | 启用 `[Protected]` 标量字段编译器零明文内存保护（AST 脱糖为 4 槽 SplitMix64 动态轮换密钥掩码 + 取反校验 + 独立备份槽自动回滚）；传 `--protect-fields=off` 或 `--no-protect-fields` 可关闭脱糖回退为普通字段 |
| `--anti-tamper[=off\|warn\|throttle\|exit]` / `--no-anti-tamper` | `--publish`/`--release` 默认 `throttle`，其余 `off` | 在 `Main()` 入口自动注入 `System.RuntimeGuard.Arm(policy)`，启用反调试（`Debugger.DenyAttach`）与多时钟源反加速器（Windows 直读内核 `KUSER_SHARED_DATA.InterruptTime` + QPC + `GetTickCount64`）：`warn` 打印告警，`throttle` 自动折算加速帧间隔并静默回滚被改字段，`exit` 检测到篡改/调试器立即退出（退出码 73） |
| `--emit-site-map <f>` | — | 落盘 `#站点号 -> file:line:col` 映射，配合 `--hide-diagnostics` 还原位置（内部/未稳定） |

### 2.3 调试（Debug）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `-g, --debug` | 关 | DWARF 调试信息；强制 `-O0`；**未同时给 `--publish`** 时自动开 `--check-leaks`、`--arc-guard` 与 `--checked`。运行时守卫沿用严格级别默认（非 `learn` 即快速失败）。与 `--publish` 同用会按发布链路 strip，通常拿不到可用调试信息，不建议组合 |
| `--check-leaks` | `-g` 且非 publish | 程序退出时报告未释放对象 |
| `--no-check-leaks` | — | 关闭泄漏报告 |
| `--arc-guard` | `-g` 且非 publish | 释放检疫：保留已释放块并捕获悬垂 retain/release（内存随分配量增长，只用于诊断）；显式传入时在 `--publish` 下也生效 |
| `--no-arc-guard` | — | 关检疫，同时关掉 `--publish` 默认的 over-release 网 |
| `--runtime-checks` | **开** | 启用运行时守卫（如数组/切片越界、除零）；发布档也默认开；`--publish` 下默认省略空守卫按变量名展开的诊断串以压减体积，显式传入 `--runtime-checks` 或 `-g` 可保留完整变量名消息 |
| `--no-runtime-checks` | — | 关运行时守卫；与 `--runtime-checks` 同现时后写的生效 |
| `--fp-contract` | 关 | 允许把同一表达式里的 `a*b+c` / `a*b-c` / `c-a*b` 融合为一条 FMA（`llvm.fmuladd`，同 clang 默认的 `-ffp-contract=on`：不跨语句）。浮点密集循环可快 20–30%（mandel 0.52 → 0.40s，与 C 持平）；代价是结果末位可能因 CPU 而异，故默认关（默认与 C# 一样跨平台逐位一致）。钉：`case_fp_contract` / `case_fp_contract_flag` |
| `--checked` | `-g` 且非 publish | 全局 checked 算术（C# `/checked+` 等价）：全部整型算术溢出抛 `OverflowException`（含 `-` 取负、`++`/`--`、窄化强转）；`unchecked(){ }` 块局部豁免。非 `-g` 默认为 unchecked 环绕语义。钉：`case_checked_arith_default`/`case_checked_arith_flag`/`case_checked_arith_debug` |
| `--no-checked` / `--unchecked` | — | 关闭全局 checked 算术（覆盖 `-g` 默认的 checked 模式）。钉：`case_checked_arith_debug_override` |
| `--strict-runtime` / `--no-strict-runtime` | **开**（仅 `--strictness learn` 且非发布档时默认关） | 守卫失败直接 `exit(70)`；`--publish`/`--release` 即使在 `learn` 工程下也强制开启；可用 `--no-strict-runtime` 或 `ZAN_RT_HARD=0` 显式压回软模式，`ZAN_RT_HARD` 非空且非 `0` 等效开启 |
| `--deny-warnings` | 关 | 将编译警告视为致命错误（阻断构建） |
| `--warn-level <none\|default\|error>` | `default` | `none` 不打印警告；`default` 正常；`error` 等同 `--deny-warnings`；非法值报错退出 2 |
| `--suppress <list>` | — | 按编号抑制**警告**（逗号/空格分隔，字母前缀可省，如 `W0003,0003`）；与 `--deny-warnings`/`--warn-level=error` 同用时警告已升级为错误，不再被抑制 |
| `--diag <text\|json>` | `text` | 编译期诊断输出格式。`json` 为 JSON Lines（字段契约见 §1.8），供 AI/工具直接消费；非法值报错退出 2。钉：`diag_json_fixit` |
| `--dump-tokens` | — | 词法 token 后退出 |
| `--dump-ast` | — | 打印语法树后继续编译 |
| `--emit-ir` | — | IR 到 stdout 后退出，不链接（C 宿主与自举编译器均支持） |
| `zanc --compile-ir <input.ll> -o <object>` | `-O2` | 将 LLVM IR 优化并编译为对象文件。可用 `--target <LLVM triple>` 指定目标，以及 `-O0` 至 `-O3`、`-Os`、`-Oz` 选择优化等级 |
| `--emit-symbols <f>` / `--gen-meta <f>` | — | 输出索引/元数据后退出（IDE/LSP 用） |
| `--gen-meta-bodies` | 关 | 配合 `--gen-meta` 输出类型来源标记 `from_stdlib`、`from_package`，以及方法体中的调用和 `typeof` 表达式 `body_expressions`。元数据在名字解析后、类型检查前导出。zanc2 的 `--gen-meta` 恒含这些字段，本开关仅为兼容而接受（`--no-pullin-filter` 见上表，确实关闭拉入过滤） |
| `--summary` | — | 打印显式输入源文件的公开接口摘要后退出（S4，见 §1.7） |
| `--query <sym>` | — | 类型检查后输出方法的分配/捕获/抛出/能力/调用者（JSON Lines）并退出（S2，见 §1.7a） |
| `--emit-deps <f>` | — | 类型检查通过后把实际编进程序的源文件（拉入过滤之后，绝对路径一行一个）写到 `<f>`，照常继续编译（S3，见 §5） |
| `--api <symbol>` | — | 从知识库检索 API 符号并打印签名与位置（无需编译，极速响应） |
| `--diagnostics-format=jsonl` / `--diagnostics-format=text` | `text` | C 宿主和自举编译器均支持。`jsonl` 按行向 stderr 写入 UTF-8 JSON。同一命令中后写的格式生效。 |
| `--semantic-refs <file> <line> <col>` | — | C 编译器完成类型检查后查询指定位置的语义绑定，向 stdout 写一行 JSON。 |

每条 JSON 诊断带有 `format` 值 `zan-diagnostic-v1`。`severity` 为 `error`、`warning` 或
`note`，`file` 为编译器记录的源文件路径或 `null`，`line` 和 `col` 从 1 起计，未知时为 0，列按字节计。
`code` 为编号字符串（如 `W0003`，升级为错误时仍保留编号）或 `null`，`message` 为不带编号前缀的消息。
路径或消息中的非法 UTF-8 字节以 U+FFFD 表示。自举编译器默认在 stdout 输出文本诊断，
选择 `jsonl` 时改为在 stderr 输出 JSON 诊断。JSONL 沿用各编译器的编译结果和告警策略，
C 宿主的 `-ferror-limit` 与单行限额仍生效。
命令行错误、构建摘要及链接器输出使用文本。调用方应保留 stdout 和 stderr 中的文本以供排查。

工具应对实际选中的编译器执行 `--help`，检查退出码为 0 且任一输出流中有一行以
`--diagnostics-format=jsonl` 为首个空白分隔的字段。探测失败或缺少该字段时，省略此参数并处理文本输出。

`--semantic-refs` 接收普通编译输入及其标准库、包和目标选项。`file` 对应其中一个源文件，`line`
和 `col` 分别为从 1 起计的行和 UTF-8 字节列。查询位置可以在声明或使用点的标识符内。
成功返回 `format` 为 `zan.semantic-refs.v1` 的对象，`symbol` 包含 `kind`、`name` 和
`declaration`。可查询局部变量、参数、类型、字段、属性、枚举成员和已确定目标的方法调用。
`references` 按编译输入和源码顺序返回去重后的使用位置。partial 类型的其他声明使用可选的
`symbol.additionalDeclarations` 数组。每个位置含 `file`、`line`、`col` 和 UTF-8 字节长度 `length`。
缺少已确认的符号绑定或选中位置有多个绑定时，返回 `symbol: null` 与空 `references`。
前端错误沿用编译诊断和非零退出码。
查询在代码生成前结束。工具可在 `--help` 输出中查找首字段 `--semantic-refs` 来探测支持。

### 2.4 打包（Packaging）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `--emit-apk <f>` | — | Android APK 全链路打包；**要求** `--target android-x64` 或 `android-arm64`；按共享库编译（`-o` 给 libmain 的临时路径，打包后删除，最终产物是 `<f>`）；签名需要 Java（`JAVA_HOME` 或 PATH） |
| `--apk-package <id>` | `dev.zan.<入口名>` | APK 包名；CLI 优先于 zan.proj `androidPackage` |
| `--apk-label <name>` | 入口文件名 | APK 显示名；CLI 优先于 zan.proj `androidLabel` |
| `--emit-ipa <f>` | — | iOS IPA 全链路打包；**要求** `--target ios-arm64`；`-o <name>.ipa` 也会自动开启；图标按统一解析：`--icon` → 工程根 `assets/icon.png|ico` → 内建图标 |
| `--ipa-bundle-id <id>` | `dev.zan.<app 名>` | IPA bundle identifier |
| `--ipa-name <name>` | 由 `.ipa` 路径推导 | IPA 内 App 名 |
| `--emit-hap <f>` | — | 仅 zanc2：HarmonyOS/OpenHarmony HAP 打包；**要求** `--target ohos-arm64` 或 `ohos-x64`；`-o <name>.hap` 也会自动开启；详见 §8.2 |
| `--hap-bundle-name <id>` / `--hap-label <name>` / `--ohos-permission <p>` | 见 §8.2 | HAP bundleName / 显示名 / 权限 |
| `--wasm-platform <p>` | — | WASM 多平台与小游戏/小程序打包（`web` / `wx-minigame` / `wx-miniprogram` / `tt-minigame` / `tt-miniprogram`）；**要求** `--target wasm32` 或 `wasm32-wasi` 可执行模式；`-o` 指定平台独立输出目录（缺省 `dist/<platform>`）；详见 §8.2 |
| `--remote-asset <src[=alias]>` / `--cdn-base <url>` / `--cdn-out <dir>` | 见 §8.2 | 配合 `--wasm-platform` 将大资源从主包分离到 CDN 目录并生成带 SHA-256 的 `manifest.json`，运行期经 `zan-platform-bridge.js` 按需下载缓存并挂载进 WASI MemFs |

### 2.5 内部（未稳定）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `-ferror-limit=N` | 100 | 最多报 N 条错误后停止；`0` = 不限（内部/未稳定） |
| `--package-api <url>` | — | 配置包市场 API（HTTPS；localhost 允许 HTTP）；必须与 `--package-install` 同用（内部/未稳定） |
| `--package-list-missing` | — | 扫描输入并打印缺失命名空间诊断；有缺失退出 3（内部/未稳定） |
| `--package-install <dir>` | — | 本地包安装；必须配 `--package-name`（内部/未稳定） |
| `--package-license <包根目录>` | — | 独立命令。离线检查本机开发授权，目录中须有 `zan.pkg` 或 `zan.json`。受保护的包同时检查宿主平台的模块签名和解密结果，不执行包代码 |
| `--import-license <文件.license>` | — | 仅跟在 `--package-license <包根目录>` 后。先验证作者签名、包名、版本、有效期及适用模块，再将已验证内容保存到 `ZAN_LICENSE_DIR` 指定的个人绝对路径。文件上限 4096 字节 |
| `--replace` | 关闭 | 仅跟在 `--import-license <文件.license>` 后。允许替换同名同版本的已有凭证，默认拒绝覆盖。用法及 JSON 状态见[包中心与开发授权](PACKAGE_CENTER.md#查询和导入授权) |
| `--package-name <name>` | — | 安装包名（内部/未稳定） |
| `--package-scope <project\|global>` | `project` | 安装作用域（内部/未稳定） |
| `--package-project <dir>` | 自动推断 | 指定包发现或项目级安装的工程根（内部/未稳定）。默认业务资源仍归首个用户输入所在工程。纯 Zan 编译器见 §8.2 |
| `--no-pkg-gen` | 关 | 跳过 `zan.pkg` 的 `generator` 自动生成钩子（供外层包装器调用时防重入）（内部/未稳定） |

默认 `assets/` 归第一个用户输入所属工程：从入口目录向上找到最近的 `zan.proj`，遇到 SDK 的 `packages/` 边界即停止；没有工程清单时只取入口同目录的 `assets/`。自动引入的包源码目录和包搜索根不作为业务资源候选，因此包内 `Game/Assets/*.zan` 或 SDK 根目录的图片不会自动混入应用。需要其他目录时显式使用 `--embed <目录>=assets`；显式 `assets` 别名优先，包清单声明的资源和 Gui 皮肤仍按各自契约内嵌。

GUI 窗口 HTML 与片段在发布时逐项声明，每项传入 `--embed <文件路径>=<逻辑名>`。
用 `Form.ShowWith` 或 `ChildWindow.OpenHostWith` 的显式资源重载加载对应逻辑名，
并通过 `ModelBinder` 注册文档处理器。

## 3. 交叉编译目标（--list-targets）

| 目标 | triple | 说明 |
|---|---|---|
| win-x64 / win-arm64 | msvc ABI | Windows |
| linux-x64 / linux-arm64 | glibc | Linux 原生 Clang 链接的 `--publish` 可执行文件显式启用 PIE，外部静态对象须兼容位置无关链接 |
| linux-x64-musl（别名 linux-musl） / linux-arm64-musl | musl 静态 | 容器/服务器单文件 |
| riscv32（别名 esp32c3） | bare-metal | ESP32-C3/C6；仅 .o 输出 |
| macos-x64 / macos-arm64 | Apple | macOS |
| web | wasm32-wasi | 浏览器原生 DOM，`-o` 指定静态站点目录。下节给出完整发布命令。 |
| wasm32 | WASI | 浏览器/Node/小游戏/小程序；EH 已支持；socket 不支持（清晰报错）；用法：`zanc app.zan --auto-stdlib --target wasm32 -o app.wasm`（别名即 `wasm32-wasi`，运行时自动从源码编入）。配 `--wasm-platform <web\|wx-minigame\|wx-miniprogram\|tt-minigame\|tt-miniprogram>` 与 `--remote-asset` 可一条命令生成平台独立发布包与远程 CDN 资源清单（详见 §8.2）。裸 wasm 浏览器 GUI：`node toolchain/wasm32/web/serve.mjs <含 app.wasm 的目录>` 后打开 `http://localhost:8080/index.html?wasm=app.wasm`（可加 `&fonts=ui.ttf,cjk.otf`）；Worker 支持 OffscreenCanvas + WebGL2 时 2D GUI 与 3D（Render3D / Game / CAD）走 WebGL2（GL 调用编成命令流经 `/dev/zan-gui` 成批交给 Worker，上屏 `transferToImageBitmap`），否则或加 `&webgl=0` 走 CPU；页面必须跨源隔离（`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`，serve.mjs 已带），否则启动后的输入无法经 SharedArrayBuffer 送达程序 |
| android-x64 / android-arm64 | bionic API 28+ | 配 --emit-apk 出 APK |
| ios-arm64 | Apple iOS | iPhone/iPad；配 --emit-ipa 或 -o <app.ipa> 出免证书 Ad-hoc 签名 IPA |
| ohos-x64 / ohos-arm64 | musl 静态 | OpenHarmony；zanc2 配 --emit-hap 或 -o <app.hap> 出 HAP（libentry.so 为 NAPI 共享库） |

### Web 原生 DOM 发布

使用解压后的 SDK 时，见[跨平台发布与部署指南](../examples/web_counter/README.md)。在源码仓库根目录可直接执行以下命令。

```powershell
build/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish -o dist/web
python -m http.server 8080 --bind 127.0.0.1 --directory dist/web
```

打开 `http://localhost:8080/`。把输出目录整体部署到 HTTP(S) 静态站点即可，也可部署在子路径下。服务器按 JavaScript 模块提供 `.js`，建议为 `.wasm` 设置 `application/wasm`。浏览器须支持 ES 模块和 WebAssembly。无需跨源隔离、SharedArrayBuffer、Worker、WebGL 或 Node.js 服务。双击 `file://` 可能受到模块及 fetch 的来源限制。

- `-o` 表示独立目录，默认 `dist/web`。产物含 `index.html`、`app.css`、`zan-web.js`、`app.wasm` 及视图旁 `assets/` 下的公开资源。静态内容可在 WASM 下载前显示。只在 `assets/` 放可公开的文件，其他本地依赖请改为该目录下的相对 URL。重复发布覆盖同名文件，保留目录中的其他文件，部署时宜用干净目录。
- 在显式输入的 `.zan` 源文件中声明一个继承 `Form` 的页面。支持 `[HtmlView("Page.html")]` 或同名 `.html`，支持完整文档和片段。HTML 同名 `.css` 自动发布，普通 CSS、内嵌 `<style>` 和标准 HTML 由浏览器处理。带 `data-zan-design` 的页面会加载基础主题变量和表单样式。`gui-empty`、`gui-components` 模板和 `examples/web_counter` 可参考。
- `Main` 调用 `new Page().Show()`，无 `Main` 时自动生成。可用 `OnLoad()` 或 `OnLoad(Form form)` 初始化。`Main` 和事件处理器应及时返回，浏览器主线程接管事件循环。`#if WEB` 可选择浏览器代码，`#if !WEB` 可隔离原生窗口初始化及其 `using`。此目标同时定义 `WASM` 和 `WASI`。
- `@click="Save"` 等事件连接同一视图类中的无参或单 `string` 参数方法。支持 `click`、`dblclick`、`input`、`change`、`submit`、`focus`、`blur`、`keydown` 和 `keyup`。参数优先取 `data-arg`，否则取按键名称或控件值。输入框回车也触发 `@submit`。事件按编号分派，开发者无需写 JS。
- `bind="name"` 读写 `string`、`int`、`double`、`bool` 字段。支持原生文本框、选择框、复选框、滑块和 Zan `checkbox`、`switch`、`radio-group`（`data-options` 用 `|` 分隔，绑定选项序号）。单向绑定支持 `:text`、`:class`、`:visible`、`:disabled`、`:checked`、`:value`。支持用作 Zan 标识符的元素 ID 进行 `.Text` 和 `.Visible` 赋值。字符串写入 `textContent` 或 `value`。动态绑定在加载和事件处理后同步，首屏文字请直接写在 HTML 中。
- `--check-only` 检查视图与事件绑定。`--emit-deps <path>` 包含模板、CSS、资产和 Web 宿主。`web` 使用内置 WASI 工具链生成浏览器模块，`-c`、非可执行文件输出、自定义 sysroot、`--linker clang` 和 `--check-leaks` 不适用。
- 当前支持单个声明式表单、浏览器异步请求、文本和对象列表。任意动态建树、多窗口、完整桌面控件和 CSS 方言、原生文件系统、后台线程及 3D 渲染不在此目标的支持范围。需要整页 GUI 主循环或游戏循环的应用继续使用 `--target wasm32` 及其 Canvas 宿主。

#### 可复用组件和按需加载

```powershell
build/zanc examples/web_components/Tracker.zan --auto-stdlib --target web --publish --web-component book-tracker -o build/tracker
build/zanc examples/web_components/Board.zan --auto-stdlib --target web --publish --web-module build/tracker --pwa -o dist/web-components
```

- `--web-component <tag>` 编译一个 `WebComponent` 和同名 HTML 片段，定义 `WEB_COMPONENT`。标签使用含连字符的小写自定义元素名，例如 `book-tracker`。输出为 `component.html`、`app.css` 和 `app.wasm`。可加 `--web-canvas`。路由、资源目录、`--pwa` 和 `--web-module` 由父页面管理。
- `--web-module <dir>` 每次引入一个可信组件目录，可重复指定，标签须唯一。`--check-only` 也会核对 CSS 与 WASM 摘要。`--emit-deps` 记录组件三件文件和专用宿主。页面嵌入模板并按标签发布 `modules/<tag>/app.css` 和 `app.wasm`，发布模式生成 gzip 副本。不要使用 `<base>`。
- `param-step="5"` 传常量，`:param-title="title"` 绑定标量字段。组件先收到 `OnParameter(name, value)`，再执行 `OnMount()`。参数值均为字符串。`Emit(message)` 通过 `@message` 回传。每次从 DOM 移除已挂载的组件都会执行 `OnUnmount()`。同一标签共享编译结果，每个实例有独立内存和 Shadow DOM。
- 默认立即加载，`loading="lazy"` 等待进入视口，`loading="manual"` 等待点击 `data-zan-load` 或调用 `load()`。下载失败后可重试。浏览器需支持自定义元素和 Shadow DOM。完整示例与离线验收见[阅读手账](../examples/web_components/README.md)。

#### 局部 Canvas 控件

```powershell
build/zanc examples/web_canvas/Reading.zan --auto-stdlib --target web --web-canvas --publish -o dist/web-canvas
```

`--web-canvas` 只用于 `--target web`，可与 `--pwa` 组合。它定义 `WEB_CANVAS` 和 `ZAN_GUI_CPU_ONLY`，
允许加载 `Zan.Gui` 标准控件，并把呈现代码合入同一份 JS 和 WASM。普通网页可省略此选项以减小下载量。
[今日阅读](../examples/web_canvas/README.md) 展示如何在原生滑块和数字旁嵌入 `Progress.Ring()`。

- 在模板外使用 `<canvas :surface="ring" aria-hidden="true"></canvas>`，每个画布单独绑定一个 `WebCanvas` 字段。
  在 `OnLoad()` 中用 `new WebCanvas(control)` 初始化，在 CSS 中指定宽高。事件、键盘和等价文字放在 DOM 中。
- 更新控件后用 `Invalidate()` 合并到下一帧。`Animate(this.Tick)` 接受 `bool Tick(int elapsedMs)`，首帧为 0，
  后续间隔上限为 100 毫秒，返回 `false` 时停止，传 `null` 取消。帧回调只更新控件，不触发 DOM 同步。
- 浏览器主线程用 CPU 呈现。设备像素比上限 4，逻辑尺寸和位图均限制单边 4096，位图最多 4194304 像素。
  超限或缺少 Canvas 2D 时该画布标记 `data-zan-canvas="error"`，表单保持可用。支持可见性观察的浏览器会暂停离屏动画。

#### 静态站点路由和传输

`build/zanc templates/web/web-orders/src/Orders.zan --auto-stdlib --target web --publish -o dist/orders`
可发布[书店发货台](../templates/web/web-orders/README.md)。`<a href="#/orders?open=1">` 使用浏览器历史，
`data-route="/orders"` 按路径精确匹配，忽略查询串。无路由片段时显示 `/`，未知路径显示 `data-route="*"`。
普通 `#章节` 保留原生锚点行为。路由区域放在行模板外，切换时保留 DOM，隐藏内容仍会下载。
`OnRoute(string route)` 可选，支持异步，在初次接管及片段路由变化时收到 `/orders?open=1` 形式的路径，
保留 URL 转义。`Form.Navigate("/orders")` 只修改当前页面的片段。敏感信息不要放入 URL。

`--publish` 在不带调试信息时压缩 WASM 重定位指令，并为四个入口文件生成 `.gz` 副本。
非发布构建会同步更新输出目录中已有的对应 `.gz`。这些固定文件名由编译器管理，`assets/` 原样复制。
配置静态服务器按 `Accept-Encoding` 协商，压缩响应保留原 MIME 并设置 `Content-Encoding: gzip`，
两种响应都设置 `Vary: Accept-Encoding`。`application/wasm` 支持边下载边编译，流式 API 缺失或
MIME 不符时从同一响应读取字节。无需浏览器直接请求 `.gz`。

#### PWA 离线发布和安装

```powershell
build/zanc templates/web/web-orders/src/Orders.zan --auto-stdlib --target web --publish --pwa -o dist/orders-pwa
python -m http.server 8080 --bind 127.0.0.1 --directory dist/orders-pwa
```

`--pwa` 要求 Web 发布模式。默认静态页面不会注册 Service Worker。启用后发布器生成
`manifest.webmanifest`、`zan-sw.js` 和两张默认 PNG，安装名称取页面 `<title>` 或视图类名。
可在 HTML 旁的 `assets/` 放 `icon-192.png` 和 `icon-512.png` 分别替换默认图标，使用对应边长的正方形 PNG。
不要在页面中另设 `<base>` 或重复声明 manifest。应用的身份和作用域都是部署目录，启动地址为 `./index.html`。

- 在线访问一次 HTTPS 站点或本机回环地址。等 Service Worker 激活后，目录首页和 `index.html` 及其 `#` 路由可离线打开。安装入口由浏览器和系统提供。禁用 Service Worker 时仍可在线使用普通页面。浏览器清理站点数据后需要联网重新缓存。
- 缓存包含四个入口文件、清单、图标及本次发布的全部 `assets/`，按目录和版本隔离。大文件会增加首次安装流量和空间。外链、业务接口、POST、Range 和自定义查询串不在预缓存范围。离线提交和后端同步由应用实现。
- 整套文件一起部署。`zan-sw.js` 使用 JavaScript MIME 和 `Cache-Control: no-cache`，清单使用 `application/manifest+json`。不要让 CDN 改写文件内容或丢弃版本参数。浏览器检测到更新后逐个校验解压后的 SHA-256。下载或校验失败会保留旧版，成功后关闭所有旧页面和已安装应用窗口，再打开使用新版。
- 安装时跳过 `modules/`。Service Worker 接管页面后，模块 CSS 和 WASM 首次联网请求时逐个校验摘要并缓存，成功后可离线重开。更新版本后需重新加载所需模块。
- 撤销离线功能时，在上一次 PWA 输出目录中去掉 `--pwa` 重新发布，连同生成的注销脚本 `zan-sw.js` 一起上线并保留在原 URL，供回访用户更新。仅删除脚本可能使旧缓存继续生效。注销只清理该应用的离线缓存，保留本机业务数据。

#### 浏览器存储

在 `async void OnLoad()` 或异步事件中使用 `Zan.Gui.Markup.Forms` 下的 `WebStorage`。键和值都是字符串。项目包含 `zan.proj` 时，将 `"Native"` 加入 `capabilities`，以声明宿主等待接口 `Form.Park` 的 `extern` 调用。完整用法见[订单模板](../templates/web/web-orders/README.md)。

```zan
WebReply saved = await WebStorage.SetAsync(WebStore.Local, "view", "compact");
WebReply current = await WebStorage.GetAsync(WebStore.Local, "view");
WebReply removed = await WebStorage.RemoveAsync(WebStore.Local, "view");
```

`WebStore.Local` 适合小型偏好，`WebStore.Session` 适合当前标签页内的临时状态，`WebStore.IndexedDB` 适合按键存取较大记录。前两者的浏览器底层读写仍是同步操作，避免用它们频繁读写大文本。IndexedDB 在事务提交后返回成功。不同操作独立完成，依赖上一次结果的操作要依次 `await`。

`WebReply.Status` 为宿主本地状态码，存储操作不会发送 HTTP 请求。`200` 成功，读取时 `Body` 是原值（包括空字符串），删除不存在的键也成功。`404` 表示读取的键不存在，`422` 表示已有值不是字符串，`503` 表示存储不可用、被禁用或发生其他错误，`507` 表示配额不足。只有成功读取时才使用 `Body`。首次打开数据库被阻止或超过 5 秒时返回 `503`。

按当前页面的源和目录划分存储。Web Storage 键前缀是 `zan-web:<目录路径>:`，IndexedDB 库名为该前缀加 `v1`，表名为 `items`。查询串和片段不改变目录。前缀只用于避免误覆盖，同源脚本仍能读取数据。不要写入凭证或用本机记录做身份校验。浏览器可能清理本机数据，重要记录应由服务端持久化。

#### 增量绑定、请求和列表

同一元素的 `bind` 先写入字段，再运行 `@input` 或 `@change`，最后统一刷新。WASM 比较上次的字段值，只向浏览器传输变化值。同一字段供多个元素使用时只传一次。中文输入法组字期间延迟处理。每次刷新仍要比较已绑定的字段和列表项，大列表建议分页。

```html
<button @click="Load">加载一条</button>
<output :text="message"></output>
<ul :items="entries"><li>尚未加载</li></ul>
```

在视图文件中导入 `System`、`System.Collections.Generic` 和 `Zan.Gui.Markup.Forms`，在 `Form` 子类内加入以下成员。

```zan
private List<string> entries = new List<string>();
private string message = "";

private void Load() {
    this.message = "正在加载";
    Form.GetText("assets/news.txt", this.Received);
}

private void Received(int status, string body) {
    if (status >= 200 && status < 300) {
        this.entries.Add(body);
        this.message = "已加载";
    } else {
        this.message = status == 0 ? "网络请求失败" : "HTTP " + Convert.ToString(status);
    }
}
```

`Form.GetText` 在浏览器中发起异步 GET，立即返回。相对地址按页面 URL 解析，跨域遵循 Fetch/CORS。回调收到 HTTP 状态和 UTF-8 文本，包括 4xx、5xx 响应体。网络、跨域或读取失败返回 `0` 和空字符串。多个请求按实际完成顺序回调，每次回调后自动刷新。需要只展示最后一次查询结果时，由应用区分请求。

`:items` 用于 `ul` 或 `ol`，字段须为已初始化的 `List<string>`。首轮绑定替换静态占位内容，之后按下标更新 `li`，保留已有节点并在尾部增删。内容只写入 `textContent`，不会解释为 HTML。列表容器的内容交给 `:items` 管理，不要在同一元素上另设 `:text` 或 `.Text`。

#### 异步事件和 JSON 请求

绑定到 HTML 的事件或 `OnLoad` 可声明为 `async void`。编译器为这类页面启用浏览器协程支持。`await Form.SendAsync(request)` 挂起当前处理器，页面仍能处理其他事件。可用 `await Task.Delay(ms)` 延时。避免同步等待、`.Result` 或阻塞主线程。请求和响应目前均为文本。

```zan
private async void Save() {
    WebRequest request = new WebRequest("api/books");
    request.TimeoutMs = 5000;
    request.Header("X-View", "books");
    request.Json(Json.Serialize<Book>(this.books[0]));
    WebReply reply = await Form.SendAsync(request);
    if (reply.Status == 201) {
        this.books.Add(Json.Deserialize<Book>(reply.Body));
    }
}
```

上例需要 `using Zan.Json;`、非空的 `List<Book> books` 和返回新书 JSON 的服务端。`Json` 设置 POST 和 `application/json`，也可分别指定 `Method`、`Body` 和 `Header`。默认 GET，`TimeoutMs` 为正时限时。每个 `WebRequest` 只发一次，可保留引用供另一事件调用 `Cancel()`。显式取消返回 `-1`，超时返回 `-2`，正文为空，迟到响应被忽略。HTTP 响应保留原始状态码。回调写法使用 `Form.Send(request, this.Received)`。

#### 对象列表和条件渲染

```html
<ol>
  <template data-for="books" data-key="Id">
    <li><button @click="Pick" :text="Title"></button><span :if="Favorite">收藏</span></li>
  </template>
</ol>
```

`data-for` 指向已初始化的 `List<T>` 字段，`data-key` 指向对象的公开成员。主键转成字符串后须唯一、非空且稳定。每行只有一个根元素，行内不使用固定 `id`、嵌套模板或 `bind`。行内单向属性读取当前对象的成员，事件调用页面方法。`Pick(string key)` 接收行主键，显式 `data-arg` 优先。重排或删除时按主键保留已有 DOM 节点。`:if` 按布尔值移出和重新插入节点，`:visible` 保留节点并切换 `hidden`。完整例子见 [Books.zan](../tests/wasm32/web_app/Books.zan) 和 [Books.html](../tests/wasm32/web_app/Books.html)。

#### 发布资源与缓存

发布器按实际输出字节的 SHA-256 前 16 位十六进制字符添加 `?v=`。模块 URL 附带 `wasm` 参数，宿主据此请求 `app.wasm?v=…`。HTML 的 `src`、`href`、`poster` 以及同名 CSS 的 `url(...)` 支持 `assets/`、`./assets/` 下的文件，保留 `#` 片段。已有查询串、外部 URL、`srcset`、内嵌样式和代码里的请求地址由作者管理。

建议让 `index.html` 每次重新验证，CDN 缓存键包含完整查询串。文件名固定，版本参数无法找回已被覆盖的旧文件。应整体切换目录，需长期保留历史版本时为各版使用独立路径。

## 4. 环境变量

### 编译期（zanc）
| 变量 | 作用 |
|---|---|
| `ZAN_LIB_PATH` | 追加原生库搜索目录（win 用 `;` 分隔，unix `:`）——TLS/DB 驱动的导入库不在默认路径时设它 |
| `ZAN_VERBOSE_LINK` | 回显原生链接命令行（查 -L/-l 从哪来） |
| `ZAN_PULLIN_DEBUG` | 打印 stdlib 拉入决策（`incl <文件> because <名字>`：`controller` 表示按 MVC 控制器常驻拉入） |
| `ZAN_LINK_ECHO` | 回显链接命令（含 Unix 宿主 `cc` 链接，可看分片对象是否在链接行上） |
| `ZAN_CODEGEN_SPLIT` | 内联完成后的模块 ≥20 万条指令时，按 `llvm::SplitModule` 切成多份、多线程并行跑 LLVM 管线的后半段（向量化/展开/收尾清理）与目标文件代码生成（各线程独立 LLVMContext/TargetMachine，额外分区 `<out>.o.p<N>.o` 一并链接）；只影响本机、非交叉、非 `-g`、非库构建，不影响内联与运行速度。`=0` 关闭，`=N` 强制 N 份（上限 16，保持链接命令行短于 cmd.exe 的 8191 字符） |
| `ZAN_OPT_SPLIT` | `=0` 时 LLVM 管线整段在优化阶段对整模块跑完（旧行为，仅供 A/B）。默认直接产出目标文件的构建只在优化阶段跑 `default<ON>` 的前半段（内联 + 函数化简，需整模块），后半段留到目标文件发射：切分时逐分区并行跑，不切分时整模块跑，结果与一段跑相同（`--emit-ir`、`ZAN_OPT_PIPELINE`、`ZAN_DUMP_OPT_IR` 自动走一段） |
| `ZAN_LLVM_FLAGS` | 非空时以空格分隔的 LLVM 命令行开关替换默认集合（`none` = 一个也不设），仅供 A/B 与应急关闭。默认：速度档（`-O2`/`-O3`、`--publish --release`）开 `-enable-nontrivial-unswitch`，把循环不变的空接收者守卫等条件外提成循环前一次判定（非空副本可向量化）；体积档（`-Os`/`-Oz`、裸 `--publish`）与 `-O0`/`-O1` 不开。开关是进程全局的，fork 出的代码生成单元继承 |
| `ZAN_SHARD` / `ZAN_NO_SHARD` | `ZAN_SHARD=1` 打开优化**前**分片（本机非交叉）：峰值内存与编译时间更低（自举编译器约 400MB/22s 对整模块 1.3GB/35s），但跨分片不内联，产物慢 10–20%；`ZAN_SHARD=0` 或 `ZAN_NO_SHARD=1` 关闭。`ZAN_SHARD_MAX_FN` / `ZAN_SHARD_MAX_INSN` 调单片上限 |
| `ZAN_SPLIT_TRACE` | 非空时打印切分阶段各步的进程内存（切分前 / 分区序列化后 / 释放原模块后 / 并行发射后） |
| `ZAN_HUGE_FN` | `-O2`/`-O3` 时，优化前指令数超过此值（默认 4000，`0` 关闭）的函数加 `optsize`，降低往超大分派函数里内联的阈值 |
| `ZAN_DIAG_LIB_BODIES` | `=1` 时普通（封闭世界）构建也为未达到的标准库/`packages/` 方法生成一遍代码以报代码生成诊断（默认只诊断用户源码里未达到的方法；库由自身构建与测试覆盖） |
| `ZAN_EH_FN_MARK` | `=1` 时每个方法/lambda 入口都记临时栈标记、落地垫都回卷到它（旧行为）。默认只有函数体压过临时（`__zan_eh_tmp_push`）的函数才记，其余函数省掉入口线程 EH 状态读取与回卷调用，仅供 A/B |
| `ZAN_NO_LATE_ARC` | `=1` 关闭内联后 ARC 收尾（默认 `-O2`/`-O3`/`-Os`/`-Oz` 开启：retain/release 与临时栈 push/pop 助手在 LLVM 主管线中保持外联，管线后消去同块或经软空守卫分叉的 retain/release 对、窗口内不会展开的 push/pop 对，再按原内联属性内联助手），仅供 A/B |
| `ZAN_LATE_ARC_STATS` | 非空时在 stderr 打印内联后 ARC 收尾消去的 push/pop 对与 retain/release 对数 |
| `ZAN_DUMP_LATE_ARC_IR` | `=<路径>` 落盘内联后 ARC 收尾之前的模块 IR（排查消对是否命中） |
| `ZAN_NO_GUARD_VERSION` | `=1` 关闭软守卫版本化（默认 `-O2`/`-O3` 开启：含软运行时检查的循环克隆出无检查快环，第一个失败的检查从同一站点交给原循环全检查地跑完；循环不变守卫外提到预头部；报告次序与语义不变），仅供 A/B |
| `ZAN_GUARD_VERSION_STATS` | `=1` 打印版本化了多少区域/整环；`=2` 逐个列出函数、种类与指令数 |
| `ZAN_NO_TBAA` | `=1` 关闭字段别名元数据（默认优化构建给经 `emit_field_ptr` 的标量字段读写打按字段字节偏移的 TBAA 标签，告诉 LLVM 同一对象不同偏移的字段互不别名；显式布局结构不打），仅供 A/B 与排查疑似误编译 |
| `ZAN_DLG_PIN_ALL` | `=1` 时每次委托调用都 retain 闭包并压临时栈（旧行为）。默认对函数内从不写、不按 ref 传、不被 lambda 捕获的局部/形参委托省掉这套簿记，仅供 A/B |
| `ZAN_SOFT_SHARED_SCRATCH` | **运行时**环境变量：非空时软失败（try 外空引用继续执行）沿用旧的进程共享 4 KB 暂存区。默认每个出过软失败的线程惰性映射私有暂存（[保护页][头 + 1 MiB][保护页]，超出即触保护页而非写坏相邻内存），线程退出时清零后回池复用，仅供 A/B |
| `ZAN_KEEP_DEAD_EH_STATE` | `=1` 时优化前不删除无人使用的线程 EH 状态查找（`__zan_eh_state_fast`）。默认删除——原子 TSD 键读与惰性初始化调用不会被 LLVM 消掉，函数内联进循环后每轮都付一次，仅供 A/B |
| `ZAN_INLINE_STRLEN` | 非空时恢复字符串长度探测逐点内联展开（默认调用共享内部函数 `__zan_str_len[_arr]`），仅供 IR 体积 A/B |
| `ZAN_MIR_TIME=1` | 向 stderr 输出 `[mir-time]` 各 MIR 验证与优化步骤的耗时（毫秒）。`--check-only` 不运行完整流水线。测量时配合 `--no-build-cache`，多模块可能输出多组计时。 |
| `ZAN_CODEGEN_TIME=1` | 向 stderr 输出 `[codegen-time]` 函数体生成、LLVM 优化、闭包内联及目标文件生成耗时。配合 `--no-build-cache` 可避免命中缓存跳过代码生成。 |
| `ZAN_LLVM_ARGS` | 空格分隔的额外 LLVM 选项（如 `-time-passes`），编译器性能诊断；设置时自动关闭构建缓存（命中会吞掉旁路输出，`ZAN_DUMP_OPT_IR` 同理） |
| `ZAN_BUILD_CACHE` | `=0`/`off`/`false` 关闭构建缓存（同 `--no-build-cache`） |
| `ZAN_CACHE_DIR` | 构建缓存目录（等效 `--cache-dir`）；缓存键自动包含当前 `zanc` 二进制指纹（路径/大小/mtime）、目标三元组、优化与 strict 开关、`-D` 定义、导出清单内容及源码内容，写入走原子替换 |
| `ZAN_CACHE_MAX_MB` / `ZAN_CACHE_MAX_FILES` | 构建缓存自动淘汰上限（默认 `2048` MiB / `2048` 个文件；设为 `0` 关闭对应维度）；超限时按最久未修改时间自动清理至 80% 水位，防止长期运行占满磁盘 |
| `ZAN_PARTITION` | `=0` 关闭分区后端（[`BUILD_CACHE.md`](BUILD_CACHE.md) 阶段 2）。缺省开：本机原生、非 `--publish`、`-O1` 及以上的可执行构建，单元函数体合计不少于 `ZAN_PART_MIN_INSNS` 条指令时，按来源单元（stdlib/包目录、每个用户源文件）切成独立模块并行优化、出码，按单元内容缓存；改用户代码只重编该文件的单元与剩余模块。`ZAN_OPT_PIPELINE`、`ZAN_DUMP_OPT_IR`、`ZAN_SHARD=1`、`-g`、库输出自动走整模块 |
| `ZAN_PART_MIN_INSNS` | 分区门槛（单元函数体合计指令数），缺省 20000；`=0` 小程序也分区（测试用） |
| `ZAN_PART_DUMP` | 调试：把每个单元的规范模块以 `<序号>-<单元>.ll` 写进该目录，对比两次构建哪个单元变了（不进缓存键） |
| `ZAN_NO_PULLIN_FILTER` / `ZAN_NO_PRUNE` | 拉入调试：关过滤 / 关裁剪 |
| `ZAN_NO_DEV_PRUNE` | `=1` 时普通（非 `-g`、非库）构建恢复旧行为：发射全部方法体、为每个方法生成反射调用桩。默认普通构建与 `--publish` 同用封闭世界规则（按需方法体；反射只对属性访问器、带特性方法、设计稿事件处理器、框架钩子与被 Invoke 点名的方法可调用；计算名 Invoke 只能选中名字在程序中以字符串字面量出现过的方法），开发期能反射调用的就是发布后能调用的；`-g` 仍保留全部方法与反射桩 |
| `ZAN_NO_PUBLISH_REFLECT_DEMAND` | `=1` 时禁用发布反射需求裁剪，恢复全分配点元数据、既有可调用钩子及完整成员签名元数据；仅影响 `--publish` 且非调试、非库构建，用于同源体积对照和回归定位 |
| `ZAN_NO_PUBLISH_VSLOT_DEMAND` | `=1` 时恢复完整虚表槽引用；默认发布构建按实际发射的虚调用槽保留实现。调试、库构建以及外部接口可能供应实例时采用保守保留，用于回归定位 |
| `ZANC_DUMP_BAD_IR` | LLVM verifier 拒绝时 dump 挂掉函数的 IR（定位 verifier 错误第一工具） |
| `ZANC_TRACE` | 编译器内部跟踪 |
| `ZAN_TRACE_SYNC` | 打印哪些外部符号把同步/协程运行时拉进来（排查"为什么带上了 co 调度器"） |
| `ZAN_WARN_NARROW` | 收窄转换告警（默认静默） |
| `ZAN_OBF` / `ZAN_NO_OBF` | `=1` 时默认开/关字符串混淆（`--publish`/`--release` 默认开启，可用 `ZAN_NO_OBF=1` 或 `--no-obfuscate-strings` 关闭）；CLI `--obfuscate-strings`/`--no-obfuscate-strings` 优先 |
| `ZAN_RT_HARD` | 非空且非 `0`：守卫失败硬退出（Standard/Production 默认已开）；`=0`：强制软模式（可覆盖默认严格模式或 `--strict-runtime`） |
| `JAVA_HOME` | --emit-apk 签名用 JDK |
| `ZAN_ANDROID_SIGNING_KEY` | zanc2 `--emit-apk` 原生 v2 签名的 P-256 调试私钥路径（PEM `EC PRIVATE KEY`，不存在则生成；缺省 `~/.zan/zanc2-debug-p256.pem`） |
| `ZAN_ANDROID_KEYSTORE` / `ZAN_ANDROID_KEYSTORE_PASS` / `ZAN_ANDROID_KEY_ALIAS` | zanc2 `--emit-apk` 改用 Java apksigner 按此 keystore 签名（需 `JAVA_HOME` 或 PATH 上的 java，`apksigner.jar` 取自 apk-shell 目录） |
| `ZAN_APK_SHELL` | 覆盖 zanc2 `--emit-apk` 的 NativeActivity 壳目录（缺省依次探测编译器旁 `apk-shell/`、`../toolchain/apk-shell`、`../../toolchain/apk-shell`、`build/apk-shell`、`toolchain/apk-shell`） |
| `ZAN_HAP_SHELL` | 覆盖 zanc2 `--emit-hap` 的 hap 壳目录（含 `ets/modules.abc`；缺省依次探测编译器旁 `hap-shell/`、`../toolchain/hap-shell`、`../../toolchain/hap-shell`、`build/hap-shell`、`toolchain/hap-shell`） |
| `ZAN_OHOS_HAP_SIGN_TOOL` | zanc2 `--emit-hap` 签名用的 `hap-sign-tool.jar`；设置后经 `java -jar … sign-app -mode localSign` 签名（需 `JAVA_HOME` 或 PATH 上的 java），并要求 `ZAN_OHOS_KEYSTORE`（.p12）、`ZAN_OHOS_KEYSTORE_PASS`、`ZAN_OHOS_KEY_ALIAS`、`ZAN_OHOS_APP_CERT`（.cer 证书链）、`ZAN_OHOS_PROFILE`（签名后的 .p7b profile）；可选 `ZAN_OHOS_KEY_PASS`（缺省同 keystore 口令）、`ZAN_OHOS_SIGN_ALG`（缺省 `SHA256withECDSA`）。未设置则输出未签名 HAP 并报 `K0003` |
| `ZAN_GENMETA_DUMP` / `ZAN_GEN_REPLY` | genrun 代码生成器调试 |

### 运行期（编译产物读；exe 已定型，env 是唯一现成通道）
| 变量 | 作用 |
|---|---|
| `ZAN_UI_DUMP` | GUI 程序**运行期**（仅启用了 UiDriver 自动化的程序认——模板生成的应用在 `OnLoad` 里调用 `Gui.Backend.UiDriver.Enable(app)`，默认已启用；Testing 是旁路层，核心层不依赖它，未启用的程序与发布构建不带 UiDriver）：设为文件路径时，首帧完整呈现后把当前窗口的语义树写成 JSON 并退出（S21）。每个节点：`kind`（角色）、`name`、`text`、`value`、`isChecked`、`enabled`（按祖先链折算）、`visible`、`focused`、`x/y/w/h` 与首选尺寸、`kids`。`ZAN_UI_SCRIPT`（UiDriver 脚本）同样只在启用的程序里生效 |
| `ZAN_CYCLE_AUDIT` | **编译期**：设为非 `0` 时 S11 类型图强环检查（W2111）连标准库与 packages 里的类一起报，用于库审计；默认只报用户代码 |
| `ZAN_DISABLE_GENERATORS` | **编译期安全**：设为 `1` / `true` 时禁止执行第三方 `zan.pkg` 声明的编译期代码生成器并报 `D0012`，用于零信任/审计构建 |
| `ZAN_ALLOWED_GENERATORS` | **编译期安全**：逗号分隔的允许执行的生成器工具名白名单（如 `zan-gui-gen,zan-mvc-gen`；`*` 表示全部允许）；非空时拦截未授权生成器并报 `D0012` |
| `ZAN_GENERATOR_TIMEOUT_MS` | **编译期安全**：单个包代码生成器的执行超时毫秒数（默认 `60000`，`0` 表示不限时），超时主动终止进程防构建挂死 |
| `ZAN_STACK_PROTECTOR` | **代码生成安全**：macOS/iOS/Linux/Android/OHOS 默认对栈缓冲区函数开启 `sspstrong` 栈金丝雀保护；设为 `0` / `off` 可在基准测试场景关闭 |
| `ZAN_WINDOWS_DEBUG_FORMAT` | **调试信息格式**：Windows 目标默认发射 `DWARF` 以兼容 `gdb`/`zan-dap`；设为 `codeview` 或 `pdb` 时发射原生 `CodeView`（PDB）以适配 WinDbg / Visual Studio / Crashpad |
| `ZAN_REPRODUCIBLE_PATHS` | **路径隐私与可复现构建**：设为 `1` 时对调试信息（DIFile）、泄漏/堆追踪站点及协程 profile 源码路径剥离宿主绝对路径前缀，仅保留 basename；`--publish` 模式默认自动开启 |
| `ZAN_DEBUG_PREFIX_MAP` | **源码路径前缀重映射**：按 `old=new[;old2=new2]` 重映射调试与诊断中的源文件路径前缀（类似 `-fdebug-prefix-map`），优先于 `ZAN_REPRODUCIBLE_PATHS` 生效，且自动纳入 `BuildCache` 缓存键 |
| `ZAN_LEAK_LOG` | `--check-leaks` 产物退出时把泄漏报表副本追加到此路径（默认工作目录下 `zan_leaks.log`；设为空串只打印不落盘）。测试驱动指向 `build/test-out/leaks/<用例>.log`，不再污染仓库根 |
| `ZAN_RT_HARD` | 非空且非 `0` 时守卫失败硬退出（Standard/Production 默认已开）；`=0` 显式强制软模式 |
| `ZAN_CO_WORKERS` | 原生 64 位协程调度器的工作线程数。默认按逻辑核数选取，Apple 平台默认上限 4，Linux 和 Windows 默认上限 16。使用 `async Main` 时应在启动进程前设置此变量。同步 `Main` 可在首次启动异步工作前调用 `AsyncRuntime.SetWorkers(n)` 覆盖环境变量。调度器启动后调用不会调整现有线程池，`Workers()` 只读回程序配置值。 |
| `ZAN_CO_QUANTUM_MS` | 协程协作式抢占的时间片（毫秒，默认 2，0=关闭）：编译器在 async 函数的每个循环回边埋 `zan_co_poll`，超片的计算密集帧自动重排到队尾，不再饿死定时器/IO 回调/兄弟协程；片长记账走微秒级单调钟（Windows QPC，POSIX CLOCK_MONOTONIC），2ms 就是真 2ms |
| `ZAN_CO_STACK` | Task.Spawn/Run 有栈 fiber 的栈大小（默认 128KB，范围 64KB~16MB） |
| `ZAN_GUI_ICONS` | 覆盖图标包目录（发现序：env → exe 旁 icons/ → 内嵌 → stdlib） |
| `ZAN_CEF_*` | CEF 浏览器驱动运行时定位（RUNTIME/CACHE/MIRROR/LOG/SWITCHES/HELPER* 等一族） |

## 5. 测试命令（本仓库纪律的命令面）

| 层级 | 命令 | 规模/时机 |
|---|---|---|
| 单例 | `cd build && ctest -R "^<name>$"` | 最窄验证，秒级；**锚定**正则避开 `case_det_` 孪生（full 档双编译） |
| 按模式 | `scripts/test.ps1 -Match "<regex>"` | 定向跑，**命中面机检 ≤80 条**（超预算拒绝并给收窄提示；不带档位跨档匹配） |
| smoke | `scripts/test.ps1 smoke`（428 例） | 裸跑被预算机检拒绝；仅发布门（`-ReleaseGate`）或用户点名 |
| standard | `scripts/test.ps1 standard`（1653 例） | 仅发布门（`-ReleaseGate`）或用户点名 |
| full | `scripts/test.ps1 full`（2860 例，≈10.6 CPU·h） | 发布门，几十分钟，绝不顺手跑 |
| 模板门 | `cd build && ctest -R templates_build` | 脚手架全部模板逐一编译 |

例数是 2026-11-04 的实测（`ctest -N -L <tier>`），会漂移，现查为准。

纪律（AGENTS.md 规则 8 的命令面）：ctest 不是默认验证步骤，**验收一轮任务
只做一次（收口时）**——编辑循环里直接编受影响程序/跑探针，改几行就重跑一组
是违规（同组 10 分钟内重复跑会被机检拒绝）；单跑受影响用例用锚定正则；命中
面超 80 条先收窄（`tools/agent/verify.ps1 -Paths` 按 import 依赖现推）；整档
smoke/standard/full 会把 CPU 打满几十分钟，**只在用户明确要求或发布门槛时
跑**。**测试期间禁止改写共享工具链、stdlib stamp 和测试产物**。直接用已有
`zanc` 编译项目、探针或编译器源码，输出独立即可并行，无需 `build_gate`。

### 新增 conformance 用例的最短路径
1. `tests/conformance/<name>.zan` + 金样 `tests/conformance/<name>.out`
   （金样必须是 **CRLF**——程序 stdout 在 Windows 是 CRLF，LF 金样会全行 diff 不符）；
   放 `tests/conformance/` 即被注册 GLOB 自动收编（helpers/ 子目录不递归，
   多文件输入走 CMakeLists 注册循环的 elseif 链配 ZANC_ARGS）。
2. **重新 configure**（`cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release`）
   ——GLOB 在 configure 期展开，不重跑 ctest 看不到新用例。
3. `ctest -R conformance_<name>` 验证。

**受影响用例（S3）**：`python3 scripts/affected.py <改动文件...>`（或 `--git` 取
工作区改动、`--diff x.patch`）列出受影响的 ctest 用例并给出锚定的 `ctest -R`
命令。用例引用的文件 = 注册参数里的源文件/夹具/金样/驱动脚本 + 编译器记下的真实
依赖——`tests/run_case.cmake` 与 `run_case_modes.cmake` 以
`zanc --emit-deps <产物>.deps` 编译，拉入过滤后实际编进程序的每个标准库/包文件都在
里面。默认避开 det 孪生（`--with-det` 包含），超过预算（`--budget`，默认 80）只报
数量；编译器/运行时原生源码、`CMakeLists.txt`、文档不猜名单，在 notes 里说明
怎么办。从未带依赖记录编过的用例只按注册参数匹配（notes 报数量），跑过一次即补齐。
`--json` 输出 `{tests, count, over_budget, det_skipped, ctest_regex, notes}`。

**泄漏门禁（S10）**：经 `tests/run_case.cmake` 的用例默认追加 `--check-leaks` 编译，
退出时仍可达对象数必须为 0——泄漏报表从 stdout 尾部切下单独判定，不进金样对账。
`--publish` / `--no-check-leaks` / `-DLEAK_GATE=OFF` 的用例不设门禁。门禁上线时已有
的泄漏登记在 `tests/leak_baseline.txt`（按产物名），**只减不增**：登记用例不再泄漏会
变红，提醒删行；新用例泄漏要修（`weak` 打环、退订、Dispose），不许登记。
报表里的 `cycle:` 行（见上文 S13）直接给出要打断的环。

### 模板门配方（tests/run_templates.cmake 实际做的事）
模板不是"直接编模板树"，而是脚手架后编译：
1. 复制模板树到 build/templates_build/<tpl>/，文本文件内容替换 `{{NAME}}`
   → `TplProbe`；
2. gui 模板把 `src/App.zan`/`src/App.html` 改名为同名的 `TplProbe.zan` / `TplProbe.html`；
3. 先传入口 Zan 文件，再传其余排序后的 `src/**/*.zan`。每项 `gen.embed`
   传入 `--embed <脚手架文件路径>=<项目相对路径>`。GUI 构建还使用
   `--subsystem windows` 和 `--driver-dir <新编 zan_gui 目录>`。

手工复刻单模板验证时照抄以上配方；只想要"源码能不能编过"的快速信号，
直接 `zanc $(find src -name '*.zan') --auto-stdlib -o out.exe` 也行，
但要记住它**不是**门的完整等价（缺脚手架与 --driver-dir）。

## 6. 已知坑（每条都真踩过）

1. **拉入面决定解析结果**。`--auto-stdlib` 按需拉入：单文件/conformance
   用例的依赖闭包可能比模板或完整项目小。跨命名空间同名声明的冲突可能只在
   两个声明都被拉入时暴露。单文件通过而完整项目失败时，先查拉入面差异。
2. **多文件项目要包含所有依赖源码**。传入源码目录或列出各个 Zan 文件。只传入口文件可能导致同目录的其他类型未定义。
3. **桌面窗口的 HTML 由生成器读取**。`.html` 和 `.htm` 不能作位置参数。编译所属 Zan 窗口时检查 `zan-gui-gen` 是否实际运行。
4. **非 publish 链接需要真实导入库**。程序拉了 [DllImport("ssl")] 这类
   原生库时，普通链接要求导入库在搜索路径可达（ZAN_LIB_PATH/-L/驱动目录）；
   只有 `--publish` 静态发布对无主的 DllImport 做 stub 兜底（运行期才报错）。
   门上模板"编译过、链接挂 -lssl"属这一类，先查库可达性。
5. **Windows configure 固定 clang + mozbuild LLVM**。让 CMake 从 PATH 抓
   TDM-GCC 会导致 zanc 链接失败，已有 `build\zanc.exe` 仍是上一版
   （AGENTS.md quickstart / docs/BUILD_TOOLCHAIN.md）。
6. **共享测试与共享构建树写入互斥**（§5 纪律）。
7. **新用例要重新 configure** 才进 ctest（§5）。
8. **金样 CRLF**（§5）。
9. **超长命令行用 @file 或目录输入**（§2）。Windows 上用响应文件传参数时，
   给含空格的路径加引号。**大项目更推荐目录输入**
   （`zanc src -o app.exe`）：编译器自己展开，命令行恒长，枚举规则也只有一份。
   注意"起不来"是静默的——命令行超限时进程根本不启动，报错文本里没有任何
   编译诊断，调用方只看"输出里没有 error"就会误判成编译成功。
10. **`--publish` 驱动装运失败是静默的**。装运循环逐文件拷贝失败无任何
   输出，聚合警告把原因误报为 "no runtime library found / add a
   manifest"。真踩案例：目标目录里有从该目录启动、还没退出的程序
   （Windows 锁住其已加载的 DLL），pq/sqlite3 全报 not bundled 而
   zan_gui（未被任何进程加载）正常装运——杀掉残留进程即恢复。
   "库明明在却报找不到"先查目标目录的文件锁；诊断口径缺口挂
   TASKS.md B-ID52。

## 7. 维护

改参数解析（纯 Zan 驱动
`src/compiler/Driver/Program.zan`）或加新参数 → 同提交更新本文对应章节与
`zanc --help` / `zanc2 --help` 文案。本文与 help 冲突时以代码解析与
`--help` 为准并修本文。

## 8. 纯 Zan 编译器（zanc2）CLI 与自举构建

纯 Zan 正式主干编译器位于 `src/compiler/`（CMake 默认 `ALL` 目标 `zanc2` 与
`zanc2_stage2`）。

### 8.1 构建与自举命令

```powershell
# 构建 Stage-1 纯 Zan 编译器（产出 build/zanc2.exe）
pwsh -File scripts/build.ps1 -Target zanc2

# 用 build/zanc2.exe 自举编译自身（产出 build/zanc2_stage2.exe）
pwsh -File scripts/build.ps1 -Target zanc2_stage2

# 差分门禁（对比 build/zanc.exe 与 build/zanc2.exe 在真实 conformance 用例上的退出码与 stdout）
python3 scripts/zanc2_diff_gate.py --zanc build/zanc.exe --zanc2 build/zanc2.exe
```

### 8.2 zanc2 CLI 选项全表（与 `zanc2 --help` / `--list-targets` 同步）

#### 交叉编译与输出形态
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `-o <path>` | — | 输出文件路径 |
| `-c`, `--emit-obj` | 关 | 仅生成原生目标文件不链接（等价 `--emit obj`） |
| `--emit-lib` | 关 | 生成库产物（`.a`/`.lib` 静态库，或当 `-o` 为 `.dll`/`.so`/`.dylib` 时生成共享库） |
| `--export-map <文件>` | 无 | 独立原生共享库使用显式 `[Export("符号名")]`，关闭隐式 `类型_方法` 导出。传入目标链接器的原生清单，Windows 用 `.def`，ELF 用 version script，Apple 用带前导下划线的 exported symbols list。示例见 `scripts/build_pure_zan_drivers.ps1` |
| `--emit <kind>` | `exe` | 产物类型：`exe` \| `obj` \| `ll` \| `bc` \| `lib` \| `dll` |
| `--entry <file>` | 自动 | 显式指定入口源文件（覆盖目录 `zan.proj` 里的 `entry`） |
| `--target <alias\|triple>` | 宿主目标 | 交叉编译目标别名或 LLVM triple（如 `win-x64`、`linux-arm64`、`macos-arm64`、`wasm32`、`web`） |
| `--list-targets` | — | 列出全部支持的商用交叉编译目标（`win-x64`/`win-arm64`/`linux-x64`/`linux-x64-musl`/`linux-arm64`/`linux-arm64-musl`/`macos-x64`/`macos-arm64`/`wasm32`/`wasm32-wasi`/`web`/`android-arm64`/`ios-arm64`/`ohos-arm64`） |
| `--cpu <mcpu>` | 目标默认 | 覆盖 LLVM 目标 CPU 型号（如 `generic`、`x86-64-v3`、`apple-m1`） |
| `--sysroot <dir>` | — | 传递给链接驱动的目标 sysroot 目录 |
| `--linker <mode>` | `auto` | 链接器驱动模式：`auto`（Windows x64 优先捆绑 `ld.lld` + `mingw/lib`） \| `lld` \| `clang` |
| `--link-mode <mode>` | `shared` | `shared` 链接共享库并复制驱动及 `.bundle` 伴随文件。`static` 优先链接 `static/lib<name>.a` 与 `.libs` 中的系统库，缺少归档时尝试共享库。内置 Linux 和 OHOS 交叉工具链的独立可执行文件必须使用静态归档 |

#### 优化、调试、包发现与链接
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `-O0` \| `-O1` \| `-O2` \| `-O3` \| `-Os` \| `-Oz` | `-O2` | 优化级别（`--publish` 下默认 `-Os` + `--fast-alloc` + `-s` 剥离，`-g` 时强制 `-O0`）。`-O1`..`-O3`/`-Os`/`-Oz` 在 LLVM 管线前置 `globaldce`（`globaldce,default<O*>`），`-Os`/`-Oz` 额外运行 `global-merge-func,mergefunc,constmerge` 折叠近似/同构函数与只读常量，并为冷/错误/慢路径函数附加 `optsize`+`minsize`（`-Oz` 将 `minsize` 扩展到全模块非入口函数） |
| `--publish` | 关 | 发布构建，默认 `-Os` + `--fast-alloc` + `-s` 剥离，启用闭世界死代码裁剪与源码运行时，并默认启用防逆向/防篡改保护（`--obfuscate-strings`、`--hide-diagnostics`、`--protect-fields=attr`、`--anti-tamper=throttle`，均支持 `--no-*`/`=off` 关闭）；需交还 CRT 分配器或压极限 15KB 时可用 `--no-fast-alloc` |
| `--release` | 关 | 高性能发布构建，沿用同一闭世界发布裁剪、源码运行时与默认发布保护（`--obfuscate-strings`、`--hide-diagnostics`、`--protect-fields=attr`、`--anti-tamper=throttle`），默认 `-O2` + `--fast-alloc`（追求吞吐）。处理该旗标时关闭调试信息，后续的 `-g` 可重新开启 |
| `--strip`, `--strip-symbols` | 关 | 剥离链接产物调试符号 |
| `--obfuscate-strings` / `--no-obfuscate-strings` | `--publish`/`--release` 开，其余关 | XOR 混淆用户字符串字面量，防发布产物被 `strings` 提取明文（受 `ZAN_OBF`/`ZAN_NO_OBF` 回退控制，CLI 优先） |
| `--hide-diagnostics` / `--no-hide-diagnostics` | `--publish`/`--release` 开，其余关 | 隐藏运行时空守卫/异常诊断中的源码位置与接收者变量名 |
| `--protect-fields[=off\|attr]` / `--no-protect-fields` | 默认 `attr` | 控制 `[Protected]` 字段零明文 4 槽加密脱糖（`off` 或 `--no-protect-fields` 回退为普通字段） |
| `--anti-tamper[=off\|warn\|throttle\|exit]` / `--no-anti-tamper` | `--publish`/`--release` 默认 `throttle`，其余 `off` | 在 `Main()` 入口自动注入 `System.RuntimeGuard.Arm(policy)`，启用反调试与多时钟源反加速器 |
| `-g`, `--debug` | 关 | 通过 LLVM DIBuilder 发射 DWARF / CodeView 调试信息。启用调试信息且未显式指定优化级别时使用 `-O0` |
| `-D <SYM>`, `--define <SYM>` | 可重复 | 定义预处理器条件编译符号（支持 `-DFOO` / `-D FOO` / `--define FOO`） |
| `--embed <path[=alias]>` | 可重复 | 将文件或目录内嵌进可执行文件 |
| `--subsystem <kind>` | `console` | Windows PE 子系统：`console` \| `windows`（目录含 `zan.proj` 时可读取 `subsystem` 默认值） |
| `--no-runtime-checks` | 关 | 关闭可选运行时安全检查 |
| `--unsafe-no-bounds-check` | 关 | 关闭数组越界检查（unsafe，性能关键路径专用） |
| `--auto-stdlib` | 关 | 自动发现 `stdlib/`、`.zan-packages/*/src/` 与 `packages/*/src/` 并按规则 18 精确命名空间加载 |
| `--no-stdlib`, `--no-auto-stdlib` | 关 | 关闭自动 stdlib 与包发现 |
| `--stdlib-path <dir>` | 自动探测 | 显式指定 stdlib 根目录并启用按需加载 |
| `--pkg-dir <dir>` | 可重复 | 添加包目录或包容器目录（按规则 18 精确加载） |
| `--package-project <dir>` | 自动推断 | 指定包工程根，取代从入口或当前目录推断工程根。依次查找 `<dir>/packages`、`<dir>/.zan-packages`，同名包取首个命中。启用标准库自动发现，SDK 和全局包目录作为后备。`--no-stdlib` 时只查找显式工程根中的包和显式搜索路径。有 `zan.lock` 的指定工程会报错退出 |
| `--driver-dir <dir>` | 可重复 | 添加原生驱动覆盖搜索目录（优先于自动探测的 `drivers/<rid>/`） |
| `--search-root <dir>` / `-I <dir>` | 可重复 | 添加精确命名空间搜索根目录 |
| `-L <dir>`, `--libpath <dir>` | 可重复 | 同时添加命名空间搜索根目录与原生库搜索目录 |
| `--link-obj <path>`, `--link-input <path>` | 可重复 | 额外链接原生目标文件或归档（`.obj`/`.o`/`.a`/`.lib`） |
| `-l <lib>`, `--link-lib <lib>` | 可重复 | 链接系统库或原生库 |
| `--runtime-obj <path>` | 关 | 显式指定核心运行时对象，伴随模块仍从 Zan 源码按需构建 |
| `--precompile-runtime <dir>` | 关 | 独立操作。按 `--target` 和 `--cpu` 重建纯 Zan 运行时及加速归档，输出 `zan-runtime.sha256`。每个目标使用独立目录 |
| `--runtime-dir <dir>` | 关 | 链接前核对该目录清单中的目标、CPU、特性和所有文件的 SHA-256。可用于可执行文件和动态库，不能与 `--runtime-obj`、`--runtime-from-source` 或静态库输出组合 |
| `--fast-alloc` / `--no-fast-alloc` | 支持的目标默认开（含 `--publish` / `--release`） | 启用纯 Zan slab 分配器或回退使用系统分配器。显式分配器开关优先，两者同现时后写的生效。支持 Linux、macOS 可执行文件和 Windows 本机目标；需减小 ~16 KB 静态基线或把块交还 CRT 时可传 `--no-fast-alloc`。 |
| `--runtime-from-source` / `--no-runtime-from-source` | 发布可执行文件按下述规则启用 | 分别请求将纯 Zan 运行时编入程序、按需单独构建并链接运行时。同现时后写的生效 |
| `--clang <path>` | 自动探测 | 显式指定 clang / 链接器驱动路径 |
| `--no-prelude` | 关 | 禁用自动注入最小内置 Core Prelude |

包的 `zan.pkg` 可在首个节之前声明 `namespace_root = "Acme.Pay"`，表示 `src/` 下所有源码只声明 `Acme.Pay` 及其子命名空间。编译器在首次查找该范围内的命名空间时才为这个源目录建立索引。`Acme` 和 `Acme.Payment` 都不会触发索引。实际加载仍按精确声明匹配，`using Acme.Pay;` 不会引入 `Acme.Pay.Models`。跨多个根命名空间的包应省略此字段，保留原有搜索行为。

目录布局严格的大包还可以在同一清单头部声明 `namespace_layout = "directory"`。每条声明必须逐段匹配相对 `src/` 的目录（含大小写），也允许源文件放在对应目录的直属 `Models/` 中。例如，包内 `Acme/Pay/Models/` 中的文件可声明 `Acme.Pay` 或 `Acme.Pay.Models`。后者仍需显式导入。

编译器从 `namespace_root` 沿目标路径逐级索引直属文件，并在每一级沿 `Models/` 链补齐可能属于父命名空间的声明。不会遍历其余子树。未指定布局或编译器不识别该值时沿用原有搜索行为。仓库中的 `python scripts/package_deps_check.py` 会检查布局值、根声明和文件路径，第三方包需自行保证该约定。

给定 `--runtime-dir` 时，编译器只从指定的预编译包解析自研运行时，忽略 `ZAN_RUNTIME_OBJ` 和 `ZAN_RUNTIME_EXTRA_OBJS`。缺文件、错目标或摘要不符会使链接失败。清单用于检查完整性，分发时仍需从可信渠道获取运行时包。

普通可执行文件和动态库默认在 `zanc` 同级的 `runtime-bundles/<目标>/` 查找标准包。设置 `ZAN_RUNTIME_BUNDLE_ROOT` 可替换这个根目录，值应指向包含各目标子目录的目录。`linux-musl` 对应 `linux-x64-musl`，`wasm32-wasi` 对应 `wasm32`。`--verbose` 输出 `[runtime] selected` 和所选路径。目标目录存在但校验失败时终止链接。缺少该目录、使用非标准 CPU 或目标三元组、指定运行时源码或对象覆盖变量时，沿用下面的源码和缓存规则。

`--runtime-from-source`、`--runtime-obj`、`ZAN_RUNTIME_SRC`、`ZAN_ACCEL_SRC`、`ZAN_RUNTIME_OBJ` 和 `ZAN_RUNTIME_EXTRA_OBJS` 均会禁用自动选包。`--publish` 默认保留源码优化，显式指定 `--runtime-dir` 或 `--no-runtime-from-source` 可使用预编译包。编译器不自动搜索工作目录或开发构建树中的 `pure-zan-rt`。

```powershell
build/zanc.exe --target android-arm64 --precompile-runtime build/pure-zan-rt/android-arm64
build/zanc.exe app.zan --auto-stdlib --target android-arm64 --runtime-dir build/pure-zan-rt/android-arm64 -o build/app
```

Windows、Linux 和 macOS 的 `--publish` 或 `--release` 可执行文件默认编入纯 Zan 运行时，与 `-g` 同用时也适用。`--no-prelude` 或有效的 `ZAN_RUNTIME_OBJ` 覆盖保留原有默认路径。普通开发构建（含单独使用 `-g`）可显式传 `--runtime-from-source`。`--check-only`、`-c`、`--emit obj/ll/bc/dll` 和显式 `--runtime-obj` 优先采用原有路径，移动端共享库的规则见下文。WASI 可执行文件，以及缺少预编译核心运行时的 APK、IPA、HAP 和 Android、OHOS 程序，仍按目标规则编入源码，即使给了 `--no-runtime-from-source`。WASI 使用 Core、timer、crash、`RtSyncWasm`、`CoRuntime`、file、decimal、inflate 的单线程子集与 `toolchain/wasm32` 的 `crt1.o`、wasi-libc，生成 `_start` 入口，可通过 Node.js WASI 或 `toolchain/wasm32/web` 宿主运行。

独立原生驱动可以用 `--emit-lib --runtime-from-source --no-fast-alloc -o libfoo.a`。每个归档私有化运行时与析构表，避免跨模块误解对象类型编号。模块边界使用 C ABI，由创建资源的模块负责释放。该模式要求运行时源码可用且没有类型遮蔽。省略 `--runtime-from-source` 时静态库仍由宿主提供运行时。

编译器优先从 `$ZAN_RUNTIME_SRC` 查找运行时源码，然后查找编译器及工作目录附近的 `runtime/` 或 `src/runtime`。缺少源码时发出 `D0020`，用户的全局类型遮蔽运行时使用的类型时发出 `D0021`。链接时若无法从源码生成所需模块会报错。缺少源码的部署可提前构建并指定 `--runtime-dir`。

在源码模式下，纯 Zan 运行时与程序编成同一个 LLVM 模块。运行时定义默认采用内部链接，供原生链接器 `--wrap` 使用的分配器入口保留外部链接。强定义优先于同名 `[Weak]` 回退（含 codegen 自发射的 `zan_backend_delegate_invoke`），LLVM 可跨运行时与应用内联和裁剪。运行时类型省去 vtable 和反射记录，crash 的 `[ModuleInitializer]` 仅在程序需要 IO/async 时保留。编译器还会将 `MirCodegen` 已可直接写入静态 `.data` 段的常量标量静态初值（不含非零指针型）在 `@main` 入口静默省略，避免覆盖 MinGW CRT 预初始化 wrapper 状态（如 `ZanMemRuntime.s_fls`）；同时 MIR `ArcNeutralCallPass` 消除无释放函数链中参数借用字段的冗余 ARC retain/release，字符串判等发射 `streq.ptreq` 指针同址快路径并对只读串运行时函数标注只读属性。Windows/Linux/macOS 原生桌面可执行文件的 `CoreEh` 线程异常状态块统一使用原生 TLS 缓存与线程退出停靠链表（不立即归还分配器）。系统库、原生驱动及 `libzancrypto.a`（由 `src/accel/*.zan` 生成）照常链接；`zan_embed_*` 与 `zan_inflate*` 同口触发 inflate 运行时按需拉入。

各运行时文件组沿用预编译配置。`--checked` 和 `-g` 的默认整数溢出检查适用于应用代码，编入的内核运行时沿用预编译时的算术默认值，显式 `checked` 块仍生效。Core 保留运行时检查，IO 多 worker 版使用 `-O2 -DZAN_CO_DRIVER`，inflate 使用 `-O2`，timer/crash/sync/file/decimal 使用 `-Os`。除 Core 外沿用 `--no-runtime-checks`。`-Os` 组的函数打 `optsize`，`-O2` 组省去该属性。目标支持且启用 `--fast-alloc` 时加入 slab 分配器（`SmallSlow`/`BuildClassesLocked`/`EnsureClasses` 与 `CoreMem.GuardFail`/`Panic*` 标记 `[Cold]`/`[NoInline]` 隔离出热路径）。源码模式以单模块出码，省去 codegen unit 分片。

#### 移动端打包（APK / IPA / HAP，纯 Zan 实现于 `src/compiler/Packaging`）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `--emit-apk <f>` | — | 要求 `--target android-x64`/`android-arm64`；按共享库链接（ld.lld：`crtbegin_so` + 程序 + `android_native_app_glue.o` + bionic/NDK 系统库，`main` 保持动态导出），运行时从源码编入；写 `lib/<abi>/libmain.so`（STORE，16 KiB 对齐）、二进制 AXML 补丁后的 `AndroidManifest.xml`、`resources.arsc`（STORE，4 字节对齐）、`classes.dex`、图标、`assets/`；原生 APK Signature Scheme v2（ECDSA P-256 + SHA-256，自签 `CN=Zan Debug` 证书）；签名失败保留 `<f>.unsigned` 并报 `K0002` |
| `--target android-arm64\|android-x64`（不带 `--emit-apk`） | — | 可执行文件同样由 ld.lld 对 `toolchain/android-*` 链接（运行时从源码编入）：没有原生库导入时静态链接（`crtbegin_static.o` + `libc.a`），否则动态 PIE（`crtbegin_dynamic.o`，解释器 `/system/bin/linker64`）；`--emit-lib -o x.so` 链共享库。Android 上线程局部变量一律走 emutls（`__emutls_get_address`），不依赖 API 29+ 的 ELF TLS |
| `--apk-package <id>` | `zan.proj` `androidPackage`，否则 `dev.zan.<名>` | 应用 ID |
| `--apk-label <name>` | `zan.proj` `androidLabel`，否则入口名 | 应用名称（UTF-8） |
| `--android-permission <p>` | 可重复；并入 `zan.proj` `androidPermissions` | 权限（裸名自动补 `android.permission.`） |
| `--apk-assets <dir>` | 无 | 打进 `assets/` 的目录（附 `.zan_apk_assets.lst` / `.zan_apk_stamp`） |
| `zan.proj` `androidVersionCode` / `androidVersionName` / `androidMinSdk` | 壳默认 | 改写清单 `versionCode`/`versionName`/`minSdkVersion`（minSdk ≥ 24） |
| `--emit-ipa <f>` / `-o <f>.ipa` | — | 要求 `--target ios-arm64`、可执行文件；写 `Payload/<名>.app/`：二进制（0755）、`Info.plist`（含 `CADisableMinimumFrameDurationOnPhone`）、`PkgInfo`、12 个图标名 + `iTunesArtwork`、`assets/`；不签名（需自行 codesign / 重签） |
| `--ipa-bundle-id <id>` | `dev.zan.<名>` | CFBundleIdentifier |
| `--ipa-name <name>` | 输出文件名 | `.app` 名与显示名 |
| `--icon <png\|ico>` | 工程根 `assets/icon.png`、`assets/icon.ico`、`icon.png`、`icon.ico`，再内建图标 | IPA 图标（ICO 取最宽的 PNG 帧）；`--emit-hap` 也用它（无项目图标时再取 hap 壳的 `resources/base/media/icon.png`，最后内建 `zan_ios_icon.png`）；APK 也按同一解析，找不到时用壳自带图标 |
| `--emit-hap <f>` / `-o <f>.hap` | — | 要求 `--target ohos-arm64`/`ohos-x64`；按共享库链接（ld.lld 对 `toolchain/ohos-*`：`-shared`、`-soname libentry.so`、静态 `libc++abi.a`/`libunwind.a`/compiler-rt 并 `--exclude-libs ALL`，libc 符号留给设备 musl，另生成只含 `DT_SONAME libc.so` 的空壳 DSO 记下 `NEEDED libc.so`），运行时从源码编入；`Gui.Platform.Ohos.OhosHost.Boot` 经 `.init_array` 在 dlopen 期调 `napi_module_register` 自注册 NAPI 模块 `entry`。HAP 内容：`ets/modules.abc`（取自 hap 壳，见 `toolchain/hap-shell/README.md`）、`libs/<abi>/libentry.so` 与驱动库（STORE，16 KiB 对齐，`compressNativeLibs: false`）、`resources/base/media/{app_icon,icon,startIcon}.png`、`resources/base/profile/main_pages.json`（`pages/Index`）、`resources/rawfile/`（入口目录或其上级的 `assets/`）、restool 格式 `resources.index`、编译后 `module.json`（`app` + `module`，`$string:`/`$media:` 已解析出 `*Id`，EntryAbility + `entity.system.home` skill，API 12）、`pack.info`。找不到 `ets/modules.abc` 时照样输出并报 `K0003`；签名不是原生的：只在设置 `ZAN_OHOS_HAP_SIGN_TOOL`（见 §4）时调 hap-sign-tool，否则输出未签名 HAP 并报 `K0003`。`--emit-lib -o x.so --target ohos-*` 走同一条共享库链接，可执行文件全静态链接（`crt1.o` + `libc.a`） |
| `--hap-bundle-name <id>` | `zan.proj` `ohosBundleName`，否则 `dev.zan.<名>`（小写） | bundleName（7..128 字符、反向域名） |
| `--hap-label <name>` | `zan.proj` `ohosLabel`，否则入口名 | 应用 / EntryAbility 显示名 |
| `--ohos-permission <p>` | 可重复；并入 `zan.proj` `ohosPermissions` | `module.requestPermissions`（裸名自动补 `ohos.permission.`） |
| `zan.proj` `ohosVersionCode` / `ohosVersionName` | `1000000` / `1.0.0` | `app.versionCode` / `versionName` |

#### WASM 多平台与小游戏/小程序打包（`--wasm-platform`，纯 Zan 实现于 `src/compiler/Driver/WasmPostLink.zan`）
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `--wasm-platform <p>` | — | 要求 `--target wasm32` 或 `wasm32-wasi` 可执行模式；支持 `web`、`wx-minigame`、`wx-miniprogram`、`tt-minigame`、`tt-miniprogram`。自动注入编译期宏 `ZAN_WASM_PLATFORM`、`ZAN_PLATFORM_<UPPER>` 及 `ZAN_MINIGAME` / `ZAN_MINIPROGRAM`。`-o` 为平台独立输出目录（若以 `.wasm` 结尾则取其父目录，缺省 `dist/<platform>`）。按平台生成壳配置、页面/入口文件（微信 `.wxml`/`.wxss`、抖音 `.ttml`/`.ttss`、小游戏 `game.js`/`game.json`、浏览器 `index.html`）并打包运行时桥 `zan-platform-bridge.js`。小游戏/小程序优先调用 `PATH` 上的 `brotli -q 11` 压缩为 `app.wasm.br` 并删除未压缩 `app.wasm`（缺 `brotli` 时保留 `app.wasm` 并发 `K0003`）；打包后自动校验主包体积，小程序超 **2 MB** 或小游戏超 **4 MB** 时发 `K0003`，打包失败报 `K0002` |
| `--remote-asset <src[=alias]>` | 可重复；并入 `zan.proj` `wasmRemoteAssets`（逗号分隔） | 将大资源文件或目录从主包分离到 CDN 暂存目录，不内嵌进 `.wasm`，并生成 `manifest.json`（含 `version`、`platform`、`assets: [{ name, mount, size, sha256 }]`）。小游戏/小程序传了远程资源但未配 `--cdn-base` 时发 `K0003` |
| `--cdn-base <url>` | `zan.proj` `wasmCdnBase`；`web` 有远程资源时默认 `./cdn` | 远程资源根 URL；运行时桥按此地址拉取 `manifest.json` 与资源文件，经 SHA-256 校验后缓存在本地（小游戏/小程序写 `USER_DATA_PATH/zan_cache`）并透明挂载进 WASI MemFs |
| `--cdn-out <dir>` | `web` 默认 `<out>/cdn`；小游戏/小程序默认 `<out>/../cdn` | CDN 暂存输出目录（小游戏/小程序默认落在主包目录之外，便于单独上传 CDN） |
| `--wasm-appid <id>` | `zan.proj` `wxMiniGameAppId` / `wxMiniProgramAppId` / `ttMiniGameAppId` / `ttMiniProgramAppId` / `wasmAppId` | 平台 AppID，写入 `project.config.json` 与运行时配置 |
| `--wasm-auth-url <url>` | `zan.proj` `wasmAuthUrl` | 业务后端登录凭证换取接口；小游戏/小程序启动时由 `zan-platform-bridge.js` 调用 `wx.login` / `tt.login`（并在配置了该地址时换取 `token`/`openid`），将 `ZAN_PLATFORM`、`ZAN_APPID`、`ZAN_VERSION`、`ZAN_CDN_BASE`、`ZAN_AUTH_CODE`、`ZAN_AUTH_TOKEN`、`ZAN_OPENID` 注入 WASI `env` 供 `Environment.GetEnvironmentVariable(...)` 读取 |
| `--wasm-title <name>` | `zan.proj` `wasmTitle`，否则入口文件名 | 页面/小程序显示标题 |
| `--wasm-orientation <dir>` | `zan.proj` `wasmOrientation`，默认 `landscape` | 小游戏屏幕方向：`landscape` \| `portrait` |
| `--wasm-version <ver>` | `zan.proj` `wasmVersion`，默认 `1.0.0` | 发布与资源清单版本号 |

```bash
# 微信小游戏（主包仅含代码 + 壳；大资源自动分离到 build/cdn 并生成 manifest.json）
build/zanc src --auto-stdlib --target wasm32 --publish \
  --wasm-platform wx-minigame --wasm-appid <wx_appid> \
  --cdn-base <https_cdn_url> --wasm-auth-url <https_auth_url> \
  --remote-asset assets.pak -o build/wx-minigame

# 浏览器独立发布包（远程资源默认落在 build/web/cdn，--cdn-base 默认 ./cdn）
build/zanc src --auto-stdlib --target wasm32 --publish \
  --wasm-platform web --remote-asset assets.pak -o build/web
```

#### AI 原生开发体验与诊断工具
| 参数 | 取值 / 默认 | 说明 |
|---|---|---|
| `--diag-format <fmt>` | `text` | 诊断输出格式：`text` \| `json` \| `sarif` |
| `--check-only` | 关 | 仅运行词法 + 语法 + 语义 + MIR 校验（跳过 LLVM 出码与链接） |
| `--emit-api-json <path>` | — | 输出确定性 JSON API 与依赖图（`-` 输出到 stdout） |
| `--emit-deps <path>` | — | 语义检查通过后写出拉入过滤后实际加载的源文件，每行一个绝对路径，跳过合成源。支持 `--check-only`，常规编译继续生成产物。无法写入时向 stderr 报错，编译继续 |
| `--strict-ai` | 关 | 开启编译期 AI 代码质量与架构门禁（`A9001`–`A9006`） |
| `--check-capabilities` | `--publish`/`--release` 自动启用 | 静态推导调用图能力（`Net`/`File`/`Process`/`Registry`/`Clipboard`/`Native`），校验「推导 ⊆ 清单声明」（`zan.proj`/`zan.pkg`/`zan.json` `capabilities`），越权报 `S0133`（S7）。**入口工程必须声明 `capabilities`**；已声明该字段的依赖包按自身声明进一步限权。未声明的依赖包没有独立额度：入口工程可达路径上推导到的能力并入入口工程声明校验，不能靠漏写字段绕过 |
| `--strict-bounds` / `--no-strict-bounds` | `--publish`/`--release` 开，其余关 | 将可证明的越界由 `S0204` 升为 `S0205`。涵盖已知长度、负下标以及部分分支和循环边界，支持数组、字符串和部分容器。未知长度、值可变、窄化转换或多维数组可能无法证明。 |
| `--strict-arithmetic` / `--no-strict-arithmetic` | `--publish`/`--release` 开，其余关 | 对可证明的整数除零、取余除数为零和 `checked` 整数溢出，若当前函数内无法确认有匹配的异常处理器，将 `W2213` 升为 `E3111`。不改变运行时 `--checked` 设置。 |
| `--strict-tasks` / `--no-strict-tasks` | `--publish`/`--release` 开，其余关 | 对丢弃任务、未使用或仅轮询的任务以及存入 `List<long>` 的临时任务句柄，将 `W2214` 升为 `E3114`。与异常类型和 `--strict-throws` 开关独立。 |
| `--strict-throws` / `--no-strict-throws` | `--publish`/`--release` 开，其余关 | 用户代码显式抛出的类对象能沿调用链逃出 `Main` 时，将 `W2216` 升为 `E3113`。可单独启用，不影响 `Parse` 和字符串检查。 |
| `--strict-string-throws` / `--no-strict-string-throws` | `--publish`/`--release` 开，其余关 | 将可能沿直接调用和可追踪的任务等待传播到 `Main` 的字符串抛出从 `W2215` 升为 `E3112`。仅有回调等不确定调用路径时保留告警。 |
| `--strict-parse` / `--no-strict-parse` | `--publish`/`--release` 开，其余关 | 对 `Int32/Int64/Single/Double/Boolean/DateTime.Parse(string)`（含 `int` 等别名）和 `new Guid(string)`，沿直接调用、同步委托、构造函数和可追踪的任务等待检查 `FormatException` 与整数 `OverflowException`。可能传到 `Main` 的风险由 `W2212` 升为 `E3110`。`--no-strict-parse` 将其保留为告警。 |
| `--strict-sendable` / `--no-strict-sendable` | `--publish`/`--release` 开，其余关 | 把 S16 跨线程共享诊断从告警 `W2210` 升级为错误 `E3107`（编译直接失败）；S19 UI 线程归属违规同步从 `W2211` 升为 `E3109`。默认告警只保留给非发布构建；发布档必须显式 `--no-strict-sendable` 才降级。规则见 `docs/DIAGNOSTIC_CODES.md` W2210 与 `docs/ZAN_STANDARD.md` §4.1 |
| `--strict-null` / `--no-strict-null` | `--publish`/`--release` 开，其余关 | 用户代码里未标注的引用类型视为**非空**：字面 `null` 或未经空检查收窄的 `T?` 流入非空局部变量、字段/属性、参数或返回值，以及对未收窄 `T?` 的解引用，一律报错误 `E3108`。非发布构建默认只有 `T?` 值触发告警 `S0203`/`S0202`，字面 `null` 照旧合法。`stdlib` 与 `packages` 不受影响。规则见 `docs/ZAN_STANDARD.md` §2.3 |
| `--cache-dir <dir>` | — | 在 `<dir>` 启用基于内容哈希的增量目标文件缓存 |
| `--codegen-units <n>` | `0`（自动） | 可执行文件的并行 LLVM 代码生成单元数：`0` 按 MIR 规模自动（约每 4 万条 MIR 指令一个单元，最多 8 个；小程序仍为单单元），`1` 关闭，`N` 固定 N 个（≤64）。所有函数声明完成后 fork N 个子进程，各自完整降级但只保留自己的函数体，独立跑优化与出码，最后一起链接。产物只取决于程序和单元数，与核数无关（可复现）。仅限 POSIX 宿主、非 Windows/WASM 目标的可执行文件；`-g`、`--emit-ll/bc`、`-c`、`--cache-dir`、`--embed` 及带 `[Alias]` 的程序自动退回单单元 |
| `--emit-mir [path]` | — | 导出可读 MIR 反汇编（默认 stdout 或写入 `<path>`） |
| `--emit-ll <path>` | — | 写出诊断用 LLVM IR 转储 |
| `--timings`, `--time` | 关 | 打印各编译阶段耗时与输出二进制大小 |
| `--verbose`, `-v` | 关 | 打印编译阶段、加载文件、耗时与完整链接命令行 |
| `--quiet`, `-q` | 关 | 静默非错误进度输出（驱动拷贝提示等） |
| `--version` / `--help`, `-h` | — | 打印编译器版本或帮助信息 |

可在 CI 运行 `zanc src --auto-stdlib --check-only --publish` 提前检查参数解析。
比如 `Main` 调用 `ReadPort`，后者执行 `int.Parse(value)`，调用点只捕获 `FormatException` 时，
编译器会在解析处指出尚未处理的 `OverflowException`。建议使用 `int.TryParse(value, out port)`，
失败时拒绝本次输入，成功后再校验端口范围。合法的字符串字面量不触发此诊断。

检查按静态调用关系保守推断。条件 `catch` 可能不匹配，`throw;` 或直接 `throw e;` 可能把异常继续传出。
回调注册点外层的 `try` 无法保证覆盖稍后执行的回调。对未能确认调用路径的代码（包括委托、等待位置未知的异步方法、
字段初始化和属性访问器），未在本地处理的风险保留为 `W2212`，可用 `--deny-warnings` 将所有告警视为错误。
该检查不推断任意字符串校验逻辑、动态派发目标或自定义 `Parse` 的抛异常行为。

### 发布前检查和运行时监测

`--check-only --publish` 也检查越界、整数运算和可能未释放的 `IDisposable` 局部变量（`W2203`）。
`W2203` 按每次 `new` 跟踪正常返回和循环回边。覆盖变量或将它清空后，关闭新对象不能释放旧对象。
保留旧引用并通过它释放，或将所有权转交给字段、返回值等，可消除相应告警。分支分析有上限，异常路径仍应使用 `using` 或 `finally` 保护。
算术和越界检查跟踪单次赋值的整数常量、保值转换以及部分加减乘除和取余表达式。
例如 `1 % (2 / 3)` 的模数为零，长度为 5 的数组访问 `a[2 * 3]` 越界。求值遇到除零、溢出或无法确认保值的转换时停止推断后续结果。
`checked` 中可检查有符号加、减、乘、取负和最小值除以 `-1` 等溢出，也检查部分整数窄化转换。

严格算术检查按运算位置判断当前函数内是否有匹配的处理器。整数除零和取余除数为零对应 `DivideByZeroException`，
`checked` 溢出对应 `OverflowException`。例如 `catch (DivideByZeroException)` 无法处理 `checked` 中的 `int.MinValue / -1`。
`finally`、`using` 和 `lock` 的清理不能单独接住异常。`when (true)` 无条件匹配，`when (false)` 跳过，其他过滤条件按可能拒绝处理。
`catch (object)` 和无类型 `catch` 也会执行 `when`。过滤条件返回假时，后续处理器继续匹配原异常。
如果过滤函数自身抛出的异常未在函数内处理，该异常会经过 `finally` 向外传播。
直接重抛后仍可由外层 `catch` 处理。即使异常被接住，编译器仍用 `W2213` 提醒该运算会失败。
调用者的 `try` 不会降低被调用函数内已证明的算术错误等级。动态输入仍须在计算前校验范围与除数。

`throw "文本"` 无法被 `catch (Exception)` 捕获。普通编译会对可能逃逸的字符串报告 `W2215`。
发布编译对能沿直接调用或可追踪的任务等待传播到入口的路径报 `E3112`。延后执行的回调仍要在实际调用处捕获，注册时的 `try` 无法保护后续执行。
优先改抛异常对象。需要兼容已有接口时，用 `catch (string text)` 或无类型 `catch` 处理。

`throw new BadInput()` 或 `throw error` 会按表达式的静态类类型检查。若 `BadInput` 派生自 `InputError`，
`catch (InputError)` 可以处理它，捕获其他派生类则不能。带 `when` 的处理器可能拒绝异常，需考虑后续处理器。
`throw;` 和直接 `throw e;` 重抛捕获变量时沿用原始异常类型，外层仍可捕获它。`catch` 和 `finally` 里新抛出的异常单独检查。

对能从 `Main` 追踪到的未处理抛出，普通编译报 `W2216`，发布编译报 `E3113`。仅能追踪到延后执行的回调时保留告警，
在事件回调或请求处理器内部捕获并返回本次操作的错误。可用 `--deny-warnings` 让告警也阻止发布。
检查按可能的分支合并，不推断每次传入的参数值。没有已知调用者的普通方法、无法确定实现的动态分派、仅在依赖包内部产生的异常和原生故障可能不在检查范围内。

对 `IReader reader = new InputReader()` 或 `Stage stage = new Handler()` 这类局部变量，检查器跟踪能确定的非泛型类实例。
通过接口或虚方法调用时，检查实际实现中的解析、显式抛出、任务和回调。若 `reader.Fetch()` 返回异步任务，应在等待处捕获任务异常。
同一代码块内顺序更换实例后，已复制的局部变量和已保存的 `reader.Read` 委托仍指向原对象。
分支或循环内改写外层变量、通过 `ref` 或 `out` 传出、闭包读取可变接收者时，具体实现可能无法确定。请求和事件边界仍需自行处理异常。

把实例传给可静态确定的用户方法、扩展方法或构造函数时，检查器会沿未改写的接口和基类参数继续追踪，包括局部副本、多层转发和递归调用。
例如 `Load(IReader reader)` 返回 `reader.Fetch()` 时，`Load(new Remote())` 与 `Load(new Cache())` 分别使用各自实现和调用处的捕获范围。
若 `Fetch()` 在返回任务前同步抛错，应在调用 `Load` 时捕获。若返回的任务执行失败，应在等待任务时捕获。
对重新赋值或通过 `ref`、`out` 传出的形参，不再假定它仍指向传入的实例。

对于私有或只读的接口、基类字段，检查器支持声明处直接 `new`，以及构造函数中直接赋给字段的 `new` 或未改写的参数。
例如构造函数执行 `this.reader = reader` 后，`new Service(new Remote())` 和 `new Service(new Local())` 的实例方法分别按各自的 `reader` 检查。
将服务对象传入未改写的具体类参数时，也可继续跟踪其字段。保存的方法委托和已创建的任务保留原实例的依赖。
构造时的 `try` 只能保护构造期间执行的代码。后续请求仍需在调用或等待处捕获异常。
存在其他写入、条件赋值、运行时容器解析等情况时，检查器可能无法确定字段的具体实现。

如果同步工厂或属性 getter 直接返回一个实例、未改写的参数或稳定字段，检查器会沿返回值继续跟踪实际实现。
例如 `Build(new Remote()).Reader.Read(text)` 和 `Build(new Local()).Reader.Read(text)` 分别按各自注入的对象检查。
支持表达式体和单个 `return`，返回前可以用局部变量保存中间结果。展开次数有上限，多分支、递归、泛型或虚工厂等情况可能无法确定返回对象。

用户代码中能静态确定的普通属性按读取和写入分别检查。`input.Value = 1` 只执行 setter，`input.Value += 1` 会执行 getter 和 setter。
对于 `Task<int> pending = input.Pending`，getter 同步抛出的异常需在读取时捕获，返回任务的异常需在 `await pending` 等等待处捕获。

自定义索引器按下标类型和参数个数选中的重载检查。`input[key] = 1` 只检查写入访问器，`input[key] += 1` 同时检查读取和写入访问器。
对于 `op_index` 和 `op_index_set`，检查器按实际绑定的方法跟踪读写。下标参数或简单赋值传入的 `value` 是接口或基类时，能确定具体实现的调用会按各自的捕获范围检查。
属性和索引器返回的任务也要处理。直接丢弃、保存后未使用或仅查询 `IsCompleted` 会触发 `W2214`，发布时默认报 `E3114`。读取普通任务数组的已有元素本身不会触发该诊断。
接口属性、虚属性、动态选择的索引器或容器中的对象仍可能无法静态确定，需要在请求或事件边界处理异常。

局部同步委托从声明和同一代码块内的顺序赋值追踪到调用处。直接执行 `onInput(value)` 时，检查调用处的捕获范围。
可静态确定的用户方法和构造函数接收同步委托时，按每次传入的实参分别追踪调用、转发和异常处理。异步方法内部执行同步委托时，调用方需在等待处处理异常。
`Func<string, int> read = int.Parse` 也受检查。直接调用 `read("42")` 能判断字面量合法，交给其他方法执行时按未知输入检查。
仅把 `onInput` 交给框架登记时，登记处的 `try` 无法保护后续事件。分支内改写外层变量或通过 `ref`、`out` 传出时，原绑定按未知调用者处理。

`new Guid(input)` 在格式错误时抛出 `FormatException`。处理外部输入可用 `Guid.TryParse(input, out id)`，成功时返回规范小写 GUID，失败时返回 `false` 并将 `id` 设为 `null`。
它和构造器都接受带连字符的 36 字符形式、32 位十六进制形式以及成对的花括号或圆括号。原有 `Guid.Parse` 仍只接受规范的 36 字符形式，失败返回 `null`。

返回 `Task` 或 `Task<T>` 的函数不能转换为返回 `void` 的委托，否则调用者会丢失任务及其异常。
这项类型检查对普通和发布编译都生效。异步回调应使用 `Func<Task>`、`Func<Task<T>>` 或匹配的异步委托，在调用点等待并处理失败。

对返回任务的委托，编译器分别检查调用和等待两个位置。以 `Task<int> pending = read()` 为例，
同步工厂在返回任务前抛出的异常需要在 `read()` 处处理，异步任务的失败需要在 `await pending`、`pending.Wait()` 或 `pending.Result` 处处理。
异步 lambda 在首次挂起前抛出的异常也由返回的任务携带。检查会沿局部委托副本和可静态确定的用户方法参数转发，
包括作为扩展方法接收者的任务或委托。`task.ReadValue()` 与 `Extensions.ReadValue(task)` 按同一形参检查。

同一代码块内执行 `Func<Task<int>> saved = read; read = next;` 后，`saved()` 和此前已创建的任务仍对应旧实现，
之后的 `read()` 对应新实现。条件表达式绑定的多个候选分别检查。闭包捕获后被改写的委托、仅登记或传出后去向未知的委托保留告警。

`E3110`、`E3112` 和 `E3113` 按 `await`、`Wait()`、`Result` 或 `Result()` 所在位置判断异常能否被捕获。
检查覆盖直接等待、声明时初始化且未改写的 `Task` 局部变量及其局部别名、内建 `Task.Run` 和任意数量任务的 `Task.WhenAll`。
同步的 `Task.WaitAll` 在内部捕获各任务的原始异常，调用方可用 `catch (AggregateException)` 处理汇总异常。创建实参时的同步异常仍按调用位置检查。
例如 `Task<int> pending = Task.Run(Read(input))` 中 `Read` 的异步失败可由包住 `await pending` 的 `try` 捕获。
若把 `int.Parse(input)` 写在创建任务的实参中，解析会在创建时执行，稍后等待时的 `try` 无法保护它。

`Task.WhenAll` 接收 `Task[]` 或 `List<Task>` 时，检查器也会追踪能确定的成员，包括直接初始化、
局部数组下标赋值、一次循环填充新数组和局部列表的 `Add`。例如 `jobs.Add(Task.Run(Read(input)))`
之后只用 `catch (FormatException)` 保护 `await Task.WhenAll(jobs)`，若 `Read` 调用 `int.Parse(input)`，
仍会报告可能逃逸的 `OverflowException`。如果写成 `jobs.Add(Task.Delay(int.Parse(input)))`，则要在添加时处理解析失败。

检查以调用 `WhenAll` 时能确定的成员为准。不要在等待完成前修改集合。
被覆盖、清空、在等待之后才追加的任务没有从这次等待获得保护。集合传给未知代码、通过别名修改、
分支写入或多次动态下标写入使成员无法确定时，未确认有处理器的风险保留告警。

`List<long>` 也可以存放任务句柄。检查器会从 `Task.Spawn`、`Task.Run` 或任务到 `long` 的转换追踪句柄，
包括未改写的局部别名、`Task.HandleToTask` 转换，以及通过 `Task` 或 `TaskJoin` 调用的 `WhenAll` 和 `WhenAny`。
普通整数不会因存入列表而被当成任务，`handles.Add(long.Parse(input))` 的失败仍在添加时发生。

直接使用 `Task.JoinNew` 时，检查器会追踪同一局部登记项上顺序执行的 `Task.JoinBind`，
并按 `Task.JoinWait` 或 `Task.JoinWaitOwned` 返回任务的实际等待点判断捕获范围。
取消登记不会处理子任务的异常。分支登记、转交登记项或无法确定等待者时，仍需检查告警。

`WhenAny(List<long>)` 可以传出子任务异常，必须在等待处处理。`WhenAny(Task[])` 只查询完成状态，
还要等待实际任务才能接收异常。`WhenAny` 已经有完成者时，其余任务的异常留给后续等待，仍需跟踪这些任务。
同一个任务可以有多个等待者。事件驱动的汇合各自持有异常引用，后续等待仍能捕获原异常。

局部声明 `long h = Task.Spawn(Read(input))` 或 `long h = Task.Run(Read(input))` 会把任务保留到当前作用域结束。
直接将临时任务传给 `List<long>.Add` 可能在登记等待之前丢失异常，普通编译会发出 `W2214`，发布编译默认报 `E3114`。
数字副本不会延长任务寿命。循环内声明的局部句柄只保留到当次迭代结束，跨迭代收集任务请用 `List<Task>` 等持有任务本身。
所有等待完成后再调用 `Task.Release`。已释放或失效的数值句柄无法恢复异常。

对于能静态绑定的用户方法，检查器会追踪返回的 `Task` 和按值传递的任务参数，包括局部别名和条件表达式。
例如 `Start(input)` 在返回任务前同步执行 `int.Parse(input)`，随后返回 `Task.Run(Read(input))`。
调用方应在调用 `Start` 时处理同步解析异常，在等待返回的任务时处理 `Read` 的失败。
若调用方把任务交给 `Observe(task)` 等待，检查器会把 `Observe` 内部的捕获范围与本次调用的捕获范围合并。
同一方法的其他调用独立判断。仅在返回任务的语句外加 `try` 无法捕获之后才观察到的任务失败。

任务形参被改写、局部任务在分支中被改写、经 `ref` 或 `out` 传递、放入无法追踪的集合或交给未知代码后，无法确认的异常路径保留告警。
检查器不追踪虚方法动态分派或扩展方法中的任务参数转交。

在 `async` 方法内，内建 `Task.Wait()`、`Result`、`Result()` 等待未完成的任务时会挂起当前协程，完成后继续执行或抛出任务异常。
在普通 `lock` 内使用这些等待操作会报 `S0131`，请将等待移出锁，或使用 `AsyncLock`。同步方法中的这些操作仍会阻塞。

直接丢弃异步调用的结果会触发 `W2214`，包括同步回调块中的 `() => { ReadAsync(input); }`。外层的 `try` 无法捕获任务稍后产生的失败。
局部任务或可追踪的句柄从未使用、只查询完成状态、只取消或释放时也会触发该诊断。`--strict-tasks` 将它升级为 `E3114`，发布档默认启用。
同一声明块内顺序执行的直接赋值会分别检查赋值前后的任务。复制局部变量、对已有任务调用 `Task.Run` 或 `Task.Spawn`、用 `Task.HandleToTask` 取回局部句柄所指的任务，都不会产生第二个需要等待的任务。
例如 `Task<int> old = pending; pending = ReadAsync(next);` 之后，等待 `pending` 只能观察新任务，还应通过 `old` 等待原任务并处理失败。
在请求、作业或界面回调内 `await` 并处理失败，或把任务交给会等待和记录结果的管理者。
编译器无法证明管理者一定会等待任务。`Task.Spawn` 返回的数值句柄也需要自行跟踪。

### 常驻循环的异常边界

异常传出同步或异步 `Main` 时，运行时报告未捕获异常并以退出码 1 结束进程。此时调用栈已经展开，无法回到原来的循环继续执行。
在常驻循环内按单项设置边界。已知参数错误优先采用 `TryParse` 或捕获具体异常，按业务约定返回失败。
对仍可能抛错的用户回调，可用 `System.Threading.TaskScheduler` 保护本次调用。

```zan
// 同步事件在当前线程执行，不切换 UI 线程。
bool clicked = TaskScheduler.TryRun(onClick);
// 放在循环内，保护创建任务和等待完成两个阶段。
bool completed = await TaskScheduler.TryRunAsync(() => ProcessAsync(item));
```

回调正常结束返回 `true`，异常时上报并返回 `false`。传入空委托返回 `false`，工厂返回空任务按失败上报。
外层仍须在 `finally` 释放本次资源，并决定如何响应或终止本次操作。不要自动重跑有副作用的回调。
未等待的子任务、其他线程的工作和原生内存故障不在本次调用的保护范围内。整个 `Main` 只包一次也无法恢复已经退出的分发循环。

独立的后台协程可用 `System.Threading.TaskScheduler.StartBackground(() => RefreshAsync(input))`，其中 `RefreshAsync` 返回 `Task`。
调度器在后台调用委托并等待它返回的任务。创建任务时的同步异常和等待时的异步异常都会上报。普通同步工作可用 `TaskScheduler.RunSafe(Action)` 在独立线程执行。
这两个入口都适用跨线程共享和 UI 线程检查，更新控件需通过 `Dispatcher.Post` 或 `App.Post`。需要取得结果、取消或在停机前确认完成时，调用方应保留并等待任务。调度器不会自动重启失败的任务。

- `Thread.Start`、`Timer`、取消通知及上述调度器入口的回调异常进入 `System.Threading.TaskScheduler`。
  用 `AddUnobservedTaskException` 注册监控处理器，记录后调用 `args.SetObserved()`。采集进程累计值
  `PublishedExceptionCount`（分发次数）、`UnobservedExceptionCount`（没有处理器确认）和 `HandlerFailureCount`（处理器自身失败次数），
  按增量告警。同线程处理器嵌套上报会计入上报和未确认次数，跳过递归分发。进程首次未确认时向标准错误写固定提示，不输出异常原文。
  确认上报不会将失败改判为成功。普通 Task 中仅保存在任务帧内的异常不计入这些数字。
- 网络、文件和数据库操作在请求或作业边界设置超时，区分输入错误、取消和依赖故障，记录失败率、超时和资源占用趋势。
  监控服务定期验证真实请求是否能完成，桌面程序可监测主循环是否继续处理事件。
- 启用 `ZAN_CRASH_FORMAT=json` 并将 `ZAN_CRASH_JSON` 指向进程独占、可写的文件，收集 `zan-crash-v1` 报告。
  `System.Diagnostics.CrashReporter.RecordInputFrame` 可记录最近操作的编号和简短标签，避免写入请求正文或凭据。
  未捕获异常仍可能终止进程，内存耗尽或系统强制终止也可能来不及写报告。服务另需外部存活检查、退出码告警和有退避的自动重启。

### 注册统一异常处理器

在 `using System.Threading;` 的程序启动时注册一次。框架在隔离单次失败后同步通知处理器。
以下示例只写入框架来源和请求编号。应用自己调用 `Report` 时也应使用固定来源。

```zan
UnhandledExceptionHandler observer = (sender, e) => {
    Console.ErrorWriteLine(e.Source + " request=" + Convert.ToString(e.RequestId));
    e.Handled = true;
};
ExceptionManager.OnUnhandled(observer);
// 运行应用，等待在途工作完成。卸载或停止时退订同一委托。
ExceptionManager.RemoveUnhandled(observer);
```

| 入口 | `Source` 示例 | 失败后的行为 |
|---|---|---|
| 桌面窗口 | `gui.event`、`gui.frame`、`gui.post`、`gui.tick`、`gui.close.request` | 记录帧错误，隔离回调，保留后续事件 |
| Web | `web.request`、`web.after`、`web.diagnostics` | 按原有约定构造错误响应或保留已生成的响应。受控 `ApiError` 的状态码低于 500 时跳过请求异常通知 |
| MVC | `mvc.rollback`、`mvc.cleanup` | 单独报告次生错误，保留原错误或已提交的结果 |
| 服务宿主 | `hosting.start`、`hosting.execute`、`hosting.stop` | 保留失败计数，继续其他服务或下一轮。正常返回 `false` 不触发异常事件 |
| 调度器 | `task`、`task.callback`、`task.async`、`thread`、`timer`、`cancellation` | 保留原任务观察器，工作失败仍返回失败，线程体失败后结束该线程 |

`ThreadId` 是上报线程的编号。`RequestId` 在没有请求跟踪时为 0。Web 和 MVC 只提供固定分类和编号，
不向订阅者传递请求对象或原始异常。其他入口的 `Exception` 可能含有业务数据，请勿直接输出消息。
同一委托重复注册只生效一次。每次派发使用一份订阅快照，退订影响后续派发。
不同线程可能同时调用处理器，处理器需线程安全且快速返回。避免阻塞、等待网络和直接操作 UI。

成功记录后设置 `Handled = true` 可关闭本次默认诊断。处理器抛错时本次确认无效，后续处理器仍会收到通知。
确认不会更改业务结果，也不会跳过调度器原有订阅者。自建循环可在单项 `catch` 中调用
`ExceptionManager.Report("import.row", failure)`，返回值表示处理器是否确认。
监测进程累计的 `ReportedCount`、`SuppressedCount`（同线程递归派发被抑制）和 `HandlerFailureCount`。
注册不会放宽发布检查，也无法恢复已经逃出 `Main` 的异常、被遗弃的任务或进程级故障。

## 9. 包管理器（zan-pm）

远程包仓库（`--registry https://...`）默认按安全链路校验：

- 传输只允许 HTTPS；`curl` 显式固定 `--proto =https --proto-redir =https`，重定向不得降到明文。
- 仓库索引 `<registry>/index.json` 必须附 detached 签名 `<registry>/index.json.sig`：
  P-256 / SHA-256，签名为 DER（或 base64 编码的 DER），签名覆盖原始索引字节。
- 必须用 `--registry-key <pem>` 固定信任的 P-256 公钥（`PUBLIC KEY` PEM，也接受
  `EC PUBLIC KEY`）。没有固定公钥、没有签名或验签失败都直接拒绝，不做回退。
- 索引中每个远程包的 `sha256`/`archiveSha256` 必填；下载后按该摘要校验。锁文件记录
  `archiveSha256`，恢复远程包时没有该字段直接报错，要求用新锁文件重新解析。
- 本地索引文件、本地包目录和 `.zan-packages`/内容寻址存储不走远程签名链路。

本地验证索引签名（无需构建/联网）：

```bash
zan-pm verify-index path/to/index.json --registry-key registry.pub.pem [--signature index.json.sig]
```

仓库运营方可用 OpenSSL 生成 P-256 密钥并签名：

```bash
openssl ecparam -name prime256v1 -genkey -noout -out registry.key
openssl ec -in registry.key -pubout -out registry.pub.pem
openssl dgst -sha256 -sign registry.key -out index.json.sig.der index.json
openssl base64 -A -in index.json.sig.der -out index.json.sig
```
