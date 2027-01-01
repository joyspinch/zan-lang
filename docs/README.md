# docs 索引

本目录放**语法与开发规范**（七份）与少量**在册设计提案**。2026-11-16 清理掉了 64 份计划/台账/验收/
审计/归档文档（约 1.27 MB）：它们记录的多是某一轮的时点结论，落地后即失真，
读的人却无法分辨哪句还有效——上下文污染与"文档漂移"主要来自那里。规则见
[`WORKSPACE_CONVENTIONS.md`](WORKSPACE_CONVENTIONS.md) 的「docs 文档维护规则」。

**不新增第八份规范**：要写的规范先归到下表某一份；进度、缺陷归因、验收边界进
`TASKS.md` 的 B 编号与提交说明，不进这里。跨多个 B 编号的目标设计可以写成设计提案，
准入、收缩与退出规则见 `WORKSPACE_CONVENTIONS.md` 附录 §7——提案随落地收缩，
全部落地即删除。

## 唯一工程总纲（全生态真源 SSOT）

改动后运行 `python3 scripts/sync_standards.py` 同步至 `ZanAgent/docs/standards/` 与 skills 副本：

| 文档 | 是什么 | 什么时候读 |
|---|---|---|
| [`standards/CONSTITUTION.md`](standards/CONSTITUTION.md) | **Zan 工程总纲标准（唯一研发红线）**：四大北极星、包内分层解耦五条硬规则、目录骨架（≤15）、数据库双红线、前后端契约、唯一 `build/` + `build/_probe/` 与机检门禁 | 所有仓开工与交付前必读 |
| [`standards/FRONTEND_CONSTITUTION.md`](standards/FRONTEND_CONSTITUTION.md) | **Zan 前端与互动标准**：Web / Zan.Gui / Game 三线目录骨架、UI 视觉标尺、四态与双端/DPI/三通道验收 | 涉及 Web / GUI / 游戏时必读 |

## 语言与仓库规范

| 文档 | 是什么 | 什么时候读 |
|---|---|---|
| [`SPEC.md`](SPEC.md) | Zan 语言规范（词法/类型/声明/语句/内存模型/FFI/标准库结构） | 写 Zan、判断"这写法合不合法" |
| [`SPEC.zh-CN.md`](SPEC.zh-CN.md) | 中文精编版：语言主干（词法/类型/声明/控制流/ARC/FFI/异步），不与英文版逐节一一对应 | 想快速抓语言要点 |
| [`WORKSPACE_CONVENTIONS.md`](WORKSPACE_CONVENTIONS.md) | `zan-lang` 本仓协作流程、构建/测试锁与机检脚本细则（AGENTS.md 每条硬规则的可执行正文） | 动手前、遇到流程/验证/提交问题 |
| [`BUILD_TOOLCHAIN.md`](BUILD_TOOLCHAIN.md) | 每平台固定工具链配置（Windows 固定 clang + mozbuild LLVM） | 配置/重建 `build/`、链接失败 |
| [`ZANC_CLI.md`](ZANC_CLI.md) | `zanc` 命令全解：参数、交叉目标、环境变量、标准配方 | 编译/发布/测试命令搞不清 |
| [`STDLIB.md`](STDLIB.md) | 标准库与内建类型的语义契约 | 查 API 语义、改 stdlib |
| [`DIAGNOSTIC_CODES.md`](DIAGNOSTIC_CODES.md) | 编译器诊断码登记表（错误/告警/严检号段与说明） | 查诊断码含义、新增或变更诊断 |

## 1.0 发布契约与入门指南

| 文档 | 是什么 | 什么时候读 |
|---|---|---|
| [`COMPATIBILITY_1_0.md`](COMPATIBILITY_1_0.md) | Zan 1.x SemVer 稳定承诺边界、废弃策略与 ZCSL 商用 FAQ | 评估生产采用、兼容性边界与商用授权 |
| [`TIER_AND_PACKAGES_1_0.md`](TIER_AND_PACKAGES_1_0.md) | 平台 Tier-1/2/3 分级与 Core 20 / Key Verticals / Preview 官方包清单 | 查目标平台支持级别与 1.0 稳定包范围 |
| [`BENCHMARKS_1_0_MACOS_ARM64.md`](BENCHMARKS_1_0_MACOS_ARM64.md) | 可复现的 1.0 公开基准基线与红线门禁实测报告 | 查体积、冷启动、RSS 与算力对标数据 |
| [`ROADMAP_1_0.md`](ROADMAP_1_0.md) | 1.0 全链路治理执行计划与各阶段准出门禁 | 跟踪 1.0 剩余收口项与 1.1+ 演进池 |
| [`guides/QUICKSTART_GUI_5MIN.md`](guides/QUICKSTART_GUI_5MIN.md) | 5 分钟桌面 GUI 实战入门（Zan.Gui 2.x） | 快速构建第一个原生桌面窗口 |
| [`guides/QUICKSTART_HTTP_5MIN.md`](guides/QUICKSTART_HTTP_5MIN.md) | 5 分钟 HTTP 服务端实战入门 | 快速搭建高并发 HTTP 服务 |
| [`guides/MIGRATING_FROM_CSHARP.md`](guides/MIGRATING_FROM_CSHARP.md) | 从 C# 迁移到 Zan 的语义差异与对照指南 | C# 开发者快速上手 ARC 与 Zan 特性 |

## 设计提案（目标设计，落地前不为真）

| 提案 | 状态 | 是什么 |
|---|---|---|
| [`ZAN_STANDARD.md`](ZAN_STANDARD.md) | 主干已落地（P1/P2/P3/P5 与 P4 核心已落地，S8 标准库可空标注持续推进） | 语言与编译器 S1–S33 验收索引与路线图（工程总纲见 `standards/CONSTITUTION.md`） |
| [桌面窗口入门](guides/QUICKSTART_GUI_5MIN.md) | Zan.Gui 2.x | `Window`、同名 HTML、CSS、换肤与编译 |
| [`GUI_REFACTOR.md`](GUI_REFACTOR.md) | 当前架构及迁移记录 | 组件几何、材质、配置与验收，附旧控件树的改造背景 |
| [`UI_AOT_DESIGN.md`](UI_AOT_DESIGN.md) | 旧通道设计记录 | `[HtmlView]`、`zan-gui-aot` 与 ZCSS，供对应项目维护 |
| [`OBJECT_LAYOUT.md`](OBJECT_LAYOUT.md) | 已定案（对应 `B-ID238` 1.0 冻结核） | 全仓唯一二进制 ABI：8B 类头、8B/12B 串头、16B 数组头、`"ZCOF"` 协程帧、`swifterror` 异常 ABI |
| [`BUILD_CACHE.md`](BUILD_CACHE.md) | 纯 Zan 主干已落地（向 `.zmod` 独立编译演进） | 构建缓存（`BuildCache.zan`）与按来源单元分区后端设计 |
| [`GUI_CONTROL_CATALOG.md`](GUI_CONTROL_CATALOG.md) | 编译器专项 | 使用 `ControlCatalog` 的旧控件清单与按需拉入 |

编码规范（含禁自绘等）不在本目录：在 `.agents/skills/`，清单与准入标准见
`.agents/skills/SKILLS_GOVERNANCE.md`。

通过脚本核验本目录没有死链（新增/改动后跑）：

```bash
python scripts/check_doc_refs.py --all
```
