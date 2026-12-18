# Zan.Gpio

Cross-platform embedded GPIO, I2C, SPI, and PWM hardware control library for Zan.

## Features
- **Digital GPIO**: `GpioController`, `PinMode` (`Input`, `Output`, `InputPullUp`, `InputPullDown`), `PinValue` (`Low`, `High`), `Toggle`.
- **I2C Bus**: `I2cDevice` with raw `Write` / `Read` / `WriteRead` and register helpers (`WriteRegister`, `ReadRegister`, `ReadRegisters`).
- **SPI Bus**: `SpiDevice` with `TransferFullDuplex`, `Write`, and `Read`.
- **PWM**: `PwmChannel` with frequency/duty-cycle clamping and nanosecond timing calculations.
- **Linux Native Backend**: `PlatformGpioController` using `/sys/class/gpio`, `/dev/i2c-*` (`I2C_SLAVE`), `/dev/spidev*`, and `/sys/class/pwm`.
- **Testing**: `Zan.Gpio.Testing.MockGpioController` for deterministic offline testing.
