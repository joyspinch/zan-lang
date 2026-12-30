# 窗口字段与视图绑定

在 `partial class MainWindow : Window` 中声明实例状态。让 `bind` 指向对应字段。检查实际控件的值语义，文本、布尔值、索引分别建模。复杂表单按需求采用 `Bindable<T>` 或 `ModelBinder`。避免另存一份显示值再从节点反读业务数据。

```html
<p bind="InfoText"></p>
<button class="primary" :loading="Sending" :disabled="Sending" @click="OnAsyncSendBack">回传并关闭</button>
```

示例对应独立包 `examples/demo/ChildWindow.html` 与 `ChildWindow.zan`。设置 `Sending` 后要验证占位不跳动、重复操作被拦截、失败可恢复，关闭后过期结果被丢弃。检查输入、切换主题、弹窗、取消、回填与重建组合节点期间的数据和焦点。

先读 [声明式窗口](html-window.md)，再核对 `tools/gui_gen/ViewHtmlParser.zan` 和 `GuiViewGen.zan` 里目标标签的生成逻辑。旧项目的运行期模板语法需要逐项映射到现有组件支持的属性。
