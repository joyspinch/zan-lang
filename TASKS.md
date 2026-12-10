# zan-lang 全仓根治 · 可执行任务清单（2026-12-01 架构重置）

> 维护原则：本清单只记当前欠账（未修缺陷与未开工任务）；闭账即移出台账，结论、测试证据与过程由 git 历史承担。**编号稳定不复用**（本重置自 `B-ID228` 起顺延）。

> 领账纪律：按批次自底向上推进，绝不在错位地基上继续叠包。领账修改任何路径前，务必先执行 `git status --short` 核实并发会话在飞文件，严禁触碰他人未提交路径。

---

## 批次 2 · Layer 0 唯一宪法地基（根修·解锁全仓，最优先）

- [ ] B-ID232 〔根修·解锁 B-ID238/244/247〕包依赖图、命名空间归位与编译器脱钩（① 包清单与依赖求解器已清账）：② 彻底合并消除 `System.IO`/`System.Text`/`System.Diagnostics` 跨 `stdlib/` 与 `packages/` 同名撕裂，纠正 `Zan.Mvc`（`Zan.Web`）与 `Zan.Web`（`System.Web`）命名空间倒挂及 `Window` 同名碰撞，强制 `包名 = 根目录 = 命名空间前缀`；③ 清除自举编译器内剩余 GUI 特权钩子（`DesignScanDirs`/`MarkupChecker`/`ControlCatalogSynth`/`CatalogPullIn`，待存量 GUI 切齐 `zan-gui-aot` 后退场）。

---

## 批次 3 · Layer 1 唯一生产自举编译器重建（Zan MIR + LLVM C-API）

