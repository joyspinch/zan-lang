---
name: zan-workflow
description: 版本提交与任务管理规范——提交信息格式（scope: 一句话结果）、提交纪律（验证过即提交、路径限定）、TASKS.md 台账、会话卫生。git commit、写提交信息、更新台账或收尾一轮开发时使用。
---

# 版本提交与任务管理规范

## 一、提交信息格式

```
<scope>: <一句话说清结果>（关键编号/上下文）
```

- **scope 用小写领域词**：compiler、runtime、irgen、checker、gui、game、
  server、css、gen、skills、docs、tasks……一个提交只属于一个 scope；
  跨领域的大改动拆提交。
- **冒号后写"做了什么结果"**，不写"修改了 xx 文件"——读 log 的人要的是
  结果。附关键影响："修 Split/ToArray 静默写坏数组槽" 比 "修 bug" 可查。
- **正文补充三点**（空一行后）：为什么改（根因）、怎么验证的
  （测试档/探针结果）、遗留了什么（未修项去 TASKS.md）。
- 反面：`update`、`fix`、`修改若干文件`、把五个领域塞进一个提交。

## 二、提交纪律

- **验证过即提交**：一轮改动测试通过就 commit，不把已完成的工作攒在
  工作树里——并发会话的 stash/checkout 会无声覆盖它。
- **一次提交一个完整意图**：功能+它的测试+它的 skill 沉淀同一提交；
  不把无关在途文件顺手带进去（提交前 `git status` 逐项确认）。
- **提交一律带路径限定**：`git commit -m ... -- <本次任务路径>`，不用无参数
  的 `git commit`。为什么：commit 提交的是整个索引，不是"我刚 add 的那几个"——
  共享工作树上其他会话已 `git add` 的在途文件会被一起卷进一个不相干信息的
  提交（实测发生过：一个功能提交把另一会话暂存的十几个 stdlib/IDE 文件
  全带上了）。**`-F <message文件>` 形式同样危险**——它是"提交整个索引"，
  不是"提交我 add 的"；带文件名的提交信息更容易让人以为已经限定了范围。
  发现混入且**确认 HEAD 仍是自己的提交**时：`git reset --soft HEAD~1`
  后按路径重交，他人暂存内容原样保留在索引里。
- **移动 / 重命名的提交，pathspec 要同时列旧路径和新路径**：
  `git commit -- <新路径>` 只提交**匹配 pathspec** 的条目，而重命名在索引里是
  "旧路径删除 + 新路径新增"两条——pathspec 只匹配到新增那条，**删除被漏掉**。
  症状：提交后本地看着对（工作区只有新路径），仓库里新旧两份文件并存，
  远程会多出一份旧文件。
  为什么：pathspec 的语义是"提交这些路径的当前状态"，不是"提交这一组改动"。
  边界：任何 `git mv` / 改名 / 移目录的提交。做法：pathspec 同时给旧路径与
  新路径（`git commit -- <旧> <新>`），提交后用 `git show --name-status` 核对
  出现 `R100`（纯重命名）而不是 `A` 加一条残留的 `D`。
  坑出处：zstd 九个文件归入 `Compression/Zstd/` 时踩到——首次提交只带进新
  文件，旧文件仍是索引里的待删状态，`git status` 显示 `D` 才知道漏了。
- **`reset --soft HEAD~1` 前必须重新核对 `git log -1` 是不是自己的提交**：
  并发会话随时可能在你"发现混入"和"动手拆提交"之间往 main 上再落一个提交
  并推送——此时 `HEAD~1` 拆掉的是**别人的**提交，你的路径限定重交还会因
  "相对 HEAD 无变化"静默不提交，别人的提交变成悬空、只剩索引里那份增量。
  坑出处（LSP 提交实测）：拆混入时并发会话的 SceneRouter 提交
  恰好落在自己提交之上且已推送，`reset --soft HEAD~1` 拆掉了它。补救无损：
  对方的增量本就还在索引里，`git reset --soft origin/main`（或拆掉的提交哈希）
  即恢复原状——软重置只动 ref，不碰索引和工作树，别人的在途文件毫发无损。
