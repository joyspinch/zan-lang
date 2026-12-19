# Zan 包中心与开发授权

官网提供目录、版本信息、公开包下载链接和作者的购买入口。定价、签发、收款、退款、发票和售后由作者负责。下载或加入清单不产生订单。当前仅收录可公开下载的 GitHub 发布内容。公开许可条款和作者公钥随包发布，私有源码、客户信息、私钥、内容密钥和客户凭证须留在发行仓库之外。

## 本机扩展制作工具

在可信电脑上的 `zan-lang` 根目录运行以下命令。需要 Node.js 20+、Git 和 `build/zan-pm`，构建加密模块还需要 `build/zanc` 及对应目标工具链。可通过 `ZAN_PM_PATH` 和 `ZANC_PATH` 指定可信程序的绝对路径。

```powershell
npm --prefix zan-site run studio
```

打开终端打印的本机链接。链接包含本次操作权限，请勿转发、截图分享或配置公网代理。用完按 Ctrl+C 停止。同一个工作区只启动一个实例。默认目录为 `$HOME/.zan-publisher`。如需更换，在启动前将 `ZAN_STUDIO_HOME` 设为仓库和项目之外的独立空目录绝对路径，父目录须存在。Windows 请检查访问控制列表，只允许本人读写。Unix 目录权限应为 `700`。

1. **准备作者身份。** 首次使用时生成私钥。如果已有作者身份，在生成前将原 P-256 PEM 私钥安全放入工作区的 `keys/author.pem`，刷新页面，核对公钥。每位作者单独使用一个工作区。离线加密备份 `keys/`、`private/` 和签发记录，丢失密钥可能导致无法更新扩展或继续为旧版本发证。
2. **创建项目。** 填写包名、版本和公开资料，选择免费源码、付费源码或付费加密模块。前两种都会公开源码。用编辑器替换 `exports/<包名>@<版本>/src/Api.zan` 中的示例，补齐 README、许可条款和依赖。`zan.pkg` 的基本信息须与 `private/<包名>@<版本>/project.json` 一致。
3. **构建与检查。** 加密包的业务代码写在私有目录的 `Core.zan`，公开文件只保留对应的接口。为每个目标平台构建并测试。工具拒绝覆盖同平台已有模块，修订请新建版本。检查发行清单后再发证或签名。编辑过文件须重新检查。构建中断时请检查 `work/` 是否留下了明文中间文件。
4. **签发授权。** 作者自行确认收款或试用资格，选择客户代号、试用、限期正式或永久正式授权。到期时间按本机时区输入。通过私密渠道只交付对应的 `grants/<记录号>/<包名>@<版本>.license`，不要发送整个目录。按代号可查签发记录。重新签发不会作废旧凭证，离线授权无法远程撤销。加密模块的试用和正式凭证都含内容密钥，详见下文「格式与保护边界」。
5. **生成投稿。** 只将核对过的 `exports/<包名>@<版本>/` 内容推送到自己的公开 GitHub 仓库。输入 `owner/repo`、40 位小写提交号，付费包还要填写公开 HTTPS 购买页。工具会联网安装固定提交，逐文件比对本机预览和安装结果，文本统一换行后比较。成功后在官网发布中心第 03 步选择 `requests/<回执号>/release.json`，核对并提交。工具不会代为推送、收款或投稿。

工作台支持 `zan.pkg`、`README.md`、`LICENSE`（可加 `.md` 或 `.txt`）、免费包的 `publisher.pub`、`src/` 和 `examples/` 内的 `.zan`、`docs/` 内的 `.md`，以及加密包的 `protected-zmod/<目标>.zmod`。检查会拒绝链接、未列出的文件和部分常见敏感内容。工具不检查 Git 历史，也不能识别所有私密信息，推送前须逐项核对。**严禁将整个作者工作区加入版本控制。**

## 作者提交新包或版本

