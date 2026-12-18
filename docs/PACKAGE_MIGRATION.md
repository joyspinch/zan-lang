# 从旧版 zan-lang 迁移各台电脑上的包改动

拆分基线是 `96618e3bef640fdd1f9ea9029b743043670c98ac`。108 个包均有公开的独立 GitHub 仓库，采用 MIT 许可证，包括 [Zan.Commercial](https://github.com/joyspinch/zan-commercial)。主仓许可证保持不变。微信、巨量引擎、淘宝、聚水潭和京东 SDK 按需安装。其余 103 个包由工具链锁定，包括 `Zan.Sdk.Core`。主仓不跟踪包源码，也没有包中心发布流程。

业务项目可以通过 [zan-pm 按需安装不同作者的 GitHub 包](PM_GITHUB.md)。只有需要编辑包源码时才需要在本机保留对应的开发仓库。

## 以后在哪儿更新

| 场景 | 检查 | 同步 |
| --- | --- | --- |
| 业务项目跟进上游 | `zan-pm outdated` | `zan-pm update --all`，验证后提交项目的 `zan.lock` |
| 团队成员复现项目 | `git diff -- zan.lock` | 取得团队提交后执行 `zan-pm install --frozen` 和 `zan-pm verify` |
| 维护多个包的源码 | `python -B scripts/sync_package_repos.py` | `python -B scripts/sync_package_repos.py --apply` |

最后一行在 `zan-lang` 根目录运行，默认扫描同级 `zan-packages-split` 下已有的独立仓。可以用 `--root <目录>` 指定其他独立包开发目录。只对信任的本地仓库使用。脚本从每个仓库的 GitHub `origin` 读取 `main`，支持不同作者。`different` 只表示提交不同。加 `--apply` 会逐仓获取并尝试快进，保留未提交修改、独有提交和分叉，需人工处理的仓库列为 `review` 并返回非零。已成功的仓库不会回退。脚本不推送，也不改业务项目的锁文件。

## 新电脑首次构建

默认构建只使用编译器、运行时和标准库等主仓源码。日常 `pwsh -File scripts/build.ps1` 和 `scripts/test.ps1 -Match ...` 无需下载、验包或检查外部包源码。`python -I -B scripts/package_deps_check.py` 只读发行清单、策略和锁文件，`--sources` 才检查本地已安装的源码，两种模式都不会自动下载。

需要构建完整 SDK 时使用 `pwsh -File scripts/build.ps1 -Sdk`，其他平台给 CMake 传 `-DZAN_BUILD_SDK=ON`。该模式按 [清单](../tools/sdk_packages/zan.pkg) 和 [锁文件](../tools/sdk_packages/zan.lock) 恢复到 `packages/`，构建 MVC、GUI AOT、文档和检查工具，并启用依赖这些工具或 SDK 的编译器、模板集成检查。只需准备包源码时可单独执行以下命令。

```powershell
python -I -B scripts/restore_sdk_packages.py
python -I -B scripts/restore_sdk_packages.py --check
python -I -B scripts/package_deps_check.py
```

恢复优先使用已安装目录和 `zan-pm` 缓存，缺失时通过 Git 下载指定提交，按包校验 SHA-256。首次下载无需预装 `zan-pm`。`--check` 只在本地校验。SDK 工具和发行打包使用 `packages/<包名>/` 路径，Git 忽略这些目录。主仓根目录不放 `zan.lock`，避免影响使用 `--package-project` 的测试。

## 在包仓运行回归测试

本次迁出的 103 个包各自维护 `tests/cases.json`、`tests/run.py` 和金样。进入目标仓后执行以下命令。示例假设源码仓和 `zan-packages-split` 同级，父目录只放可信的包仓。单包项目也可以将依赖安装到该包的 `.zan-packages/` 后省略 `--deps`。测试不自动下载依赖。

```powershell
Set-Location ../zan-packages-split/zan-linq
python -B tests/run.py --list
python -B tests/run.py --zanc ../../zan-lang/build/zanc.exe --deps .. linq_chained
```

省略用例名会运行本平台清单内的所有用例。平台、外部数据库、性能或原生工具相关检查按各包脚本执行。先前独立的五个商业 SDK 保留各仓的测试入口。主仓维护语言语义、生成代码、标准库和包管理契约，使用小型夹具验证包发现、恢复和隔离。

旧电脑先快进更新独立仓，再在旧源码仓运行新版 `migrate_package_changes.py`。脚本按本地独立仓的 `tests/` 相对路径匹配迁出用例。多个包共享的测试需要人工合并。缺少独立仓时会提示 `UNMAPPED`，这类文件不在自动备份范围内，应在切换前另行保存。

## 维护工具链用包

直接在独立仓开发、测试、提交并推送。准备升级主仓时，用新版 `zan-pm` 预览和刷新工具链锁文件，确认差异后再恢复。只复现团队版本时跳过前两条命令。

```powershell
.\build\zan-pm.exe outdated --project tools\sdk_packages
.\build\zan-pm.exe lock --update --project tools\sdk_packages
git diff -- tools/sdk_packages/zan.lock
python -I -B scripts/restore_sdk_packages.py
python -I -B scripts/restore_sdk_packages.py --check
python -I -B scripts/package_deps_check.py
```

清单为工具链的每个包显式填写 `github:作者/仓库#main` 和 `^X.Y.Z` 约束。新增依赖时同步补上清单条目。按需跑受影响测试，提交清单和锁文件。清单、锁文件更新后，开启 SDK 模式的 CMake 会在下次构建时重新配置。

`packages/` 是构建输入，独立仓才保存开发历史。恢复工具遇到不认识的目录、修改或删除的文件会停止。先把改动安全合并到开发仓，确认备份后再将该包的旧目录移出 `packages/` 并恢复。过渡期本机若须继续使用已修改的包，可以将包名逐行放入 Git 忽略的 `tools/sdk_packages/local.txt`，通过 `python -I -B scripts/restore_sdk_packages.py --dev` 或普通 CMake 配置保留原目录。此选项不会同步独立仓的编辑。CI、严格检查和发布验证不接受这些未锁定内容。清单移除的包也需先检查，再将旧目录移出 `packages/`。

## 每台旧电脑先备份，再更新主仓

暂停对包的编辑。在原 `zan-lang` 根目录用 PowerShell 和 Python 3.10+ 执行以下命令。先保留原有提交、暂存区、未跟踪文件和 stash。不要先执行 pull、rebase、reset、clean 或 stash pop。

```powershell
git status --short --branch
git stash list
git fetch origin main
if ($LASTEXITCODE) { throw 'fetch 失败，停止迁移' }
git log --oneline origin/main..HEAD
$work = New-Item -ItemType Directory -Path (Join-Path '_scratch' ('pkg-' + [guid]::NewGuid()))
$tool = Join-Path $work.FullName 'migrate.py'
python -c "import pathlib,subprocess,sys; pathlib.Path(sys.argv[1]).write_bytes(subprocess.check_output(['git','show','origin/main:scripts/migrate_package_changes.py']))" $tool
if ($LASTEXITCODE) { throw '提取脚本失败' }
python -B $tool --backup (Join-Path $work.FullName 'packages.zip')
```

`fetch` 只更新远端跟踪信息。脚本从当前 Git 根目录读取，默认基线是 `HEAD` 和 `origin/main` 的共同祖先。它检查本地提交、暂存区、工作区和未被忽略的新文件，跳过上游整包移除。直接运行 `python -B $tool` 只预览，不联网、不写文件。加 `--backup` 时会在有匹配项时新建 ZIP，不覆盖旧备份。

将 ZIP 妥善保存在仓库之外，确认可打开。它可能含未发布的代码或敏感配置，不要提交或上传。`manifest.json` 列出文件、目标、存在的版本和提交号。`base/` 为共同祖先，`index/` 为暂存版本，`source/` 为工作区最终版本。缺失的版本可表示新增或删除。`--ref` 模式下 `index/` 和 `source/` 均为指定提交。ZIP 只含脚本匹配的改动，不包含 Git 历史、其他业务文件、忽略文件、已有 stash 或其他分支。若有本地独有提交，可另用 `git bundle create ..\local-main.bundle HEAD ^origin/main` 保存本地增量，恢复时需要对应的上游历史。文件名请按机器和日期区分。

## 逐包迁移

只检出需要的仓库。看到 `MISSING` 可使用工具输出的 clone 指令。已有目标仓先检查状态，保留其中任何本地工作，干净且位于 `main` 时再快进更新。以微信为例，两条路径二选一。

```powershell
$repo = '..\zan-packages-split\zan-sdk-wechat'
if (!(Test-Path -LiteralPath $repo)) {
    git clone --branch main https://github.com/joyspinch/zan-sdk-wechat.git $repo
} else {
    git -C $repo status --short --branch
    # 仅在确认是正确、干净的 main 后执行
    # git -C $repo pull --ff-only origin main
}
python -B $tool --package Zan.Sdk.Wechat
```

| 预览结果 | 处理方式 |
| --- | --- |
| `WRITE` / `SAME` | 目标仍是基线版本，可写入，或本地没有要补的净变化、目标已有同样内容，可跳过。 |
| `CONFLICT` | 双方都改过同一文件。比较 ZIP 中的 `base/`、`source/` 和目标仓当前文件，逐处合并到独立仓。已适配过路径的生成器和 README 尤其要保留新仓写法。 |
| `UNTRACKED` | 检查是否应提交，排除凭证和构建产物。逐项确认该包所有新文件后才加 `--include-untracked`。 |
| `REVIEW index differs` | 暂存内容另有改动。先比较 ZIP 内的版本。应用时同时给 `--backup` 指定新的 ZIP 文件名，工具保留两份并写入最终工作区版本。 |
| `DELETE` | 确认属于个人有意删除后才加 `--allow-delete`。不自动删除 `zan.pkg`。重命名按删除和新增两项检查。 |
| `MANUAL` | 混合测试 `opt_wave34_core`、`opt_wave35_core`、`platform_sdk_hardening` 需人工分离 SDK 断言和金样，保留主仓其他断言。 |

以下命令只修改指定独立仓的工作区。工具检查目标路径、origin、干净的 main 和 GitHub 远端最新提交。冲突或待确认项会在写入前拦住该包并返回非零。文件系统错误可能中断写入，此时检查目标仓状态，原仓未变。

```powershell
python -B $tool --package Zan.Sdk.Wechat --apply
git -C $repo status --short
git -C $repo diff --check
git -C $repo diff
```

包内路径去掉 `packages/<包名>/` 前缀。五个 SDK 的专属测试及微信策略测试放到 `tests/`，生成脚本放到 `scripts/`。已有 `.out` 延续目标行尾。其他主仓测试不会自动迁入。符号链接、可执行模式变化、未解决的合并冲突需要人工处理。脚本不会自动提交、推送或清理源仓。

核对新文件内容并运行受影响测试后，仅在对应独立仓按路径 `git add -- <文件>`、提交、`git push origin main`。用 `git rev-parse HEAD` 和 `git ls-remote origin refs/heads/main` 比较提交号。每个包在一台电脑完成并推送后，下一台先快进独立仓再预览。若 push 被拒绝，先获取远端更新并人工合并，禁止强推。

## 核对旧主仓和后续修改

- 所有包今后直接改独立仓。确认目标已推送且备份可恢复后，逐路径整理旧主仓中的重复改动。若本地提交同时修改了编译器等内容，逐提交核对并保留这些改动。工作区干净且本地没有分叉时才用 `git pull --ff-only origin main` 更新主仓。
- 已经推送过的改动不在默认的本地差异里。使用 `--base <共同祖先> --ref <移除包之前的提交> --package Zan.Docx` 核对已发布的增量。工具会跳过上游整包移除。迁移后 `packages/` 是忽略目录，脚本无法自动发现其中的新编辑。
- 如果已经更新了旧主仓，用 `git reflog`、`git stash list`、`git stash show --stat --include-untracked` 查找原版本。可用 `--base <原共同祖先> --ref <原提交>` 先预览指定提交。stash 的未跟踪文件需另行核对。未被 Git 或其他系统保存过且已被清除的文件无法通过脚本恢复。
- 没有本地修改的电脑不需要迁移。只需按项目需要检出独立仓。确认外部备份和目标提交后再移除本次 `_scratch` 目录。
