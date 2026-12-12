# 《就这几行！》

Zan 编程语言竖屏 MV，30 秒，128 BPM，D 大调。点击离线播放器或按空格键播放和暂停。

## 成片歌词

> 就这几行？就这几行！<br>
> 一敲回车，全场开唱！<br>
> 写个应用，装进口袋。<br>
> 写个游戏，飞上云海。<br>
> 赞，赞，赞！就这几行！<br>
> 一键发布，多端开唱。<br>
> 就这几行？就这几行！<br>
> 小小几行，大大能量！

## 重建

在仓库根目录使用 Windows、PowerShell 7、Python 3.11、Chrome、FFmpeg 和 ffprobe。需已有 `build/zanc.exe`，FFmpeg 需支持 libx264 和 AAC。

```powershell
python -m pip install numpy playwright
python -B video/sunrise/render.py
```

导出到 `video/sunrise/export/`。`FewLines-1080p.mp4` 为原尺寸版，`FewLines-720p.mp4` 为分享版。独立播放器 `FewLines.html` 内嵌全部资源，音频和封面分别为 `FewLines.m4a` 和 `FewLines.png`。仅调分镜可使用 `--preview` 跳过视频编码。若 `Groove.zan` 未变，可以加 `--reuse-groove` 复用刚编译的节奏程序。

## 音画来源

- `Groove.zan` 输出以十六分音符为单位的音符事件。画面中的 `Honk(66, 64, 62);` 是片内自定义函数的实际调用，三个数字是 MIDI 音高。`music.py` 合成鹅叫、鼓点和键盘音色，`stage.js` 读取同一份事件做高亮。
- `lead.opus` 和 `bridge.opus` 来自本地 ACE-Step 1.5 合成的两版中文演唱和伴奏。`song.json` 记录两次生成的输入，包含未选用的唱词。成片按每四小节一段剪接，重建无需重新生成演唱。
- `art/` 里的分镜和舞步依据仓库 `assets/brand/mascot/` 中的吉祥物原画生成。`cast.js` 编排角色，`stage.js` 记录歌词落点，`film.js` 通过 WebCodecs 逐帧编码。
- 电脑与手机的接唱是多端发布的动画示意。各平台的目标、打包和签名要求见 [Zan 编译器命令行](../../docs/ZANC_CLI.md)。
