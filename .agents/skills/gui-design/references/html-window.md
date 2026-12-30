# Zan.Gui 2.x 声明式窗口

独立包 `zan.pkg` 声明 `generator = "zan-gui-gen"`。编译 Zan 源文件，生成器按窗口类型查找同名 HTML 并读取 CSS。直接把 HTML 当作编译器源文件与生成器读视图是两条不同路径。

## 最小结构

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

在装有对应生成器和包的项目中编译源目录。打开窗口点击确认，核对文字变化。包内可运行示例见 `examples/demo/MainWindow.zan`、`MainWindow.html` 与 `styles.css`。子窗口采用相同基类。动态主题由 `Window` 加载，HTML 结构变更需重新编译。

## 按问题定位

- [数据绑定](html-window-binding.md) 与 [事件生命周期](html-window-events.md) 解释实例状态、事件参数和异步回填。
- [布局](html-window-layout.md)、[CSS](css-dialect.md) 与 [排障](html-window-pitfalls.md) 核对生成器和渲染端。
- [设计器](html-window-designer.md) 与 [混排](html-window-embed.md) 按实际宿主选读。嵌入网页应使用对应浏览器包。
- [皮肤](skin-materials.md) 与 [验收](gui-verification.md) 说明切换、材料和实窗复测。
