# Zan.Gui 深度改造

状态：**主干已落地（存量渐进收口）**。决策为破坏式迁移（不保留旧 API 兼容层，仓内调用方同步更新）与单会话串行推进。

## 目标与原则

1. **类型化**：去掉逐控件字符串分派与魔法数字，名字错误在编译期暴露。
2. **唯一事实来源**：属性只经 `PropSpec`、事件只经 `UiEvent` 字段；仅 HTML 标记保留一条由元数据驱动的通用按名路径。
3. **单通道事件**：`+=` 按 lambda 元数接受 `() => …` 与 `(Control s) => …`，移除 `*S` 平行方法族。
4. **分层拆包**：核心框架、控件库与自动化按层/按包解耦。
5. **组合替代继承**：`App` 子系统服务化，`Control` 能力与引擎无状态化。

## 已落地里程碑

| 阶段 | 已完成内容 |
|---|---|
| 事件模型（阶段 0–1） | `UiEvent` 单通道 + `EventTable` 反射 `[Event]` 标注，移除逐控件 `Events/BindEvent/BindEventS/TriggerEvent` 重写与 `On*S` 族（依赖编译器 `types_concrete_equal` 委托签名修复） |
| 属性与 Kind（阶段 2a–2c） | `PropKind`/`PropValueKind`、`Field(name)` 自动推断、链式 `DefineProps`、`Kind()` 基类默认实现、`PropSpec.Accessor/.Setter/.ForwardTo`，删除 ~140 处字符串重写与基类 `GetExtra`/`SetExtra` |
| 控件目录与分层（`B-ID172`） | 编译期合成 `__ZanControlCatalog`、`[ControlKind]` 与 `zan.pkg` `catalog` 拉入；按层迁入 `Forms/`、`Binding/`、`Testing/`，新增 `WindowRoot`/`ChildWindowBase`/`HtmlDocs` 倒置下行依赖 |
| 绑定与服务化（阶段 4a–4b、`B-ID173`–`B-ID174`） | `ModelAccessor` 收敛绑定取值；抽离 `ThemeMenuService`、`FrameStats`、`PaintHash`、`BackdropPainter`、`DamageTracker`、`ColorMath`、`AnimTracker`、`ChromeService`、`SkinService` |
| 布局/渲染引擎无状态化 | 抽离 `GridLayoutEngine`、`FlexLayoutEngine`、`FlowLayoutEngine`、`ControlRenderEngine`，临时缓冲字段收口至 `GuiCoreState` |
| CSS 与现代开发体验 | 落地 CSS Cascade 5 `@layer`、`light-dark()`、`env()` 安全区变量；清理皮肤 `:not()` 历史补丁与 `Form.Docs.zan` 垫片；新增 `GuiDevTools`（F12）、`UiBackgroundScope`、`NavSlot`/`Nav.BeforeLeave`；138 个 `Control` 直系子类静态化 `Kind()` |

## 验证方式（macOS）

- 构建：`cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLVM_DIR=$(brew --prefix llvm)/lib/cmake/llvm`，目标 `zanc zan_gui zan_image`。
- 用例：`ctest -R "^conformance_gui_<name>$"`（单跑，遵守 `WORKSPACE_CONVENTIONS.md` §8 命中面上限）。

## 剩余收口项

- 合并独立包 `Zan.Gui` 内 `Widget/` 与 `Widgets/` 目录并推进拆包（`Zan.Gui`、`Zan.Gui.Widgets`、`Zan.Gui.Automation`）。
- 完成 `App` 与 `Control` 剩余巨石拆解及剩余 `Control` 子类 `Kind()` 编译期静态化。
- 随存量模板切齐 `[HtmlView]` AOT（见 [`UI_AOT_DESIGN.md`](UI_AOT_DESIGN.md)），退役运行期 `PropSpec`/`DocWire` 反射、`ShowWith`/`ShowStaticWith`、`SetLocalAnimation` 等过渡入口及 `StyleBox.display = 0` legacy 布局分支。
