# Zan.Capture

全平台摄像头、麦克风与屏幕采集包，纯 Zan + 动态 FFI 实现，提供统一的 `VideoFrame`（含 BGRA8/RGB24 到 RGBA8 转换）与 `AudioBuffer`（PCM 帧统计与峰值计算）抽象。

## 命名空间

- `Zan.Capture`：`CaptureDeviceKind`、`CaptureDeviceInfo`、`PixelFormat`、`VideoFrame`、`AudioBuffer`、`ICaptureBackend`、`PlatformCaptureBackend`、`CaptureSession`
- `Zan.Capture.Testing`：`MockCaptureBackend`（无硬件合成视频帧与 PCM 音频流）

## 原生实现

- **macOS**：`CoreGraphics.framework` 动态 FFI（`CGMainDisplayID`、`CGDisplayPixelsWide`、`CGDisplayPixelsHigh`）与安全参数 `screencapture` 截屏导出。
- **Linux**：`/dev/video*` V4L2 摄像头枚举。
- **Windows**：`user32.dll`（`GetSystemMetrics` 主屏分辨率探测）。
