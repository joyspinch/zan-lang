# Gui.Accessibility

App 控件树 → 平台无关的无障碍树（`AccessibilityTree`），再由各平台桥（`IPlatformAccessibility`）暴露给系统辅助技术。

```zan
using Gui.Accessibility;
Accessibility ax = Accessibility.Attach(app, "设置");   // 显式开启；离屏 App 只有树，没有平台桥
button.a11yLabel = "保存";                              // 覆盖默认名称
decor.a11yRole = "none";                                // 连同子树隐藏
```

## 模型

- **拉模型**：平台桥只持有整数节点 id，属性一律经 `IAccessibilitySource`（`AxRole/AxName/AxValue/AxStates/AxBounds/AxPerform/AxSetValue/AxFocus/AxHitTest`）现查；树是有效期 100 ms 的快照，动作执行后标脏。
- **角色**：window、group、button、text、textfield、textarea、checkbox、list、listitem、tabgroup、tab（字符串，见 `AccessibilityRole`）；状态是位集（focusable/focused/disabled/checked/mixed/selected/checkable/readonly/protected/…）；动作：press、focus、select。
- **id 稳定性**：控件节点用 `Control.AccessibilityId()`（惰性分配、终身不变）；页签与列表行用 (宿主, 序号) 虚拟 id——页签头随 `Select` 重建、行控件会被虚拟化回收，id 不能跟控件走。
- **变更通知**：`Accessibility` 是 App 循环参与者，仅在 `AxClientActive()`（有辅助技术在查询）时比对焦点 / 焦点值 / 结构签名，经 `AxNotify(kind, id)` 推送（1 焦点、2 值、3 结构、4 选中、5 名称）。
- 列表只暴露可见行（滚动后随快照刷新）。

## 平台计划

| 平台 | 状态 | 接法 |
|---|---|---|
| macOS | **已实现**（`Platform/MacOS/MacPlatform.Accessibility.zan`） | 内容视图加 `accessibilityChildren / FocusedUIElement / HitTest:`；每个节点一个 `ZanAXElement : NSAccessibilityElement`，角色/标签/值/帧/父子/动作全部现查源；`NSAccessibilityPostNotification` 推送变更。 |
| Windows | 未实现 | `WM_GETOBJECT`（`UiaRootObjectId`）返回根 `IRawElementProviderFragmentRoot`；每节点一个 `IRawElementProviderSimple + IRawElementProviderFragment`（`Navigate` 走 AxParent/AxChildAt，`BoundingRectangle` 走 AxBounds 转屏幕）。控件模式：button→`IInvokeProvider`，checkbox→`IToggleProvider`，textfield→`IValueProvider`，listitem/tab→`ISelectionItemProvider`，list/tabgroup→`ISelectionProvider`。通知 `UiaRaiseAutomationEvent / UiaRaiseStructureChangedEvent`。COM vtable 用 Zan 函数指针手工搭，同 macOS 的类注册思路。 |
| Linux | 未实现 | AT-SPI2 over D-Bus：经 `org.a11y.Bus` 拿可访问性总线，导出 `org.a11y.atspi.Accessible / Component / Action / Text / EditableText / Value / Selection`，对象路径 `/org/zan/a11y/<id>`；向 registry 注册 `Socket.Embed`；变更发 `org.a11y.atspi.Event.Object:StateChanged / PropertyChange / ChildrenChanged`。需要一个最小 D-Bus 线协议客户端（`packages/` 内公共机制）。 |
| Android | 未实现 | 宿主 View 的 `getAccessibilityNodeProvider()` 返回 JNI 实现的 `AccessibilityNodeProvider`：`createAccessibilityNodeInfo(virtualId)` 由源填 className/text/bounds/checked/actions，`performAction` 回 AxPerform/AxSetValue；`sendAccessibilityEvent` 对应 AxNotify。 |
| iOS | 未实现 | 宿主 UIView 的 `accessibilityElements` 返回 `UIAccessibilityElement` 数组（`accessibilityTraits` 由角色+状态合成，`accessibilityFrameInContainerSpace` 用 AxBounds，`accessibilityActivate` → press）；`UIAccessibilityPostNotification(LayoutChanged/ScreenChanged)`。可复用 macOS 桥的 objc 运行时类注册代码。 |
| OHOS | 未实现 | ArkUI XComponent 的 `OH_ArkUI_AccessibilityProvider`（`findAccessibilityNodeInfosById / executeAccessibilityAction / getAccessibilityNodeCursorPosition` 回调）+ `OH_ArkUI_SendAccessibilityAsyncEvent`。 |
| Web (wasm) | 未实现 | 画布旁维护隐藏 DOM 镜像（`role`/`aria-*`），焦点与动作回写源。 |

新平台只需实现 `IPlatformAccessibility` 并在 `Platform/Common/PlatformAccessibility.zan` 的 `Get()` 里按条件编译返回它；树与通知逻辑无需改动。