从包中心进入「开发者发布中心」 `/zh-cn/developers/` 或 `/developers/`。表单生成本机命令，也可直接选择已签名的 `release.json`。以下示例在 `zan-lang` 根目录运行，使用 PowerShell 7、Node.js 20+ 和 `build/zan-pm`（可用 `ZAN_PM_PATH` 指定）。

1. 首次发布生成作者 P-256 密钥并备份。已有签发开发许可的私钥可直接沿用，只需设置 `$key` 并用 `node scripts/package-license.mjs $key` 读取公钥。`init` 拒绝覆盖已有文件。

```powershell
$key = "$HOME/zan-publisher.pem"
node scripts/package-release.mjs init $key
```

2. 在自己控制的公开仓库提供 `src/`、示例和许可条款。`zan.pkg` 顶层用双引号填写 `name`、`version`、`author`、`description`、`license` 和 `pricing`。使用自己的命名空间和三段数字版本号，例如 `Demo.Charts` 和 `1.0.0`。`Zan.*` 保留给官方。依赖版本须先收录，建议固定每个依赖的完整提交号。
   - 免费包设 `pricing = "free"`，将工具输出的公钥单独一行保存为包根目录的 `publisher.pub`。
   - 付费包设 `pricing = "paid"`，将同一公钥写入 `license_key`。准备公开的 HTTPS 购买页，说明开发、试用、再分发和售后条款。需要隐藏实现时，按下文先生成加密模块再提交发行仓库。
3. 推送公开版本，替换示例中的仓库与 40 位小写提交号。在新建的验证项目安装该提交。`sign` 会运行 `zan-pm verify` 和本地 `zan-pm publish`，检查公开文件、作者公钥及加密模块，从 `zan.lock` 读取内容树摘要和依赖。工具不会上传文件。

```powershell
New-Item -ItemType Directory -Force -Path _scratch -ErrorAction Stop | Out-Null
$verify = New-Item -ItemType Directory -Path "_scratch/release-$([guid]::NewGuid())" -ErrorAction Stop
./build/zan-pm init Release.Check --project $verify.FullName &&
./build/zan-pm add Demo.Charts 1.0.0 --source 'github:demo/charts#<40位小写提交号>' --project $verify.FullName &&
./build/zan-pm install --registry github:joyspinch --project $verify.FullName
```

4. 确认安装成功后签名。下面为付费包示例，免费包省略最后的购买地址。输出的回执号由签名覆盖的公开内容计算，同一份内容再次签名仍得到相同回执。

```powershell
$file = Join-Path $verify.FullName release.json
node scripts/package-release.mjs sign $key $verify.FullName Demo.Charts $file 'https://example.org/buy'
```

5. 在发布中心选择 `$file`（最大 16 KiB），浏览器本地验签后显示摘要。核对提交号、公钥、依赖和购买地址后确认提交，保存回执。收到回执表示等待审核。站点未启用在线收件时，可按页面提示把完整 JSON 贴入 GitHub 议题的代码块，议题内容公开。每次更新均需使用原包名、原仓库、原公钥和更高版本号重新申请。目前没有自助换钥或转让包名功能。

## 维护者审核与发布

