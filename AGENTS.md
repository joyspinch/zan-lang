# AGENTS.md

Guidance for humans and AI agents working in this repo.
- **全生态唯一工程总纲（动手与交付必读）**：[`docs/standards/CONSTITUTION.md`](docs/standards/CONSTITUTION.md)（后端/编译/数据/门禁）与 [`docs/standards/FRONTEND_CONSTITUTION.md`](docs/standards/FRONTEND_CONSTITUTION.md)（Web/Zan.Gui/Game）。
- **本文件是一行式门禁清单**：本仓协作与脚本细则全文在 [`docs/WORKSPACE_CONVENTIONS.md`](docs/WORKSPACE_CONVENTIONS.md)（第 N 条 = WC §N）；语言 S1–S33 验收见 [`docs/ZAN_STANDARD.md`](docs/ZAN_STANDARD.md)；领域专项技能见 `.agents/skills/`（总纲与技能同步跑 `python3 scripts/sync_standards.py`）。

## Directory map

| Path | Contents |
|---|---|
| `src/compiler` `src/runtime` `src/drivers` `src/lsp` `src/dap` `src/pm` | 纯 Zan 正式主干：编译器前后端 / 核心语言微运行时（ARC、IO、调度、同步）/ 平台原生驱动 / 语言服务器 / 调试适配器 / 包管理 |
| `src/fmt` `src/doc` `src/check` | 格式化 / 文档生成 / 静态检查 |
| `stdlib` `packages` | 标准库 / 由 `tools/sdk_packages/zan.lock` 恢复的包。`packages/` 已忽略，包源码在独立仓修改并提交，详见 `docs/PACKAGE_MIGRATION.md` |
| `examples` `templates` `tests` `docs` | 示例 / 项目模板 / 测试 / 文档 |
| `cmake` `scripts` | 构建系统与维护脚本 |
| `build` `dist` `_scratch` | 构建/发布产物与一次性工作（均 git-ignored，绝不提交） |

GUI 应用与组件禁止任何自绘，必须全部用标准库组件来完成。

git hooks（`core.hooksPath`，`cmake -B build` 自动配置）每次 commit/merge/push
机检**遗留冲突标记**与**源码扩展名 >8 MiB 大文件**（WC §0）；`--no-verify`
仅限已证实的误报并写进提交说明。

## Hard rules — 一行门禁，全文见 WC 对应章节

