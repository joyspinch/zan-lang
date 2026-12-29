# Zan 1.0 全链路治理执行计划（终版作战图）

> **基线版本**：`0.2.22`（2026-12-26 审阅定稿）
> **定位**：本文件是 `0.2.22 → 1.0.0` 的唯一阶段总控作战图，与 [`TASKS.md`](../TASKS.md)（`B-ID238` / `B-ID242` / `B-ID247`）、[`ZAN_STANDARD.md`](ZAN_STANDARD.md)（S1–S33）、[`BUILD_CACHE.md`](BUILD_CACHE.md)、[`DRIVER_PLATFORM_AUDIT.md`](DRIVER_PLATFORM_AUDIT.md) 严格对齐。
> **核心目标**：终结“零散单点修改导致跑偏”的循环，按严格门禁自底向上打穿 1.0 工业级交付。

---

## 一、全局防跑偏铁律（贯穿全周期）

1. **严格串行门禁**：上一阶段 `Exit Gate` 未 100% 机检/实机通过前，**严禁**提前开启下一阶段工作。
2. **禁止横向扩招**：1.0 发布前，原则上不新增官方包、不新增目标平台、不新增大语法特性。
3. **禁止局部微优化上瘾**：不再单独开启零散的 MIR/LLVM 单点优化波次；所有性能优化必须绑定 Phase 4（开发态编译耗时）或 Phase 5（公开基准红线）。
4. **只认干净环境与真机证据**：本机工作区通过、模拟器翻译层通过、Mock 上下文通过，一律不算闭环。
5. **1.1+ 隔离池**：执行过程中发现的非阻断增强需求一律记入文末《1.1+ 演进池》，严禁顺手塞进当前 Phase。

---

## 二、六阶段总览

| 阶段 | 核心主题 | 关联欠账 / 标准 | 硬性准出门禁（Exit Gate） |
|---|---|---|---|
| **Phase 0** | 范围收敛、资产分层与语义定界 | `ZAN_STANDARD` S8/S9 + 资产清点 | Tier-1 平台、Core 20 包白名单、默认安全契约全部落文档并冻结 |
| **Phase 1** | 干净三端 CI、无 Stage0 发行链与崩溃符号反解 | `B-ID238` / `B-ID247` 前置 / S14 | Win/macOS/Linux 三端干净 Runner 无 Stage0 自举 100% 全绿 + 分离符号反解可用 |
| **Phase 2** | Tier-1 跨平台图形与桌面底座真机闭环 | `B-ID242` / `DRIVER_PLATFORM_AUDIT` | D3D12 / Metal / Linux 实机视觉回归全绿，彻底移除 `WindowsGdiPresenter` 回退 |
| **Phase 3** | Core 20 包生产加固、Fuzzing 与 M:N 并发深水区 | `ZAN_STANDARD` S8/S16/S17 + 安全 | Core 20 包 24h 稳态零泄漏 + 解析器 Fuzz 门禁 + 协程取消/阻塞隔离全绿 |
| **Phase 4** | 开发态秒级增量、统一 `zan` CLI、供应链与可观测 | `BUILD_CACHE` 阶段 3 / `zan-pm` / S20/S21/S27 | 万行工程二次构建 1–3s；统一 `zan` CLI 与固定 Tag 包源就绪；在线 ARC 环快照可用 |
| **Phase 5** | 1.0 契约冻结、安装包签名与公开基准定标 | `B-ID247` 收官 / `app-installers.yml` | 语言/Stdlib/Core 20 冻结；三端签名安装包 + 对标 .NET NativeAOT 公开报告归档 |

---

## 三、分阶段详细治理清单与解决方向

### Phase 0：范围收敛、资产分层与安全语义定界 ✅ 已完成（2026-12-26）

> **交付物**：[`docs/TIER_AND_PACKAGES_1_0.md`](TIER_AND_PACKAGES_1_0.md)

**解决的本质问题**：消除 14 目标平台 × 105+ 官方包导致的精力稀释，锁定 1.0 的边界与安全契约。

