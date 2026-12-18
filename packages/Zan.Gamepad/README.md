# Zan.Gamepad

全平台游戏手柄与摇杆输入包，纯 Zan + 动态 FFI 实现，提供标准 Xbox / PlayStation 键位映射、摇杆死区（Deadzone）归一化、扳机输入与马达震动控制，可直接接入 `Zan.Game`。

## 命名空间

- `Zan.Gamepad`：`GamepadButton`、`GamepadState`、`GamepadInfo`、`IGamepadBackend`、`PlatformGamepadBackend`、`GamepadManager`
- `Zan.Gamepad.Testing`：`MockGamepadBackend`（无硬件虚拟手柄，支持按键/摇杆/震动测试）

## 原生实现

- **Windows**：`XInput1_4.dll` 动态 FFI（`XInputGetState`、`XInputSetState`）。
- **Linux**：`/dev/input/js*` 手柄设备枚举。
- **macOS**：`GameController.framework` 动态探测。