- [ ] B-ID234 纯 Zan 编译器（`src/compiler/` → `zanc2`）后端收口（内存态 LLVM C-API 直出、按需源码运行时 `--runtime-from-source` 与纯 Zan 加密内核已落地）：收口多进程分片并行 Codegen（`ModuleSharder.zan` / `ShardProcess.zan`）与全套 `--publish` 体积优化管线；可选加固 `zanrt_mem` 与 `libzantimer.a` 弱符号回退的链接顺序依赖。
- [ ] B-ID235 〔前置 B-ID234〕完善 `src/compiler/` 结构化 **Zan MIR** 与唯一 ABI 闭环（零 SJLJ、M:N 协程调度器、跨平台 OS 符号、跨基本块 SESE/双路分支 ARC 消除及逃逸分析跨迭代别名安全 + 过程间单调不动点已落地）：① 将 MIR 从平铺局部槽（`MirLocal`）升级为 CFG + SSA/Phi + 显式 Ownership/ARC/Effect 指令，落地更深层的跨块借用/逃逸消除；② 收口值类型零装箱、`$__Canon + __gctx` 与单态化双路径及 conformance → 100%；③ 落地 `docs/OBJECT_LAYOUT.md` §5.2 的 `swifterror` / 隐式错误返回通道 ABI，替代当前逐调用点检查 TLS `PendingExc` 槽。
- [ ] B-ID236 〔1.x 扩展·前置 B-ID235、B-ID237〕在 Zan MIR + `.zmod` 契约边界上落地 `ZAN_STANDARD` 剩余核心 AI 证明能力（S15 `IDisposable` 未释放资源静态诊断 `W2203` + fix-it、S25 `[Deterministic]` 命名空间/类型/方法效果检查 `S0132` 禁时间/未加种随机/`libm`/FMA/IO/线程/Gui + 纯 Zan `System.DetMath`、S28 枚举/ADT/布尔穷尽 `switch` 静态诊断 `W2205` + `[Deterministic]` 绑定 + 确定性返回推导、S29 `[FrameHot]` 热路径隐性堆分配/传递调用/循环内 ARC 静态诊断 `W2204` + fix-it 与 `[ZeroAlloc]` `E3100` 严格别名已落地，遵循“模块内推导、跨 `.zmod`/接口边界显式或固化契约”）：S6 上下文感知安全插值（`SqlInterpolation`/`HtmlInterpolation`/`ArgvInterpolation`）、S7 包能力清单静态推导与 `--publish` 校验、S8 完整数据流可空引用分析、S9 零 UB 闭环、S14 结构化崩溃报告 + 运行时采样 Profiler（导出 pprof / Chrome Trace JSON）、S16 静态线程封闭/发布前独占升级与非原子 RC 降级、S19 UI 线程归属推导、S28 配置表构建期校验。
- [ ] B-ID237 〔前置 B-ID235〕工具链单一事实源统一与独立模块制品（`.zmod`）：`zan-lsp` 已复用 `Zan.Compiler.{Base,Frontend,Sema}`，`zandoc`、`zanfmt`、`zan-check` 已全部切齐 `Zan.Compiler.{Base,Frontend}` 真词法/真 AST（消灭纯文本刮取与行首尾花括号启发式）；需将 `src/compiler/` 前端、MIR 与符号查询封装为共享编译器库，把 `zan-dap`、`zan-pm` 收口到同一事实源；建立独立模块编译、分区增量构建与 `.zmod` 二进制元数据/契约摘要/IR 制品缓存，结束每次构建全仓源码拼接重编。
- [ ] B-ID238 〔1.0 冻结核里程碑·前置 B-ID234、B-ID235、B-ID237〕**Stage0 C 宿主正式退役里程碑**（`zanc2_stage2` 已成为默认构建晋升的 `zanc`，三端打包脚本 `package_bundle.sh`/`stage_dev_toolchain.ps1`、`ZAN_BOOTSTRAP_SEED` 机制、`build_cache_memo`/`conformance_shard_*`/`case_zanc2_noalloc_diag_parity` 与主干测试均已切齐，`abi_irgen_thunk`/`case_abi_struct_sysv_gen0*`/`selfhost_diff_gate` 已受 `ZAN_BUILD_STAGE0` 门控）：剩余删 `src/*_c/` 硬门槛——① 发布带 Stage2 种子（`ZAN_BOOTSTRAP_SEED`）的首个官方 `v*` 发行版并验证无 Stage0 全端种子自举；② 迁移 `.github/workflows/ci.yml` 的 C `fuzz` 作业、`.github/workflows/runtime-tests.yml` 的 C sanitizer soak 及交叉运行时的最后 `src/runtime_c/` 依赖；③ 完成以上 2 项后归档删除 `src/*_c/`（含 `src/drivers_c/`），并同步将数组头切至 `docs/OBJECT_LAYOUT.md` §3.2 的 16B 统一布局。**1.0 冻结核验收**：在 Windows / macOS / Linux 三端达成 `zanc2_stage2 == zanc2_stage3` 固定点、conformance 100%、全仓编译全绿且 1.0 体积/性能红线达标。
- [ ] B-ID252 〔前置 B-ID235〕**编译期可证明的数组越界诊断（纯 Zan 编译器）**（`S0204`/`S0205` 已覆盖定长/负常量下标、`Array`/`String`/`List<T>`/`Span<T>`/`ReadOnlySpan<T>` 动态长度 off-by-one、跨基本块支配分支 OOB 推导及单退出步长 +1 循环上界符号证明）：剩余缺口——① 运行期软守卫 `zan_core_guard_oob` 在 try 外默认仍仅于 `ZAN_RT_HARD`/`--strict-runtime` 下严格终止；② 跨基本块通用整数区间格（如非 unit-step 循环 / 复合条件区间）；③ conformance 全量开启 `def-map` 跳过前后的 A/B 对扫。

---

## 批次 4 · Layer 2 高并发运行时与零拷贝 I/O 底座

- [ ] B-ID241 统一零拷贝网络 I/O 底座与协议栈重写（`SlabBufferPool`、`IoPipe` 与超时裸指针直收 `Socket.RecvPtrAsync` 已在 `packages/Zan.Net` 落地，`HttpServer.zan` 已改分片锁，`Zan.Net`/`Zan.Kafka`/`Zan.RabbitMQ`/`Zan.Data` 全部 `lock (this)` 已清零：`HttpsServer`/`WebSocketServer`/`WssServer`/`HttpForwarder` 连接计数全改无锁 `Atomic` CAS、`WebSocketServer`/`WssServer` 拆除 OS `Mutex` 并将 `Broadcast` 升级为单次预编码 + `AsyncRwLock.TryEnterWrite` 零协程同步直写快路径、`MqttBroker` 拆三把细粒度锁、`WebSocketConnection` 切复用 `sendScratch`，`Zan.Kafka`/`Zan.RabbitMQ` 及 `Zan.Data` 中 `MySql`/`Postgres`/`Redis` 读路径均已接入 `IoPipe` / 零双拷贝直收与私有锁）：补齐 HTTP/1.1 响应与查询参数 `Span<byte>` 零拷贝解析（消除剩余热路径 `Substring`），通过 HTTP 基准门禁。

