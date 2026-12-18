# Zan.SerialPort

全平台串口通信包（RS-232 / USB-TTL / Modbus RTU / 工控与嵌入式调试），纯 Zan + 动态 FFI 实现。

## 命名空间

- `Zan.SerialPort`：`SerialPort`、`SerialPortOptions`、`SerialPortInfo`、`SerialParity`、`SerialStopBits`、`SerialError`、`SerialException`、`ISerialTransport`、`PlatformSerialTransport`
- `Zan.SerialPort.Testing`：`MockSerialTransport`（无硬件内存环回仿真）

## 原生实现

- **macOS / Linux**：POSIX `termios`（`open`/`tcgetattr`/`cfmakeraw`/`cfsetspeed`/`tcsetattr`/`poll`/`read`/`write`/`tcflush`）与 `/dev/cu.*`、`/dev/ttyUSB*`、`/dev/ttyACM*` 端口枚举。
- **Windows**：`kernel32.dll`（`CreateFileW`/`GetCommState`/`SetCommState`/`SetCommTimeouts`/`ReadFile`/`WriteFile`/`FlushFileBuffers`/`EscapeCommFunction`）。
