# 皮肤目录、材质与配置边界

## 先验几何

同一个窗口保留相同数据、尺寸、缩放和状态。对齐外沿、列、文本基线、图标中心、留白和热区，检查换肤前后焦点与输入值。内置皮肤共享尺寸表，密度通过 `size` 或应用的尺寸令牌明确调整。加皮肤时先通过共用布局和状态回归，再加该材质可辨认的光泽或纹理。

## 选择与切换

| 默认键 | 名称 | 可观察细节 |
|---|---|---|
| `porcelain` | 浅色 | 冷瓷白表面与钴蓝强调，检查浅底边界 |
| `obsidian` | 极夜 | 深底与冷蓝边光，检查焦点和辅助文字 |
| `songyan` | 松烟竹影 | 浅色卡片的纵向墨纹与深松墨主操作 |
| `qijin` | 玄漆描金 | 深漆、静态内金线、沿边双束流光和金属按钮上下反射 |
| `zhusha` | 绢白朱砂 | 绢面经纬纹与朱砂强调，检查错误色辨识 |
| `slate` | 岩灰 | 横向拉丝，检查灰阶和表格分界 |
| `qingci` | 青瓷开片 | 卡片釉光和浅裂纹，按钮和输入区保持平整 |

`BuiltinThemes.Keys()`、`Names()` 返回内置选择目录。`BuiltinThemes.Resolve(key)` 也能解析兼容键 `liquid`、`frosted`、`yueteng`、`shanmo`、`jilan`、`xingwu`。业务状态存键名，避免存列表下标。`win.OpenSkinDrawer()` 使用窗口实际目录。切换用 `win.SetTheme("qijin")`。解析顺序为运行时注册、当前窗口 CSS、根窗口 CSS、内置主题，未命中回退到新 `Theme`，故应同时核对实际颜色。

## 声明与覆盖

内置规则在独立包 `src/Zan/Gui/Themes/theme.css`。`:root` 给出浅色和共享令牌，命名主题用 `[data-theme="…"]`。应用目录的 `theme.css` 和其他 CSS 经生成器处理。下例在编译期重新列出一个兼容项，并给局部卡片关闭流光。

```css
[data-theme="jilan"] { --theme-listed: true; }
[data-theme="qijin"] {
    --card-material: lacquer;
    --flow-border: #C38739 #FFF2BF 6200ms;
}
.quiet-card { --flow-border: none; }
```

- `--theme-listed` 控制生成目录。改完重新构建。运行时额外主题用 `win.LoadThemeCss(cssText, applyKey)` 或 `win.LoadThemeCssFile(path, applyKey)`，核对返回数量和生效外观。运行时令牌解析范围见 `Themes/RuntimeThemeLoader.zan`。任意局部选择器仍走编译期。
- CSS 八位色为 `#RRGGBBAA`，Zan 整数为 `0xAARRGGBB`。青瓷卡片用 `--card-material: crackle`，输入区和按钮用 `ceramic`。卡片材质用 `--card-material`，釉面高低光用 `--glaze-light` 与 `--glaze-shade`，按钮指针反射用 `--btn-glint`。纹理避开正文和自定义底面。
- `--flow-border` 取两种颜色与毫秒周期，省略周期默认 3600ms。主题流光用于卡片和主操作按钮。显式底色或边框抑制继承，局部显式流光按局部规则验证。禁用、加载与局部关闭要分别测试。
- `win.SetAnimatedBackdrop(false)` 让装饰流光停在静态高光。加载器和骨架屏继续传达进度。保留静态边界和焦点，避免把高光作为唯一选中信号。

## 扩展与验收

在真源设置名称、预览色、语义色和材质。新增材质要核对解析、生成表、克隆、绘制及局部刷新。先在相同场景比较静态表面和不同相位，再检查减少动效、局部覆盖和热切换。文字与实际背景至少 4.5∶1，进度和滑块渐变两端与轨道至少 3∶1。用 [回归清单](gui-verification.md) 记录真实覆盖。