---

## 批次 5 · Layer 3 极薄跨平台驱动 + 纯 GPU 2D/3D 图形 + 真 AOT 精美 UI

- [ ] B-ID242 〔跨平台图形底座〕统一纯 Zan `IGpuDevice` RHI 后端并全端补齐零回读 GPU 呈现（C 侧 `src/drivers_c/` 已冻结退出构建，纯 Zan `MtlGpuDevice`/`D3d12GpuDevice`/`GlGpuDevice` 已落地，macOS arm64 默认 Metal）：① 完成 Windows D3D12 与 iOS Metal 视觉回归并转正为默认后端，补齐 WASM WebGL2 零回读直出与 Linux X11/Wayland 规范呈现；② Surface 全面切换 **预乘 Alpha（Premultiplied Alpha）**，彻底消除 3D+2D 叠加的逐四边形 `glBlitFramebuffer` 停顿；③ 用强类型 CommandBuffer / 资源句柄替代 `GlBridge.zan`/`CadGlBridge.zan` 裸桥接；④ 彻底消灭运行期 `glReadPixels` 回读与 `WindowsGdiPresenter` GDI 呈现。
- [ ] B-ID243 〔前置 B-ID242〕3D 渲染零分配合批重构：将 `packages/Zan.Game/src/Game/Render3D/Mat4.zan` 改纯值类型 16-float 内联（去除堆分配），光源/相机改每帧单次 UBO 上传，渲染队列按 `(Pass, Shader, Material, Mesh)` SortKey 合批 + 全局 Instancing，达成 1,000 物体每帧托管分配 = 0 B；剥离 `Zan.Game` 对 `Gui`/Socket 的反向依赖以满足 S25 确定性隔离。
- [ ] B-ID244 〔前置 B-ID232、B-ID242〕GUI 彻底 AOT 与体积/性能重构（`[HtmlView]` + `zan-gui-aot` + `.rodata` ZCSS + 布局/渲染/皮肤/动画/标题栏核心服务拆分已落地，AOT 最小发布体已达 `1.18 MiB`）：① 存量 GUI 模板全面切齐 `zan-gui-aot` 并退役运行期 `PropSpec`/`DocWire` 反射；② 补齐剩余控件子类 `Control.Kind()` 编译期静态化；③ 完成 `Control` 与 `App` 巨石类剩余模块拆解；④ `packages/Zan.Gui/zan.pkg` 接入 `jsonkeys=iconlist` 按选用图标裁剪；⑤ 达成 1,000 控件 < 4 ms 帧耗目标。

---

## 批次 6 · Layer 4 全栈去运行期反射与商用 1.0 定标

- [ ] B-ID246 〔前置 B-ID235〕编译期源生成彻底替代运行期反射 & S6 全面落地：① `Zan.Json`、`Zan.Data` ORM（删除 `OrmProbeConstants` 的 `CreateInstance()` 哑对象哨兵与 `RecordBinding` 字符串反射）、`Zan.Game` `[Invariant]` 全部切至编译期静态代码生成；② 清除 `Zan.Data`、`Zan.Mvc`、`Zan.Web` 的裸字符串 SQL/HTML 拼接接口，全线切换 S6 上下文感知安全插值。
- [ ] B-ID247 〔前置 B-ID238、B-ID241、B-ID244、B-ID246〕商用 1.0 对外差异化验证与门禁锁死：在 Windows / macOS / Linux 三端完成与 C# NativeAOT / Go / Rust 同场景对比基准（启动耗时、常驻内存、HTTP QPS/P99、GUI 帧抖动、单文件发布体积），全部达标并锁入 CI 永久红线。
