# Gui.Keymap

GPUI 风格的动作 + 键位表：按键串（含多键和弦）→ 上下文作用域里的命名动作 → 沿焦点链派发（捕获根→焦点，冒泡焦点→根，最后全局处理器）。

```zan
using Gui.Keymap;
KeyDispatcher d = KeyDispatcher.For(app);               // 取/装 App 的派发器，已含 TextActions 默认编辑键
d.Keymap.Add("mod-shift-p", "workspace.Palette", "Workspace");   // mod = macOS/iOS 上 Cmd，其它平台 Ctrl
d.Keymap.Add("ctrl-k ctrl-c", "editor.Comment", "Editor && !readonly");
d.Keymap.LoadFile("keymap.json");                       // Zed 格式：[{ "context": "...", "platform": "apple", "bindings": { "cmd-s": "app.Save" } }]
panel.KeyContext = "Workspace";
panel.OnAction("workspace.Palette", OpenPalette);       // 处理器默认吞掉事件；e.Propagate() 继续冒泡
```

- 上下文谓词：标识符、`k==v`、`k!=v`、`!`、`&&`、`||`、括号、`A > B`（直接父级）。
- 优先级：谓词命中处越深越优先；同深度后添加者优先；动作为空 / JSON `null` = 解绑。
- 和弦：前缀待定期间 `ChordTimeoutMs`（默认 1000）超时或被打断时，执行前缀自身的完整绑定（若有）。
- `KeyStroke.Display(apple)` 给菜单/提示用的快捷键文字（`⇧⌘P` / `Ctrl+Shift+P`）；`d.ShortcutFor(action)` 按当前焦点上下文反查动作的快捷键。
