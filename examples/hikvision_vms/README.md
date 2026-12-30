# 多通道视频监控示例

Zan.Gui 2.0 与 Zan.Gui.Media 提供四个独立的 VideoPlayer。每个通道初始为空。点击通道右上角的文件夹图标选择本地视频，使用播放器控件暂停或定位。播放格式取决于本机解码器。左侧云台与录像按钮只模拟交互，不控制硬件或保存录像。

从 zan-lang 仓库根目录运行以下命令。自测检查四个通道的界面构建和渲染，不需要视频文件或网络。

```bash
build/zanc examples/hikvision_vms/src/HikvisionVms.zan --auto-stdlib --pkg-dir ../zan-packages-split -o build/hikvision-vms
build/hikvision-vms --self-test
build/hikvision-vms
```
