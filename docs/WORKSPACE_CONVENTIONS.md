# 仓库工作区规范 (Workspace Conventions)

本规范是仓库全部硬规则的**唯一全文**；`AGENTS.md` 的"第 N 条"即本文的 §N
（一行门禁在 AGENTS.md，可执行流程在这里）。所有贡献者（包括 Devin/AI 会话）
都必须遵守。

## 0. 并发踩踏防护闸门（git hooks，强制生效）

本仓库通过 `core.hooksPath` 启用 `scripts/hooks/` 下的闸门脚本，把 §11/§11.1/§12
的纪律变成机器强制，任何会话（含 AI）绕不过：

- **pre-commit**：拦截带 `<<<<<<<`/`=======`/`>>>>>>>` 冲突标记的暂存内容
  （= 一次没做手工合并的单边解决），以及混进源码扩展名的 >8 MiB 大文件
  （构建产物/日志假扮源码）。
- **pre-merge-commit**：`git merge` / `git pull` 前，若索引里**非冲突文件**
  带冲突标记（= 陈旧副本要覆盖已提交内容），拒绝合并。
- **pre-push**：推送前扫描所有待推提交，重复上述两项检查。

绕过方式只有 `git commit --no-verify` / `git push --no-verify`，且仅限
**已证实为误报**的场景，并在提交说明里写明。hook 为纯 POSIX sh + git，
Windows（Git Bash）与 Linux 行为一致；`cmake -B build` 配置阶段会自动设置
`core.hooksPath`（见根 CMakeLists.txt），新 clone/新 worktree 首次配置即生效。

hooks 管不住的部分（untracked 堆积、stash 纪律、路径限定 add）仍是
本规范 §2/§7/§11 的人工义务。

## 1. 根目录保持整洁
仓库根目录只允许存放**长期、受版本控制**的内容：源码目录（`src/`、`stdlib/`、`examples/`、`tests/`、`docs/`、`cmake/`、`scripts/`、`toolchain/`、`assets/`）、`CMakeLists.txt`、`README.md`、`LICENSE`、`.gitignore` 等。

禁止在根目录留下：
- 编译产物（`*.exe`、`*.dll`、`*.so` 以及无扩展名的原生二进制）
- 运行/调试日志（`dbg_*.txt`、`iodbg*.txt`、`debug*.txt`、`ir.txt`、`stdout`、`srv_pid.txt`）
- PR/提交流程产物（`commit_msg*.txt`、`pr*_body.md`、`pr*.diff`、`*.patch`、`pr_meta.json`、`.dev_*`）
- 一次性脚本（`mkpr*.py`、`updpr*.py`、`push.bat`、`_*.ps1`）

## 2. 所有临时文件放进被忽略的目录
任何调试、探针、benchmark、草稿文件一律放进 `_scratch/`（已被 `.gitignore` 忽略）。不要散落在源码树里。

**清理是任务收尾的一部分，不是可选项。**（2026-09 清理时 `_scratch` 已积到 48G：bisect 整树、A/B 快照、SDK 解压副本只进不出，没人认领。）规则：

- 会话里造的树**当场造、当场收**：bisect 用 `git worktree add _scratch/xxx_wt <commit>` 开树，定位完 `git worktree remove --force` + `git worktree prune`（掉注册的 worktree 目录就是纯垃圾）；A/B 对照、stdlib 整树快照**复用固定目录名**（如 `_scratch/zanc-good`、`_scratch/zanc-mine`）覆盖使用，不新起名字，对照一结束当场删。二分定位的 worktree 只当检查点快照，**不当构建环境/公共包来源**（见 §8a）。
- 确实要留的大件（SDK、工具链、会话库等再取成本高的）**必须带一页 `README.md`**，写明是什么、怎么再取；带 README 的条目会被 `scripts/clean_scratch.ps1` 跳过。
- `_scratch` 涨过几个 GB 就跑 `scripts/clean_scratch.ps1`：默认 dry-run 只列清单，`-Apply` 才真删；默认清 7 天前的条目（按条目内最新文件时间算，别按目录自身时间），`-KeepDays N` 可调。

## 3. 构建产物只进 build/
使用 CMake 的 out-of-source 构建：`cmake -B build && cmake --build build`。产物留在 `build/`（已忽略），绝不手动拷到根目录或提交。写共享 CMake 构建树时走 `scripts/build.ps1`（§8a）。没有 pwsh 的平台（macOS/Linux）允许直接 `cmake --build build --target <目标>` 与锚定的 `ctest -R "^case_<name>$"`，自觉保证同一时间只有一个共享 CMake 构建或共享测试在跑。

## 4. 测试放对位置
真实测试进 `tests/`（泄漏回归进 `tests/leak/`）并纳入版本控制；一次性内存/泄漏探针进 `_scratch/`，不要混在正式测试里。

## 5. PR 使用规范工具
使用 `gh` CLI / PR 模板创建 PR，不要在仓库里生成 `mkpr*.py`、PR 正文 md、diff 文件。这些草稿如需保留，放 `_scratch/`。

