# 5 分钟上手：原生跨平台 GUI 应用（Tier-1 桌面）

本指南带你用统一 `zan` CLI 在 **Windows / macOS / Linux** 上 5 分钟构建一个原生零依赖、纯 GPU 渲染的桌面窗口应用。

## 1. 确认工具链就绪

```bash
zan version
```

看到 `zanc2 ...` 输出即表示编译器与工具链可用。

## 2. 创建项目

```bash
zan new gui-app my_desktop_app
cd my_desktop_app
```

或新建单文件 `Program.zan`（使用 `[HtmlView]` 声明式界面或 `Zan.Gui` 标准控件）：

```csharp
using System;
using Zan.Gui;

class MainApp {
    static int Main() {
        var win = new Window("Hello Zan GUI", 720, 460);
        int clicks = 0;

        var label = new Label("点击次数: 0");
        var btn = new Button("点我 +1");
        btn.OnClick = () => {
            clicks = clicks + 1;
            label.Text = "点击次数: " + clicks;
        };

        var root = new StackPanel();
        root.Add(label);
        root.Add(btn);
        win.Content = root;
        return Application.Run(win);
    }
}
```

## 3. 运行与零泄漏检查

```bash
# 开发态快速运行
zan run Program.zan

# 带 ARC 零泄漏检查运行（退出时自动汇报任何未释放对象或循环引用）
zan test Program.zan
```

## 4. 发布独立单文件（`--publish`）

```bash
zan publish Program.zan -o dist/my_desktop_app
```

- 默认启用 `-Os`、闭世界单单元优化、资源压缩与符号剥离，无需目标机器安装任何运行时或虚拟机。
- 若线上发生原生崩溃，配合 `ZAN_CRASH_JSON=crash.json` 与 `zan symbolicate -s <symbols> crash.json` 即可离线反解到 `.zan` 函数与行号。