- **提交消息文件别用共享目录里的通用名，提交前逐字校验首行**：
  - 动作：`-F <message文件>` 的文件要放在**本会话专属**的名字下（如
    `zan_dir_input_msg.txt`），并在提交前**逐字校验首行**是不是本轮那条；
    提交后用 `git show -1 --stat` 核对"消息 ↔ 内容"配套。
  - 理由：`_scratch/` 是多会话共享的，`commit_msg.txt` 这类通用名会被别的
    会话覆盖——`git commit -F` 于是把你的改动挂在**别人的消息**下。实测
    （2026-10-21）：一个 9 文件的提交顶着另一会话的
    "feat(pkg): Game.Data 补齐 legend 的用法…" 消息，内容对、消息错。
  - 边界：改消息用 `git commit --amend`，**amend 前必须先确认 `git log -1`
    还是自己的提交**——并发会话随时会往主分支上再落一个提交，那次就差点把
    同事的提交消息改掉。消息确实错了但 HEAD 已不是自己的提交时，用
    `git commit-tree` 按原树 + 原父 + 原消息重建两个提交，再
    `git update-ref` 原子移动分支（索引与工作树都不动）。  判定口诀：拆提交前先 `git log -1 --format=%h` 对哈希；哈希不是自己的就
  千万别 reset，改走 `git revert` 自己那部分或与对方会话确认。
- **污染的提交已经推送出去时，用 plumbing 重建 + `--force-with-lease` 强推**：
  此时 `reset --soft` 会拆掉别人叠在上面的提交（见上条），不能硬来。配方
  （全程不动工作树与真实索引，别人的暂存状态毫发无损）：
  ① 临时索引 `GIT_INDEX_FILE=<scratch>/idx`；`git read-tree <父提交>` 后
  `git add -- <自己的路径>`、`git write-tree` → `git commit-tree <tree> -p <父> -F <msg>`
  得到纯净提交；② 别人的提交用 `git merge-tree --write-tree --merge-base=<父>
  <纯净提交> <对方提交>` 得到合并树（不需要工作树，也不会把对方"顺带改的"
  文件算进你的提交——**注意 merge-tree 会把对方提交里相对父提交的所有改动
  都算进去**，要剔除就得自己用 `git update-index --cacheinfo` 定点回填
  父提交版本）；③ `git commit-tree <合并树> -p <纯净提交> -F <对方原信息>`
  → `git update-ref refs/heads/main <新提交> <旧提交>`（CAS，失败说明期间有人
  动过 main，重来）；④ `git push --force-with-lease=refs/heads/main:<旧提交>`
  强推。坑出处（Procgen 包提交实测）：功能提交把另一会话暂存的 30 个文件卷
  进来，对方随后又在上面落了一个提交并推送；`reset --soft HEAD~1` 拆掉了
  对方的提交，最后按上述配方重建两条提交并强推修正，远端与本地归零。
- **PowerShell 里 `git diff --name-only` 的每行可能带 `\r`**：路径原样传给
  后续 git 命令会报 `fatal: Not a valid object name <路径>`——**且不中断
  脚本**（git 的 stderr 无缓冲、stdout 有缓冲，输出顺序还会骗人，看起来像
  另一个命令报的错）。路径一律先 `-replace "`r",""` 再用；批量循环里逐条
  校验 `$LASTEXITCODE` 与"预期成功条数"，否则会静默地一个都没改（实测
  30 个文件全被判成"不存在"而全被删出索引）。
