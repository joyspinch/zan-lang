# Zan.Gui.Workplace

工作台对话与日志组件：AI 对话视图与可选择日志视图。基于 Zan.Gui 标准控件，不自绘。`using Gui.Component;` 即可。

## 内容

| 类型 | 作用 |
|---|---|
| `ChatView` / `ChatBubbleAvatar` | 对话视图（AI 聊天），气泡头像为保留子控件 |
| `LogView` | 尾部滚动、可选择的日志视图 |
| `Models/` | 上述组件的行、消息与布局模型 |

注意：本包与 Zan.Gui 及其他 Zan.Gui.* 包共用 `Gui.Component` 命名空间。
