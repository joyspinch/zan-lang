# zan-lang 全仓根治 · 可执行任务清单（2026-12-01 架构重置）

> 维护原则：本清单只记当前欠账（未修缺陷与未开工任务）；闭账即移出台账，结论、测试证据与过程由 git 历史承担。**编号稳定不复用**（本重置自 `B-ID228` 起顺延）。

> 领账纪律：按批次自底向上推进，绝不在错位地基上继续叠包。领账改同路径前先 `git status` 查并发会话在飞文件，严禁触碰他人未提交路径。

---

## 批次 0 · 在飞（并发会话未提交；其他会话勿碰同文件）

- 领账修改前务必先 `git status --short` 核实并发会话在飞路径（当前含 `frontend/`、`packages/Zan.Game/`、`packages/Zan.Gui/`、`packages/Zan.Mvc/`、`src/drivers/gui/gui_gl_{backend,draw}.c` 等）。

---

## 批次 2 · Layer 0 唯一宪法地基（根修·解锁全仓，最优先）

- [ ] B-ID232 〔根修·解锁 B-ID238/244/247〕包依赖图、命名空间归位与编译器脱钩：①（已完成：全仓 67 个 `zan.pkg` 显式 `[dependencies]` + `pre-commit` 强校验 + 跨平台 `GlobalStore` + `PackageDependencySolver` 回溯求解器）剩余将 `zan-pm` 拷树升级为内容寻址全局存储；② 彻底合并消除 `System.IO`/`System.Text`/`System.Diagnostics` 跨 `stdlib/` 与 `packages/` 同名撕裂，纠正 `Zan.Mvc`（`Zan.Web`）与 `Zan.Web`（`System.Web`）命名空间倒挂及 3 处 `Window` 同名碰撞，强制 `包名 = 根目录 = 命名空间前缀`；③ 清除自举编译器内所有业务框架特权钩子（`PropSpec`/`DocWireRelay`/`[Table]`/`*Controller`/`*Dao`/`this.<Name> -> <Name>Dao`/`Gui.Binding`/`zan.pkg catalog`），改由通用语言特性承接。
- [ ] B-ID233 〔根修·解锁 B-ID244/246〕`--publish` 发布体积底座收口：① 斩断全局反射元数据投毒链（禁止任意 `object.GetType()` 置位全程序 `refl_site_all` 与任意 `CreateInstance()` 生成全程序构造 Thunk，废除 `On[A-Z]*` 无差别保活，改为显式 `[Reflectable]` opt-in + 精确站点投影）；② `--publish` 默认剥离 `runtimeChecks` 的 `.zan` 源文件路径与报错常量串（保留显式 `--runtime-checks` 开关）；③ 拆散 `System.Web.WebApp` 巨石构造器（Sessions/RateLimiter/LockManager/ServerMetrics/RequestProfiler/LlmsTxt/Sitemap/TLS/HTTP2 全部改为按需中间件扩展注册）；④ 为 `libsqlite3.a`（1.76 MB）提供按需精简 profile（默认关闭未用 FTS5/RTREE）。

---

## 批次 3 · Layer 1 唯一生产自举编译器重建（Zan MIR + LLVM C-API）

