# Zan.Usb

全平台 USB / HID 设备通信包，纯 Zan + 动态 FFI 实现，适用于扫码枪、读卡器、加密狗、电子秤、手柄及自定义 HID 硬件外设。

## 命名空间

- `Zan.Usb`：`UsbError`、`UsbException`、`UsbDeviceInfo`
- `Zan.Usb.Hid`：`HidReportType`、`HidReportDescriptor`（USB HID Report Descriptor 短项解析器）、`IHidTransport`、`PlatformHidTransport`、`HidDevice`
- `Zan.Usb.Testing`：`MockHidTransport`（无硬件内存 HID 仿真）

## 原生实现

- **macOS**：`IOKit.framework` 动态 FFI（`IOHIDManagerCreate` / `IOHIDManagerOpen` / `IOHIDManagerClose`）。
- **Linux**：`/dev/hidraw*` 设备枚举与 POSIX `open`/`read`/`write`/`poll`/`close`。
- **Windows**：`hid.dll`（`HidD_SetFeature`/`HidD_GetFeature`）+ `kernel32.dll`（`CreateFileA`/`ReadFile`/`WriteFile`）。
