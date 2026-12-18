# Zan.Midi

全平台 MIDI 1.0 实时乐器通信与标准 MIDI 文件（SMF `.mid`）编解码包，纯 Zan + 动态 FFI 实现。

## 命名空间

- `Zan.Midi`：`MidiMessageType`、`MidiMessage`、`MidiPortInfo`、`IMidiTransport`、`PlatformMidiTransport`、`MidiDevice`
- `Zan.Midi.File`：`MidiTrackEvent`、`MidiFile`（标准 `MThd` / `MTrk` + VLQ Delta-Time 编解码）
- `Zan.Midi.Testing`：`MockMidiTransport`（无硬件内存 MIDI 环回端口）

## 原生实现

- **macOS**：`CoreMIDI.framework` 动态 FFI（`MIDIGetNumberOfSources` / `MIDIGetNumberOfDestinations`）。
- **Windows**：`winmm.dll` 动态 FFI（`midiInGetNumDevs` / `midiOutGetNumDevs` / `midiOutOpen` / `midiOutShortMsg` / `midiOutClose`）。
- **Linux**：ALSA RawMIDI `/dev/snd/midi*` 端口枚举。
