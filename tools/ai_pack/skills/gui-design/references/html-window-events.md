# 声明式事件与窗口生命周期

以独立包 `examples/demo/ChildWindow.html`、`ChildWindow.zan` 为例。`@click="OnLocalClick"` 对应无参实例方法，`@toggle="OnMenuToggle"` 传入 `bool`，`@select="OnMenuSelect"` 的参数按该组件签名核对。将菜单显隐和选择结果写回实例状态。检查一次操作只发生一次业务变化。

- 节点右键用 `OnContextMenu`。`Target` 为命中节点，`CurrentTarget` 为当前监听节点。窗口物理坐标用 `X/Y`，当前节点局部坐标用 `LocalX/LocalY`。设 `Handled` 终止冒泡。用 `tests/ContextMenuRoutingTest.zan` 核实内外两层与未处理回退。
- 子窗口同样继承 `Window`，通过 `Open(child)` 打开。检查关闭、重开、父窗口切换、异步完成和焦点恢复。状态和节点归逻辑线程，渲染线程消费帧数据。耗时工作用 `RunAsync`，外部线程经 `Dispatch` 回填，避免后台线程持有并修改节点。
- 对多层菜单，检查移入子项、移回父项、屏幕边缘、方向键、确认与退出。关闭时检查底层操作未收到同一次释放。模态层还要验证正反 Tab、滚轮和快捷键隔离。
- 回调断言需配真实路径。由命中、输入分派、回调、状态、下一帧依次核对。合成事件之外，另测目标平台的修饰键、输入法及窗口生命周期。
