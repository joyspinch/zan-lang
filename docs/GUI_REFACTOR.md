# Zan.Gui 深度改造计划

状态：进行中（2026-11-22 立项）。决策：**破坏式迁移**（不保留旧 API 兼容层，
仓内全部调用方同步改）、**五个方向全做**、**单会话串行**（各阶段都改
Control/PropSpec 基类，并行必冲突）。

## 目标

1. 类型化：去掉逐控件的字符串分派与魔法数字，名字错在编译期暴露。
2. 唯一事实来源：属性只经 PropSpec、事件只经 UiEvent 字段，各一条路径。
3. 单通道事件：`+=` 按 lambda 元数同时接受 `() => …` 与 `(Control s) => …`，
   删除 `*S` 平行方法族（AddS/RaiseS/BindEventS/OnClickS…）。
4. 拆包：核心框架 / 控件库 / 自动化分包。
5. 组合替代继承：App 子系统服务化，Control 能力组件化。

字符串路径的边界：HTML 标记按名字引用属性和事件，**保留一条由元数据
驱动的通用按名路径**（基类 `SetProp`/`BindEvent` 查 PropSpec 与 UiEvent
字段），删除的是逐控件的字符串重写与平行 API。

## 已验证的语言能力（探针，LLVM 23 / macOS）

- 反射写属性（`SetFieldString("Label", …)`）会调用属性 setter → 逐控件
  `SetProp`/`GetExtra` 重写可改为普通属性 + PropSpec。
- `op_add` 按 lambda 元数选重载（`Action` vs `delegate void(Base)`）→ 单通道 `+=`。
- `GetType().Name` 给短类名 → `Kind()` 基类默认实现。
- 反射可按名取 UiEvent 字段（`GetFieldObject("Change") is UiEvent`）→ 通用事件查找。

## 阶段

