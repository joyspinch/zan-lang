# Gui.Accessibility

App 控件树 → 平台无关的无障碍树（`AccessibilityTree`），再由各平台桥（`IPlatformAccessibility`）暴露给系统辅助技术。

**默认开启、按需激活**：不用写任何代码。macOS 上 `App.Show()` 把窗口登记给平台桥（只装内容视图的查询入口），
辅助技术（VoiceOver、辅助功能检查器、System Events）第一次查询这个窗口时才建树；从不被查询的进程没有树、不开销。

```zan
app.AccessibilityEnabled = false;   // 整个 App 不暴露（Show 之前设置）
decor.a11yRole = "none";            // 连同子树隐藏
button.a11yLabel = "保存";           // 覆盖默认名称
Accessibility.Attach(app, "设置");    // 显式建树（测试/自动化；离屏 App 只有树没有平台桥）
```

### 分层（为什么这样接）

- 平台层 `Gui.Platform.Abstractions`：`IAccessibilitySource`（数据源）、`IPlatformAccessibility`（桥：`AxAttach` / `AxOffer`）、
  `IAccessibilityActivator`（首次查询时取数据源）。平台层不认识 App 与控件。
- 核心 `App` 实现 `IAccessibilityActivator`：`Show` 时 `PlatformAccessibility.Offer(window, this)`；被激活时沿控件树问
  `Control.AccessibilitySourceHint(app)`，第一个非空者胜出。核心不 `using Gui.Accessibility`（规则 18、分层棘轮）。
- 标准控件（Widgets：Button、Label、InteractiveControl、TextInputBase、Tabs、RowListBase）覆写这个提名，返回
  `AccessibilityTree.Activate(app)`——用到标准控件的程序自然带上无障碍树；完全自定义控件的程序不链接它。
  与键位表的 `Control.KeyRouterHint` 同一模式。

## 模型

- **拉模型**：平台桥只持有整数节点 id，属性一律经 `IAccessibilitySource`（`AxRole/AxName/AxValue/AxStates/AxBounds/AxPerform/AxSetValue/AxFocus/AxHitTest`）现查；树是有效期 100 ms 的快照，动作执行后标脏。
- **角色**：window、group、button、text、textfield、textarea、checkbox、switch、radiogroup、radio、slider、combobox、list、listitem、tabgroup、tab（字符串，见 `AccessibilityRole`）；状态是位集（focusable/focused/disabled/checked/mixed/selected/checkable/readonly/protected/…）；动作：press、focus、select、increment、decrement。输入类控件没有自身名称时取表单里紧挨在前的标签（等价 `<label for>`）。
- **id 稳定性**：控件节点用 `Control.AccessibilityId()`（惰性分配、终身不变）；页签与列表行用 (宿主, 序号) 虚拟 id——页签头随 `Select` 重建、行控件会被虚拟化回收，id 不能跟控件走。
- **变更通知**：`Accessibility` 是 App 循环参与者，仅在 `AxClientActive()`（有辅助技术在查询）时比对焦点 / 焦点值 / 结构签名，经 `AxNotify(kind, id)` 推送（1 焦点、2 值、3 结构、4 选中、5 名称）。
- 列表只暴露可见行（滚动后随快照刷新）。

## 平台计划

| 平台 | 状态 | 接法 |
|---|---|---|
| macOS | **已实现**（`Platform/MacOS/MacPlatform.Accessibility.zan`） | 内容视图加 `accessibilityChildren / FocusedUIElement / HitTest:`；每个节点一个 `ZanAXElement : NSAccessibilityElement`，角色/标签/值/帧/父子/动作全部现查源；`NSAccessibilityPostNotification` 推送变更。 |
| Windows | **已实现，未在真机验证**（`Platform/Windows/Uia/`） | `WM_GETOBJECT`（`UiaRootObjectId`）→ `UiaReturnRawElementProvider` 交出根；每节点一个手工 vtable 的 COM 对象（块内 9 个接口槽 `[vtable, 块]`，IUnknown 共用）：`IRawElementProviderSimple / Fragment / FragmentRoot` + 模式 Invoke（button）、Toggle（checkbox/switch）、Value（textfield/textarea/combobox）、SelectionItem（radio/tab/listitem）、Selection（list/tabgroup/radiogroup）、RangeValue（slider）。系统调用全经 `IUiaNative`（`UiaWin32Native`：oleaut32 导入、UIAutomationCore 运行时加载），提供者逻辑由 `conformance_gui_uia_provider` 用替身在任意平台测；win-x64 交叉编译链接通过。默认开启同 macOS：`App.Show` 登记，首个 `WM_GETOBJECT` 才建树。 |
| Linux | 未实现 | AT-SPI2 over D-Bus：经 `org.a11y.Bus` 拿可访问性总线，导出 `org.a11y.atspi.Accessible / Component / Action / Text / EditableText / Value / Selection`，对象路径 `/org/zan/a11y/<id>`；向 registry 注册 `Socket.Embed`；变更发 `org.a11y.atspi.Event.Object:StateChanged / PropertyChange / ChildrenChanged`。需要一个最小 D-Bus 线协议客户端（`packages/` 内公共机制）。 |
| Android | 未实现 | 宿主 View 的 `getAccessibilityNodeProvider()` 返回 JNI 实现的 `AccessibilityNodeProvider`：`createAccessibilityNodeInfo(virtualId)` 由源填 className/text/bounds/checked/actions，`performAction` 回 AxPerform/AxSetValue；`sendAccessibilityEvent` 对应 AxNotify。 |
| iOS | 未实现 | 宿主 UIView 的 `accessibilityElements` 返回 `UIAccessibilityElement` 数组（`accessibilityTraits` 由角色+状态合成，`accessibilityFrameInContainerSpace` 用 AxBounds，`accessibilityActivate` → press）；`UIAccessibilityPostNotification(LayoutChanged/ScreenChanged)`。可复用 macOS 桥的 objc 运行时类注册代码。 |
| OHOS | 未实现 | ArkUI XComponent 的 `OH_ArkUI_AccessibilityProvider`（`findAccessibilityNodeInfosById / executeAccessibilityAction / getAccessibilityNodeCursorPosition` 回调）+ `OH_ArkUI_SendAccessibilityAsyncEvent`。 |
| Web (wasm) | 未实现 | 画布旁维护隐藏 DOM 镜像（`role`/`aria-*`），焦点与动作回写源。 |

新平台只需实现 `IPlatformAccessibility` 并在 `Platform/Common/PlatformAccessibility.zan` 的 `Get()` 里按条件编译返回它；树与通知逻辑无需改动。
