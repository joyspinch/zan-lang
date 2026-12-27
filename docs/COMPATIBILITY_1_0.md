# Zan 1.x 兼容性承诺与 ZCSL 商用 FAQ

> **适用范围**：Zan `1.0.0` 及后续所有 `1.x` 次版本（`1.1.0`、`1.2.0` 等）与修订版本（`1.x.y`）。
> **联动基线**：[`docs/TIER_AND_PACKAGES_1_0.md`](TIER_AND_PACKAGES_1_0.md)、[`docs/ZAN_STANDARD.md`](ZAN_STANDARD.md)、[`docs/ROADMAP_1_0.md`](ROADMAP_1_0.md)。

---

## 一、1.x 兼容性承诺（SemVer 冻结边界）

### 1. 稳定承诺范围（1.x 内禁止破坏性变更）
以下资产在 `1.0.0` 发布后进入 **1.x 稳定承诺**：
- **核心语言语法与语义**：`docs/SPEC.md` 定义的词法、类型系统、泛型、ARC 与 `weak` 内存模型、`async`/`await`、错误处理、`[NoAlloc]` 与 `--strict-null` 规则。
- **标准库（`stdlib/`）**：`System.*` 公开类型、方法签名与可空标注。
- **Core 20 官方包**：见 [`docs/TIER_AND_PACKAGES_1_0.md`](TIER_AND_PACKAGES_1_0.md) 冻结的 20 个核心包（`Zan.Net`、`Zan.Web`、`Zan.Mvc`、`Zan.Json`、`Zan.Xml`、`Zan.Data`、`Zan.Security`、`Zan.Gui`、`Zan.Drawing`、`Zan.Testing`、`Zan.Bench` 等），统一发布不可变 SemVer Tag（`v1.0.0`）。
- **统一 `zan` CLI 核心命令**：`zan build` / `run` / `test` / `bench` / `publish` / `pkg` / `check` / `fmt` / `doc` / `symbolicate` 的基本参数语义与退出码。
- **崩溃与诊断 Schema**：`zan-crash-v1`（含 `image_base`）与 `zan-arc-snapshot-v1` 的既有字段只增不删。

### 2. 允许的演进（不视为破坏性变更）
- 新增语法糖、标准库 API、编译器优化、新增诊断警告（不把既定合法代码升级为默认错误，除非属于安全漏洞修复并经过废弃周期）。
- 编译器内部 MIR、LLVM IR 生成细节与非公开运行时符号（`zan_fn_*` 修饰名）。
- **Preview 包（81 个）** 与 **Tier-2/3 目标平台**：在升格为 Core / Tier-1 前允许按需调整 API，且会在 Release Notes 中明确标注。

### 3. 废弃与安全例外
- 任何稳定 API 如需替换，必须先标记废弃至少 **2 个次版本** 并提供自动迁移提示，在 `2.0.0` 之前不移除。
- 涉及严重安全漏洞（如 HTTP 请求走私、内存越界、加密协议降级、XML 实体炸弹）的默认策略收紧允许在补丁版本直接生效，并在安全公告中说明开关或迁移方式。

---

## 二、ZCSL 协议商用与生态 FAQ

> 本节为工程与产品说明，不构成正式法律意见；如企业法务需正式条款文本，请以仓库根目录 `LICENSE` 原文为准。

1. **用 Zan 编译出来的商业闭源软件（桌面客户端、游戏、SaaS 后端）可以免费商用和分发吗？**
   可以。使用 Zan 编译器与官方标准库/Core 包编译生成的**用户应用程序产物**（EXE / macOS App / Linux 二进制 / 服务端程序）归开发者自身所有，不要求开源业务代码。
2. **企业内部搭建私有包镜像或自研内部包，有没有限制？**
   支持。`zan-pm` 面向企业内网支持锁文件离线还原与私有包源；企业自研的第三方/内部 Zan 包可自由选择自身协议（MIT / Apache-2.0 / 商业闭源等）。
3. **如果要修改 Zan 编译器或官方核心包本身并重新分发工具链呢？**
   对编译器与官方仓库本身的修改及再分发须遵守 `LICENSE` 中的具体条款；向主仓提交 PR 或在社区发布独立第三方包均无需特殊商业授权。
4. **1.0 的长期支持（LTS）与升级路径如何？**
   `1.x` 系列保持向后兼容，`zan upgrade` 支持平滑升级工具链，且所有 Core 20 包在 `zan.pkg` / `zan.lock` 中均锁定精确版本号与 SHA-256 哈希，确保构建多年可复现。