- [ ] B-ID234 〔前置 B-ID231〕纯 Zan 编译器（`src/compiler/` → `zanc2`）LLVM C-API 后端与运行时链接闭环：Phase 1–2 主干已落地（内存态 `LlvmBuilder` 直建 LLVM Module/IR + NewPM 优化 + `.obj` 发射，零文本 `.ll` 与外调 `opt`/`llc`）；**Phase 3 ①（CMake 运行时切 zanc2）✅ 已落地（2026-12-04）**——原先 `zanc2_runtime` 目标既没有 `ALL` 也没有任何依赖者，**干净构建树根本不产出 `build/zanc2_rt/`**：`RuntimeLocator` 于是静默回退到 Stage0 `zanc` 的 `build/` 根运行时对象（现存 `build/zanc2_rt/` 只是历史上显式跑过目标留下的产物，13:07 的整档构建并未重建它），B-ID234(c)「摆脱对 Stage0 `zanc` 的运行时编译依赖」在干净树上并不成立。已改为 `add_custom_target(zanc2_runtime ALL ...)`；实测：移走 `build/zanc2_rt/` 后跑默认构建，12 项（`zanc2_zanrt_core` / `zanrt_io` / `zanrt_io_mt` / `libzantimer.a` / `libzancrash.a` / `zanrt_mem` / `zanrt_sync` / `zanrt_file` / `zanrt_decimal` / `zan_embed_api` / `zan_inflate` / `zanrt_co`）+ 计时器 5 成员全部重新产出；`zanc2 --fast-alloc --verbose` 的链接命令实测为 `build/zanc2_rt/zanc2_zanrt_core.obj` + `--start-group build/zanc2_rt/zanrt_mem.obj build/zanc2_rt/libzantimer.a build/zanc2_rt/libzancrash.a ... --end-group`，探针程序编译运行正常。**残留**：① `build/libzancrypto.a` 仍是 Stage0 产出的混合归档（仅 `rt_hw_asym` 走纯 Zan，其余 `src/accel_c` SIMD 成员仍是 C），不在纯 Zan 束内；② `zanc2.exe` 本身仍由 Stage0 `zanc` 构建并链 `zan_runtime_objs`——这是自举起点，去环需 Stage0 整体退场。**Phase 3 ②（`zanrt_mem` 与 `libzantimer.a` 符号冲突）✅ 实测不是未决缺陷**——两产物全局符号交集恰为 2 个：`zan_mem_slabs` / `zan_mem_trim`，在 `zanrt_mem.obj`（`src/runtime/mem/rt_mem_alloc.zan`）是强定义、在 `libzantimer.a`（`src/runtime/timer/rt_timer_misc.zan`）是 `[Weak]` 回退，**无 strong-strong 硬重复**；覆盖靠链接顺序，`RuntimeLocator` 把 `zanrt_mem` 排在 `libzantimer.a` 之前（实测链接命令已确认该顺序）。可选加固：把弱回退挪进 core 对象，彻底去掉顺序依赖。**Phase 3 ③（分片并行 Codegen / 全套体积优化）🔄 部分落地**——`src/compiler/Codegen/ModuleSharder.zan` + `ShardProcess.zan` 已实现多进程分片并行 Codegen（按类分组均衡切分、hidden 外部化、独立优化发射 `.o` 后链接）；全套 `--publish` 体积优化管线仍待收口。
- [ ] B-ID235 〔前置 B-ID231、B-ID234〕完善 `src/compiler/` 结构化 **Zan MIR** 与唯一 ABI 闭环（CFG + SSA + 显式 Ownership/ARC/Effect 指令）：**① 废 SJLJ ✅ 已落地（实测）**——`EhCodegen.zan` 已是零 SJLJ 的错误返回通道，栈头在 `src/runtime/Core/CoreEh.zan` 的 TLS `CoreEhTls`（CurrentExc / PendingExc / TryDepth）；`src/runtime/**` 全库 `longjmp` 0 处、`zan_eh_throw_impl` 0 处，`_setjmp` 只剩 wasm 兼容桩与注释；纯 Zan 侧 `@zan_eh_top` / `curVolatileLocals` 均 0 处。`MirLowerer.zan` 里 3 处仍在描述 SJLJ 的过期注释已于 2026-12-04 订正（它们点名的 `setjmp` / `longjmp` / `@zan_eh_throw_impl` 已不存在）。**残留**：`OBJECT_LAYOUT.md §5.2` 的 `swifterror` / 隐式错误返回通道 ABI 未落地，当前是显式 `PendingExc` 槽 + 逐调用点检查。**② 退役内联调度器 ✅ 已落地（实测）**——`AsyncCodegen.zan` 已是 `"ZCOF"` 挂起帧（`OffSelfStep = 64` 是帧内字段偏移，不是调度器体积），直连 `rt_io_sched.zan` 的 M:N 调度器（`zan_co_sched_init` / `zan_co_sched_run_until` / `zan_co_sched_run` / `zan_co_ready`）与 `rt_timer_core.zan`（时间轮），纯 Zan 侧已无内联单线程私有调度器。**③ SSA / 值类型零装箱 🔄 进行中**——值类型接收者去虚化（`7b72ffbbd`）、`~Copyable` 所有权语义与泛型结构值字段布局（`196164939`/`c50906a08`）已落地；MIR 仍是平铺局部槽（`MirLocal`，无 SSA/Phi），`$__Canon + __gctx` 与单态化双路径、跨基本块 ARC/借用消除与 conformance → 100% 仍待收口。**④ Windows 专有符号 ✅ 已落地（实测）**——`BuiltinPrelude.Os.zan` 里 `kernel32` DllImport 全部在 `#if WINDOWS` / `#else` POSIX 守卫内，`ProcessPath` 的 macOS（`_NSGetExecutablePath`）与 Linux（`/proc/self/exe` + `realpath`）均已实现；`OBJ_TW_NON_ATOMIC` 的「线程封闭 → 共享原子 RC」升级路径已在 `src/runtime/Core/CoreArc.zan` 实现。
- [ ] B-ID236 〔1.x 扩展·前置 B-ID235、B-ID237〕在 Zan MIR + `.zmod` 契约边界上落地 `ZAN_STANDARD` 剩余核心 AI 证明能力（遵循“模块内推导、跨 `.zmod`/接口边界显式或固化契约”）：S6 上下文感知安全插值（`SqlInterpolation`/`HtmlInterpolation`/`ArgvInterpolation`）、S7 包能力清单静态推导与 `--publish` 校验、S8 完整数据流可空引用分析、S9 零 UB 闭环、S14 结构化崩溃报告 + 运行时采样 Profiler（导出 pprof / Chrome Trace JSON）、S15 `IDisposable` 未释放告警、S16 静态线程封闭/发布前独占升级与非原子 RC 降级、S19 UI 线程归属推导、S25 `[Deterministic]` 命名空间效果检查（含禁平台 `libm` 超越函数并接入纯 Zan `DetMath`）、S28 确定性穷尽 `switch` 与配置表构建期校验、S29 `[FrameHot]`/`[ZeroAlloc]` 热路径隐性堆分配/RC 静态告警（附 fix-it）。
- [ ] B-ID237 〔前置 B-ID235〕工具链单一事实源统一与独立模块制品（`.zmod`）：将 `src/compiler/` 前端、MIR 与符号查询封装为共享编译器库，统一 `zanc`、`zan-lsp`、`zan-dap`、`zan-fmt`、`zan-doc`、`zan-check`（彻底消灭多套独立格式化器、无 AST 纯文本 `zandoc`、双轨语义漂移与文本正则刮取）；建立独立模块编译、分区增量构建与 `.zmod` 二进制元数据/契约摘要/IR 制品缓存，结束每次构建全仓源码拼接重编。
- [ ] B-ID238 〔1.0 冻结核里程碑·前置 B-ID234、B-ID235、B-ID237〕**Stage0 C 宿主正式退役里程碑**：分两步推进——**工程退役闭环**（不以 Layer 2/3/4 重写为前置）：① 全量测试从 `zanc` 切至 `zanc2_stage2`（`golden_*`、`diag_*`、`abi_*`、`publish_*`、`server_mvc_*`、`wasm32`/`android` 及全量 `conformance_*` 100% 绿，不再依赖 `ZAN_CTEST_STAGE2_CONFORMANCE=OFF` 子集）；② 伴生工具（`zan-lsp`/`zan-dap`/`zan-pm`/`zan-mvc`/`zanfmt`/`zandoc`/`zan-check`/`zan-mcp`）改由 `zanc2_stage2` + `zanc2_rt` 编译链接；③ 清零 `src/*_c/` 运行时与门禁依赖（`libzancrypto.a`/`src/accel_c` 脱 C、迁移 `runtime-tests.yml` 的 `src/runtime_c` soak 与 `ci.yml` 的 `src/compiler_c` fuzz/`irgen_abi_test`）；④ 接通无 Stage0 的纯 Zan 自举种子方案与三端发布打包（`package_bundle.sh`、`stage_dev_toolchain.ps1`、`sdk_windows_archive.py`、`release.yml`），主产物名切回 `zanc`；⑤ 归并两代诊断码编号空间（`B-ID251` 遗留：统一 E/W 段与家族段，调用点切注册表常量）、归档删除 `src/*_c/`（含已冻结的 `src/drivers_c/{game,gui}`），并同步将数组头切至 `OBJECT_LAYOUT.md §3.2` 的 16B 统一布局。**1.0 冻结核验收**：在 Windows / macOS / Linux 三端达成 `zanc2_stage2 == zanc2_stage3` 固定点、conformance 100%、全仓（`stdlib` + `src/runtime/` + 全部 `packages`）编译全绿且 1.0 体积/性能红线达标。
- [ ] B-ID250 〔前置 B-ID235〕**纯运行时 EH 所有权建模收口**：待传播异常跨 `finally` 保活与 `catch` 体抛出作用域释放（`90524e9e2`）已修复；剩余缺口：被丢弃的待传播异常滞留 TLS `CurrentExc` 槽的归属与释放时机。
- [ ] B-ID252 〔前置 B-ID235〕**编译期可证明的数组越界诊断（纯 Zan 编译器）**：`S0204`/`S0205`（`StaticBoundsPass.zan`）及 List/String/Span 运行期检查（`c3fd681a9`）已落地；剩余缺口：① 运行期软守卫 `zan_core_guard_oob` 默认仍仅在 `ZAN_RT_HARD`/`--strict-runtime` 下严格终止；② 非常量下标、动态长度（参数/字段/`List<T>`）及 `new T[N]` 之外来源不覆盖；③ conformance 全量开启 `def-map` 跳过前后的 A/B 对扫待补。

