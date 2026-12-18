# Zan.Keychain

全平台系统凭据与安全密钥存储包，纯 Zan + 动态 FFI 实现，用于安全存储 Token、API Key、数据库密码及设备配对密钥。

## 命名空间

- `Zan.Keychain`：`Keychain`、`KeychainItem`、`KeychainError`、`KeychainException`、`IKeychainStore`、`PlatformKeychainStore`
- `Zan.Keychain.Testing`：`MockKeychainStore`（无系统钥匙串依赖的内存测试后端）

## 原生实现

- **macOS**：`Security.framework` 动态 FFI（`SecKeychainAddGenericPassword`、`SecKeychainFindGenericPassword`、`SecKeychainItemModifyAttributesAndData`、`SecKeychainItemDelete`、`SecKeychainItemFreeContent`）。
- **Windows**：`Advapi32.dll` 动态 FFI（`CredWriteA`、`CredReadA`、`CredDeleteA`、`CredFree`）。
- **Linux**：`libsecret` / `secret-tool` 安全参数调用。