## 6. .gitignore 是兜底，不是借口
即使某类文件已被忽略，也不应在源码树里堆积；忽略规则只是防止误提交，整洁仍需人为维护。

## 7. 收尾清理与提交
每轮任务结束前运行 `git status`，确认没有多余的未跟踪文件。若有，删除或移入 `_scratch/`。提交前 review `git diff --stat`，只提交与任务相关的改动，绝不盲目 `git add .` / `git add -A`。

**验证通过后应自行提交**：验证方式按 §8——探针 + 受影响单用例跑通即为验证
完成。通过后直接 commit 到 `main` 并尝试 push——不要等待用户批准，也不要把
已验证的工作留在未提交状态。push 因网络等原因失败时，说明情况即可，提交留在
本地 `main`。仅当验证未通过，或工作区混入了不属于本任务、不可触碰的在途改动
时才暂缓提交（此时明确说明留了什么、为什么）。

## 8. ctest 整档 opt-in——默认验证是探针 + 受影响单用例，一轮收口验证一次

ctest 整档（smoke/standard/full，`scripts/test.ps1 <tier>` 或 `ctest -L <tier>`）
**不是默认验证步骤，包括编译器/运行时/stdlib 改动**：整档把每个核打满几十分钟，
且重链 `zanc` 会让全部测试产物失效（实测 2026-11-04：smoke 428 / standard 1653 /
full 2860 条，full ≈10.6 CPU·h；数字会漂移，现查 `ctest -N -L <tier>`）。

- **验证节奏（这是行为规则，不是性能调优）**：一轮任务**收口时验证一次**；编辑
  循环里只做 A 档判定（`zanc` 编译/类型、金样 diff、探针）。"改几行就重跑一组
  ctest"不是勤奋是内耗——重跑只重跑**输出会变的那一条**（同一 `-Match` 组 10
  分钟内重复跑会被机检拒绝，`-Force` 才放行）。
- 默认验证直接且便宜：编译并运行受影响的程序/探针
  （`build\zanc.exe <file.zan> --auto-stdlib -o _scratch\out.exe`）、diff 受影响的
  金样/诊断，有同名测试用例就**单跑该用例**（`ctest -R "^case_<name>$"`，秒级）。
- **命中面预算（机检）**：定向跑一次 ≤ 80 条——`scripts/test.ps1` 对任何档位先
  `ctest -N` 数命中，超了直接拒绝并给收窄提示；smoke 裸跑（≈428 条）同样被拒。
  收窄用 `tools\agent\verify.ps1 -Paths <改动文件>`：stdlib/、packages/、examples/ 按
  **import 依赖**现推最小命中面（旧映射 `^conformance_` 一次命中 1181 条，且根本
  匹配不到 `tests/conformance` 生成的 `case_*`，双重错误，已废）。
- **单跑用锚定正则**：`ctest -R "^case_<name>$"`。不锚定会误中
  `case_det_<name>` 孪生（full 档，每案双编译、百秒级）；定向跑（`-Match`）会
  自动排除 `^case_det_`——那道确定性透镜只属发布门。
- 不要把整档当 pre-commit 步骤，也不要为小的后续修改重跑整档：只有**用户明确
  要求**或**约定好的发布门槛**（`full`——determinism/leakcheck 孪生 + 自举——仅是
  发布门）才跑整档。
- 手跑探针 + 受影响单用例就是完整验证，不需要"升级"成整档。
- **零复制验证**：探针放主树 `_scratch/`，用主树 `build\zanc.exe --auto-stdlib`
  就地编译；测试在 `tests/` 经 ctest。**为验证把 stdlib/包/源码/构建树复制到任何
  新目录都是违规**——"另开一份"（§8a）也包括"拉个文件夹拷一堆文件进去跑"；公共
  机制就位、副本只制造漂移与重复构建。唯一例外是 §2 的二分短命 worktree。
- **档位期间保持测试输入和产物稳定**。禁止改写共享编译器、运行时、stdlib stamp
  和测试使用的输出。允许同时调用已有编译器写入独立目录。

### 8a. 普通编译并行，共享写入串行

- **直接运行已有 `zanc` 不拿 `build` 锁**。编译桌面程序、服务端、发布包、探针、
  编译器源码自身，以及 `--check-only`、独立目录的诊断对比都可并行，包括共享测试期间。
  例如 `build\zanc.exe app.zan --auto-stdlib -o _scratch\任务名\app.exe`。
  输出、中间文件和日志须互不覆盖。固定同名输出用专属锁，如 `build_gate.ps1 -Name gallery-GuiGalleryDev`。
  旧脚本显式套用未指定 `-Name` 的 `build_gate.ps1` 仍会申请共享锁，普通编译请移除外层锁。
- 编辑源码本身无需构建锁。**更新共享工具链或写同一 CMake 构建树**（含自举、配置、
  运行时和 stamp 更新）与共享 CTest 仍互斥。需要保持同一工具链版本的验证按共享测试处理。
  判断依据是共享写入和版本一致性，不能因为命令用到 `build\zanc.exe` 就排队。
