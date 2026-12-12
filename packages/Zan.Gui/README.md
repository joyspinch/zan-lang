# Zan.Gui

The Zan GUI toolkit, extracted from the standard library. HTML + CSS and
code-built retained controls share one Control tree, property and binding
protocol, layout, and routed input. ModelBinder consumes model-path metadata
from either authoring mode; code can also use typed `Binding<T>` fields.
The layering rules are enforced by `scripts/gui_layer_rules.py` (shrink-only
baseline in `scripts/gui_layers_baseline.json`); current migration gaps are
tracked as B-ID171..179 in `TASKS.md`.

Programs compile as-is once the package is visible to zanc (project
`packages/`, `.zan-packages/`, or a toolchain-relative `packages/` store).
Namespaces today (the per-layer split is phase P7 of the architecture plan):

- `Gui` — shared by `src/Gui/{Core,Layout,Styling,Rendering,Text,Media}`:
  `App`, window shell, frame pump, hit testing, overlays, `Control`/`Form`,
  the `ControlExtra` sparse property container, `VirtualScrollHost` viewport
  primitives, CSS styling/skins, layout, canvas, text shaping and media.
- `Gui.Widget`, `Gui.Component` — the control library (buttons, inputs, tabs,
  VirtualList, ChatView, ConsoleView, Ribbon, Wizard, ...).
- `Gui.Markup` — HTML parsing and markup-to-control-tree building.
- `Gui` in `src/Gui/Forms/` — HTML document assembly for `Form`.
- `Gui.Animation` — tweens and transitions.
- `Gui.Backend` — the Zan-side half of the native window shells (Win32/X11/
  Cocoa) whose native halves live in the compiler's `zan_gui` runtime driver.
- `Gui.Diagnostics` — `UiWatchdog`, the "is it stuck, and where" tool for
  GUI programs: `Enter(name)` / `Exit()` bracket the code you suspect
  (it reports `UIWATCHDOG stall stage=<name> blocked=<ms>ms` only when the
  bracket exceeds the threshold, so idle time is never misreported), and
  `FrameBegin()` / `FrameEnd()` count slow frames (>16.7ms) and the worst
  frame. Opt-in: nothing happens until you call it.

Charts, DataTable, CodeEditor, Browser (WebView / CEF / Firefox) and the visual
Designer live in the sibling `Zan.Gui.*` packages; industrial HMI controls live
in `Zan.Industrial`.

## 架构要点

1. **保留式控件树与路由事件（Retained Control Tree & Routed Events）**
   - **适用场景**：所有业务界面与扩展组件（Form、Card、Tabs、Button、Input、VirtualList、ChatView 等），由 HTML 标签或声明式代码长成长生命周期的 `Control` 树。
   - **输入根与绘制**：`SetRootControl` 选择输入树；`RenderTree` 绘制已有树，不自动登记输入根，也不代替 Measure/Arrange。嵌入树通过真实父树或现有输入根适配器接入。
   - **Visual Tree 路由分发（Tunneling & Bubbling）**：自 Root 向叶子的隧道阶段与自叶子向 Root 的冒泡阶段，`e.Handle()` 终止冒泡。`CapturePointer(control)` 用于普通按压，拖动使用二参 `true`，触摸越过阈值后仍继续；主键 Up 提交最终坐标后释放，Cancel 清理状态。
   - **长按**：`OnLongPress` 订阅接入共同手势状态机，保留原始 Down 的叶节点来源，静止达到500ms触发一次；越过12px阈值或退出输入树时取消。组件固有长按可覆写 `AcceptsRetainedLongPress()` 明确认领，普通命中或泛路由订阅不会自动认领。绘制不驱动长按计时。
   - **锚定弹层生命周期**：换根与摘除输入子树会关闭失去输入归属的旧锚定弹层，即使锚点没有焦点或捕获。聚合输入根仍包含锚点时保留；点坐标菜单仍由调用方显式关闭。取消或关闭回调可以创建新输入与弹层，共享宿主按各自身份和登记代次保护新状态。
   - **稀疏属性容器（`ControlExtra`）**：将数据绑定、浮动布局、动画过渡、事件槽位与无障碍语义（`a11yRole`, `a11yLabel`）等 38 个低频字段收拢于按需分配的 `ControlExtra` 容器，使基础 `Control` 节点体积缩减 62%（约 280 字节），支撑上万节点无GC停顿。
   - **无障碍与自动化测试（A11y Semantic Tagging）**：核心控件原生支持角色与标签标注，`UiDriver` 可直接通过 `@role:label` 进行语义化断言与点击，免受像素坐标漂移影响。

