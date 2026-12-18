# Zan.Speech

全平台系统语音合成（TTS）包，纯 Zan 实现，支持语速、音高、音量与发音人选择，适用于收银播报、工控告警与桌宠语音。

## 命名空间

- `Zan.Speech`：`SpeechVoiceInfo`、`SpeechOptions`、`ISpeechBackend`、`PlatformSpeechBackend`、`SpeechSynthesizer`
- `Zan.Speech.Testing`：`MockSpeechBackend`（无音频设备内存仿真后端）

## 原生实现

- **macOS**：安全参数调用 `/usr/bin/say`（`say -v '?'` 枚举系统发音人，`say -v <voice> -r <rate>` 朗读或 `-o <file>` 导出音频）。
- **Linux**：安全参数调用 `espeak-ng`（`--voices` 枚举发音人，`-s` 语速，`-a` 音量）。
- **Windows**：安全参数调用内置 SAPI 语音接口。