| 阶段 | 内容 | 主要删除面 |
|---|---|---|
| 0 ✅ | Switch 原型：`PropSpec.*Field` 工厂、事件下沉基类 | Switch 195→135 行 |
| 1 ✅ | 事件模型：UiEvent 单通道；`EventTable` 按类型反射 `[Event]`/`[Event(Alias/Hidden/Display)]` 标注；删逐控件 `Events/BindEvent/BindEventS/TriggerEvent` 重写与 `On*S` 族；DataGrid/浏览器盒以事件属性公开、state 持 `weak host` 作 sender | ~1000 行样板 |
| 2a ✅ | `PropKind`/`PropValueKind` 枚举；`Field(name)` 由声明类型推断值类型；DefineProps 链式压实（358 处、95 处字段派生工厂） | ~720 行 |
| 2b ✅ | `Kind()` 基类默认类名（去泛型实参），删 160 处同名重写；33 个按父类种类上报的子类与 3 个父类改报 Panel 的控件显式重写，前后有效 Kind 逐类比对一致（46 个内部辅助件由 "Control" 改报类名，无 CSS/克隆影响） | ~330 行 |
| 2c-1 ✅ | 属性协议声明化基础：`PropSpec.Accessor(getter, setter)`、`.Setter(name)`（按字段类型收参）、`.ForwardTo(target, prop)`，`Control.OnPropertyChanged(spec)` 写后钩子；40 个类删除 SetProp/GetProp/GetExtra/SetExtra 重写；修反射 Invoke 丢弃返回值泄漏 | ~600 行重写 |
| 2c-2 ✅ | 余下 21 个类迁移；删除 `ViaExtra`/`ExtraAccess` 与基类 `GetExtra`/`SetExtra`；仅通用 `Element` 保留开放属性袋重写 | 合计删除 ~140 处字符串重写 |
| 3 | 拆包：`Zan.Gui`（控件树/布局/样式/渲染/标记/后端）、`Zan.Gui.Widgets`（控件目录）、UiDriver 归 `Zan.Gui.Automation` | 包依赖与模板引用 |
| 4a ✅ | `Control.RequestRedraw()` 收拢 23 处「找宿主再判空重绘」样板；主题设置抽屉从 App 拆为 `ThemeMenuService`（`App.ThemeMenu`），App 去掉 6 个方法与 1 个字段。Automation 已是可插拔会话，无需拆 | — |
| 4b ✅ | Diagnostics 拆分：60 个帧统计字段与 11 个统计方法移入 `FrameStats`（`App.Stats`，GuiFrameProfiler/UiDriver 改读 `app.Stats.*`）；绘制指纹全局累加器移入静态类 `PaintHash`（`App.PaintHash*` → `PaintHash.Op/Text/BeginScope/Restore…`，App 只留按控件比较的 `CommitPaintHash`；删除无调用方的旧栈式 `PaintHashBegin`）。App.Glass 实为渲染脏区跟踪、Skinning 为主题核心，与主循环强耦合，暂不拆 | ~100 个 App 成员 |
| B-ID172 ① ✅ | 控件目录编译期合成：`__ZanControlCatalog`（继承 Gui.Control、public、可无参构造的类按类名入目录）、`[ControlKind(Name/Factory/Of)]`、zan.pkg `catalog` 声明式拉入（只认被 `using` 的命名空间、只拉声明包自己的文件）；删除三个 Bootstrap 注册梯子与仓内全部 `Install()` 调用；`ControlFactory.Require` | 3 个注册类、~60 处调用 |
| B-ID172 ② ✅ | 按层摆目录（命名空间不变）：几何/窗口形状基元 → `packages/Zan.Gui/src/Zan/Gui` 根；`Form`/`ChildWindow`/`Nav*` → `Forms/`；`ModelBinder`/`DocWire`/`UiViewScope` 族与绑定记录 → `Binding/`；`UiDriver`/`UiProbe` → `Testing/`。先倒置下行依赖：Core 新增 `WindowRoot`（Form 继承，Control 的 `FindForm`/`HostForm`/`OnHostForm` 与 Panel 只认它）与 `ChildWindowBase`（`ChildWindows` 注册表只经它驱动）；`Form.ReadDoc`/`FindDoc` 迁为 Markup 层 `HtmlDocs.Read`/`Find`（仓内调用方全部改）；`NavEnterHandler` 随 NavWindow。层级机检零新增违规，超基线项 62→51 | 36 个文件移动 |
| B-ID173 ① ✅ | 绑定取值收敛：`ModelAccessor`（Binding 层）一处按模型种类分派 JsonValue / JsonDoc 与游标 / 标量字典 / 异构字典 / POCO 反射，无状态单例零分配；ModelBinder 的取值、值种类、写回、双向可写校验与 DocWire 字段校验只经它（删 30 余处 `is X` 梯子），行作用域取不到统一回落根模型完整路径。默认绑定属性（`PropSpec.DefaultBinding`）与 ChildWindow 绑定泵并入 ModelHosts 已在先前阶段落地。 | ModelBinder ~180 行 |
| B-ID174 ① ✅ | 背景绘制服务化：皮肤壁纸、用户壁纸图淡入、异形窗口投影/底色铺满与按槽背景快照（原 App.Markup 中 ~410 行、14 个方法、14 个缓存字段）移入 `BackdropPainter`（`App.Backdrop`）；App 只留 `RenderBackground` 门面与通用 `ISqrt`；`PaintContentMask` 调用方改经 `app.Backdrop` | App.Markup 674→~290 行 |
| B-ID174 ② ✅ | 损伤帧服务化：脏区条带（partial*/dmg*/present*）、玻璃面板登记与跨条带扩展、滚动串玻璃延迟刷新、模糊 miss 计数共 21 个字段与 12 个方法（NoteDamage/NoteScrollDamage/FrameDamageContains/RequireFullFrame/CancelPartialFrame…）移入 `DamageTracker`（`App.Damage`，构造时建）；帧循环及控件、Workplace、测试等调用方改经 `app.Damage` | App.Glass 557→175 行 |
| B-ID174 ③ ✅ | 颜色计算拆出：`App.LerpColor/Darken/Lighten/ScaleAlpha/WithAlpha`（打包 ARGB 纯函数）移入 Gui 根层静态类 `ColorMath`，~100 处调用方（Styling/Rendering/Widget/Charts/Industrial/测试）改为 `ColorMath.*`，下层取色不再向上依赖 App | 35 个文件 |
| 4 | App 服务化：Automation/Glass/ThemeDrawer/Offscreen/Diagnostics 抽成服务；控件经 `this.RequestRedraw()` 而非 `FindApp().RequestRedraw()` | App 146 个方法 |
| 5 | Control 组件化：滚动、命中测试、布局检查等能力拆为可挂载组件 | Control 176 个方法 |

每阶段收口：编译探针 + 锚定单跑受影响 GUI 用例，验证过即提交。

## 验证手段（macOS）

- 构建：`cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLVM_DIR=$(brew --prefix llvm)/lib/cmake/llvm`，
  目标 `zanc zan_gui zan_image`。
- 用例：`ctest -R "^conformance_gui_<name>$"`（单跑，遵守 WC §8 命中面上限）。

## 阶段 1 落地记录

- 编译器缺陷（已修根因，`case_delegate_var_overload`）：`types_concrete_equal` 不比较委托签名，
  任意两个非泛型委托判"同一具体类型"，委托**变量**实参 `ev.Add(h)` 在 `Add(Action)`/`Add(ControlEvent)`
  间打平、先声明者获胜。单通道 UiEvent 的重载转发因此依赖该修复。
