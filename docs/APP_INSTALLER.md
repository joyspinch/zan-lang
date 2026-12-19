# Zan 应用安装包

`python -I -B scripts/zan_installer.py --help` 列出可用参数。需要 Python 3.11+。先用 Zan 工具链和目标平台工程生成程序，再在有相应原生工具的主机上封装。这个入口与编译器、SDK 自身打包和自动更新各自独立。

## 从现有程序构建

```sh
python -I -B scripts/zan_installer.py --target windows --id org.example.notes --name Notes --version 1.2.3 --arch x64 --source build/Notes.exe --extra README.md --out-dir build/dist
python3 -I -B scripts/zan_installer.py --target linux --id org.example.notes --name Notes --version 1.2.3 --arch arm64 --source build/notes --out-dir build/dist --deb-recommends 'fonts-noto-cjk | fonts-wqy-microhei'
python3 -I -B scripts/zan_installer.py --target macos --id org.example.notes --name Notes --version 1.2.3 --arch arm64 --source build/Notes.app --out-dir build/dist --signing /private/installer.json
python3 -I -B scripts/zan_installer.py --target ios --id org.example.notes --name Notes --version 1.2.3 --source build/Notes.xcarchive --out-dir build/dist --signing /private/ios.json
python3 -I -B scripts/zan_installer.py --target android --id org.example.notes --name Notes --version 1.2.3 --source build/notes.apk --out-dir build/dist --signing /private/android.json
python3 -I -B scripts/zan_installer.py --target ohos --id org.example.notes --name Notes --version 1.2.3 --source build/signed.hap --out-dir build/dist
```

`--id` 使用稳定的小写反向域名。桌面架构选 `x64` 或 `arm64`，版本使用三个十进制数字段，上限为 `255.255.65535`。`--extra` 可重复指定不同文件名的文档。移动包的标识、版本、架构和资源由源工程确定，命令行参数不会改写这些字段。请核对包内版本和交付文件名。输出文件名含版本、平台和包内容 SHA-256 的前 12 位，同目录附完整 `.sha256`。校验文件可检查内容一致性，发布者身份需另行验证。

输出目录按内容复用。已有同名文件时，安装包和校验文件必须分别与预期的完整摘要和回执内容一致，冲突时保留原件并报错。先写入校验文件，最后发布安装包。中断后可能只剩 `.sha256`，再次打包相同内容可以复用它。仅有回执不代表交付完成。Windows 使用同卷重命名，其他系统的输出目录需要支持硬链接。

## 签名策略

不传 `--signing` 或 JSON 内容为 `null`、`{}` 时，桌面端跳过安装包签名，移动端仍需提供可验签的包。提供签名选项时必须成功签名并通过相应检查，失败以非零状态退出。选项文件使用 UTF-8，路径相对当前工作目录解析。选项只包含证书选择器、路径和环境变量名，私钥、口令及本地配置请留在版本库外。

| 平台 | 依赖与输出 | 签名 JSON 示例 |
|---|---|---|
| Windows | WiX 5 的 `wix`，可通过 `ZAN_WIX` 指定。生成当前用户 MSI。签名时使用 Windows SDK 的 `signtool` 或 `ZAN_SIGNTOOL`。 | `{"thumbprint":"证书存储区中证书的40位十六进制指纹","timestamp":"https://tsa.example.com"}` |
| Linux | `dpkg-deb` 生成 DEB，签名时需要 `gpg`、`ar` 和可用的 GPG agent。 | `{"gpg_fingerprint":"签名密钥的完整十六进制指纹"}` |
| macOS | `lipo`、`ditto`、`pkgbuild` 和 `pkgutil`，输入 `.app`，输出 `.pkg`。 | `{"installer_identity":"Developer ID Installer: Example Inc. (ABCDEFGHIJ)"}` |
| Android | 已对齐的 APK，使用 Android SDK `apksigner` 或 SDK 目录中的 `toolchain/apk-shell/apksigner.jar` 和 Java。 | `{"keystore":"release.jks","key_alias":"release","store_pass_env":"ZAN_ANDROID_STORE_PASSWORD","key_pass_env":"ZAN_ANDROID_KEY_PASSWORD"}` |
| iOS 直接安装 | macOS、Xcode、系统钥匙串、`codesign`、`security`、`openssl`。输入 `.xcarchive` 并配置导出选项，或提供已签名 IPA。 | `{"export_options_plist":"ExportOptions.plist"}` |
| 鸿蒙 | 已签名的 HAP、Java 和官方 `hap-sign-tool.jar`，也可通过 `ZAN_OHOS_HAP_SIGN_TOOL` 指定 JAR。 | `{"hap_sign_tool":"/opt/ohos/hap-sign-tool.jar"}` |