2. **两大创作范式（Two-Paradigm Standard）**
   - **范式一：HTML + CSS**：Markup 标签由底座解析为现代盒模型，外观完全由 CSS 级联与 Theme token 决定，排版纯走 CSS（Flex/Grid/Flow）。
   - **范式二：保留模式声明式对象树**：代码侧使用 `Children = { ... }`、`ClassName = "..."` 或 Add/With 建树，排版纯走 CSS（Flex/Grid/Flow）；集合入口必须收养子节点并继承宿主。两种模式共用 PropSpec、ModelBinder 与 GetProp/SetProp，代码也可配置 `Binding<T>` 字段。
   - **组件开发约定**：图表、HMI、代码高亮等 UI 的像素绘制封装在标准控件内部 OnPaint，对外暴露属性与数据绑定。此约定不代表全部遗留组件与调用方已迁移，当前缺口和验收结果见架构文档。

3. **数据驱动虚拟化视口（Data-Driven Viewports）**
   - **适用场景**：高吞吐数据流、海量数据报表与动态图表（`DataTable`、`ChartView`）。
   - **虚拟化原语（`VirtualScrollHost`）**：行切片、视口裁剪、分页与点击判定抽离为纯计算基元，状态外置，供控件在自己的绘制里实现零堆分配的帧绘制。

Resources ride inside the package and zanc discovers them from package source
roots (stdlib copies win if present):

- `src/Gui/skins/`, `src/Gui/icons/` — embedded at compile time, resolved at
  run time.
- `src/Gui/drivers/<target>/` — per-target `zan_gui` driver import libraries
  and `driver.manifest`; zanc bundles the driver when the image emits
  `zan_gui_*` imports.

Browser components live in separate sibling packages (`Zan.Gui.Browser` shared
contract/base + `Zan.Gui.WebView` / `Zan.Gui.Cef` / `Zan.Gui.Firefox`); `App`
has no build-time dependency on any of them.

`Form.Create` / `Run` provide the base window and system caption buttons.
Optional services are installed by the application before `Run` or `App.Show`:

```zan
using Gui.Theme;
using Gui.Diagnostics;
App app = form.GetApp();
ThemeSettings.Enable(app);                   // caption button and retained settings drawer
GuiDevTools.Enable(app);                     // F12 live inspector drawer (box model, CSS cascade trace, frame stats)
Gui.Backend.UiDriver.Enable(app);            // ZAN_UI_SCRIPT, started after Show settles client metrics
GuiFrameProfiler.EnableFromEnvironment(app); // ZAN_FRAME_PROF=1 frame log
```

Skin selection through `EnableSkins` / `ApplySkinName` works independently of
the settings drawer. `ThemeSettings.Show(app)` and `ThemeSettings.Toggle(app)`
open/toggle that drawer directly (`using Gui.Theme;`).
Setting `ZAN_UI_SCRIPT` or `ZAN_FRAME_PROF` alone no longer installs an optional
service into every window. `UiDriver.Begin(app)` remains the explicit start
entry for automation clients whose window is already shown. Enabling UiDriver
also opts into the frame profiler when `ZAN_FRAME_PROF=1` is set.

The default log is `zan_frame_perf.log` in the working directory. Every 60 frames
`render_ms` and `present_ms` report mean CPU time in the two frame phases.
`interval_p95_ms` and `interval_p99_ms` use the nearest rank of consecutive
frame start intervals, including simulation, idle waits and pacing. The first
window has one fewer interval. Each window keeps at most 4096 intervals.
For interactive latency comparisons use a continuously animated workload.

`backend` identifies the active device API. `batches`, `snapshot_blits`,
`readbacks` and `readback_pixels` are shared GUI device counter deltas across
all windows. A snapshot blit copies a destination region on the GPU. A readback
transfers pixels to the CPU. These counters exclude game draw calls issued
through direct 3D interop. `Canvas.Backend()` retains its legacy GPU flag.

Platform presenters borrow read-only, tightly packed pixels for the current
synchronous call. Finish consuming the pointer before drawing, resizing or
releasing the surface. `GuiRuntime.GetPixels` still returns a separate mirror
that can be replaced on the next snapshot of that surface.

For remote images (`http://` / `https://`), explicitly import `Gui.Http` and
call `ImageHttp.Install()` before creating the view. Local and embedded images
work without this setup.

Use `Html.LoadWith` or `Html.ParseWith` when the application owns the set of
controls that a document can use. The factory receives the normalized kind
(`Button` for `<button>`, `InputNumber` for `<input type="number">`). It
returns a fresh control, or `null` to render the tag as an ordinary `Element`.
The document uses the same factory for includes and template row clones. For
custom components, register their definitions with
`UserComponentRegistry.RegisterDefinition(name, doc)` and have the factory call
`UserComponentRegistry.BuildWith(name, factory)` for the component kinds it supports.