- 惰性分配契约：捕获形参的闭包须放在独立方法里（捕获形参在函数入口装箱），否则无订阅的
  `Post` 也分配；`EventTable` 每类型首次按名查找构建一次。
- `Control.Events()` 列出可见事件及其 `[Event(Alias = ...)]` 别名。

## 2026-12 现代化改造与历史遗迹清理记录

- **CSS 现代级联与标准原语**：落地 CSS Cascade 5 真 `@layer`（声明序、命名/嵌套/匿名层、跨表 `MergeSheet` 合层、`!important` 层序反转）、`light-dark()` 与 `env(safe-area-inset-*/keyboard-inset-height)`。
- **皮肤历史债清理**：`Style.AppendSkinTokenVars` 透传 `--field-*`，用令牌与 `@layer` 彻底清除了 10 套皮肤 38 处 `input:not(.input-number-input):not(.input-number)`、2 处 `colorpicker-channel` 补丁及 `base.css` 14 联 `:not()` 规则。
- **过时垫片与命名空间收口**：删除 `Form.Docs.zan` 兼容垫片（调用方统一切换 `HtmlDocs`），清理唯一残留复数命名空间 `Gui.Widgets`（`ChromeLanguageRelay` 归入 `Gui.Widget`）。
- **独立服务化开发审查与现代路由/异步原语**：新增 `Gui.Diagnostics.GuiDevTools`（F12 标准 Drawer 审查浮层 + `StyleSheet.ExplainMatch` 级联追踪）、`Gui.Forms.UiBackgroundScope`（`Form.RunBackground` 生命周期绑定后台任务）以及 `Gui.Navigation.NavSlot` / `Nav.BeforeLeave` / `Nav.SetLoader`。
- **`Control.Kind()` 编译期静态化第一批（`B-ID244 ③`）**：为全仓不冲突的 138 个 `Control` 具体子类补齐 `public override string Kind()`（覆盖 173 / 182，余下 7 个并发在飞控件与 `Control.Props.zan` 基类切底待收尾）。
- **`App` 巨石继续拆解（`B-ID244 ④`）**：
  - 将 `App.Animation.zan` 的 18 个动画槽位、帧到期截止时间与动画脏区矩形状态抽离为独立组合服务 `Gui.Core.App.AnimTracker`（`App.Anim`），`App.Animation.zan` 从 323 行收敛至 ~110 行薄门面。
  - 将 `App.Chrome.zan` 的 43 个标题栏样式缓存、样式签名缓存、标题栏语言切换与按钮提示字段及绘制/逻辑抽离为独立组合服务 `Gui.Core.App.ChromeService`（`App.Chrome`），`App.Chrome.zan` 从 539 行收敛至 ~85 行薄门面。
  - 将 `App.Skinning.zan` 的 29 个皮肤/色板/密度/壁纸/主题菜单/CSS 批处理字段及逻辑抽离为独立组合服务 `Gui.Core.App.SkinService`（`App.Skin`），`App.Skinning.zan` 从 481 行收敛至 ~85 行薄门面。
- **`Control` 布局与渲染引擎无状态拆解（`B-ID244 ④`）**：
  - 将 `Control.LayoutGrid.zan`（142→21 行）、`Control.LayoutFlex.zan`（508→14 行）、`Control.LayoutFlow.zan`（349→22 行）、`Control.Render.zan`（498→19 行）及 `Control.LayoutPlan.zan` 轨道计算逻辑抽离为无状态引擎 `Gui.Core.Control.{GridLayoutEngine,FlexLayoutEngine,FlowLayoutEngine,ControlRenderEngine}`。
  - 将每控件 6 个临时缓冲字段（`gridColBuf`/`gridRowBuf`/`gridAtBuf`/`gridSzBuf`/`flexSizeBuf`/`flexFloorBuf`，共 48 B/控件）及 `Control.emptyFlowStyle` 静态可变字段统一收口至 `GuiCoreState`。

## 后续遗留（对齐 `TASKS.md` B-ID244）

- 合并 `packages/Zan.Gui/src/Zan/Gui/Widget/` 与 `packages/Zan.Gui/src/Zan/Gui/Widgets/` 目录并推进 Stage 3 分包。
- 完成 `App` 与 `Control` 剩余巨石拆解与 `Control.Kind()` 编译期静态化。
- 随存量模板全面切齐 `zan-gui-aot`（`B-ID244`），退役运行期 `PropSpec`/`DocWire` 反射、`ShowWith`/`ShowStaticWith`、`SetLocalAnimation` 等过渡入口及 `StyleBox.display = 0` legacy 布局分支。