- [x] **0.1 平台分级冻结（Tier 制度）** — Tier-1 锁定 `win-x64` / `macos-arm64` / `linux-x64`，Tier-2/3 不阻塞 1.0 主线。
- [x] **0.2 官方包分级冻结（Core 20 vs Key Verticals 4 vs Preview 81）** — 基于 `tools/sdk_packages/zan.pkg` 全量 105 包落定精确白名单。
- [x] **0.3 清理“伪实现 / 空壳接口”审计** — 实码审计确认 `HardwareHost` 与 `MobileBase` 主体已诚实返回 `null`/`-1`，精准锁定残留假成功缺陷（`MobileBase.ClipboardSet` 恒返回 `true`、`WebViewBackend.EnsureReadyAsync` `#else` 分支恒返回 `true`），已列入定向修复。
- [x] **0.4 锁定默认安全语义契约（S9 对齐）** — 已在 `CompileOptions.zan`（默认即快速失败 `StrictRuntime = true`，仅显式 `Learn` 模式且非发布档时允许软失败；`Production` / `--publish` / `--release` 始终强制 `StrictRuntime = true` 覆盖 `Learn`，支持 `--no-strict-runtime` 或 `ZAN_RT_HARD=0` 显式退让）与 `CoreEh.zan` / `CoreMem.zan`（`EmitGuardJsonReportIfRequested` 在 `GuardFail` / `PanicMessage` / `PanicBounds` 退出前写出含 `image_base` 与 `frames` 的 `zan-crash-v1` `runtime_guard` JSON）完整合入并实机验证（`--publish --split-debug` 越界退出码 70 + `zan_symbolicate.py` 精确反解到 `.zan` 行号）。

**Exit Gate**：✅ Tier 分级表、Core 20 白名单、空壳审计清单与默认安全契约已落盘确认，**进入 Phase 1**。
**严禁事项**：本阶段禁止改图形渲染器、禁止开新优化 Pass。

---

### Phase 1：干净三端 CI、无 Stage0 发行链与崩溃符号反解（进行中）

**解决的本质问题**：让任何人在干净机器上不依赖作者本机环境即可一键自举、构建、运行并在生产崩溃时反解行号。

- [/] **1.1 修复三端干净环境 CI（`B-ID247` 前置）**
  - 已完成全仓 207 项 Python CI 合约单测（`unittest discover -s tests -p "test_*.py"`）逐项排雷并修复 5 项真实 CI 缺陷：补齐 `examples/web_canvas/zan.pkg` 与 `examples/web_components/zan.pkg`（修复 `test_run_templates.py` 全平台红灯）、修复 `scripts/package_bundle.sh` 在 macOS Bash 3.2 `set -u` 下空数组展开报错（修复 `test_sdk_stage.py`）、修复 `tests/test_zan_installer.py` macOS `/var` 符号链接解析、`tests/test_zan_unix_installer.py` SIP/`arm64e` 可执行文件校验与 `tests/test_zan_mobile_installer.py` macOS `/usr/bin/java` 占位桩误判。除离线沙箱限制的 2 项本机回环绑定单测外，205/205 全绿（20 项平台专属跳过）。
  - 待办：推送后核验远端 GitHub Actions Win / macOS / Linux Runner 实时日志并清零剩余远端环境差异。
- [ ] **1.2 官方 Stage2 种子发布与无 Stage0 自举闭环（`B-ID238`）**
  - 发布首个包含 16B Stage2 种子的官方预发布版（`v0.9.0-rc1`），在完全无 Stage0 环境的 Win/Linux/macOS Runner 上跑通：**种子 → `zanc2` → `zanc3` 字节级不动点 + 100% conformance + 体积红线**。
- [x] **1.3 原生驱动与动态库随包发布闭环**
  - 实码审计 `src/compiler/Driver/NativeDriverLinker.zan` 确认 `AddRuntimeDrivers(mir, effTarget)` 已在 `Resolve()` 的全部路径接入（旧审计项已修复）。