1. **根目录只放长期受控内容**；产物、日志、探针、PR 草稿不进根目录。— §1
2. **一次性最小复现探针统一进 `build/_probe/`（跑完即清，严禁 `/tmp`）**；`_scratch/` 仅用于本仓二分 `git worktree` 与长驻大件（带 README），收尾清理是任务一部分。— §2
3. **唯一相对路径构建进 `build/`（严禁 `/tmp`、禁 `build2` 或 `build/` 内嵌套垃圾子目录）**；Windows 写共享 CMake 构建树走 `scripts/build.ps1`；macOS/Linux 直接 `cmake --build build --target <目标>`，同一时间只跑一个。— §3
4. **长期测试进 `tests/` 并提交**；一次性验证探针放 `build/_probe/` 跑完即清，不混入正式测试。— §4
5. **PR 用 `gh` / 模板**；不在仓库生成 PR 脚本、正文 md、diff 文件。— §5
6. **`.gitignore` 是兜底不是借口**，忽略的文件也不许在源码树堆积。— §6
7. **任务收尾干净、以一次提交结束**：验证过（规则 8）即自行 commit+push，不等批准；绝不 `git add .`。— §7
8. **ctest 整档 opt-in，一轮收口验证一次**：默认验证 = 探针 + 单跑受影响用例（锚定 `ctest -R "^case_<name>$"`，避开 det 孪生）；编辑循环里不跑 ctest，同组 10 分钟内重复跑被机检拒绝；定向跑命中面机检 ≤80 条（smoke 裸跑也拒）；档位只在用户点名或发布门槛跑；档位期间禁止改写共用的工具链、stamp 和测试产物，独立输出的普通编译可并行；验证零复制，禁拉新树/拷文件堆（§2 二分 worktree 除外）。— §8
8a. **普通编译不独占**：直接调用已有 `zanc` 编译应用、探针、编译器源码或做只读检查，输出独立即可并行，不套 `build_gate`。共享构建树写入和测试由 build.ps1 / test.ps1 / 裸 ctest 共用一把跨进程锁，拿不到排队等（先 `-Status` 看锁；持锁者僵死就杀树，租约自动失效）；冲突排队，不另开副本树、不为验证复制文件；公共包用主仓 `packages/`。— §8a
9. **永不建分支**，直接提交 main；删任何分支前先证内容已并入（内容判定）。— §9
10. **编译器有缺陷修编译器，禁止绕行写法**：探针 → 修根因 → 补 conformance 单跑 → 再用自然写法。— §10
11. **并发会话验证过即提交**；stash 前 git status、路径限定；冲突逐文件手工合并、UU 清零，禁止一切单边回退。— §11
12. **回退是决定不是调试手段**，默认向前修；仅限用户点名或有证据的陈旧重复。— §12
13. **总纲与技能唯一真源同步**：总纲只改 `docs/standards/`，技能只改 `.agents/skills/`，改完执行 `python3 scripts/sync_standards.py` 同步至 `ZanAgent/docs/standards/`、`tools/ai_pack/skills/` 与全局副本。— §13
14. **公共机制进独立包仓，模板只放"这个游戏"本身**（判据：换个游戏还成立吗）。— §14
15. **测试产物收口**：一用例 = 一条 ctest = 一个 exe，只进 `build\cases\`；日志归 `build\test-out\`；清扫用 `scripts/clean_build.ps1`。— §15
16. **多任务并行走调度器**：`scripts/sched.ps1 register/heartbeat/finish`，同题拒重、超限排队；裸 ctest 也自动排队。— §16
17. **代码规范机器硬拦截**：增量提交由 pre-commit 自动机检（禁手写 `__` 标识符、禁 stdlib 反向依赖 packages、公开 API 统一 PascalCase、新建文件 ≤3000 行、单函数 ≤400 行、生产源码文件名与主类型同名、包目录与命名空间对齐、单目录 ≤15 文件且禁 `Utils/Helpers/Common`）；独立包仓 `zan-packages-split/*` 挂载共享钩子 `scripts/hooks/pkg` 执行同一标准。— §17
18. **包内分层解耦与按导入精确裁剪**：`using X;` 精确加载无级联，禁隐式全量注册表；不拆微包，包内强制 `Core ← Features ← Presets` 单向分层、Feature Slots、基类 Backing 字段、反射 setter 零反向拉入与 `-Oz` 符号裁剪审计（完整红线见 `docs/standards/CONSTITUTION.md` §1/§8）。— §18

## Build / dev quickstart

- Windows 固定 clang + mozbuild LLVM 配置，别让 CMake 抓到 PATH 里的 TDM-GCC
  （链接失败后 `build\zanc.exe` 可能仍为上一版）——见
  [`docs/BUILD_TOOLCHAIN.md`](docs/BUILD_TOOLCHAIN.md)。
- `cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DZAN_BOOTSTRAP_SEED=<纯 Zan 编译器>`
  （Stage0 C 与全部 `src/*_c` 已删除，种子必填；来源见 BUILD_TOOLCHAIN「自举与交叉链接」）；共享 CMake 构建和测试走
  `scripts/build.ps1` / `scripts/test.ps1`（规则 8a 串行闸）。
- 单程序：`build/zanc <file.zan> --auto-stdlib -o out.exe`（发布加 `--publish`）。
  全部旗标/交叉目标/测试配方见 [`docs/ZANC_CLI.md`](docs/ZANC_CLI.md)，
  改参数解析时同一提交更新它。

