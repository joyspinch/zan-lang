# zan-lang 全仓根治 · 可执行任务清单（2026-12-01 架构重置）

> 维护原则：本清单只记当前欠账（未修缺陷与未开工任务）；闭账即移出台账，结论、测试证据与过程由 git 历史承担。**编号稳定不复用**（本重置自 `B-ID228` 起顺延）。

> 领账纪律：按批次自底向上推进，绝不在错位地基上继续叠包。领账修改任何路径前，务必先执行 `git status --short` 核实并发会话在飞文件，严禁触碰他人未提交路径。

---

## 批次 3 · Layer 1 唯一生产自举编译器重建（Zan MIR + LLVM C-API）

- [ ] B-ID238 〔1.0 冻结核〕发布包含 16B Stage2 种子的首个官方 `v*` 发行版，用发行种子验证 Windows / Linux / macOS 无 Stage0 自举、固定点、conformance 100% 与 1.0 体积和性能红线。

---

## 批次 5 · Layer 3 极薄跨平台驱动 + 纯 GPU 2D/3D 图形 + 真 AOT 精美 UI

- [ ] B-ID242 〔跨平台图形底座〕完成 Windows D3D12、iOS Metal 实机视觉回归后切为默认后端；验收 WebGL2、X11、Wayland 的 GPU 零回读呈现；全端默认预乘 Alpha（`WindowsGdiPresenter` 回退已在 `zan-gui` 移除）。

---

## 批次 6 · Layer 4 全栈去运行期反射与商用 1.0 定标

- [ ] B-ID247 〔前置 B-ID238〕排查 Linux / macOS CI 失败，完成同一版本 Windows、Linux、macOS Release 红线验收及含 C# NativeAOT、HTTP QPS/P99 的三端报告归档。