- [x] **1.4 生产级分离调试符号与崩溃反解（补齐 S14 生产闭环）**
  - [x] 三端 `zan-crash-v1` 崩溃 JSON 统一输出 ASLR `image_base`（`CrashRt.Posix.zan`、`CrashRt.WinGuard.zan`、`CoreEh.zan`）。
  - [x] 新增离线符号化工具 `scripts/zan_symbolicate.py` 与单元测试 `tests/test_zan_symbolicate.py`（4/4 全绿并接入 `ci.yml` lint 门禁）。
  - [x] 编译器侧落地 `--split-debug`（`CompileOptions.zan`、`NativeLinker.EmitSplitDebugSymbols`、`CompilerPipeline.Link` 原子落盘后与临时 `.o` 清理前提取 `.dSYM` / `.debug` + `strip`，同步修复 `RuntimeDeclTable.zan` 在 `--runtime-from-source` + `-g`/`--split-debug` 下的 LLVM `[C0005]` 属性校验缺陷）。
  - [x] macOS arm64 `--publish --split-debug` 实机端到端验证通过：生成 68.6 KB 已剥离产物 + `app_pub.dSYM`，运行触发未捕获异常输出含 `image_base` 的 `zan-crash-v1` JSON，并由 `scripts/zan_symbolicate.py -s app_pub.dSYM` 精确离线反解到函数名与 `.zan` 行号。

**Exit Gate**：三端 CI 连续全绿；干净虚拟机下载预发布包独立完成自举与运行；`--publish` 产物触发崩溃可精确反解到 `.zan` 行号。
**严禁事项**：CI 未全绿前禁止修改 GUI 控件或业务包功能。

---

### Phase 2：Tier-1 跨平台图形与桌面底座真机闭环（`B-ID242`）

**解决的本质问题**：确保 Windows / macOS / Linux 三大桌面主力平台具备一致的纯 GPU 渲染与原生桌面体验。

- **2.1 Windows 桌面切纯 GPU 默认后端**
  - 在物理机完成 Windows D3D12 视觉回归（文字清晰度、预乘 Alpha 合成、窗口缩放、多屏不同 DPI 热插拔、长时间挂机显存稳定），切为默认后端并**彻底移除 `WindowsGdiPresenter` 回退**。
- **2.2 Linux 桌面可用性补齐（X11 + Wayland）**
  - 验收 X11 与 Wayland GPU 零回读呈现；补齐 Wayland 上影响真实桌面办公的核心缺口：`text-input-v3`（中文 IME）、系统剪贴板（替换进程内槽）、多窗口与分数缩放。
- **2.3 三端原生桌面交互一致性**
  - 对齐 Win / macOS / Linux 在窗口失焦恢复、系统休眠唤醒、原生文件对话框、中文 IME 组合输入、无障碍桥接（Linux 侧补齐基础支持或明确边界）上的行为。

**Exit Gate**：Tier-1 三端在物理真机上跑通同一套 GUI + 3D 视觉回归金样，零 GDI 回退、零黑屏、零显存泄漏。
**严禁事项**：禁止在此阶段分心去修 OHOS HAP、Wasm WebGL2 或 Android 模拟器翻译层问题。

---

### Phase 3：Core 20 包生产加固、Fuzzing 与 M:N 并发深水区

**解决的本质问题**：把 Core 20 包和并发运行时从“功能通过”提升到“可扛公网流量与极端并发”。

- [/] **3.1 服务端与网络核心包对抗加固**
  - [x] 已落地 `tests/stress/core20_server_security_stress.zan`（在 `--strict-null --check-leaks` 下实机全绿、0 ARC 泄漏）：覆盖 `Zan.Security` JWT（HS256 签发验签、`alg=none` 降级拒绝、签名篡改、`exp`/`nbf`/`iss`/`aud` 校验、重复 JSON 键与 `crit` 扩展头拒绝）、`Zan.Security` AES-256-GCM（往返与密文单比特翻转/AAD/Tag 篡改零明文泄漏）、`Zan.Data` SQLite（参数化防 SQL 注入、事务回滚一致性、UNIQUE 约束与语法错误后连接不中断）。
  - [ ] 待补齐弱网慢连接、半包/粘包、TLS 握手异常与数据库外部连接池耗尽重连的跨进程/网络实测。
