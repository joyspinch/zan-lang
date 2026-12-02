# zan-lang 全仓根治 · 可执行任务清单（2026-12-01 架构重置）

> 维护原则：本清单只记当前欠账（未修缺陷与未开工任务）；闭账即移出台账，结论、测试证据与过程由 git 历史承担。**编号稳定不复用**（本重置自 `B-ID228` 起顺延）。
>
> **2026-12-01 战略重置（全仓深度审计定案）**：移出并归档历史分散台账（`B-ID170`~`B-ID227`，完整历史留存 git）；同日闭账移出 `B-ID228`（OHOS `zan_gui_present` GPU 直呈/回读修复与自举 `LinkExe` 非 MSVC `--icf=safe -O2 -s` 补齐）、`B-ID230`（`benchmarks/` 跨平台商用红线基准套件与首轮实测基线）、`B-ID231`（全仓唯一纯 Zan 对象/8B 静态串/数组/协程帧 ABI 定案 + `src/runtime/zan/` 落地 + `src/selfhost/irgen/irgen_abi.zan` + `pre-commit` C 宿主/旧 C 运行时硬锁）。即日起执行四大不可动摇的工程宪法：
> 1. **C 宿主正式冻结（`src/compiler/`）**：进入严格只读维护态，**禁止新增任何语法、标准特性、包钩子或新优化**，仅保留修复阻断 `gen0 -> gen1` 自举编译致命缺陷的最小维护；全部新能力与架构重建均以纯 Zan 自举编译器（`src/selfhost/`）为唯一主干，待自举达标后正式归档删除 `src/compiler/`。
> 2. **跨平台一等公民**：**Tier 1** = Windows (x64/arm64) + macOS (arm64/x64) + Linux (x64/arm64)；**Tier 2** = Android (arm64) + iOS (arm64) + OHOS (arm64/x64) + WASM/WebGL2。所有核心改建不得以“仅 Windows 通过”验收。
> 3. **AI 时代高性能商用红线**：`--publish` 体积门（CLI ≤ 20 KB、最小 HTTP ≤ 500 KB、最小 GUI ≤ 1.5 MB、IDE ≤ 3.5 MB）、性能门（HTTP 热路径 0 临时分配 / 对标 Go & Kestrel、2D 1,000 控件 < 4 ms 且 0 `glReadPixels`、3D 1,000 物体每帧托管分配 = 0 B）、正确性门（`zan check` 零泄漏 + `ZAN_STANDARD` S1~S33 机器可证明闭环）。
> 4. **C 驱动极薄化 + 纯算法三方库迁纯 Zan**：C/ObjC 层收口为 ~10~15K LOC 刀片级 OS/SDK 胶水；待 Layer 0/1 值类型零装箱与原生 SIMD 落地后，分批将纯算法三方 C 库（`nanosvg`、`stb_image`、`stb_vorbis`、`libwebp`）迁为按需裁剪的纯 Zan 包。
>
> 领账纪律：按批次自底向上推进，绝不在错位地基上继续叠包。领账改同路径前先 `git status` 查并发会话在飞文件，严禁触碰他人未提交路径。

---

## 批次 0 · 在飞（并发会话未提交；其他会话勿碰同文件）

- 领账修改前务必先 `git status --short` 核实并发会话在飞路径（当前含 `frontend/`、`packages/Zan.Game/`、`packages/Zan.Gui/`、`packages/Zan.Mvc/`、`src/drivers/gui/gui_gl_{backend,draw}.c` 等）。

---

## 批次 1 · M0 冻结先手与跨平台/体积零争议清债（无前置，立即可领）

- [ ] B-ID229 〔M0·死代码退役〕清退已被纯 Zan GPU 渲染器完全替代的 7,241 行死 C 引擎：① `src/drivers/game/`（`zan_game.c` + `zan_game.h`，5,667 LOC），迁移/更新唯一引用它的 `tests/runtime/gui_gl_3d_test.c`、`CMakeLists.txt:1427-1448` 与 `linker_cross.c:710`；② `src/drivers/gui/gui_gl_cad.c` + `gui_gl_cad_shaders.c`（1,574 LOC，待 `gui_gl_backend.c` 并发窗口空闲后摘除）。验收：全仓无 `zan_game.c`/`gui_gl_cad.c` 构建与链接引用，GUI/Game 回归全绿。

---

## 批次 2 · Layer 0 唯一宪法地基（根修·解锁全仓，最优先）

