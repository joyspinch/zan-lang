# 内置皮肤、颜色与状态

## 选现有皮肤

以 `Skin.BuiltInNames()` 为当前产品清单。用 `Skin.LabelOf(name)` 显示名称，`Skin.Names()` 还包含发现的用户包。皮肤定表面和轮廓，用 `App.SetPalette()` 调色系，`App.SetAccent()` 调强调色。换品牌色先试现有皮肤和色系组合。切换皮肤应保留用户密度、选择、编辑内容和焦点。

| 内置名 | 名称 | 基调 | 适合的工作 |
|---|---|---|---|
| `porcelain` | 浅色 | 冷白、钴蓝 | 日常办公和设置 |
| `obsidian` | 极夜 | 深蓝灰、浅蓝 | 夜间开发和监控 |
| `yueteng` | 月藤青瓷 | 瓷白、青绿、藤紫 | 资料库和浏览页 |
| `xingwu` | 杏雾岩茶 | 杏白、岩茶红 | 暖色日间工作台 |
| `jilan` | 霁蓝浮塘 | 深蓝、浅青 | 夜间仪表和预览 |
| `shanmo` | 宣纸松墨 | 墨色、纸白、朱印 | 阅读和批注 |
| `qijin` | 玄漆描金 | 玄色、金色细线 | 深色作品展示 |
| `liquid` | 液态 | 冰蓝、浅色透光底板 | 轻量浏览和浮层 |
| `frosted` | 琉璃 | 雾蓝、暗色透光底板 | 夜间媒体和工具 |
| `slate` | 岩灰 | 低饱和灰白、石墨 | 长时间编辑、报表和数据核对 |
| `zhusha` | 绢白朱砂 | 静态绢白、朱砂 | 表单、文档审批 |
| `songyan` | 松烟竹影 | 静态松烟绿、竹青 | 夜间编辑和对照阅读 |

`brutal` 已退出内置清单，旧名称回落到 `porcelain`。不要把旧别名或色系名硬编码成皮肤列表。静态工作台优先选 `porcelain`、`obsidian`、`slate`、`zhusha`、`songyan`。需要半透明或氛围效果时，先用真实文字、底图和低性能设备检查可读性与滚动。

## 表面和交互

- 普通按钮用平整底色，输入框用稳定边界。悬停主要改变底色或边色，按下与悬停分级。焦点标志能与选中叠加。禁用清掉高光、位移和交互。开关同时靠位置和颜色表示状态。
- 玻璃的透光感留在大面积底板上。菜单、模态抽屉和弹层优先保证文字背景稳定。`card, panel.card:not(.drawer-surface)` 排除抽屉，再单独核对 `panel.drawer-surface`。普通内容卡优先低对比边线或极轻的单层影。弹层需要深度时再用接触影和环境影，语法见 `css-dialect.md`。
- `--card-material` 作用于普通 `card` 和 `panel.card`。宣纸用 `paper` 短纤维，绢白用 `silk` 经纬织纹，岩灰用 `rock` 矿物颗粒，杏雾用 `stoneware` 细陶点，极夜用 `metal` 横拉丝，松烟用 `ink` 纵向墨纹。纹理按材质复用固定小图，按 DPI 平铺。月藤和霁蓝用 `glaze` 釉面边光，玄漆用 `lacquer` 细金线。验收时对照普通卡片、展示面板、菜单和抽屉，防止材质仅在展示面板上生效或覆盖浮层。
- 主按钮用 `--btn-primary-hover-shadow` 和 `--btn-primary-active-shadow` 区分悬停与按住，保持边宽、内边距和文字位置不变。玻璃与霁蓝用 `--btn-primary-spotlight` 指定主按钮的指针高光。检查实心、文字、幽灵、禁用按钮和减少动态效果模式。
- `switch:not(:disabled)::track` 里的条件判断开关本身。验证 `::track` 等伪元素时也检查标准组件的实际子节点。标签要实测字色，普通 `label` 仅写 `color: inherit` 可能得不到父级绘制前景。开关须核对开启、关闭和按住时的内文、滑块对比度，含自定义亮底和暗底。
- 明暗色阶由 `Theme` 和 `Style.RootFromTheme` 提供。`Theme.ApplyAccent` 按相对亮度选择前景，并处理按下和悬停。实底主按钮用 `--text-inverse`，独立状态色用 `--status-inverse`。柔和底配同角色 `--*-soft-fg`。换色系后测完整状态，不能只测原始主色。更多方法见 `design-review.md`。

## 样式如何生效

1. `Skin.Load` 先读皮肤自己的变量。需要主题尺寸和颜色的规则在组合阶段才完整。用 `Style.RootFromTheme` 得到实时变量，`Style.AppendSkinTokenVars` 补皮肤令牌，`Css.ParseWithSources` 解析基础样式，再合并 `Skin.SheetWithVars`。把物理度量变量的数量保留到追加皮肤变量之前，防止二次缩放。
2. 在 `:root` 调 `--btn-*`、`--field-*`、`--check-*`、`--slider-*`、`--switch-track-*`。基础层统一消费这些变量，处理角色、变体和禁用态。避免后置裸 `button`、`label`、`input` 和长串 `:not()`，它们容易覆盖标题栏、状态栏、按钮内文字、禁用输入框和组合变体。
3. 检查 `Style.ApplySheet` 的控件、`Style.ApplyPartSheet` 的部件以及实际子控件。例如 `slider::thumb` 与 `.slider-thumb` 要同色，`checkbox::box` 与 `.checkbox-indicator` 都要能响应选中和禁用。状态变化后再用截图或像素采样查最终效果。
4. 八位颜色按 `#AARRGGBB` 写。透明色须先合成再测。动画时长用 `--anim-fast` 等时间令牌。关闭动效时仍须能分辨当前状态。

## 在 Zan.Gui 独立包仓新增皮肤

在 `<zan-gui>/skins/<name>/skin.css` 定义名称、顺序、明暗和令牌。在 `<zan-gui>/src/Zan/Gui/Core/Styling/Skin.zan` 的 `BuiltInNames()` 与 `<zan-gui>/zan.pkg` 的 `baseline=` 同步注册。改名要验证旧配置映射和用户自定义同名包。对照 `<zan-gui>/tests/conformance/gui_skin_theme_vars.zan` 和 `<zan-gui>/tests/gui/interaction_feedback_input_test.zan` 补状态与真实输入测试。检查组件陈列馆和主题抽屉，重新编译嵌入皮肤资源后再截图。