- [x] **3.2 核心解析器 Fuzzing 门禁**
  - [x] 已落地 `tests/fuzz/core20_parser_fuzz.zan`（覆盖 `Zan.Json` / `Zan.Xml` / `Zan.Net.Http` 共 1,549 组边界对抗与 PRNG 变异用例，实机 `--check-leaks` 与 `--strict-null` 零崩溃零泄漏全绿，锁定深层嵌套、XML DOCTYPE 炸弹与 HTTP CL+TE 走私红线）。
  - [x] 已落地 `tests/fuzz/core20_image_fuzz.zan`（覆盖 `Zan.Drawing.Imaging.ImageCodec` 的 PNG/JPEG/BMP/GIF/WebP/随机字节/SVG 共 632 组超限头与畸形字节流用例，含 `0x7FFFFFFF` IHDR、畸形 SOF、动画解码与 300 层嵌套 SVG，实机 `--check-leaks` 与 `--strict-null` 零崩溃、零 OOM、零 ARC 泄漏全绿）。
  - [x] 已落地 `tests/fuzz/core20_media_fuzz.zan`（覆盖 `Zan.Media.Engine.Y4mDecoder` 共 542 组超限宽高/负零尺寸/未知色度/截断 `FRAME`/随机二进制流 + 合法 4×4 YUV420 解码/Seek 往返，实机 `--check-leaks` 与 `--strict-null` 零崩溃、零 OOM、零 ARC 泄漏全绿）。
- [x] **3.3 M:N 调度器与并发静态检查收口（S16/S17 补齐）**
  - [x] **阻塞防饥饿与取消确定性清理**：已落地 `tests/stress/mn_cancel_blocking_stress.zan`（在 `ZAN_CO_WORKERS=4` + `--check-leaks` + `--strict-null` 下通过 3 组高压门禁：`TaskGroup` + `CancellationTokenSource` 32 协程中途取消零泄漏、2 条 OS `Thread.Start` 阻塞线程并行期间 10 次异步协程 ping 在 12ms 内无饥饿完成、级联 `CreateLinkedTokenSource` + `CancelAfter` 16 协程确定性退出）。
  - [x] **补齐 S16 静态检查缺口**：已在 `SendableChecker.zan` 补齐委托值（`TypeKind.Delegate` / `Func` / `SymbolKind.Delegate` 与一等委托参数传入 `Thread.Start` / `Channel`）、未约束泛型类型参数（`TypeKind.TypeParam`）与跨 `await` 换线程直接访问 `[UiThreadOnly]` 控件（跳过 `[UiDispatch]`）的静态校验，并新增 CTest 回归 `diag_sendable_delegate_generic_await`（`tests/diag/sendable_delegate_generic_await.zan`，5/5 精准命中 `E3107`/`E3109`，原 `diag_sendable_cross_thread` 与 `diag_sendable_publish` 全绿）。
- [x] **3.4 Core 20 与 Stdlib 可空标注收口（S8 补齐）**
  - [x] 全部 **20/20 个 Core 20 包（1,663 个源码文件）已 100% 全文件 `--strict-null --check-only` 零错误通过**（且零新增可空数组 `[]?`）：`Zan.Bench`（12）、`Zan.Caching`（7）、`Zan.Configuration`（7）、`Zan.Data`（151，`58f2e77`，29/29 黄金测试零泄漏全绿）、`Zan.Diagnostics`（31）、`Zan.Drawing`（55）、`Zan.Gui`（746，`64854ac`）、`Zan.Gui.Markup`（31，`3585745`，清零 176 处 `E3108`，5/5 GUI 模板回归全绿）、`Zan.Gui.Testing`（9，`200f27c`）、`Zan.Hosting`（16）、`Zan.IO`（43）、`Zan.Json`（34，同步回归 `core20_parser_fuzz.zan` 1,549 组用例零泄漏）、`Zan.Mvc`（189，`3ed7467`，43/43 黄金测试零泄漏全绿，同步回归 `core20_server_security_stress.zan` 零泄漏）、`Zan.Net`（180）、`Zan.Resilience`（4）、`Zan.Security`（47，同步回归 `core20_server_security_stress.zan` 零泄漏）、`Zan.Testing`（25）、`Zan.TextLayout`（14）、`Zan.Web`（52，`37a3b05`，清零 352 处 `E3108`，14/14 一致性零泄漏黄金测试与 6/6 `server/*` 模板全绿）、`Zan.Xml`（10）。