维护者可用[本机审核后台](../zan-site/README.md#本机审核后台)导入投稿、记录仓库控制权依据、验证安装、批准或驳回。后台保留私有处理记录。下列命令也能独立复核签名和写入目录，直接执行命令时需自行记录人工审核依据。

1. 从私有收件箱 `pending/<回执号>.json` 或公开议题取出 JSON，保存到站点以外的临时目录。首次发布需独立确认仓库控制权，例如让已核实的仓库所有者在仓库中确认回执号。验签只能证明签名者持有对应私钥。核对包名、作者、许可、购买域名及版本承诺，检查源码、生成器、原生库、外链和依赖来源。
2. 在隔离环境中使用可信工具链和自己的全新验证项目，按上面第 3 步独立安装核对过的提交。不要使用投稿人提供的锁文件、缓存、验证项目或命令脚本。将 `$file` 指向收到的 JSON，`$verify` 指向自己新建的目录对象。先预览，再决定是否批准。

```powershell
node scripts/package-release.mjs review $file $verify.FullName
# 比对回执、版本、签名内容和人工审核结果后执行
node scripts/package-release.mjs review $file $verify.FullName --approve
git diff -- zan-site/snapshots/releases.json
```

3. `review` 比对独立安装得到的发行元数据、依赖仓库、提交号和内容摘要。`--approve` 再次校验并向本地 `zan-site/snapshots/releases.json` 追加签名记录。首个批准的版本绑定包名、仓库和公钥。保留所有旧记录，修订时追加新版本。检查变更并提交，按[站点说明](../zan-site/README.md)重新构建、部署并重启 MVC 实例。审核结束后由维护者清理已处理的收件箱条目。

SDK 记录来自 `tools/sdk_packages/zan.lock` 和 `zan-site/snapshots/packages.json`，`extensions.json` 只收录其他官方包。第三方包不随 SDK 默认安装。`GET /api/v1/packages.json` 返回 `schema=1`，每个包保留一条当前记录。第三方包的 `history` 提供旧版提交号和内容摘要。下载链接固定到 GitHub 提交，作者须保留历史版本。包中心的关注记录保存在当前浏览器，再次访问时提示版本变化。MVC 支持 `q`、`pricing=free|paid` 查询，静态站返回全量目录。

在 ZanAgent 的“依赖包 → 包中心”中，官方包可直接下载。第三方包先点“预览安装”，核对作者指纹、仓库、提交、摘要、许可和依赖后确认。签名无法保证代码安全。默认只安装一次。逐包勾选并安装成功后，AI 可在本次进程、当前工程和任务权限内下载同一作者、仓库及许可条件下的该包。退出或点击“清除此工程的信任”会清除这项权限，已安装文件和付费凭证会保留。缺少指定版本的完整发行记录时无法自动安装。已有 `zan.lock` 的工程继续用 `zan-pm` 管理。

## 举报与下架

在包中心展开当前版本，点击「举报此版本」选择类别、描述问题并保存回执。请勿提交个人信息、交易凭证、授权码或密钥。站点未开启私密收件时请保留材料，避免把敏感内容发到公开议题。

维护者人工核查后决定是否下架，举报不会触发自动下架、退款或吊销授权。目录下架会隐藏该第三方包全部历史版本，并按具体版本的依赖关系隐藏相关下载入口。原作者仍保留包名。恢复上架也需记录处理依据。目录变更不会删除作者在 GitHub 的文件或用户已下载的副本。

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

将输出的 `Demo.Charts@1.0.0.license` 单独交给对应用户。凭证不进入项目、公开包、日志或最终应用。

## 查询和导入授权

在 ZanAgent 的「代码调试 → 更多 → 依赖包 → 授权管理」选择已安装的包，点击「导入授权」，通过桌面文件选择器选择作者签发的 `.license`。续期或转正式时确认「替换授权」。使用同一目录和包版本的工程会共享结果。授权管理可离线使用，七天内到期会提示。需要联系作者时，在「包中心」核对购买页域名和版本。官方不处理付款。

ZanAgent 优先使用启动前指定的 `ZAN_LICENSE_DIR`，否则在进程内采用 Windows 的 `%LOCALAPPDATA%\Zan\licenses` 或其他系统的 `$HOME/.zan/licenses`。使用工程外的个人目录，避免链接路径。独立终端中的 `zanc` 需要显式设置同一个绝对路径。CI 使用自己的受控目录。

```powershell
$env:ZAN_LICENSE_DIR = Join-Path $env:LOCALAPPDATA 'Zan\licenses'
$pkg = 'D:\app\.zan-packages\Demo.Charts'
build/zanc --package-license $pkg
build/zanc --package-license $pkg --import-license 'D:\incoming\trial.license'
build/zanc --package-license $pkg --import-license 'D:\incoming\paid.license' --replace
```

命令接受包根目录，按宿主平台检查，跨平台发布仍以实际目标的构建结果为准。参数正确时输出一行 JSON，仅含 `ok`、`status`、`name`、`version`、`expires`（Unix 秒）和 `existing`（是否已有凭证）。`free`、`trial`、`paid` 返回 0。其他状态返回 1。`missing` 表示缺证，`expired` 表示过期，`invalid` 表示凭证或元数据无效，`module` 表示模块缺失或校验失败，`directory` 表示授权目录未配置或非绝对路径，`exists` 表示需要显式替换，`io` 表示读写失败。导入失败后重新查询即可查看原授权。免费包无需导入。

`zanc` 按实际导入的包检查授权，包含间接导入、`--check-only`、开发和调试构建，检查发生在包生成器执行之前。缺证、版本不符、过期或签名失败会返回 `D0013`。`trial` 必须有到期时间，不能用于 `--publish`。`paid` 到期时间为 0 表示永久。已生成的应用无须联网或持有开发凭证。

凭证四行依次为类型、非敏感客户代号、到期 Unix 秒、P-256 SHA-256 签名的 IEEE P1363 十六进制编码。签名消息为 UTF-8 `zan-development-v1\n包名\n版本\n类型\n代号\n到期秒\n`，分隔符为 LF。凭证随包版本签发，客户代号只用于区分记录，无设备绑定或在线吊销。

## 发布无实现源码的商业包

有商业价值的实现可以留在作者的私有仓库。公开发行仓库只提交 `zan.pkg`、`src/` 接口、`protected-zmod/` 中的加密文件，以及文档、示例、许可证条款。请使用独立发行仓库，确认 Git 历史也不含私有文件。`zan.pkg` 沿用上面的付费清单，`license_key` 必须与签发工具打印的公钥一致。每个包版本、每个目标对应一个模块。

### 作者构建与签发

1. 在私有目录实现 `D:\private\PrivateCore.zan`。用唯一的 C ABI 符号导出入口，避免跨模块传递 Zan 对象、泛型、异常或需要跨边界释放的内存。示例只传整数。

```zan
namespace ImplementationOnly;
public class PrivateCore {
    [UnmanagedCallersOnly(EntryPoint = "demo_secret_sum")]
    public static int Sum(int a, int b) { return a + b; }
}
```

2. 在发行目录 `D:\release\Demo.Charts\src\Chart.zan` 放接口。将参数含义、返回值、错误和示例写进公开文档，编辑器和 AI 可以直接读取这些接口。

```zan
namespace Demo.Charts;
public class Chart {
    [DllImport("c", EntryPoint = "demo_secret_sum")]
    private static extern int Add(int a, int b);
    public static int Count() { return Add(19, 23); }
}
```

3. 用新版编译器生成作者自己的明文中间文件，再用 Node.js 工具封装。以下命令沿用上文的密钥和清单，假定签发目录为空。作者侧 `protect` 只接收 `--publish` 的 v1 输出，发行目录须已存在。为支持其他平台，换 `--target`，对同一版本重复执行编译和封装。

```powershell
build/zanc D:\private\PrivateCore.zan --target win-x64 --publish --emit-zmod -o D:\private\core.zmod
node scripts/package-license.mjs D:\keys\vendor.pem Demo.Charts 1.0.0 protect D:\private\core.zmod D:\release\Demo.Charts
build/zan-pm verify D:\release\Demo.Charts\protected-zmod\win-x64.zmod
build/zan-pm inspect-zmod D:\release\Demo.Charts\protected-zmod\win-x64.zmod
```

首次封装会在签名私钥所在目录生成随机的 `Demo.Charts@1.0.0.key`，同一版本的多个目标共用这个 32 字节内容密钥。请隔离并备份整个密钥目录，为不同作者使用不同目录。丢失内容密钥就无法再为原有文件签发可用凭证。明文 `core.zmod` 的 META 和 DEPS 可能包含私有声明、表达式和本地路径，只能留在私有构建目录。发行仓库只收录 `protect` 输出的 `protected-zmod/win-x64.zmod`。工具拒绝覆盖已存在的发行文件。公开后如需修订，请递增版本并重新签发。

4. 为客户签发时追加 `--module`。四行的普通源码包凭证不能解密模块。以下两个命令分别签发正式证和限期试用证。客户通过作者的私密渠道接收 `.license`，严禁发送 `.pem`、`.key` 或将凭证提交到仓库、工单、AI 对话。

```powershell
node scripts/package-license.mjs D:\keys\vendor.pem Demo.Charts 1.0.0 paid buyer42 0 D:\grants\buyer42 --module
$expiry = [DateTimeOffset]::UtcNow.AddDays(7).ToUnixTimeSeconds()
node scripts/package-license.mjs D:\keys\vendor.pem Demo.Charts 1.0.0 trial tester9 $expiry D:\grants\tester9 --module
```

### 消费方安装与编译

对照可信的发行记录检查整包来源和摘要。`zan-pm verify <模块>` 和 `inspect-zmod` 用模块内的公钥验签，无需购买。核对输出的公钥与已审核清单中的 `license_key`，仅靠内嵌公钥无法确认作者身份。模块签名不覆盖公开接口、生成器或其他包文件。以下示例使用已核验的本地发行目录和已有的项目目录。

```powershell
build/zanc --package-install D:\release\Demo.Charts --package-name Demo.Charts --package-project D:\app
$env:ZAN_LICENSE_DIR = 'D:\licenses'
build/zanc D:\app\main.zan --package-project D:\app --auto-stdlib --debug -o D:\app\demo.exe
```

```zan
using Demo.Charts;
class Program {
    static int Main() { return Chart.Count() - 42; }
}
```

`using` 导入接口后，编译器按目标别名选择 `protected-zmod/<目标>.zmod`，核对包名、版本、作者公钥、目标别名和 LLVM 三元组。缺失对应平台、签名错误、凭证无效或认证解密失败都会报 `D0013`。独立使用 `--zmod <文件>` 或位置参数时，同样要求有效凭证和目标匹配。相同模块重复传入只链接一次。编译主机需要运行时支持硬件 AES-GCM，缺少对应能力时拒绝使用加密模块。使用相同版本工具链构建和消费，先在每个支持的平台测试真实项目。当前不支持把解密目标文件归档进静态库。

### 格式与保护边界

- v2 模块以 `ZMOD`、小端 uint32 版本 2 和小端 uint32 字段长度开头。接下来是包名、版本、目标别名、LLVM 三元组、未压缩 P-256 公钥十六进制文本，以 LF 分隔，无尾部 LF。头和字段共同作为 AES-256-GCM 附加认证数据。之后依次为 12 字节随机 nonce、16 字节认证标签、目标码密文、64 字节 P-256/SHA-256 签名。签名采用 IEEE P1363 格式，覆盖签名前的所有字节。
- v2 凭证在签名前增加一行内容密钥的十六进制文本，签名消息是 `zan-development-v2\n包名\n版本\n类型\n代号\n到期秒\n内容密钥\n`。**试用和正式凭证都含有本版本的解密密钥**，应按秘密管理。试用限制由可信编译器和本地时钟执行，无法阻止已获授权的客户复制凭证、提取目标码或转发调试程序。需要严格保密的逻辑应留在作者控制的服务端。
- 验签、授权和解密均在本地完成。链接时会在输出目录短暂生成明文目标文件，链接成功或失败后清理。请在受控目录构建，异常断电或强制终止后检查残留文件。最终程序包含可执行机器码，不需要开发凭证或联网。普通源码包、明文 v1 和外部宿主插件不具备这层加密保护。