- **同文件两方都改时，路径限定 add 仍会卷入对方 hunk——按 blob 定点暂存**：
  `git add <路径>` 是整文件粒度，对方在同一文件里未提交的 hunk 会一起进索引。
  配方：工作树保持双方叠加不动，取 `git cat-file -p <父提交>:<路径>`（原始
  字节）重放自己的变换，`git hash-object -w --stdin` 写 blob 后
  `git update-index --cacheinfo <mode>,<sha>,<路径>` 定点暂存——提交里只有
  自己的改动，对方的 hunk 留在工作树等他们自己提交。配套两条：① 提交后
  归属用 blob 等式核验——逐文件 `git rev-parse <提交>:<路径>` 对照预期内容
  的 hash 全等；grep 差集审计既会误报也会漏报（实测同一份 diff，grep 报
  数百可疑、blob 全等证明 0 混入）。② Windows `core.autocrlf=true` 下
  `git add` 的行尾过滤会把整文件重写成噪声 diff（LF/CRLF 翻转让 1337 行
  变 7308 行），脚本管道取 blob 内容也会被掺入 `\r`——一律 `git cat-file -p`
  原始字节，写入索引走 hash-object 绕过过滤器。坑出处（Mvc
  自限定重构实测）：16 个文件与并发会话的 Dao 解耦改动同文件交叠，路径
  限定提交仍混入对方 hunk，按上述配方拆出重交；首个提交还因行尾归一化
  全文件重写，`reset --soft` 后以 blob 重放修正。
- **提交信息诚实**：测试失败就说失败并写明；跳过的步骤写明；
  不写"完全验证通过"这种没跑过的结论。
- 禁止 `git add -A` 盲加；禁止把构建产物、日志、临时探针提交进库。
- 历史只前进：不 revert 别人的提交来"解决问题"，修根因向前修；
  回滚是决定不是调试手段。

- **Windows 目录级 git mv 被 Permission denied 拒绝时逐子目录移动**：目录改名
  需要目录句柄独占，任何进程把它当 CWD / 资源管理器开着它 / 索引器扫它都会拒绝，
  而子目录/文件的改名只需各自句柄空闲——`for d in ...; git mv stdlib/X pkg/src/X`
  逐项执行，锁定项报错重试即可，最后 rmdir 空壳。踩坑（整包 Gui 拆分）：
  目录级 `git mv stdlib/Gui packages/Zan.Gui/src/Gui` 连续三次 Permission denied
  （当时无 zanc 进程），逐 17 个子目录移动全部成功。