- Windows 可用 `dotnet tool install wix --version 5.0.2 --tool-path build/tools/wix` 准备工具。将 `ZAN_WIX` 指向其中的 `wix.exe`。签名使用当前用户证书存储区，`timestamp` 可省略。先签临时副本中的 EXE，再签 MSI，摘要算法为 SHA-256。构建后解开内嵌 CAB 比对文件。安装位置为 `%LOCALAPPDATA%\Programs\<id>`，生成开始菜单快捷方式。相同标识支持升级和同版本重新打包，阻止降级。升级移除旧包的操作纳入 MSI 事务。应用数据应存放于安装目录外。
- Linux 主程序写入 `/usr/bin`，文档进入 `/usr/share/doc/<id>`。GUI 程序可加 `--desktop-icon assets/App.ico`。支持方形 PNG 或包含 PNG 图层的 ICO，最大 8 MiB。SDK 选取最大 PNG 图层，安装至 hicolor 图标主题并生成 `/usr/share/applications/<id>.desktop`。启动命令固定为安装的程序路径，文件名需使用英文字母或数字开头，只能包含字母、数字及 `._+-`。未指定图标则保留命令行程序的安装形式。有签名时从成品包取出 `_gpgorigin` 复验。APT 仓库元数据另行签署。默认维护者邮件是占位地址，公开分发前通过 `ZAN_DEB_EMAIL` 配置维护者邮箱。
- Linux 可重复指定 `--deb-recommends` 写入 Debian `Recommends` 字段。每次传入一个无版本包名或一组用 `|` 分隔的备选包名。默认省略该字段。安装器不联网、不捆绑推荐包。`dpkg -i`、离线安装或禁用推荐包时，须另行核对实际运行环境中的字体等依赖。
- macOS 安装目标为 `/Applications`。PKG 签名与应用代码签名是两件事。签名发布时先用 Developer ID Application 签好 `.app`，再用 Developer ID Installer 封装。未签名包可能被 Gatekeeper 限制。公证和装订票据须在分发前另行完成。
- 移动端在签名或导出完成后，对待验文件计算 SHA-256。验签结束和生成回执时都要核对该摘要。检查覆盖这些采样点，打包目录应由可信构建进程独占。
- Android 的 `key_pass_env` 缺省时沿用 `store_pass_env`。使用 `apksigner verify` 验证签名。正式升级须保持与旧版兼容的签名身份。
- iOS 验证设备平台、签名、证书与授权描述文件。使用直接安装用的开发、Ad Hoc 或企业授权，设备还须满足授权范围和系统要求。App Store 导出与模拟器不在此入口内。
- 鸿蒙验证现有包、证书和授权文件。请先在 DevEco 中完成签名。这个入口不以命令行口令方式调用签名工具。

## 回归验证

源码仓库内执行 `python -B -m unittest discover -s tests -p "test_zan*installer.py" -v`。仅在可安装测试程序的隔离 Windows 会话设置 `ZAN_TEST_MSI_EXE`，指定一个本机 x64 测试程序，启用随机标识的安装、升级、拒绝降级及卸载测试。Linux 原生 DEB、macOS PKG、Android 及鸿蒙工具测试根据宿主能力执行。模拟校验不涵盖真机信任策略，正式发布仍需在目标设备安装和启动。
