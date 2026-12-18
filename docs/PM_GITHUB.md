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

缓存为空时通过 Git 获取已锁定的提交。缓存命中时会核对内容摘要。分支向前移动不会改变锁定的结果。需要跟进上游时，运行 `zan-pm update` 并审查 `zan.lock` 的变化。更换默认账号可用 `zan-pm update --registry github:其他账号`。`update` 会重新解析整个项目。若包固定到了某个提交，升级时还需更新清单里的引用。

## 给包作者

1. 在自己的仓库根目录放 `zan.pkg` 或 `zan.json`，填写唯一、可识别的包名和语义化版本，例如 `Acme.Chart`。源码放在 `src/`。
2. 跨作者依赖建议在清单中明确写出 `source`，这样用户无需猜测依赖来自谁。GitHub 包不能要求消费者读取作者本机的 `path` 依赖。
3. 推送仓库，提供包名、仓库名和可选的版本标签。无需将仓库转交给其他账号，也无需向包中心上传。

GitHub 直接获取使用 Git 的 HTTPS 访问权限。私有仓库需要每台电脑事先有读取权限。不要把令牌写入清单。直接获取不会经过签名包索引，首次使用前应确认作者和源码，重要依赖可以直接指定已审查的提交。锁文件校验内容一致性，不能代替对作者身份的判断。
