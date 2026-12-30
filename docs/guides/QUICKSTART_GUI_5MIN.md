# 5 分钟上手原生桌面窗口

准备带 `zanc`、`zan-gui-gen` 和 Zan.Gui 2.x 的 SDK。工作目录中创建 `build/` 用于输出。若使用独立源码包，在编译命令中增加 `--pkg-dir` 并传入包根目录。主仓本地工具链可以使用 `build/zanc`。

## 创建窗口

在同一目录放 `MainWindow.zan`、`MainWindow.html` 和可选的 `styles.css`。窗口类、字段和回调必须与声明一致。

```zan
using Zan.Gui;
namespace Sample;
public partial class MainWindow : Window {
    public string Status = "待确认";
    public void Confirm() { this.Status = "已确认"; }
}
```

```html
<window title="发布记录" width="640" height="400">
    <div class="column" pad="16" gap="12">
        <div class="row" gap="8">
            <p id="status" flex="1" bind="Status"></p>
            <button id="confirm" class="primary" @click="Confirm">确认</button>
        </div>
    </div>
</window>
```

## 加入材质

在同目录创建 `styles.css`。这条规则让主按钮使用金色边缘高光。若需要整套玄漆描金，在窗口类内加入 `protected override void OnLoad() { this.SetTheme("qijin"); }`。两种配置可以分别验证。局部 `--flow-border: none` 关闭流光。

```css
button.primary { --flow-border: #C38739 #FFF2BF 6200ms; }
```

## 编译与检查

```bash
zanc MainWindow.zan --auto-stdlib --strict-null --arc-guard --check-leaks -o build/app
./build/app
```

Windows 上可将输出和运行路径改为 `build/app.exe`。编译时输入 Zan 文件，生成器会读取同名 HTML 与视图目录的 CSS。若生成的代码无法访问主题字段，核对编译器目录中实际使用的生成器和包版本。

点击“确认”后应显示“已确认”。改变窗口宽度，检查按钮仍可操作。用 `this.SetAnimatedBackdrop(false)` 固定装饰高光，确认相同密度下换肤不挪动文字和热区。关闭窗口查看泄漏报告。

更多选项见 [命令行文档](../ZANC_CLI.md) 和 [组件手册](https://github.com/joyspinch/zan-gui/blob/main/docs/COMPONENTS.md)。

## 维护示例时的自动验证

在主仓根目录运行 `python3 -B tests/quality_gui_docs.py`。准备好匹配的编译器和生成器，确保相邻独立包仓有 SDK 锁定的提交。可用 `--repo` 指定 Zan.Gui 的 Git 仓库，用 `--zanc` 指定编译器。

检查会从 Git 导出锁定版本并核对摘要，核对技能引用的包内文件，比较本页与技能中的窗口示例，并单独编译截图还原模板。入门示例编译后检查主题目录、控件尺寸和按钮的局部描金配置。无头测试调用生成的点击回调并核对文案。鼠标命中、按下移出、实际流光和原生窗口缩放仍需单独验证。