- [ ] B-ID232 〔根修·解锁 B-ID238/244/247〕包依赖图、命名空间归位与编译器脱钩：①（已完成：全仓 67 个 `zan.pkg` 显式 `[dependencies]` + `pre-commit` 强校验 + 跨平台 `GlobalStore` + `PackageDependencySolver` 回溯求解器）剩余将 `zan-pm` 拷树升级为内容寻址全局存储；② 彻底合并消除 `System.IO`/`System.Text`/`System.Diagnostics` 跨 `stdlib/` 与 `packages/` 同名撕裂，纠正 `Zan.Mvc`（`Zan.Web`）与 `Zan.Web`（`System.Web`）命名空间倒挂及 3 处 `Window` 同名碰撞，强制 `包名 = 根目录 = 命名空间前缀`；③ 清除自举编译器内所有业务框架特权钩子（`PropSpec`/`DocWireRelay`/`[Table]`/`*Controller`/`*Dao`/`this.<Name> -> <Name>Dao`/`Gui.Binding`/`zan.pkg catalog`），改由通用语言特性承接。
- [ ] B-ID233 〔根修·解锁 B-ID244/246〕`--publish` 发布体积底座收口：① 斩断全局反射元数据投毒链（禁止任意 `object.GetType()` 置位全程序 `refl_site_all` 与任意 `CreateInstance()` 生成全程序构造 Thunk，废除 `On[A-Z]*` 无差别保活，改为显式 `[Reflectable]` opt-in + 精确站点投影）；② `--publish` 默认剥离 `runtimeChecks` 的 `.zan` 源文件路径与报错常量串（保留显式 `--runtime-checks` 开关）；③ 拆散 `System.Web.WebApp` 巨石构造器（Sessions/RateLimiter/LockManager/ServerMetrics/RequestProfiler/LlmsTxt/Sitemap/TLS/HTTP2 全部改为按需中间件扩展注册）；④ 为 `libsqlite3.a`（1.76 MB）提供按需精简 profile（默认关闭未用 FTS5/RTREE）。

---

## 批次 3 · Layer 1 唯一生产自举编译器重建（Zan MIR + LLVM C-API）

- [ ] B-ID234 〔前置 B-ID231〕自举编译器接 LLVM C-API 后端（告别 30 MB 文本 `.ll` 与外调 `opt/llc`）：Phase 1 已落地（`src/selfhost/driver/llvm_capi.zan` + `main.zan` 跨 Win/macOS/Linux 动态加载 `LLVM-C.dll`/`libLLVM.dylib`/`libLLVM.so`，进程内完成 IR 解析、内化、NewPM 优化与原生 `.obj` 发射，零 `opt`/`llc` 子进程且 gen2 自举提速 ~20.7%）；剩余 Phase 2–3：内存中直接通过 `LLVMBuilder` 构建 Module/IR 告别文本 `.ll` 拼接、接入分区增量构建缓存、补齐与 C 宿主对等的全套体积与代码优化 Pass、直接链接共享预编译 Pure-Zan/C 运行时库并**彻底删除 `irgen_rt*.zan` 5,855 行手拼运行时 IR**。
- [ ] B-ID235 〔前置 B-ID231、B-ID234〕在自举编译器建立结构化 **Zan MIR**（CFG + SSA + 显式 Ownership/ARC/Effect 指令）：① 彻底废除 `irgen_opt.zan` 的文本行正则扫描与 `_setjmp/longjmp` + `40B @zlocal_arm` 堆链表 + `volatile alloca`；② 全量实现值类型 `struct` 默认栈/内联布局（废除 `Standalone structs are boxed in gen1`）、`$__Canon + __gctx` 与值类型单态化双路径、零开销 LLVM `Invoke/LandingPad` 异常；③ 在 MIR 上实现真正的跨基本块 ARC 消除、循环借用消除、逃逸栈提升与去虚化；④ 将前端/IR 里的上百处类型名/方法名硬编码特判（`Console`/`List`/`Convert` 等）全部收口为标准库 `[Intrinsic]` 声明。
- [ ] B-ID236 〔前置 B-ID235〕在 Zan MIR 上一次性干净落地 `ZAN_STANDARD` 剩余核心 AI 证明能力：S6 上下文感知安全插值（`SqlInterpolation`/`HtmlInterpolation`/`ArgvInterpolation`）、S7 包能力清单静态推导与 `--publish` 校验、S8 完整数据流可空引用分析、S9 零 UB 闭环、S14 结构化崩溃报告 + 运行时采样 Profiler（导出 pprof / Chrome Trace JSON）、S15 `IDisposable` 未释放告警、S16 零标注跨线程共享推导 + 非原子 RC 自动降级、S19 UI 线程归属推导、S25 `[Deterministic]` 命名空间效果检查、S28 确定性穷尽 `switch` 与配置表构建期校验、S29 `[FrameHot]`/`[ZeroAlloc]` 热路径隐性堆分配/RC 静态告警（附 fix-it）。
- [ ] B-ID237 〔前置 B-ID235〕工具链单一事实源统一与独立模块制品（`.zmod`）：将 `src/selfhost/` 前端、MIR 与符号查询封装为共享编译器库，统一 `zanc`、`zan-lsp`、`zan-dap`、`zan-fmt`、`zan-doc`、`zan-check`、`ZanIDE`（彻底消灭 3 套独立格式化器、无 AST 纯文本 `zandoc`、双轨 LSP/DAP 语义漂移与 `zan-check` 文本正则刮取）；建立独立模块编译与 `.zmod` 二进制元数据/IR 制品缓存，结束每次构建全仓源码拼接重编。
- [ ] B-ID238 〔前置 B-ID234~237〕**C 宿主正式退役里程碑**：纯 Zan 新自举编译器在 Windows / macOS / Linux 三端达成 `gen2 == gen3` 固定点、全仓（`stdlib` + 全部 `packages` + `ZanIDE`）编译全绿、全部 B-ID230 体积与性能红线达标后，正式归档删除 `src/compiler/` 与 C 版双轨工具（`src/lsp/`、`src/dap/`）。

