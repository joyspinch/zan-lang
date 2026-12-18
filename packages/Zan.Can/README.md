# Zan.Can

全平台 CAN 2.0 / CAN-FD 总线协议包，纯 Zan 实现，支持标准 11-bit 与扩展 29-bit 帧、DBC 信号位段（Intel 小端 / Motorola 大端）打包与解包、SLCAN 串口 ASCII 协议（可直连 `Zan.SerialPort`）及 OBD-II 诊断 PID 解析。

## 命名空间

- `Zan.Can`：`CanFrame`、`CanSignalCodec`、`SlcanCodec`、`Obd2Helper`、`ICanTransport`、`CanBus`
- `Zan.Can.Testing`：`MockCanTransport`（内存虚拟 CAN 总线，支持回环与 ID 过滤）
