# Windows COM 与 ActiveX 示例

两个示例各有独立入口，分别编译运行。

- `DictionaryDemo.zan` 用 `Zan.Com` 创建 `Scripting.Dictionary`，写入两个键值对，再枚举键并输出对应的值。
- `SystemMonitorDemo.zan` 用 `Zan.Gui.ActiveX` 把 Windows 的 `Sysmon` 控件嵌入窗体，加载完成后显示图例。运行环境需要已注册的 `Sysmon` 控件，加载失败时可在标准错误输出查看原因。