- **搬移带驱动束的包，`git add` 会被 .gitignore 静默拦截**：*.dll/*.so/*.dylib
  是全局通配忽略且无 drivers 例外，整目录 `git add packages/X` 不报错但二进制
  全部不入库——推送后才发现 HEAD 缺 lua54.dll（Zan.Scripting 实测，
  靠 Zan.Data libpq.dll 已入库作对照才定位）。搬完 `git ls-files`/status 逐文件
  比对，二进制逐个 `git add -f`；文本驱动束（driver.manifest/bundle stub/def）
  不受影响。附带坑：Windows 检出（core.symlinks=false）重加 symlink 会退化成
  100644 文本文件，Linux 侧拿到假 so——用
  `git update-index --add --cacheinfo 120000,<blob>,<路径>` 恢复链接语义。

- **重建提交态二进制产物前，先核对编译闭包的 git status**：共享工作树上
  另一会话未提交的源码编辑会被重建直接烤进产物——发出去的二进制里是别人
  的半成品，而"产物提交时间新于源提交"的陈旧判定还显得一切正常。重建
  驱动/交叉对象等提交态产物前，把编译闭包源逐个过 `git status --short`；
  有 ' M' 行就等落库再建；确实要在旁路重建就用 `_scratch` 下的**普通目录拷贝**（仓库外的
  git worktree 副本不拿当构建环境——见 zan-dev-standards references/verification.md
  的并发纪律一节；二分定位的短命 worktree 除外）。
  坑出处（/04 两连）：win-x64 GUI 驱动 dll 从并行会话在途的
  gui 源编出并入 staging——当时自己的 status 检查带 grep 过滤把 ' M' 行
  滤没，复核才发现并撤销；次日交叉 rt 十四件同型拦截（rt_file.c 等三源
  在途，缓建）。反向坑同日验证：日期判陈旧≠内容陈旧——那十四件重编后与
  提交态字节全同（判定只看提交时间会虚报），动手重建前先做字节裁定
  （重建比对），字节同=现役零提交，别把日期账当真账清。

- **私有 index 提交：暂存与提交之间 HEAD 可能被推进 → 提交会静默回退别人的改动**：
  共享工作树上"只提交我自己的路径"要用私有 index（`GIT_INDEX_FILE` +
  `read-tree HEAD`），但**暂存**与**提交**之间 HEAD 可能被另一会话推进；此时
  提交出去的树 = 旧 HEAD + 你的改动，它会把新 HEAD 上别人的提交**整块顶掉**
  ——症状是你的提交的 `--stat` 里多出几个你根本没碰过的文件（显示为删除）。
  - 坑出处（2026-10-21）：私有 index 在 HEAD=ab6ca489a 时暂存，提交前另一会话
    落下 f50788e44（给两个 skill 文件加 27 行），我的提交 67772e03d 把那 27 行
    整段顶掉。提交尚未推送，用 `commit-tree` + `update-ref` 原子重建才没造成损失。
  - 动作：**提交前按当前 HEAD 重新 `read-tree` 再暂存**；或者用
    `git commit-tree <tree> -p <当前 HEAD> -F <msg>` + `git update-ref
    refs/heads/main <new> <old>` 原子重建（更新前校验 HEAD 未变）。重建后必须
    核对两件事：`git diff --name-status <父> <新>` 里只有你的文件，且**没有**
    别人的文件被顶掉。
  - 附带坑：**用 `Copy-Item` 还原源码会保留旧的 mtime**，ninja 认为目标文件已经
    是最新的 → 链出来的 exe 其实还是旧代码。还原后要么改 `LastWriteTime`，要么
    强制重编，并**用一个探针复验产物确实含新行为**（本轮就是这样发现"还原后的
    zanc 还是改动前的版本"，差点让后续验证全部失效）。

- **公共 index 会被别的会话填满：`git commit` 提交的是整个 index，不只是你 add 的**。
  共享工作树上另一个会话 `git add` 后没马上提交，它的暂存就躺在**同一个**
  index 里；你 `git add` 自己的文件再 `git commit`（不带 pathspec），
  会把对方的暂存一起提交——内容不会丢，但归属错乱（你提交里出现
  你根本没碰过的文件）。
  - 动作：**提交前先 `git diff --cached --name-only` 复核 index 列表**；
    出现不属于你的路径就别直接提交，改用私有 index
    （`GIT_INDEX_FILE` + `read-tree HEAD`）只提交自己的路径。
    提交完再 `git show --stat <sha>` 核一遍带进去的文件。
  - 坑出处（2026-10-21）：提交"体检脚本修正"时把并行会话暂存的
    `packages/Zan.Jobs/` 等一并带进
    b0961ed37。已核实历史连续、无删除项、内容完整（没顶掉别人的提交），
    并已用 `session send` 通知相关会话"照常提交即可"。
  - 配套的坑：**提交前不复核 index，就等于替别人提交**——尤其在
    `git add` 与 `git commit` 之间还有别的会话在动同一个工作树时。
- **提交后把自己的路径从共享 index 里摘干净**：共享 index 里可能存着你**已提交
  路径的"提交前旧内容"**（私有 index 提交、或别的会话动过索引之后）——下一次
  `git commit` 会把这几条路径按旧内容再提交一遍，等于把你刚提交的功能 revert
  回去。症状：`git status` 里自己的文件是 `MM`，且 `git diff --cached` 看到的
  是自己改动的**反向**。
  - 动作：提交后立刻 `git reset HEAD -- <自己的路径>`（把 index 同步到 HEAD，
    不动工作区）；私有 index 提交后同样要 reset——共享 index 里你的路径还停
    在提交前。reset 前先用 `git diff HEAD --stat -- <路径>` 确认工作区内容
    是对的（要 reset 的是 index，不是工作区）。
  - 坑出处（2026-10-22）：属性协议提交之后，自己的 5 个路径在共享 index 里
    是提交前的旧内容；`git diff --cached` 显示自己刚提交的改动被反向撤销。
    后续任何提交若不先 reset，那 5 个文件都会被按旧内容提交——功能"凭空变回
    去"。发现时工作区内容是对的，reset 一下即修好。
    是提交前的旧内容；`git diff --cached` 显示自己刚提交的改动被反向撤销。
    后续任何提交若不先 reset，那 5 个文件都会被按旧内容提交——功能"凭空变回
    去"。发现时工作区内容是对的，reset 一下即修好。
  - 强化（2026-11-05，同日两连坑，均靠 `git reset HEAD^ -- <他人路径>` +
    `commit --amend` 剔除）：复核只有落在**行动**上才算数——第一次事故是
    没验 staged 就 commit；第二次验了 `git diff --cached --stat`、输出里
    明晃晃列着他人路径，仍然继续 commit。铁律：见他人 staged 路径 → 停，
    改用 `git commit -- <只自己的路径>`（pathspec 提交绕开 index 里他人
    暂存）；**绝不 `git restore --staged <他人路径>`**——那会抹掉别人的
    暂存，是反向事故。
  - amend 同戒（2026-11-16）：`--amend` 不带 pathspec 同样吞整个
    index——裸 `git commit --amend -F msg` 把他人 staged 的 301 个
    文件卷进了提交。修法：刚提交且未推送时 `git reset --soft HEAD~1`
    （全部内容原样回 index，工作树不动）再 pathspec 重提；铁律
    **amend 必须带与原提交相同的 pathspec**，与普通提交同一纪律。
- **判"这条红灯是不是我造成的"：先比 exe 与源文件的时间戳**。共享工作树里
  别的会话改了编译器源码并**重新链接了 `build/zanc.exe`**，你随后跑测试看到
  的行为就**包含他们未提交的改动**——红灯可能是他们的，不是你的。
  - 动作：比 `build/zanc.exe` 与被改源文件的 mtime——exe 更新 ⇒ exe 里含
    未提交改动；再用 `git status` 确认那个文件确实在途。判完再决定是自己的
    锅还是别人的。
  - 坑出处（2026-10-22）：清掉 `Zan.Gui` 的 97 处无效 `using`（A488）后跑
    受影响用例，`conformance_gui_inputnumber` 红了（golden 写
    `ex unknown 0`、实际输出 `ex unknown false`）。查下来是并发会话**未提交**
    的 A492 改动（`src/compiler/irgen_call.c` 让 `Convert.ToString(bool)`
    改渲染 "true"/"false"），`zanc.exe` 比该文件新两分钟——那条 golden 要跟
    着他们那条线一起更新。没查时间戳就改 golden，等于替别人的在途改动背锅，
    还可能把 golden 改成错的方向。

## 三、任务台账（TASKS.md）：挂账有据，清账移单

- **台账只记两类**：未修缺陷（编号+一句话现象+根因线索+复现探针位置）、
  未开工的结构性任务。台账是"当前欠什么"的清单，**不是工作历史**——
  清单越长，AI 与人检索有效信息的成本越高，本身就是干扰。
- **挂账**：新缺陷一行一条；编号稳定不复用（作废的号留 `[-]` 与原因）。
- **挂账"编译器回归"前的三步对照**（误诊教训）：把
  "示例/项目编译失败"定性为主线回归前——① 查项目 README 与构建脚本的
  文档调用形态，照抄重试：多单元项目各有受支持形态（全文件清单、
  包源+跨项目数据文件、GUI 项目走 zan.proj 的 entry=入口.zan——设计稿
  .html 不是编译输入（zanc 显式拒绝），运行期经
  LoadHtmlWith/FormBuilder 投影、发布 `--embed` 烘入 exe）；② 用 dist
  发布快照工具链跑同一调用对照——同样失败=从来如此，不是回归；
  ③ 编译通过后跑运行时自检（html_gallery 启动即打
  `SELFTEST fails=N of 86` 逐组件机检）——编译过≠装配对，正是
  走完这三步才发现真问题（045ee1da kind 改名漏同步示例断言）。
- **修复必须同族扫尾**（深度审计实证四处同型漏网）：单点修复/
  加固落定后，grep 同型模式收尾，验收口径是"同族零残留"而非"本点修复绿"
  ——① 同函数的其它调用形态（修了 `+` 拼接丢内嵌 NUL，字符串插值是同族
  漏网）；② 拷贝粘贴的姊妹实现（给读侧加了 512MB 载荷上限，四处复制粘贴
  的写侧扩容循环全部漏网）；③ 读侧/写侧、编码/解码的成对面（读侧加固批
  不带写侧）；④ 平台矩阵的姊妹目标（修了一个平台的驱动依赖，姊妹平台的
  驱动缺 payload 同型存在）。不同族扫尾 = 下一轮审计重新发现一遍。
- **结单（清账三件套）**：缺陷修复闭环 = 修代码 + conformance 用例 +
  台账闭账，三件同一提交。闭账动作不是打勾，是**把条目整条移出台账**——
  连一行摘要也不留在台账里（台账头写的"闭账即移出台账，不在台账保留 `[x]`
  条目或验证流水"就是这个意思）：摘要与验证进**提交正文**，git 历史兜底。
  坑出处：2026-10-22 平账时台账里堆着 **44 条 `[x]` 闭账条目**——每次闭账
  只把标题打了勾，"压缩为一行摘要"被读成"在台账里留一行"，于是清单越来
  越长、检索成本越来越高，而这正是"台账只记当前欠账"要防的事（先例：
  `4991730a5` 早已移出 17 条，`a9315312e` 更彻底，纪律一直在，缺的是执行）。
  批量移出怎么做：一次移一批、头部记一行移出清单与编号、编号不复用；
  未完成条目里指向已移出编号的"关联"**不用回改**——编号是稳定键，结论在
  git 历史里（先例同上：A412/A419 移出后，外部文档与 skill 里的引用照旧
  指向它们）。
- **定期平账**：台账累积到可见的体积（或按轮次）全量复核一次——
  实际已完成仍标未完成的翻转状态、重复编号合并、被推翻的结论移入
  "已撤回的结论"、已完成章节整体移出。复核结果（哪些批量关闭）
  在台账头部记一行，不写流水。
- **台账不做日记**：过程细节、排查流水只进提交正文或 skill；
  结论被推翻时改正文并在文末留撤回记录，不静默修改。

## 四、会话卫生（探针与产物的建立、清理标准）

散落的调试产物是可复现污染——实测一个仓库的暂存目录能堆到 26G/4400+ 条，
同一个探针复制出 60 份。纪律如下：

**建立（写探针前）：**
- **一个会话一个目录**：所有探针/截图/日志/中间 exe 放
  `<项目约定的暂存目录>/<本轮主题>/`（如 `_scratch/im-fix/`），
  禁止散落在源码树、仓库根、build/ 或用户目录——产物落到哪，
  取决于命令的当前工作目录，**每条命令显式给绝对输出路径**，
  不依赖隐式 CWD。
- **探针文件用固定名**，修改迭代而非复制：复用固定名（如 `probe.zan`、
  `dbg.exe`）原地覆盖；"再存一份旧的"就是复制扩散的起点。
  git 历史与台账承担"保留旧状态"的职责，暂存目录不承担。
- **构建产物只落在 build/ 或暂存目录**：编译输出 `-o` 一律指向这两个
  位置之一，不写进 stdlib、packages、templates、src 源码树。

**清理（每轮收尾的清场动作）：**
- 会话结束：删本轮暂存子目录（或至少删 exe/日志/截图这类可再生文件），
  对应源码树里 `git status` 无游离文件。
- **确要长驻的（SDK、工具链、对照基线）**：目录里放一行 README.md
  写明是什么、怎么再获取——有 README 的条目按约定跳过清理脚本。
- 大体积清理由仓库的清理脚本兜底（按最久未动时间整条删除，
  dry-run 默认、`-Apply` 才真删）；跑它的时机是暂存目录涨到数 GB，
  而不是等磁盘满。

**交付说明只写用户要关心的**：结果、验证证据、影响面、遗留项；
调试中间产物的路径不进交付说明，只进提交正文（如属必要）。

## 五、CI 黑腿排查定式（push 后 workflow 不落地/腿变红时）

- 判"腿没跑"还是"腿跑了挂"：先看 job 的 steps 时间线——2 秒即终、零 step = 没
  跑；真跑了才有编译/测试日志。坑出处：额度耗尽期把 "completed failure" 误读成
  workflow 坏，连修三天方向全错。
- 没跑的原因看 check-run 注解（GET /repos/{o}/{r}/check-runs/{job_id}/annotations）：
  "not started because an Actions budget is preventing further use" = 私有仓
  Actions 额度耗尽（免费 2000 分钟/月，macOS 腿 10× 计费，一次全腿实跑即烧完；
  run 会永远 queued，六腿包括 ubuntu 全体不动）。根治=转公开或提额，账期重置日期
  只有仓库设置页可见，API 拿不到。
- bot 回写是否落地看 API commits（GET /repos/{o}/{r}/commits）而不是本地
  origin/main——网络差时本地远端 ref 是陈旧的，会把"已回写"看成"没回写"。
  workflow_dispatch 手动触发不等于 push 事件：带 `github.event_name == 'push'`
  条件的回写步骤在 dispatch 下按设计跳过，产物只进 artifact。
- 环境镜像漂移会让昨天绿的步今天红（msys2 剥掉 base 内置 unzip、VS18 clang
  多输入 -c 产物落点变化、setup 步安装清单缺包），且后一步的坑会遮住前一步的：
  修一个红点要等下一次实跑暴露下一个，逐层剥。

## 六、版本号

- 面向发布（对外可见的行为变化/API 新增）才动版本文件；
  内部修复不动。版本变更单独提交或随主功能提交，不夹带无关改动。

## 七、批量收口与门禁协作（2026-11-18 实测）

- **带 pathspec 的 `git add` 是全有或全无**：任一通配符没有命中（如
  `tests/gui/pivot_*` 实际不存在）整条命令一个文件都不暂存，错误只在 stderr；
  随后 `git commit -- <同一 pathspec>` 也因 "did not match" 失败。大批量收口前
  先在 `git status` 里确认每个通配符有命中，宁可改用目录前缀或精确文件清单。
- **改编译器对必须带 `selfhost-verified:` 标记**（commit-msg 钩子硬拦截）：
  跑过档写 `selfhost-verified: zanc2_stage2 zanc2_diff_gate`；
  未经本轮重验的转库提交如实写 `selfhost-verified: none -- <原因>`，不要编造测试名。
- **分层棘轮（B-ID171~179）按 HEAD 已提交基线比对**：同一提交里"改基线 + 改代码"
  无效。正确顺序：先单独提交基线（`python scripts/gui_layer_rules.py --update <文件>`
  + `ZAN_GUI_BASELINE_RAISE=1` + 提交说明写明理由），再提代码；Zan.Gui 之外的
  测试夹具新建 `Signal*`、App 仲裁调用同样要进基线。基线按文件逐个补，
  用 `python scripts/check_code_standards.py --staged` 一次扫全违规再批量 update。
- **Zan.Gui 按层摆目录（B-ID172 ②，2026-11-23）**：`src/Gui/` 下第一段目录即层（根=几何/窗口形状基元 <
  Backend < Rendering/Text/Media < Styling/Layout < Core < Binding/Animation < Widget < Component < Markup < Forms；
  Testing 旁路），命名空间仍是 `Gui`。下层要用上层类型时**倒置成 Core 契约**而不是挪基线：
  Control 只认 `WindowRoot`（Form 继承）、`ChildWindows` 只认 `ChildWindowBase`、文档查找用 Markup 层
  `HtmlDocs.Read/Find`（原 `Form.ReadDoc/FindDoc`）。挪文件后对新旧路径一起 `--update` 重键基线；
  先用依赖闭包算"移过去零新增违规"的最大集合再动手。
- **PascalCase 门禁对 `op_*` 是已证实误报**：`op_add/op_sub` 是编译器脱糖生成的
  运算符重载固定命名（由编译器自己生成同名方法），`check_code_standards.py` 豁免表只有
  `operator` 关键字。
  此类经证实的误报按规则 0 用 `--no-verify`，并在提交说明写明证据与"其余检查
  已在前次尝试机检通过"。
- **并行会话在持续提交的共享工作树上做批量收口**：按域分批 pathspec 提交，
  每批先 `git diff --cached --name-only` 复核构成；并行会话正在编辑的文件按
  "在途快照"收口并在提交说明如实标注归属，不当作自己验证过的工作。

## 八、自证纪律：断言落地前必须能复现（2026-12-04 实测）

- **自定义构建目标不带 `ALL` = 默认构建不产出**：CMake 的 `add_custom_target(<name> ...)`
  不带 `ALL` 且无任何依赖者时，它不在默认目标里——**干净构建树不会有它的产物**，
  而树里既存的同名产物可能只是历史上显式跑过该目标的遗留。核实法：把产物目录
  **改名移走**（`Rename-Item`，非删除），跑一次默认构建，看它是否被重新产出；
  光看"产物在不在"证明不了任何事。`scripts/build.ps1` 走的是 `cmake --build <dir>`
  （无 `--target`），默认目标 `all` 才会带上 `ALL` 目标。
- **符号冲突判定必须分 strong/weak 与 local/global**：`llvm-nm --defined-only` 的类型字母
  `T D R B C G` = 全局强，`V W` = 全局弱，`t d r b` = **局部**（文件作用域，永不冲突）。
  只筛 `TDRBCGS` 会漏掉弱回退覆盖；PowerShell 的 `-match` **默认大小写不敏感**，
  `[TDRBCGS]` 会把 `t`/`r` 误判成全局——用 `-cmatch` 或显式列举大小写。
  结论要写成"无 strong-strong 硬重复"还是"有硬重复"，别把弱/强覆盖说成冲突。
- **台账里的"待办"必须实测复核再排期**：B-ID235 的 ①（废 SJLJ）与 ②（退役内联调度器）
  在台账里长期记为未做，实测早已落地（EH 走 `CoreEh.zan` TLS 错误返回通道；async 走
  `rt_io_sched.zan` 多 worker 调度器）。按台账排期会把工时投给已完成项——
  复核的最小代价是全库 grep 关键词 + 读实现头注释 + 追一条调用链。
- **编译器源码改动（含注释）必须重跑自举门**：改 `src/compiler/**` 就触发 `zanc2` 重建，
  固定点门（`selfhost_fixed_point`）与差分门（`selfhost_diff_gate`）都要重跑，
  提交说明按 commit-msg 钩子要求带 `selfhost-verified:` 标记。
- **共享工作树上 CMakeLists.txt 的改动按 hunk 定点暂存**：`git apply --cached` 打补丁，
  提交**不带 pathspec**；暂存后用 `git show :CMakeLists.txt | Select-String '<新行>'`
  确认**索引版**含该改动——工作树版本可能混着并行会话的其它 hunk，不能当证据。