---

## 批次 4 · Layer 2 高并发运行时与零拷贝 I/O 底座

- [ ] B-ID239 〔前置 B-ID231〕重构 M:N 协程调度器与跨平台异步 I/O 内核（Win/macOS/Linux 同步）：①②③④⑤已完成纯 Zan 核心（真无锁 Tokio 64 位 packed-head work-stealing deque、解除 16 核封顶至 256、消除后台池 1 ms 销毁震荡；6 级分层时间轮 64 槽位图 `O(1)` 插入/取消/下一超时 + `O(1)` 公共定时器 ID 哈希表 + S18 虚拟时钟钩子；Win64 IOCP 6 态原子状态机将 `WsaRecv`/`WinCancelIoEx` 移出 SRW 锁并防异步取消 `OVERLAPPED` UAF；POSIX `epoll`/`kqueue` 改无锁两级 256-slot 分块目录零 `realloc` 并删除 20 ms `fcntl` 全扫改精确 `RtoWaitMs`）；剩余：⑥ 协程任务树升级为 1-to-N 侵入式子链表（落地 S17 结构化并发）并补齐单线程确定性驱动（S18）。
- [ ] B-ID240 〔前置 B-ID239〕标准库同步原语零阻塞/零分配重构：已完成 `Channel<T>`/`BlockingQueue<T>` 2 次幂环形数组零拷贝与 ARC 槽清空、消除 `SignalAll` 惊群、`CancellationTokenSource.CancelAfter` 改挂 `Timer` 不派生辅助协程、`Timer.PumpBatch` 复用缓冲；已完成协程感知 `AsyncLock` 与 `TaskJoin.WithTimeout`（`62266b5d9`）；剩余：编译期禁止/告警跨 `await` 持 OS `lock` 防钉死 worker、`Gate`/`AsyncGate` 改无堆分配侵入式 waiter 节点。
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