---

## 批次 4 · Layer 2 高并发运行时与零拷贝 I/O 底座

- [ ] B-ID239 〔前置 B-ID231〕重构 M:N 协程调度器与跨平台异步 I/O 内核（Win/macOS/Linux 同步）：①②③④⑤已完成纯 Zan 核心（真无锁 Tokio 64 位 packed-head work-stealing deque、解除 16 核封顶至 256、消除后台池 1 ms 销毁震荡；6 级分层时间轮 64 槽位图 `O(1)` 插入/取消/下一超时 + `O(1)` 公共定时器 ID 哈希表 + S18 虚拟时钟钩子；Win64 IOCP 6 态原子状态机将 `WsaRecv`/`WinCancelIoEx` 移出 SRW 锁并防异步取消 `OVERLAPPED` UAF；POSIX `epoll`/`kqueue` 改无锁两级 256-slot 分块目录零 `realloc` 并删除 20 ms `fcntl` 全扫改精确 `RtoWaitMs`）；剩余：⑥ 协程任务树升级为 1-to-N 侵入式子链表（落地 S17 结构化并发）并补齐单线程确定性驱动（S18）。
- [ ] B-ID240 〔前置 B-ID239〕标准库同步原语零阻塞/零分配重构：已完成 `Channel<T>`/`BlockingQueue<T>` 2 次幂环形数组零拷贝与 ARC 槽清空、消除 `SignalAll` 惊群、`CancellationTokenSource.CancelAfter` 改挂 `Timer` 不派生辅助协程、`Timer.PumpBatch` 复用缓冲；剩余：区分协程感知 `AsyncLock` 与 OS `Mutex`（编译期禁止/告警跨 `await` 持 OS `lock` 防钉死 worker）、`Gate`/`AsyncGate` 改无堆分配侵入式 waiter 节点、`TaskJoin.WithTimeout` 直挂时间轮。
- [ ] B-ID241 〔前置 B-ID239、B-ID240〕统一零拷贝网络 I/O 底座与协议栈重写：在底层建唯一 `SlabBufferPool` + `IoPipe`（64 KB 零拷贝环形双端流）+ `Span<byte>` 借用切片（借 `~Copyable`/`ref struct` 保证生命周期安全）；拆除 `HttpServer` 连接路径全局 `lock (this)` 与 `Connection.Send` 每发起协程；基于 `IoPipe` 重写 HTTP/1.1、AMQP（`Zan.RabbitMQ`）、Kafka（`Zan.Kafka`）及 DB 传输编解码器，达成热路径 **0 临时 `byte[]`、0 `Substring`**，通过 B-ID230 HTTP 基准门禁。

---

## 批次 5 · Layer 3 极薄跨平台驱动 + 纯 GPU 2D/3D 图形 + 真 AOT 精美 UI

