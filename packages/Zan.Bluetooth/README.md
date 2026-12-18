# Zan.Bluetooth

全平台蓝牙（BLE Central/Peripheral + Classic RFCOMM/SPP）核心与原生驱动包，纯 Zan + 动态 FFI 实现，零 C/C++ 胶水依赖。

## 命名空间结构（按需 `using`）

- `Zan.Bluetooth`：基础值类型与适配器入口（`BluetoothUuid`、`BluetoothAddress`、`BluetoothAdapterState`、`BluetoothError`、`BluetoothException`、`IBluetoothBackend`、`BluetoothBackendRegistry`、`BluetoothAdapter`）
- `Zan.Bluetooth.Ble`：BLE Central 扫描与 GATT 客户端（`BleAdvertisement`、`BleScanFilter`、`BleDeviceInfo`、`BleCharacteristicProperties`、`BleDescriptorInfo`、`BleCharacteristicInfo`、`BleServiceInfo`、`BleNotificationEvent`、`BleScanner`、`BleClient`）
- `Zan.Bluetooth.Ble.Peripheral`：BLE 外设广播与本地 GATT Server（`BleAdvertisingData`、`BleAdvertiser`、`BleGattServer`）
- `Zan.Bluetooth.Classic`：经典蓝牙 RFCOMM/SPP 串口流客户端（`ClassicDeviceInfo`、`IRfcommTransport`、`PlatformRfcommTransport`、`RfcommClient`）
- `Zan.Bluetooth.Native`：平台原生后端（`AppleCoreBluetoothBackend`、`WindowsBluetoothBackend`、`LinuxBluezBackend`、`AndroidBluetoothBackend`、`PlatformBluetoothBackend`）
- `Zan.Bluetooth.Testing`：无硬件内存仿真后端（`MockBluetoothBackend`、`VirtualBleDevice`、`VirtualBleService`、`VirtualBleCharacteristic`、`MockRfcommTransport`）

## 平台后端

| 平台 | 条件编译宏 | 原生后端 |
|---|---|---|
| macOS / iOS | `APPLE` (`MACOS` / `IOS`) | `CoreBluetooth.framework`（ObjC runtime 动态代理 + GCD 串行队列）+ POSIX `/dev/cu.*` RFCOMM |
| Windows | `WINDOWS` | `BluetoothAPIs.dll` + WinRT BLE (`combase.dll`) + `AF_BTH` Winsock RFCOMM |
| Linux | `LINUX` | BlueZ D-Bus (`libdbus-1.so.3`, `org.bluez`) + `AF_BLUETOOTH` RFCOMM socket |
| Android | `ANDROID` | JNI 桥接 (`org.zan.app.ZanBluetooth` / Android BluetoothLeScanner + BluetoothGatt) |
