# 用 zan-pm 安装不同作者的 GitHub 包

安装 Git，并让 `git` 和新版 `zan-pm` 在 PATH 中可用。源码构建的 Windows 用户可以直接调用 `D:\project\zan-lang\build\zan-pm.exe`。在业务项目根目录运行命令，已有 `zan.pkg` 或 `zan.json` 的项目跳过 `init`。

## 指定作者或组织

```powershell
zan-pm init MyApp
zan-pm add Zan.Xml "^1.0.0" --source "github:joyspinch/zan-xml#main"
zan-pm install
zan-pm verify
```

`--source "github:OWNER/REPO[#REF]"` 中的 `OWNER` 可以是任意 GitHub 用户或组织。`REPO` 无需与包名一致。省略 `#REF` 时使用仓库默认分支，也可指定分支、标签或完整的 40 位小写提交号。版本约束校验所选提交中清单声明的版本，当前不会遍历标签自动挑选最高版本。

下面的 `alice`、`example-team`、仓库名和标签是示意值，使用时替换为真实来源。`add` 写入清单，`install` 负责下载和解析。

```powershell
zan-pm add Acme.Chart "^1.2.0" --source "github:alice/chart-for-zan#v1.2.0"
zan-pm add Example.Storage --source "github:example-team/storage#main"
zan-pm install
```

也可以直接编辑 `zan.pkg`。`zan.json` 的依赖对象同样支持 `version` 和 `source`。

```toml
[dependencies]
Zan.Xml = { version = "^1.0.0", source = "github:joyspinch/zan-xml#main" }
Acme.Chart = { version = "^1.2.0", source = "github:alice/chart-for-zan#v1.2.0" }
Example.Storage = { source = "github:example-team/storage#main" }
```

项目可以同时使用多个作者的包。同一个包名在一个依赖图中只选一个来源，两个依赖明确指定不同仓库或不同引用时会报告冲突。使用者需统一这些声明。安装路径仍为 `.zan-packages/<包名>`，代码里的 `using` 依照源码声明的命名空间。

## 为只声明包名的依赖选默认账号

工具没有内置默认 GitHub 账号。已有的 SDK 清单中有不少依赖只写了包名和版本。在使用这些 SDK 的项目中可显式选定默认账号。

```powershell
zan-pm add Zan.Sdk.Jd "^1.0.0"
zan-pm install --registry github:joyspinch
zan-pm tree
```

`--registry github:OWNER` 将没有指定来源的包名转为小写，并将点替换成短横线。例如 `Zan.Sdk.Jd` 对应 `OWNER/zan-sdk-jd`。间接依赖也使用这一规则。根项目可以单独为某个仅按名称引用的依赖指定 `--source`，覆盖默认映射。已明确指定的来源始终保留。没有选择 GitHub 默认账号时，未指定来源的包沿用原有的本地和包索引解析机制。

## 在其他电脑恢复

提交项目的 `zan.pkg` 或 `zan.json` 以及 `zan.lock`，忽略 `.zan-packages/`。GitHub 依赖在锁文件中记录来源、完整 `gitCommit` 和 SHA-256 内容摘要，不记录开发机绝对路径。选定的默认账号也会写入锁文件。已有本地路径依赖仍需在另一台电脑提供对应目录。

```powershell
zan-pm install --frozen
zan-pm verify
```

缓存为空时通过 Git 获取已锁定的提交。缓存命中时会核对内容摘要。分支向前移动不会改变锁定的结果。

## 检查并批量更新当前项目

```powershell
zan-pm outdated
zan-pm update --all
zan-pm verify
git diff -- zan.lock
```

`outdated` 比较 `zan.lock` 和重新解析的依赖图，列出变化的直接依赖和间接依赖、增加项和移除项。它可能下载包到本机缓存，保留项目清单、锁文件和安装目录。首次使用前需要先执行 `install`。检查成功时退出码为 0，解析失败、无法访问上游等情况返回非零。

`update --all` 和 `update` 等效，都会重新解析当前项目，安装依赖并写回 `zan.lock`。两条命令都可加 `--dev` 包含开发依赖。使用其他索引时检查和更新应传入相同的 `--registry`。GitHub 默认账号会从锁文件继承。检查和更新之间上游可能再次变化，请审查最终的锁文件并运行项目测试。团队提交锁文件后，其他电脑执行 `zan-pm install --frozen` 即可复现。

| 清单中的来源 | 检查和更新的目标 |
| --- | --- |
| `github:alice/chart#main` 或省略引用 | `main` 或默认分支的最新提交。即使版本号没变，也会显示新旧提交的前 12 位。 |
| `github:alice/chart#v1.2.0` | 仍跟踪指定标签。切换到另一个标签需要修改清单。 |
| `github:alice/chart#` 加完整提交号 | 固定在该提交。 |

版本仍须满足清单的约束。若上游分支已升级到不兼容的大版本，解析会报错并保留原锁文件。此时可以指定兼容的标签，或评估升级后修改约束。检查命令不会扫描所有标签寻找最高版本。

`.zan-packages` 是安装目录。批量更新前会检查即将安装的 GitHub 包，如发现内容与原锁文件不符，先将修改保存到独立开发仓再更新。退出依赖图的包会从锁文件移除，磁盘上可能仍保留旧目录。确认没有要保留的本地内容后，可用 `zan-pm clean` 再 `zan-pm install --frozen` 重建安装目录。更新项目依赖不会修改旁边独立开发仓的 Git 工作区。

## 给包作者

申请官网收录、声明收费方式和签发离线开发凭证见[包中心与开发授权](PACKAGE_CENTER.md)。

1. 在自己的仓库根目录放 `zan.pkg` 或 `zan.json`，填写唯一、可识别的包名和语义化版本，例如 `Acme.Chart`。源码放在 `src/`。
2. 跨作者依赖建议在清单中明确写出 `source`，这样用户无需猜测依赖来自谁。GitHub 包不能要求消费者读取作者本机的 `path` 依赖。
3. 推送仓库，提供包名、仓库名和可选的版本标签。无需将仓库转交给其他账号，也无需向包中心上传。

GitHub 直接获取使用 Git 的 HTTPS 访问权限。私有仓库需要每台电脑事先有读取权限。不要把令牌写入清单。直接获取不会经过签名包索引，首次使用前应确认作者和源码，重要依赖可以直接指定已审查的提交。锁文件校验内容一致性，不能代替对作者身份的判断。
