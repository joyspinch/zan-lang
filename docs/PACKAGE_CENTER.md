# Zan 包中心与开发授权

官网提供目录、版本信息、源码下载链接和作者的购买入口。定价、签发、收款、退款、发票和售后由作者负责。下载或加入清单不产生订单。当前仅收录可公开下载的 GitHub 发布内容，勿提交私有源码、客户信息、密钥或许可证文件。

## 申请收录

1. 在作者拥有发布权的独立仓库提供 `zan.pkg`、`src/`、示例和许可条款。第三方使用自己的命名空间，`Zan.*` 保留给官方。商业包需说明开发、试用和再分发范围、收费渠道及支持方式。
2. 通过官网「提交扩展」提交仓库、完整提交号、包名、版本、依赖和授权说明。也可向 `zan-site/snapshots/extensions.json` 提交变更。提交号必须来自可公开下载的版本。`zan-pm publish` 仍是本地检查。
3. 维护者核对仓库所有权、许可、定价、依赖和外链。用独立项目执行 `zan-pm add <包名> <版本> --source "github:作者/仓库#完整提交号"`，再执行 `zan-pm install` 和 `zan-pm verify`。未注明来源的官方依赖需要 `--registry github:joyspinch`。核对下载内容与清单，尤其是生成器、原生库和授权公钥。目录记录的 `integrity` 取自 `zan.lock` 的内容树摘要，不能填 ZIP 或清单的摘要。
4. 审核通过后记录 `name`、`version`、`description`、`author`、`license`、`pricing`、`source`、`gitCommit`、`integrity`、`dependencies`。`source` 为 `github:作者/仓库#main`，实际下载固定 `gitCommit`。依赖格式为 `包名@版本`，必须全部收录。付费项另填 HTTPS `purchase`。每个包首版展示一个版本，更新需重新审核。已分发的版本由作者保留，官网不提供独立归档存储。

官网的 SDK 记录来自 `tools/sdk_packages/zan.lock` 和已审核的 `zan-site/snapshots/packages.json`。额外收录的包独立维护，不随 SDK 默认安装。`GET /api/v1/packages.json` 返回 `schema=1` 和 `packages` 数组。MVC 支持 `q`、`pricing=free|paid` 查询，静态站返回全量目录。ZanAgent 默认只自动下载官方仓库的包，第三方先在网页查看、核对后自行安装。

## 作者签发开发许可

使用新编译器和包管理器。`zan.pkg` 顶层的 `pricing` 可为 `free` 或 `paid`。省略时兼容原有免费包。付费包须提供作者的 P-256 公钥，采用未压缩点的 130 个十六进制字符。JSON 清单使用同名顶层字符串字段。

```toml
name = "Demo.Charts"
version = "1.0.0"
pricing = "paid"
license = "LicenseRef-Demo"
license_key = "替换为下方工具打印的公钥"
```

在作者自己的安全环境准备 P-256 PEM 私钥，放在所有源码、打包和网站目录之外。下面的工具只读取本地文件。第一个命令打印公钥，第二个签发永久授权，第三个签发一周试用。输出目录须预先存在，工具拒绝覆盖已有凭证。

```powershell
node scripts/package-license.mjs D:\keys\vendor.pem
node scripts/package-license.mjs D:\keys\vendor.pem Demo.Charts 1.0.0 paid buyer42 0 D:\grants\buyer42
$expiry = [DateTimeOffset]::UtcNow.AddDays(7).ToUnixTimeSeconds()
node scripts/package-license.mjs D:\keys\vendor.pem Demo.Charts 1.0.0 trial tester9 $expiry D:\grants\tester9
```

将输出的 `Demo.Charts@1.0.0.license` 单独交给对应用户。购买者把凭证放入个人目录并在启动 ZanAgent 或 `zanc` 前设置绝对路径 `ZAN_LICENSE_DIR`。CI 使用自己的受控目录。凭证不进入项目、公开包、日志或最终应用。

```powershell
$env:ZAN_LICENSE_DIR = 'D:\licenses'
```

`zanc` 按实际导入的包检查授权，包含间接导入、`--check-only`、开发和调试构建，检查发生在包生成器执行之前。缺证、版本不符、过期或签名失败会返回 `D0013`。`trial` 必须有到期时间，不能用于 `--publish`。`paid` 到期时间为 0 表示永久。已生成的应用无须联网或持有开发凭证。

凭证四行依次为类型、非敏感客户代号、到期 Unix 秒、P-256 SHA-256 签名的 IEEE P1363 十六进制编码。签名消息为 UTF-8 `zan-development-v1\n包名\n版本\n类型\n代号\n到期秒\n`，分隔符为 LF。凭证随包版本签发，客户代号只用于区分记录，无设备绑定或在线吊销。

**保护范围**　这是一项适用于 `src/` 依赖的开发授权检查。它不加密源码，不覆盖单独链接的 `.zmod` 或外部宿主插件。可编辑源码、清单、编译器和本地时钟均在使用者控制下。作者仍需自行保护敏感实现。普通调试产物也可独立运行，禁止再分发的约束须写入协议。