- [ ] B-ID242 〔跨平台图形底座〕建立统一薄 RHI 后端并全端补齐零回读 GPU 呈现：① 淘汰 macOS 假 Metal 空壳（`gui_metal_backend.m`）与 CGL 每帧 `glReadPixels`，实现真 `CAMetalLayer`/SwapChain 呈现；② 补齐 iOS GPU 呈现（`CAMetalLayer`）、WASM WebGL2 零回读直出、Linux X11 MIT-SHM 与规范字体栈；③ Surface 全面切换 **预乘 Alpha（Premultiplied Alpha）**，彻底消除 3D+2D 叠加的逐四边形 `glBlitFramebuffer` 停顿；④ 用强类型 CommandBuffer / 资源句柄替代 `GlBridge.zan`/`CadGlBridge.zan` 手算 C 结构体裸字节偏移；⑤ 彻底消灭运行期 `glReadPixels` 回读与 Win32 GDI `CreateDIBSection` 呈现。
- [ ] B-ID243 〔前置 B-ID242〕3D 渲染零分配合批重构：`Mat4` 改纯值类型 16-float 内联（去除内部 `float[]` 堆分配），光源/相机改每帧单次 UBO 上传，渲染队列按 `(Pass, Shader, Material, Mesh)` SortKey 合批 + 全局 Instancing，达成 1,000 物体每帧托管分配 = 0 B；剥离 `Zan.Game` 对 `Gui`/Socket 的反向依赖以满足 S25 确定性隔离。
- [ ] B-ID244 〔前置 B-ID232、B-ID233、B-ID242〕GUI 彻底 AOT 与体积/性能重构（四原则）：① 保留树三旗增量（`needsStyle/Layout/Paint`）+ 文本度量缓存；② HTML/CSS 真编译期 AOT 生成强类型建树、字段与绑定代码（彻底对齐 S20/S23，退役运行期 HTML/CSS 解释器、`PropSpec`、`DocWire` 反射）；③ `Control.Kind()` 改编译期静态常量属性切断 GUI 触发全局反射；④ 拆解 `Control`（6.2K LOC）与 `App`（6.9K LOC）巨石类为按需组合模块；⑤ 皮肤与图标按工程显式选用项压缩打包（告别 553 KB 全量硬塞），达成最小 GUI `--publish ≤ 1.5 MB`、1,000 控件 < 4 ms。
- [ ] B-ID248 〔前置 B-ID232、B-ID235；衔接 B-ID244/B-ID246〕纯 Zan 自举编译器（`src/compiler/`）HTML+CSS 编译期基础设施预留：① 在 `CompilerPipeline` 的 `Parse -> Sema` 阶段预留通用编译期源码/AST 合成钩子（按 `zan.pkg` 声明接入，零业务框架硬编码，统一承接 GUI/ORM/Web/JSON 源生成）；② 扩展 `EmbedPacker.zan` 支持预编译二进制只读常量段（静态 CSS 预索引 `byId`/`byClass`/`byType` 与 `CompiledDecl` 常量表直接进 `.rodata`，运行期零解析零拷贝）；③ `Zan.Gui` 挂接该钩子直接复用纯 Zan `HtmlParser.zan`/`Css.Parse.zan`，将静态 `.html` 降级为强类型 `partial class` 建树 + 方法组直连事件 + 强类型绑定/`Signal<T>` 委托，并自动享受 Rule 18 精确控件裁剪与编译期 `.html:line:col` 诊断（保留运行期 `Html.Load` 动态通道作回退与金标对照）。
- [ ] B-ID245 〔前置 B-ID231、B-ID235〕外部 C 驱动刀片化加固与纯算法三方 C 库迁纯 Zan：① 先期安全加固：`zan_video_ff.c` 废除零头文件裸字节偏移读写 FFmpeg 6/7/8 结构体，改为最小安全头文件 shim；将 `src/drivers/` 收口为 ~10~15K LOC 纯 OS/SDK 薄胶水；② 待 Layer 0/1 值类型零装箱 + 原生 SIMD（x86 AVX2/SSE + ARM64 NEON）就绪后，分批将纯算法三方 C 库迁为按格式精确裁剪的纯 Zan 包：`nanosvg`（4.7K）→ `stb_image`（PNG/JPEG/BMP/TGA/GIF）+ `zan_image_ops`/`encode` → `stb_vorbis`（5.6K）+ `audio_mixer`/`stream` → `libwebp` 解码器（22.8K，补齐 ARM64 NEON 性能），彻底消融 1.68 MB `zan_image.dll` 与 690 KB `zan_audio.dll`。

---

## 批次 6 · Layer 4 全栈去运行期反射与商用 1.0 定标

- [ ] B-ID246 〔前置 B-ID233、B-ID235〕编译期源生成彻底替代运行期反射 & S6 全面落地：① `Zan.Json`、`Zan.Data` ORM（彻底删除 `OrmProbeConstants` 的 `CreateInstance()` 哑对象哨兵黑魔法与 `RecordBinding` 字符串反射）、`Zan.Game` `[Invariant]` 全部切至编译期静态代码生成；② 清除 `Zan.Data`、`Zan.Mvc`、`Zan.Web` 的裸字符串 SQL/HTML 拼接接口，全线切换 S6 上下文感知安全插值。
- [ ] B-ID247 〔前置 B-ID230、B-ID238、B-ID241、B-ID244、B-ID246〕商用 1.0 对外差异化验证与门禁锁死：在 Windows / macOS / Linux 三端完成与 C# NativeAOT / Go / Rust 同场景对比基准（启动耗时、常驻内存、HTTP QPS/P99、GUI 帧抖动、单文件发布体积），全部达标并锁入 CI 永久红线。