- **3.5 GUI 与多媒体核心包 24h 长稳压测**
  - 在真实业务形态（高频虚拟滚动、反复开关弹窗、音视频设备热插拔）下做 24 小时挂机，验证 RSS 内存与显存曲线完全走平。

**Exit Gate**：Core 20 包全部通过 24h 稳态、边界对抗与基础 Fuzz 门禁；0 崩溃、0 泄漏、0 协程死锁。
**严禁事项**：不对 85+ Preview 包展开逐个深修。

---

### Phase 4：开发态秒级增量、统一 `zan` CLI、供应链与可观测

**解决的本质问题**：打通外部开发者每天高频使用的开发、测试、包管理与线上排障体验。

- [x] **4.1 落地构建缓存阶段 3 与 Debug 极速开发模式（`BUILD_CACHE.md` §4）**
  - [x] **整构建依赖清单短路（3.1）**：已在 `BuildCache.zan` 与 `CompilerPipeline.zan` 落地 `ZAN_MANIFEST_V1` 整构建依赖清单短路（覆盖入口文件、全部可达 stdlib/包文件及 `--runtime-from-source` 内核源码，内置 2 秒窗口内容哈希防同秒等长编辑误命中，支持 `--emit-deps` 与 `ZAN_FRONTEND_CACHE=0` 开关），冷构建 1,161.8 ms / 阶段 1 对象缓存 179.3 ms / 阶段 3 清单短路 **1.65 ms**。
  - [x] **逐文件可重定位 AST 缓存（3.2）与目录/包级头文件摘要缓存（3.3）**：已新增 `src/compiler/Frontend/AstCache.zan`（`ZAST` v1 二进制可重定位 AST 切片，含 `$Anonymous` 声音性守卫）与 `src/compiler/Sema/HeaderCache.zan`（`ZHDR` v1 目录头文件摘要，stat-only + 2 秒窗口内容哈希），接入 `ModuleLoader.zan`、`BuildCache.zan`（含自动清理）与 `CompilerPipeline.zan`。260 文件编译器源码 `--check-only` 实测：`header 260 hit/0 miss, ast 397 hit/2 miss`，`parse` 耗时由 **133.35 ms** 降至 **86.44 ms（-35.2%）**；已扩展 `tests/test_build_cache.py` 覆盖冷热命中、单文件编辑、`-D` 宏失效、`ZAN_FRONTEND_CACHE=0` 与损坏恢复（CTest `build_cache_memo` 全绿）。
- [x] **4.2 统一 `zan` CLI 门面入口（补齐 S21 缺口）**
  - 已落地纯 Zan 统一入口 `src/cli/ZanCli.zan`（封装 `build`/`publish`/`run`/`test`/`bench`/`new`/`pkg`/`check`/`fmt`/`doc`/`lsp`/`dap`/`mcp`/`symbolicate`/`version`/`help`），已实机编译为 `build/zan` 并通过 `--check-leaks` 全命令端到端验收。