```zan
static Control CreateControl(string kind) {
    if (kind == "Button") { return new Button(); }
    if (kind == "Label") { return new Label(); }
    return null;
}

// Inside the application entry point, after creating the host:
Control view = Html.LoadWith(app, "<label>Ready</label><button>Save</button>",
    handlers, "", CreateControl);
app.SetRootControl(view);
```

Named window documents accept the same factory through `Form.ShowWith`,
`ShowOffscreenWith`, `ShowDialogWith`, `ChildWindow.OpenHostWith`, and
`OpenStandaloneWith`. `Html.Load` and `Html.Parse` retain the standard HTML
vocabulary and resolve extensions through `ControlFactory`. `Form.Show` and
the original child window entry points install the standard design factory
when they find a matching document.

Published forms accept the `document`, `factory`, and `register` arguments in
`ShowWith`, `ShowOffscreenWith`, and `ShowDialogWith`. Child windows accept the
same arguments in `OpenStandaloneWith` and after the parent in `OpenHostWith`.
Pass the exact resource name from `--embed path=resource-name`. Project
publishers can forward each `gen.embed` entry in `zan.proj` as an `--embed`
argument. Applications that relied on automatic window resource discovery
must declare those documents and fragments when publishing. Each
`<include src="…">` also uses its full embedded resource name. Register document
actions with `ModelBinder.Handle` and `HandleArg` in the `register` callback.
For a button declared as `@click="save"`, register `binder.Handle("save", this.Save)`.
The window checks for missing resource names and unregistered actions before
opening. The explicit entry points support template and two-way model bindings
and run the existing window lifecycle hooks.

For documents with explicit events and no model directives, use
`Form.ShowStaticWith(document, factory, register, onLoad)` or
`ShowOffscreenStaticWith`. Register actions through `HandlerRegistry.Set` and
`SetArg`. The optional `onLoad` callback receives the assembled form after
event wiring. The development overload omits `document` and looks it up by
class name. The static entry points reject missing actions and model
directives before opening the window. Use `ShowWith` for `bind`, `:prop`,
and `data-for`. The `gui-empty` template uses the static entry point and
enables the settings drawer and UI automation only in development builds.

`Form.Show`, `ChildWindow.SetView` and `UiViewScope.Bind` assemble the real
`ModelBinder` for model paths, template rows and two-way binding. Hand-built
windows can register their binder through `App.RegisterModelHost`; layout and
writeback consume only the `AppModelHost` lifecycle contract and existing loop
registration. Plain typed `Binding<T>` controls do not install a model engine.

## Local Progress animation

Call `form.SetLocalAnimation(true)` before running a Form to enable local
updates for a single processing bar Progress on the Windows x64 CPU renderer.
The Form paints normally to establish the background. During a phase-only
update it restores that background, redraws the stripe, and submits the clipped
fill rectangle in client device pixels.

A processing stripe moves one device pixel every 33 ms. Use
`progress.Processing(true).DisplayCadence(true)` to sample intermediate
positions at the window's display cadence in both ordinary frames and local
updates. On Win32 the monitor rate sets the timer cadence. Use
`DisplayCadence(false)` to restore the default integer-pixel updates.
Reduced motion keeps the stripe stationary in either mode.

Input, scrolling, layout or DPI changes, model polling, and later paint that touches the
stripe use the ordinary Form frame. For custom paint, keep state changes outside
paint callbacks and request a redraw when state changes. The option defaults to
false and can be turned off with `form.SetLocalAnimation(false)`.

Ordinary partial frames are on by default (`form.GetApp().SetPartialFrames(false)`
turns them off), and a Form reuses committed layout when only a paint animation
is due (`form.SetReusePaintLayout(false)` turns that off). A processing Progress with
a non-live value can use this path. The Form composites the damage rectangle in
paint order, including any overlapping translucent controls. The paint clip and
native dirty rectangle use the same client device pixels. Input, scroll and DPI
changes use normal layout and input preparation.

Request a redraw after changing layout or style through public fields or after
changing custom paint state. Keep paint callbacks free of layout mutations. A
custom leaf can opt in to culling through `PaintWithinBounds()` if its paint is
confined to its arranged box. Layout reuse defaults to on and can be disabled
with `form.SetReusePaintLayout(false)`.

## Native platform contracts

`IPlatformWindow` and `IPlatformShell` select Win32 on Windows and the
`zan_gui_*` C ABI on the other targets. Native sources are in
`src/drivers/gui/`; each target needs a driver built from the matching sources.
A source implementation or successful cross-compilation alone does not establish
native UI behavior on that platform.

- Desktop X11 and Cocoa accept client resize dimensions in **device pixels**.
  `ResizeClientExact` uses the same native operation; neither method promises a
  synchronous resize event. Cocoa converts through the target window's backing
  scale. Mobile surfaces follow their host layout, so client resize and desktop
  window positioning do not resize or move the mobile host.