- 共享 CMake 构建：`pwsh -File scripts/build.ps1`（**不要裸跑 `cmake --build build`**）。
- 测试：`pwsh -File scripts/test.ps1 <tier> [-Match <name>]`。
- 两把脚本共用一把跨进程锁（`scripts/build_gate.ps1`），拿不到就**排队等**
  （默认 30 分钟超时，超时报错而不是静默绕过）；看谁占着锁：`-Status`。
- **排队也要看表，别干等**：排队前先 `-Status`。持锁者若已僵死（进程活着但
  长时间无进展——例如测试子进程挂死），按孤儿处理：杀掉它的进程树，租约按
  进程存活判定**自动失效**，下一个直接接手。教训（2026-11-04）：一颗卡死的
  `selfhost_diff` 孙进程把锁占了 10+ 小时，另一会话在闸里陪等 10 小时没超时
  ——机制写出来了也要看它有没有真在转，锁不是理由，是排队的原因。
- **为什么是"等"而不是"另建一棵构建树"**：另建（`build_mine`、`zan-pkgs`…）
  是用磁盘换隔离——几百 MB 到 2 GB 的重复构建，公共包一改副本就漂移；副本没有
  让共享状态消失，只是把它藏起来，漂移照旧（实测一次并发多出 2.7 GB 重复构建
  树 + 一个 247 MB 仓库副本，公共包仍旧不同步）。
- 公共包从独立仓按 `tools/sdk_packages/zan.lock` 恢复，编译直接用主仓库 `packages/`（编译时
  `--package-project zan-lang`）；worktree 会漂移且规则 9 禁分支。二分定位的
  短命 worktree 除外（§2）——它只当检查点快照，不当包来源/构建环境。

## 9. 分支完结即删——删除前先证内容已并入

仓库纪律是**永不建分支、只推 main**（AGENTS.md 第 9 条），但仍会出现并行会话
或外部工具留下的分支。分支滞留本身不是"合并待办"——很多分支的工作早已通过
cherry-pick / 重写提交 / 并行同修进了 main，只有血缘断了
（`git log main..<branch>` 永远显示"未合并"）。判据是**内容，不是提交号**。

**删除一个分支前的证据清单**（每条独占提交都要过）：

1. `git log --oneline main..<branch>` 列出提交号上 main 没有的提交；
2. 逐提交找 main 里的对应物：同文件 blob 对比
   （`git rev-parse <branch>:<file>` vs `main:<file>` / `<等价提交>:<file>`）、
   或按提交信息/特征内容（函数名、TASKS 条目）grep main 侧历史；
3. 三种可判"已并入"的结论：① tip 是 main 祖先；② 有逐字节等价的
   main 提交；③ main 侧以**超集形态**包含其改动（后续提交在同一文件上
   继续演进，分支侧只是旧快照——用"main 在该文件的后续提交数 + 特征
   内容已在"作证）；
4. 证据齐了先钉 tip 再删：`git tag archive/<分支名>-<日期> <tip>`，
   然后 `git branch -D`（远端 `git push origin --delete <branch>`）。
   archive tag 保留至少一个月后可随大扫除清理。

**禁止**：看到 `not fully merged` 就把分支留着当"待办"、或反过来不取证据
直接 `git branch -D` 扔掉真未合并的工作；拿不准的分支在交付说明里列出来
请人工裁决。

## 10. 编译器有缺陷就修编译器，不要绕过
上层 Zan 代码（stdlib、examples、工具链）跑不通时，若根因在编译器或运行时，
**默认做法是去修 `src/compiler/` / `src/runtime/`**，而不是把 Zan 代码改写成一种
能躲开缺陷的形态。典型的"绕过"包括：`foreach` 坏了就手写 `while (i < n)` 下标循环、
`byte[]` 坏了就用 `string` / `NativeMemory` 手搓字节缓冲、Zan 实现不可达就在 C 侧
加一层硬编码、数组没有长度就额外传一个 `count` 参数。这些形态正是 `TASKS.md`
A15 里那批债务的来源：每绕一次，根因就被掩盖一次，并顺着标准库扩散。

流程：
1. 在 `_scratch/` 里缩成一个最小探针，确认是编译器/运行时的问题而不是用法问题；
2. 定位根因并修复，宁可改 irgen / checker / runtime，也不改上层写法；
3. 在 `tests/conformance/` 补一个用例锁住行为；
4. 验证：探针跑通 + 新增 conformance 用例**单跑**（`ctest -R conformance_<name>`，
   秒级）；ctest 整档只在用户明确要求或发布门槛时跑（§8），不要默认跑档；
5. 然后再用自然的 Zan 写法改写上层代码。

确实超出当前任务范围时**也不能静默绕过**：把探针和根因写进 `TASKS.md` 对应章节
（新问题编号顺延），在交付说明里明确指出，取得一致后才允许临时形态存在。

