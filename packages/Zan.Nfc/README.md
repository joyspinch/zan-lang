# Zan.Nfc

全平台 NFC NDEF 编解码与 ISO 7816-4 / PC/SC 智能卡读卡器包，纯 Zan + 动态 FFI 实现，适用于门禁卡/IC卡读写、身份证/金融卡 APDU 通信及 NDEF 标签编码。

## 命名空间

- `Zan.Nfc`：`NfcError`、`NfcException`、`NfcTagInfo`
- `Zan.Nfc.Ndef`：`NdefTnf`、`NdefRecord`（Text / URI / MIME 记录构建与解析）、`NdefMessage`（NFC Forum 二进制编解码，支持 MB/ME/SR/IL 标志位与 URI 前缀压缩）
- `Zan.Nfc.SmartCard`：`ApduCommand`、`ApduResponse`、`ISmartCardTransport`、`PlatformSmartCardTransport`、`SmartCardReader`
- `Zan.Nfc.Testing`：`MockSmartCardTransport`（无硬件 PC/SC 虚拟读卡器）

## 原生实现

- **macOS**：`PCSC.framework` 动态 FFI（`SCardEstablishContext` / `SCardListReaders` / `SCardConnect` / `SCardTransmit` / `SCardDisconnect` / `SCardReleaseContext`）。
- **Linux**：`libpcsclite.so.1` 动态 FFI。
- **Windows**：`WinSCard.dll` 动态 FFI（`SCardEstablishContext` / `SCardListReadersA` / `SCardConnectA` / `SCardTransmit`）。