- X11 Xdnd and Cocoa file-URL drops expose paths for the **current dequeued
  event and window**. Check `DropPending()` and consume `TakeDroppedFiles()`
  during that event; advancing to another event releases unconsumed paths.
  Remote file hosts and invalid UTF-8 paths are rejected. X11 cancels an
  unanswered selection request after one second and currently rejects
  incremental (`INCR`) selection transfers.
- Android, iOS and OHOS text-input sessions use `ImeSetOpen`, `ImeSetCaret` and
  `ImeComposing`. Text events carry Unicode scalar values; backspace uses text
  code 8. Desktop input methods own their composition UI and may return an
  empty composition string. iOS keeps marked text in a UIKit text-input proxy;
  this interface does not provide the application's full document context or
  promise grapheme-cluster deletion.
- OHOS clipboard reads and writes use the system Pasteboard/UDMF services
  (API 13). Missing services, denied access and other failures return a
  failed write or an empty read result. The platform layer loads these
  services dynamically and does not substitute a process-local clipboard.

### OHOS host integration

The OHOS platform layer is pure Zan (`src/Gui/Platform/Ohos/`). Build the app as
a shared library, for example
`zanc app.zan --auto-stdlib --target ohos-arm64 --emit-lib -o libmain.so`,
and package it in a HAP. There are two ways to host it:

1. **XComponent only.** When the library loads, it registers a NAPI module
   named after its file (`libmain.so` registers `main`). An ArkTS page with
   `XComponent({ id: 'zan', type: XComponentType.SURFACE, libraryname: 'main' })`
   needs no native shim. The library binds the surface, touch, key, focus,
   blur and surface show/hide callbacks, then runs the Zan `Main` on its own
   thread with a 16 MB stack. Touch coordinates are surface pixels.
2. **Existing native shim.** A HAP shell with its own NAPI module calls
   `zan_gui_ohos_xcomponent_init(env, exports)` to bind the callbacks, then
   either `zan_gui_ohos_start()` or its own worker thread calling
   `zan_hap_main()`. It can also drive the flat bridge instead of the
   XComponent callbacks: `zan_gui_ohos_attach/detach/touch/touch_pointer/key/
   set_focus/set_visible/set_dpi/set_safe_area/set_keyboard_height/
   set_files_dir`. The signatures are listed in `OhosHostExports.zan`.

Every bridge call is thread-safe and may arrive before `Main` has started.
When the host does not report a density, the library reads the default
display's `densityDpi`. The refresh rate comes from `OH_NativeVSync_GetPeriod`,
falling back to the display manager and then to 60 Hz. Animation frames are
paced by `OH_NativeVSync_RequestFrame`. The CPU present path copies only the
damage each BufferQueue buffer has missed since it was last written, and
submits the frame's damage rectangle. Set `ZAN_OHOS_FULL_COPY=1` to force
full-frame copies when diagnosing.

After every surface attach, and whenever the surface's screen position, layout
or transform changes, the host should report the surface geometry for
input-method candidate positioning:

```c
int32_t zan_gui_ohos_set_geometry(double surfaceScreenLeftPx,
                                 double surfaceScreenTopPx,
                                 double physicalScreenPxPerSurfacePx);
```

The origin is the surface's absolute position in physical screen pixels,
including window and content offsets. Convert ArkUI `vp` coordinates first;
parent-relative XComponent offsets alone are insufficient. An untransformed
surface uses scale 1. A non-positive or non-finite scale invalidates the
geometry and returns -1; valid geometry returns 0. Until valid geometry
arrives, the input method gets no cursor updates.

Soft-keyboard and IME text input (Chinese pinyin and other composing input
methods) uses the InputMethod Kit C API (API 12, `libohinputmethod.so`, loaded
at run time). Focusing a text control attaches an `OH_TextEditorProxy` session
and shows the keyboard; tapping again after the user hides it shows it again.
Committed text arrives as character input. The IME's preview text (for
example pinyin while composing) is exposed through `Ime.Composing()`. Delete,
enter, cursor-move and select-all/cut/copy/paste requests map to the matching
keys. The editor's text is not shared with the IME, so suggestions run without
surrounding context. Set `ZAN_OHOS_IME_NO_PREVIEW=1` to let the IME show the
composition in its own candidate bar. When the API is missing, only hardware
keyboards work (US layout).

The focused regressions are `conformance_gui_capi_platform` and the
`case_gui_mac_*` cases. They do not replace system keyboard, permissions or
cross-app clipboard checks on devices. Cocoa
window/drop behavior requires a macOS SDK and a graphical macOS session;
Retina, mixed-display scaling and real desktop drag sources need native
acceptance checks.