- [/] **4.3 包管理器 `zan-pm` 供应链工业化**
  - [x] `src/pm/` 引擎侧基础设施已落地：`zan.lock` 确定性解析与 `--frozen` 锁定还原、`ContentStore.zan` `sha256:` 内容寻址本地缓存与 `verify`/`check` 完整性校验、`RemoteRegistryClient.zan` 远端 HTTPS 私有/镜像包源（`--registry`）及 P-256 离线签名校验（`verify-index` / `--registry-key`）。
  - [x] 已补齐 `PackageManifest.zan` 编译器版本范围声明（`zan = "^1.0"` / `zan_version` / `requires_zan` 的 TOML/JSON 解析、往返序列化与 `CheckCompilerVersion`），并在 `PmApp.zan` 的 `install`/`verify`/`publish`/`pack`/`list` 全链路强制校验（已接入 `tests/run_pm_cli.cmake` 18 项回归全绿）。
  - [ ] 剩余收口：待 `v1.0.0` 正式切 Tag 时，将 `tools/sdk_packages/zan.pkg` 中 Core 20 包从 `github:...#main` 切换为不可变 SemVer Tag（`v1.0.0`）。
- [x] **4.4 长驻进程 ARC 在线诊断与原生 Profiler 适配**
  - [x] 已落地 `CoreArc.zan` 的 `zan_arc_dump_snapshot` 与标准库 `stdlib/System/Diagnostics/ArcDiagnostics.zan`，支持 7×24 长驻进程在不退出的前提下按需导出 `zan-arc-snapshot-v1` JSON（活跃对象/数组/字符串/字节数、Top 分配点与不可达孤儿环统计），macOS arm64 实机验证零泄漏通过。
  - [x] 已落地热点 ARC 原子计数剖析开关（`--arc-profile` / `--no-arc-profile`、`ZAN_ARC_PROFILE` / `ZAN_ARC_PROFILE_OUT`、`ArcDiagnostics.EnableProfiling/ResetProfile/DumpProfile` 与 `zan-arc-profile-v1` JSON，关闭时零开销）及原生 Profiler 火焰图符号映射自动化回归（`tests/test_profiler_symbols.py`，CTest `profiler_symbols` 全绿：校验 `--publish --split-debug` 剥离产物与 `.dSYM` Mach-O UUID 一致、静态 DWARF 行号映射与活进程 ASLR `backtrace()` + `atos -l <image_base>` 栈帧符号化）。
- [/] **4.5 大工程 IDE 体验与小尾巴收口（S20 / S27）**
  - [x] 已在 `zan-lang` 主仓实测 `build/zan-lsp`（对 1,100+ 行 `PmApp.zan`：`initialize` 9.38 ms、`documentSymbol` 73.10 ms、`completion` 0.75 ms / 27 项、`hover` 0.06 ms、`definition` 0.04 ms，正常退出码 0）与 `build/zan-dap`（`initialize` 握手 251.41 ms，`success=true`，退出码 0）。
  - [ ] 待并发释放后补齐 S20 `[HtmlView]` 类型化 `id` 校验与 S27 Debug 游戏循环每帧 `[Invariant]` 接入。

**Exit Gate**：万行级多包工程单文件修改二次构建 ≤ 1–3 秒；`zan test`/`zan run`/`zan pkg` 离线构建跑通；长驻服务可在线导出活跃对象与环快照；LSP 补全百毫秒级。
**严禁事项**：不做高风险运行时热重载代码注入；先做稳秒级增量编译。

---

### Phase 5：1.0 契约冻结、安装包签名与公开基准定标（`B-ID247` 收官）

**解决的本质问题**：建立外部开发者的长期信任与顺滑的“第一小时上手体验”。

- [x] **5.1 1.0 兼容性契约冻结**
  - [x] 已落地 [`docs/COMPATIBILITY_1_0.md`](COMPATIBILITY_1_0.md)（1.x 语言/Stdlib/Core 20/CLI/Schema 冻结范围与废弃策略），并完成 [`docs/SPEC.md`](SPEC.md)、[`docs/STDLIB.md`](STDLIB.md)（补齐 `ArcDiagnostics`、`--strict-null`、统一 `zan` CLI）与 [`docs/DIAGNOSTIC_CODES.md`](DIAGNOSTIC_CODES.md) 1.0 基线交叉核对（`check_doc_refs.py` 与 `check_spec_anchors.py` 全绿）。
