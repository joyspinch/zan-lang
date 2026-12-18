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
- 纸张用低彩度暖白、墨色字和局部印色。瓷器用冷暖白面差和青色边界。玄漆留细金线，避开金色大块按钮阵列。不要给每个小控件重复刻边、镜面反射、凹槽或动效。
- 明暗色阶由 `Theme` 和 `Style.RootFromTheme` 提供。`Theme.ApplyAccent` 按相对亮度选择前景，并处理按下和悬停。实底主按钮用 `--text-inverse`，独立状态色用 `--status-inverse`。柔和底配同角色 `--*-soft-fg`。换色系后测完整状态，不能只测原始主色。更多方法见 `design-review.md`。

## 样式如何生效

1. `Skin.Load` 先读皮肤自己的变量。需要主题尺寸和颜色的规则在组合阶段才完整。用 `Style.RootFromTheme` 得到实时变量，`Style.AppendSkinTokenVars` 补皮肤令牌，`Css.ParseWithSources` 解析基础样式，再合并 `Skin.SheetWithVars`。把物理度量变量的数量保留到追加皮肤变量之前，防止二次缩放。
2. 在 `:root` 调 `--btn-*`、`--field-*`、`--check-*`、`--slider-*`、`--switch-track-*`。基础层统一消费这些变量，处理角色、变体和禁用态。避免后置裸 `button`、`label`、`input` 和长串 `:not()`，它们容易覆盖标题栏、状态栏、按钮内文字、禁用输入框和组合变体。
3. 检查 `Style.ApplySheet` 的控件、`Style.ApplyPartSheet` 的部件以及实际子控件。例如 `slider::thumb` 与 `.slider-thumb` 要同色，`checkbox::box` 与 `.checkbox-indicator` 都要能响应选中和禁用。状态变化后再用截图或像素采样查最终效果。
4. 八位颜色按 `#AARRGGBB` 写。透明色须先合成再测。动画时长用 `--anim-fast` 等时间令牌。关闭动效时仍须能分辨当前状态。