## 11. 并发会话共享同一工作区——改完即提交
多个 AI 会话/开发者可能同时在本工作区写入。任何停留在工作区或暂存区的已验证改动，
随时可能被其他会话的 `git stash pop`、`git reset`、大范围 `git checkout` 覆盖——
表象是"已提交的功能被批量回退"，实际是陈旧快照踩踏了共享工作区。

- 每个完整改动在验证通过后**立即 commit 并 push**，不跨步骤攒批，
  不把已完成的工作长期留在工作区/暂存区。
- stash 纪律：`git stash` / `pop` / `apply` 前先 `git status`。树上若有其他会话的
  在途改动或未跟踪文件，用路径限定的 `git stash push -- <paths>` 只搁置自己的文件，
  或把并行工作挪进独立 `git worktree`；**不要把旧快照 pop 到新 HEAD 之上**。
- pop 发生冲突时：以已提交的内容为准解决冲突，只重新套用真正的新工作；
  绝不提交一批会删除已提交特性的大回退 diff。

### 11.1 冲突与并发读写：修复合并，禁止回滚丢弃

共享工作区里 UU 冲突、`<<<<<<<` 标记、或对同一文件的并发编辑，含义是**两条工作线
都需要保留**，处置方式是手工合并，而不是让冲突"消失"。

**逐文件修复流程**（每个冲突文件都过一遍，不许跳）：

1. 读两侧内容：`git show :2:<file>` 是已提交/HEAD 一侧，`git show :3:<file>` 是
   在途（stash/并行会话）一侧；`git log --oneline -5 -- <file>` 看两条线各自的
   提交意图。
2. 合并原则：**已提交的特性无条件保留**；在途一侧只取"HEAD 里没有的真新工作"。
   两侧各自新增的代码块通常都要；同一段代码两边改了，按语义取舍后手工重排，
   必要时把两侧的意图都接住（如两批新 API 并存）。
3. 判定某侧可丢弃必须有证据：grep HEAD 确认内容已提交，或 blob 对比
   （`git show :3:<file> | git hash-object --stdin` 对比 `HEAD:<file>`），
   证明它是已提交内容的陈旧副本——并在交付说明里写明证据。
4. 逐文件 `git add <file>` 标记解决；**必须清零每一个 UU**
   （`git status` / `git diff --name-only --diff-filter=U` 为空）后才算修完。
5. 用最窄的方式验证：直接编译运行受影响的程序/探针；确需测试档时按改动面
   `-R` 窄化，不要整档跑 `standard`/`full`。通过后立即 commit。
   commit message 说明冲突来源与两侧取舍。

**明令禁止的"解法"**（全部等同于把并行会话的工作批量回退）：

- `git checkout --ours .` / `git checkout --theirs .` / `git checkout .` 整树单边
- `git reset --hard`、`git merge --abort` / `git stash pop` 冲突后不处理直接再 pop
- 删除冲突文件再从某一侧拷回旧版本
- 挑几个文件解决、剩下的 UU 留给"下一个会话"
- 留着 `<<<<<<<` 标记提交

**判断题**：只有一种情况允许单边——有第 3 步的证据证明另一侧是陈旧重复。
其余一切冲突都按第 1-5 步合并。修不动、两侧语义无法调和时，停下来在交付说明里
列明冲突文件与两侧差异，请人工裁决；不要为了"收尾干净"倒向任何一侧。

## 12. 回退是决定，不是调试手段——禁止随意回退代码

回退代码的默认动机是"让眼前的问题消失"，这会把别人（或上一个会话）已验证的
工作一起埋掉。**默认永远向前修**：复现 → 定位根因 → 修复；而不是 `git
checkout` / `git restore` / `git reset --hard` 抹掉报错、拿旧版本文件整个
覆盖、`git revert` 别人的提交、或因为行为不对就把刚提交的代码注释/删掉。

允许回退的只有两种情况：

1. 用户明确要求回退；
2. 有证据证明目标代码是陈旧重复或确定损坏（`git log` / `git blame` 查来历、
   blob 对比证内容），并在交付说明里写明证据。

涉及其他会话的在途改动或已提交特性时，先停下来向用户说明，取得同意再动手；
冲突场景一律走 §11.1 的手工合并流程。拿不准就报告问题，不许为了"收尾干净"
倒退回去。

## 13. 经验沉淀进 skills——三副本同一提交同步

验证过的教训必须进 skill，且持续增删迭代。项目级 skills 在 `.agents/skills/`
（当前 13 个；清单、定位与准入标准见
`.agents/skills/SKILLS_GOVERNANCE.md`）。规则：

- 会话中**验证过**的新经验（踩坑后成立的解法）当天并入对应 skill，
  与功能同一提交；跨项目可复用的写通用节，项目专属写项目节。
- 被**推翻**的旧经验在同一提交里删除——skill 里不留"可能也对"的
  僵尸规则，宁缺毋滥。