- [/] **5.2 公开可复现的三端对比基准报告（`B-ID247`）**
  - [x] 公开可复现基准套件 `scripts/bench_1_0_compare.py` 与单测 `tests/test_bench_1_0_compare.py` 已落地，并在 macOS arm64 物理机实测归档 [`docs/BENCHMARKS_1_0_MACOS_ARM64.md`](BENCHMARKS_1_0_MACOS_ARM64.md)（6/6 红线 PASS：Zan 66.94 KB vs Go 1,619 KB、冷启动 2.556 ms vs Go 3.554 ms、Hello RSS 1.72 MB vs Go 4.22 MB、Sieve 2M 校验和一致且 RSS 5.61 MB vs Go 10.88 MB）。
  - [ ] 剩余收口：在 Win/Linux 干净 Runner 上补跑同一发布版本实测（含 Rust / .NET 10 NativeAOT、HTTP Keep-Alive QPS 与 GUI 240 帧抖动）并合入三端总表。
- [/] **5.3 商用级安装包与代码签名（`app-installers.yml` / `release.yml`）**
  - [x] 六端安装包工具链与签名链已落地：`scripts/zan_installer.py` / `zan_windows_installer.py`（WiX MSI + `signtool` + 时间戳）/ `zan_unix_installer.py`（`.deb` + macOS `pkgbuild` `.pkg` 证书校验 + `xcrun notarytool` 公证与 `stapler` 装订验证）/ `zan_mobile_installer.py`（Android `.apk` / iOS `.ipa` `codesign` / OHOS `.hap`），并接入 `.github/workflows/app-installers.yml` 三端测试与 `release.yml`（`v*` 自动发布 SDK、Stage2 种子与 `SHA256SUMS.txt`）。
  - [x] 已在 `src/cli/ZanCli.zan` 落地 SDK 自升级命令 `zan upgrade`（支持 `--check`、`--version`、`--dry-run`、在线拉取与 `--from-archive` + `--sha256` 离线校验升级，已通过 `--strict-null --check-leaks` 零告警零泄漏实机验收）。
  - [ ] 剩余收口：正式发版时在 GitHub Actions 仓库设置中注入三端签名证书与 Apple 公证 Keychain Profile Secrets。
- [x] **5.4 开发者“第一小时”极速上手与协议清晰化**
  - 已落地 3 篇最短路径实战指南：[`docs/guides/QUICKSTART_GUI_5MIN.md`](guides/QUICKSTART_GUI_5MIN.md)、[`docs/guides/QUICKSTART_HTTP_5MIN.md`](guides/QUICKSTART_HTTP_5MIN.md)、[`docs/guides/MIGRATING_FROM_CSHARP.md`](guides/MIGRATING_FROM_CSHARP.md)，并在 [`docs/COMPATIBILITY_1_0.md`](COMPATIBILITY_1_0.md) 明确 ZCSL 商用与生态 FAQ。

**Exit Gate**：发布 `v1.0.0` 官方 Tag、三端签名安装包与公开基准报告；陌生机器按官网指南 10 分钟完成安装、建项目、编译、单测、调试与发布闭环。

---

## 四、明确推迟到 1.1+ 的演进池（防跑偏隔离区）

以下事项均已确认有价值，但**明确不进入 1.0 阻断路径**：
- **双向 FFI 多库隔离与 `.h` 自动生成**：1.0 保证单库 `--emit-lib` 稳定导出，多 Zan 动态库同进程共存的运行时隔离放 1.1。
- **Tier-2/3 平台深度实机收口**：iOS Metal 真机视觉回归、Android ARM64 真机、OHOS HAP 签名启动、Wasm WebGL2 真实浏览器像素验证。
- **DAP 时间回溯调试（S18 剩余项）** 与完整图形化 IDE Profiler。
- **85+ Preview 包逐个升格为 1.0 Core**（按真实用户需求分批晋升）。
- **TSan 全自动插桩** 与全 100+ 包持续模糊测试集群。
