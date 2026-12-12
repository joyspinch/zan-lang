# zan-lang 全仓根治 · 可执行任务清单（2026-12-01 架构重置）

> 维护原则：本清单只记当前欠账（未修缺陷与未开工任务）；闭账即移出台账，结论、测试证据与过程由 git 历史承担。**编号稳定不复用**（本重置自 `B-ID228` 起顺延）。

> 领账纪律：按批次自底向上推进，绝不在错位地基上继续叠包。领账修改任何路径前，务必先执行 `git status --short` 核实并发会话在飞文件，严禁触碰他人未提交路径。

---

## 批次 3 · Layer 1 唯一生产自举编译器重建（Zan MIR + LLVM C-API）

- [ ] B-ID238 〔1.0 冻结核里程碑·前置 B-ID235、B-ID237〕**Stage0 C 宿主正式退役里程碑**（`src/*_c/` 与 CI `runtime_c`/C fuzz/sanitizer 均已清零；数组头已切至 `docs/OBJECT_LAYOUT.md` §3.1 的 16B 统一布局并通过 `ZAN_ARR_HDR_16` 兼容 32B 种子自举，macOS arm64 `zanc2_stage2 == gen3 == gen4` 固定点已达成 IDENTICAL）：剩余外部硬门槛——① 发布带 16B Stage2 种子（`ZAN_BOOTSTRAP_SEED`）的首个官方 `v*` 发行版并验证无 Stage0 全端种子自举；② 在 Windows / Linux 完成三端固定点、conformance 100% 与 1.0 体积/性能红线验收。

---

## 批次 5 · Layer 3 极薄跨平台驱动 + 纯 GPU 2D/3D 图形 + 真 AOT 精美 UI

- [ ] B-ID242 〔跨平台图形底座〕统一纯 Zan `IGpuDevice` RHI 后端并全端补齐零回读 GPU 呈现（Phase 1–2 已落主线 `6ad81a7c86` / `181b19290c`：完成强类型 GPU 句柄、`GpuCommandBuffer` 稳态零分配、`GpuBlend.PremulOver` 预乘 Alpha 零 `glBlitFramebuffer` 快路径、`GuiGlContext.DisallowRuntimeReadback` 零回读门禁，以及 `GuiGlBindings.GetSlot` / `GuiRuntime.SetSurfacePremultipliedAlpha` 替换 `GlBridge.zan`/`CadGlBridge.zan` 裸指针算术）：剩余跨端实机项——① 完成 Windows D3D12 与 iOS Metal 视觉回归并转正为默认后端，补齐 WASM WebGL2 零回读直出与 Linux X11/Wayland 规范呈现；② 全端切换默认预乘 Alpha 并彻底移除 `WindowsGdiPresenter` GDI 回退。
- [x] B-ID243 〔前置 B-ID242〕3D 渲染零分配合批重构与 S25 包级隔离收口：已完成 `Mat4.zan` 纯值类型 16-float 内联、每帧单次 `std140` `FrameLightBlock` UBO 上传、`(Pass, Shader, Material, Mesh)` SortKey 合批与千物体稳态 0 B 托管分配验证；已将 `Zan.Game` 中 64 个 GUI/RHI/Markup 绑定文件拆至 `packages/Zan.Game.Gui`、7 个 UDP/TCP Socket 传输文件拆至 `packages/Zan.Game.Net`，`Zan.Game` 彻底剥离对 `Zan.Gui` / `Zan.Gui.Markup` / `Zan.Net` 的依赖并在 `scripts/package_deps_check.py` 锁入 `S25_FORBIDDEN_DEPS` 门禁。

---

## 批次 6 · Layer 4 全栈去运行期反射与商用 1.0 定标

- [ ] B-ID247 〔前置 B-ID238、B-ID246〕商用 1.0 对外差异化验证与门禁锁死（`scripts/bench_1_0_compare.py --check-redlines` 已锁入 `.github/workflows/ci.yml` 三端 Release 门禁；macOS arm64 Zan vs Rust/Go 11/11 红线全绿：单文件 70.80 KB、冷启动 2.985 ms、常驻 1.70 MB、GUI RHI 240 帧 P99 2.0 us / 0 blit / 0 readback）：剩余跨端项——在 CI 完成 Windows / Linux 三端实跑归档，并补齐 C# NativeAOT 与 HTTP QPS/P99 对标。