- 每条规则带"为什么"（踩过的坑）；没有坑出处的新增不予合入。
- 动手前先查 skill：同类的坑别人踩过就不要再踩一遍。
- **三份副本都要走到**（只改工作区 = 用户项目永远收不到教训）；2026-11-28 起允许
  先只提交工作区 ①，②③ 在紧随其后的单独提交里同步，不必与功能同一提交：
  ① 工作区 `.agents/skills/`（活源，LF）→ ② `tools/ai_pack/skills/`
  （发布变体：剥离"在 zan-lang 仓库内工作"节、仓库内路径改写成通用说法）→
  ③ `C:\Users\<user>\.agents\skills\`（②的字节副本，zcode 在仓库外使用）。
  `scripts\sync_skills.ps1` 报告 ①↔② 漂移（VARIANT 条目 = 人工维护的
  变体，需人工比对），`-SyncGlobal` 把 ② 字节复制到 ③。
- skill 写作规范（行数上限、description 长度、references/ 拆分、路径可落地）
  以 `SKILLS_GOVERNANCE.md` 为准。

## 14. 公共机制进包，模板只放"这个游戏"本身

`templates/` 里出现通用子系统（物流/配方、存档、寻路、成长表、回合规则……）
就是放错了——判据是"**换个游戏还成立吗**"：成立 → 抽成独立 `Zan.*` 包，
模板只留玩法规则、界面、入口与资源。模板是"怎么做一个游戏"的示范，公共库散在
模板里会被每个项目各抄一份，修复无法回流。

- 动手前先查 `packages/` 是否已有同类模块（复用优先，§10）。该目录由 CMake 自动恢复并被 Git 忽略。改包时在独立开发仓提交、推送后更新主仓锁文件，见 [迁移说明](PACKAGE_MIGRATION.md)。
- 抽包时把配套的无头测试一起搬过去——包的测试跑在包上，不是跑在某个模板上。
- 坑出处：coreforge 曾在模板里长出 261KB 工厂自动化引擎，抽出为
  `Zan.Game.Factory` 时才发现其存档读回全线失败（查裸字段判整数、解析出的
  JSON 数字带 `numRaw` 文本）——被模板藏起来的腐化，进了包就会被迫面对。

## 15. 测试产物必须收口，不许散着堆

每个 conformance 用例都把自己的可执行文件编到 `build\` 下——历史上全编在
`build\` 根目录，几百轮测试之后根目录堆了 **1884 个一次性 exe / 6 GB**，
真产物只剩 4 个。规矩：

- **一个用例 = 一条 ctest 条目 = 一个可执行文件**：conformance / 泄漏 /
  ARC 三个结论共用同一份插桩产物（`build\cases\case_*.exe`），determinism
  另立一条 `case_det_*`（它要比两次代码生成，多半不产可执行文件，只留一枚
  stamp）。**别再把同一个源编成多个 exe**——孪生档的老写法是同一份源码编
  三遍（普通版 / `--check-leaks` / `--arc-guard`）跑三遍，一轮全量下来是
  3500+ 个 exe、4700 个一次性文件，而每个程序本身只跑几毫秒。
- **用例产物只有一个去处**：`build\cases\`（`CMakeLists.txt` 里所有
  `OUT_EXE=${CMAKE_BINARY_DIR}/...` 都指向那里）。`build\` 根只留真产物
  与工具链。新增用例时不要另开目录，也不要写回根目录。
- **它是缓存，不是垃圾**：`run_case_modes.cmake` 靠"源文件/编译器/stdlib
  stamp 没变就复用旧 exe"加速。全删等于每轮重编一千多个程序，所以按
  **最近使用 + 体积上限** 清扫，别一把删光——`scripts\clean_build.ps1`
  干这件事（`-KeepDays` / `-MaxCacheMB`）。
- **日志合并成一份**：`ctest` 的完整输出归档到
  `build\test-out\<tier>-<时间>.log`，只留最近 5 份；不要每个用例一个
  输出文件散在 `build\` 里。
- 清扫在 `scripts\test.ps1` 跑完 ctest 后自动执行；手动扫用
  `scripts\clean_build.ps1`（默认 dry-run，`-Apply` 才删）。
- 坑出处：`build\` 根的用例 exe **不是 cmake 编译产物**（没有同名
  `.dir` 中间态，是 `tests/run_case.cmake` 每次现场编译的），所以删掉
  安全、下次会重新生成——但 `build\` 根同时躺着 `ld.lld.exe`、
  `repomap.exe`、`zan-mcp.exe` 等真工具链，**按名字猜着删会踩到它们**，
  所以保留清单写死在 `clean_build.ps1` 里，不按通配符删。

## 16. 多任务并行靠调度器，不靠"复制一份躲开"

仓库里已经有自动协调机制，用它，别手抄、别另开一份：

- **共享构建树与测试**（独立编译见 §8a）：`scripts/build.ps1`、`scripts/test.ps1`、**裸 `ctest`**
  都走同一把锁（`scripts/sched.ps1` 的租约）。裸 ctest 也自动排队——钩子
  挂在 CMake 生成的 `CTestCustom.cmake` 上（`scripts/ctest_gate.ps1`），
  谁跑都一样，**绕不过去**。拿不到就排队等（默认 30 分钟，超时报错，
  不静默绕过）。
- **任务准入**：派 worker 前先
  `pwsh -File scripts/sched.ps1 register -Title "<任务名>"`——**同题已在跑
  直接拒**（exit=2，点名是谁在跑），并发超上限就排队（默认 4）。长任务
  用 `heartbeat -Id <lease>` 续租，结束时 `finish -Id <lease>`（顺手清掉
  它登记的副本）。派发前先 `status` 看一眼有几条在跑。
- **副本自动回收**：`scripts/sched.ps1 reap`（每次 build/test 跑完自动
  执行）清掉过期任务租约，以及**没人引用的仓库外 worktree 副本**——删前
  先证明"内容已在主仓"（工作树干净 + HEAD 是 main 的祖先）；有独有提交
  或未提交改动的会保留并报出来，不硬删。
- 机制细节与踩过的坑见 `.agents/skills/zan-dev-standards/references/verification.md`
  的「并发会话的串行纪律」与「PowerShell 脚本协作的几个坑」两节。

## 17. 代码规范机检闸门（机器强制拦截）

规范靠人肉自觉必然破窗，必须由脚本在提交瞬间强行拦截。门禁由 `scripts/hooks/pre-commit`
在每次 `git commit` 时机检暂存区增量（`scripts/check_code_standards.py --staged`），
违规直接阻断退出（耗时 <0.2s，不增加心智负担）：

1. **绝对禁止业务代码手写双下划线 `__` 前缀**：
   `packages/`、`stdlib/`、`examples/`、`templates/` 下的手写 `.zan` 代码严禁新增
   `__` 标识符（类名/方法名/变量名）。`__` 严格保留给编译器内部代码生成与 ABI 注入，普通私有成员一律用普通驼峰或单下划线。
2. **标准库绝对单向依赖（严禁反向依赖）**：
   `stdlib/` 源码严禁出现 `using Zan.`。标准库是语言基石，反向引用扩展包会破坏编译闭包与 `--no-packages` 纯净环境。
3. **公开 API 强制 PascalCase（大驼峰且无下划线）**：
   `.zan` 代码中的 `public class`、`struct`、`interface`、`enum` 以及 `public` 方法名首字母必须大写，且禁止使用下划线（如 `Get_Data`、`get_data` 均会被拦截）。
4. **增量防膨胀熔断**：
   新增加的文件行数限制在 3000 行以内；单函数控制在 400 行以内（2026-11-28 由 1200/120 放宽：引擎与玩法包的大块迁移按功能完整成文件，硬切反而制造跨文件耦合）。仍禁止制造新的巨石单体文件。
   `.zan` 块体方法从签名首行计至闭合花括号，包含空行、注释和条件编译各分支。机检以暂存内容为准，新增或跨过上限的函数会被拦截。存量超限函数按文件、所属类型和去空白后的签名与 `HEAD` 比对，允许保持或缩短，Git 识别的重命名沿用原路径基线。
5. **Zan.Gui 分层棘轮（只减不增）**：
   `scripts/gui_layer_rules.py` 逐文件比对暂存版内容与 `scripts/gui_layers_baseline.json`，计数超出基线即拦截：
   Zan.Gui 包内向上依赖（按目录判层，含引用兄弟包命名空间）、Widget/Component 新增即时模式入口
   `Render(App …)`、新增 App 输入仲裁调用（ClaimClick、BlockHitsRect…）、设计器文档以外的 html 新增
   `data-dock/fx/fy/fw/fh/span`、Zan.Gui 以外新建 `Signal*`。修掉违规后对改动文件运行
   `python scripts/gui_layer_rules.py --update <文件…>` 锁定收紧（`git mv` 时新旧路径都传）；基线总数上升会被拦截，确属必要时设置
   `ZAN_GUI_BASELINE_RAISE=1` 并在提交说明写明理由。全树核对：`--report`。规则与迁移边界见 `TASKS.md` 的 B-ID171～179。
   暂存了 Zan.Gui 源码时要扫一遍 Gui 家族声明建类型表，这类提交的机检约 1 秒。
6. **包源码目录与命名空间对齐**
   `packages/<Pkg>/src/<Dir>/...` 下新建 `.zan` 文件声明的 `namespace` 必须与目录层级一致（允许 `Models/` 子目录归属父命名空间），防止再出现几十上百个不同职责的文件堆进同一个扁平根命名空间。

7. **从入口能定位实现，从字段能反查读写**
   - 目录按业务域、子功能、职责分级。独立类型各有同名文件，大小写一致。同一类型的 `partial` 分片用 `类型.职责.zan`。例如 `SurvivorGame.Combat.zan` 属于 `SurvivorGame`，新增独立类型用自己的文件。同步更新构建清单、视图、模板、测试和文档中的路径引用。
   - 服务端用 HTTP 动词和 URL 核对路由、控制器目录、同名文件和动作。沿实际调用核对 DAO、实体、表和列，保留显式映射与既有协议。例子与反查步骤见 `server-dev-standards` §二。其他应用从界面事件、命令或游戏输入追到实际状态变更与存储。
   - 机检覆盖 `src/`、`stdlib/`、`packages/<包>/src/`、`templates/`、`examples/`、`tools/` 的 `.zan`。跳过 `tests/`、`fixtures/`、模板与示例的 `main.zan` 及类库模板的 `lib.zan`。模板项目名占位符按 `App` 处理。保留纯委托集合 `*Delegates` 和 `Models/*Models`。无可识别顶层类型时不推测。存在唯一公开非委托类型时优先核对它，其余多类型文件匹配一个候选只表示可定位主类型，独立职责是否需要拆分由评审判断。
   - 新增与重命名核对目标路径，原路径修改与 `HEAD` 比对，既有同一错配不阻断无关修复。`python -B scripts/check_code_standards.py --audit-names` 只读 Git 索引，列出错配路径和分区统计，可追加 `templates/game` 等路径。直接传文件名检查工作区文件。审计清单只作排查线索，迁移时逐模块核对依赖、兼容性并运行相关测试。

8. **单层目录密度与职责分层（主仓与后续独立包通用）**：
   - 单个目录下平铺的独立 `.zan` 文件建议 **≤ 15 个**（同一类型的 `partial` 分片按同一逻辑单元计；分片过多时可独立成子目录）。超过且包含 2 组以上独立职责时，必须按业务域或职责拆出子目录，避免把几十个文件堆在同一层反复通读。
   - 子目录只按**明确职责**命名（如 `Lower/`、`Opt/`、`Analysis/`、`Verify/`、`Emit/`），**禁止**新建 `Misc/`、`Common/`、`Helpers/`、`Utils/` 充当杂物间。
   - 贴合 §18 的 `using` 无级联契约：新模块与新独立包在设计期就划清目录与子命名空间；存量公开命名空间拆分时明确区分内部目录拆分（不破坏调用方 `using`）与公开子命名空间拆分（同步迁调用方）。

9. **独立包仓（`zan-packages-split/*`）同步纳管**：
   - 所有独立包仓与主仓遵守同一套总纲与 §17/§18 硬规则，通过 `scripts/setup_package_governance.py --apply` 统一将本地 `core.hooksPath` 指向共享钩子 `scripts/hooks/pkg`（不污染包仓工作树），由 `scripts/check_package_repos_standards.py` 负责 `--staged` 增量拦截与全量只读审计。

## 18. 按导入精确裁剪与极简模块化封装规范

可执行体积、编译耗时与长期可维护性的根本保障，是**前端按导入精确加载**叠加**反学院派极简封装**（总纲见 `docs/ZAN_STANDARD.md` §9）：

1. **编译器硬契约（无级联）**：无论是 `stdlib/` 还是 `packages/`，`using A;` 永远只加载精确声明 `namespace A;` 的源文件，**绝不隐式级联加载** `A.B`、`A.C` 后代命名空间或其他兄弟包。用到哪个子命名空间，调用方必须显式 `using`。
2. **全库与后续封装按职责拆细子命名空间**：不要把核心宿主、样式/皮肤、声明式解析、各类重型组件或协议驱动塞进同一个根命名空间或巨石 `partial class`；可选能力应独立为子命名空间并通过接口/组合/扩展方法按需挂载。
3. **禁止隐式全量注册表**：不要在核心入口的静态初始化或默认构造中无条件注册整包所有实现类（如全量控件/全量数据库驱动）；让用户按 `using` 显式引入所需子模块，没导入即不进编译图、零字节零耗时。
4. **全栈高能效封装与反学院派套娃（主仓与独立包各领域通用，涵盖 GUI / 游戏 / 3D / 数据 / 网络 / SDK / Web）**：
   - **非二不抽与直构直调**：无第二个真实生产实现（测试桩除外）时禁止预抽 `IXxx` 接口、`*Provider`、`*Adapter`、`*Strategy`；常规对象构造直用构造函数或初始化器，无复杂多阶段不变式校验时禁止为单一类型/窗口/模型生成函数配套 `*Builder` / `*Factory`；禁止无业务增量的透传 `Service` / `Presenter` / 空壳仓储子类及打断 `zanc --query` 静态调用图的进程内消息总线。
   - **单源派生与边界零搬运**：同一结构或契约只声明一次，依赖编译期 AOT/MIR 静态降级派生绑定、校验与元数据，不在文档或代码中手写平行同步清单；I/O、UI 绑定与渲染热路径坚持零 DOM 扁平直读、单遍流式直写与紧凑定长结构，禁止 `Entity → BO → DTO → VO` 多层同构拷贝与反射 `Mapper`。
   - **扁平领域门面与标量直传**：GUI/游戏/3D 组件、基础工具包与外部 SDK 统一按领域暴露扁平门面，少量标量参数直接作为形参；严禁保留代码生成器产出的重复词缀超长类名（如 `*ApisApi*`）及仅含 1–2 个标量字段的一次性 `*Request` / `*Response` / `*Options` 碎片空壳文件。

---

## 附录：docs 文档维护规则（原 DOCS_MAINTENANCE.md，2026-09-26 并入；2026-11-16 按极简口径重写）

`docs/` 放两类文档：

- **规范（七份，长期有效）**：`README.md`（索引）、`SPEC.md` / `SPEC.zh-CN.md`（语言规范）、
  `WORKSPACE_CONVENTIONS.md`（本文件）、`BUILD_TOOLCHAIN.md`、`ZANC_CLI.md`、`STDLIB.md`。
  **不新增第八份规范**，需要写的规范性内容先问"它属于这七份里的哪一份"。
- **设计提案（有生命周期）**：跨多个 B 编号、需要整体论证的目标设计，如
  `ZAN_STANDARD.md`、`GUI_REFACTOR.md`、`GUI_CONTROL_CATALOG.md`。准入与退出见 §7。

目标是让上下文不被历史材料污染。2026-11-16 清理掉了 64 份计划/台账/验收/审计/归档文档，
它们是"文档与实现漂移"的主要来源（历史问题见 `TASKS.md` 的 C 组）。设计提案之所以
可以存在，是因为 §7 强制它随落地收缩、全部落地即删除，不会沉淀成历史材料。

### 1. 分层：当前实现 / 目标设计

每份文档（或文档内每个小节）必须能被归入以下两层之一，并在显要位置标明：

- **当前实现（current implementation）**——描述代码此刻的真实行为。**以实现和 C# 为准**，
  不以旧文档为准（见 §3）。写明核实来源（源文件路径 / 测试 / 探针）与核实日期。
- **目标设计（target design）**——描述尚未落地的意图。**必须写明它依赖哪个能力项**
  （`TASKS.md` 里的 A 编号），并注明"该能力落地前本节不为真"。

一份文档可以同时含两层，但要分节标清。**不设"历史记录"层**：过时的内容就地删掉或
按实现重写，不再建设归档目录——归档目录只会成为下一轮上下文污染。

### 2. 目标设计随能力落地同步更新

当某个 A 能力项（`TASKS.md`）落地时，**同一次改动**要把所有"依赖该 A 编号"的目标设计
段落改写成当前实现层，或删除已不成立的描述。反向也成立：发现实现变了而文档没跟上，
按 §3 就地修正。

### 3. 以实现和 C# 为准（C10）

- 文档与实现冲突时，**改文档**，不要改实现去迁就文档。
- 已知不合理/失真的描述直接按实现重写或删除。
- 反向检查：文档里记录的、偏离 C# 习惯的设计，优先提出按 C# 靠拢（在 `TASKS.md` 立项），
  而不是把偏差固化进文档。

### 4. bug 与计划记在哪

进度、缺陷归因、验收边界**不进 `docs/`**：未完成的进 `TASKS.md` 的 B 编号，
已修完的进提交说明与对应回归用例（`tests/`）。文档里只保留"怎么用/怎么写"这类
长期有效的规范，不保留"某轮验了什么"这类时点记录。

### 5. 位置与索引

- `docs/README.md` 是规范与在册设计提案的索引（一句话说明 + 何时读它）。
- 语言/编译器/标准库等**现行**规范放 `docs/` 根目录，不建子目录。

### 6. 移动/删除必须同步引用

根目录文档被源码注释、脚本、skills 按路径锚定（skills 有三份副本：`.agents/skills/` → `tools/ai_pack/skills/` →
`C:\Users\<user>\.agents\skills\`）。移动或删除文档时，同一次提交里：

1. 全仓库 grep 旧路径，逐处改指新位置或删掉死链（含 skills 三副本）；
2. 更新 `docs/README.md` 索引；
3. `python scripts/check_doc_refs.py --all` 必须清零（它把所有 `docs/*.md`
   与 `.zan`/`.c`/`.h` 注释里的仓库路径当死链查）。

### 7. 设计提案的准入与退出（2026-11-24 增订）

设计提案是唯一允许存在于 `docs/` 的非规范文档，必须同时满足：

1. **准入**：内容跨多个 B 编号、需要整体论证（单个缺陷或单项任务直接进 `TASKS.md`，
   不写提案）；文件头第一段写明**状态**（立项/进行中/已落地）与日期；全文按 §1 标为
   目标设计层，"当前实现"段落写明核实来源。
2. **登记**：每个能力项（或同一阶段的能力项组）在 `TASKS.md` 有 B 编号，提案条目反向写上编号；同时登记进
   `docs/README.md` 的「设计提案」表。
3. **收缩**：某能力项落地时，同一次提交把其语义写进对应规范（`SPEC*.md` /
   `STDLIB.md` / `ZANC_CLI.md`），并把提案里该条目改成一行"已落地，见 X"或删除。
   提案里不保留验证流水——那归提交说明。
4. **退出**：全部落地或裁定放弃时删除该提案（按 §6 同步引用），裁定理由进提交说明。
   状态"已落地"的提案只为说明设计取舍而短期保留，下一次涉及它的提交即删除或并入规范。
