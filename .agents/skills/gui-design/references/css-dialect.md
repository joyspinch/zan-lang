# 声明式窗口的 CSS 支持边界

适用于 `zan-gui-gen` 处理的独立包 2.x 视图。先查 `tools/gui_gen/GuiViewGen.zan` 的样式加载过程。内置 `src/Zan/Gui/Themes/theme.css` 提供基础值，再处理视图目录的 `theme.css` 和其他 CSS。跨文件依赖明确用 `@import`。将局部规则限制在组件类或 ID 下，避免同目录窗口相互影响。

| 要核对的能力 | 实现与可复用例子 |
|---|---|
| 导入、主题块、变量 | `tools/gui_gen/CssBundle.zan` 和 `tests/fixtures/css/tokens.css` |
| 复合类、后代、直接子代、属性、伪类 | `CssSelectors.zan`，例如 `.hero-card > .row p`、`input.search-input:focus` |
| 长度与颜色 | `CssValues.zan`，用 `calc(64px + 20px)`、`0.75rem`、`hsl(210, 9%, 52%)` 回归 |
| 属性落点 | `CssProperties.zan` 和 `src/Zan/Gui/Core/NodeStyle.zan`。检查生成字段、布局、绘制、命中四处 |
| 主题和局部材质 | [材质规则](skin-materials.md)。运行期主题加载只按 `RuntimeThemeLoader` 支持的令牌处理 |

CSS 八位十六进制按 `#RRGGBBAA`，如 `#C3873940`。Zan 颜色整数对应 `0x40C38739`。透底面先合成到真实底色再计算对比度。

```css
.hero-card {
    padding: 10px 14px;
    border-radius: 0.75rem;
    --flow-border: none;
}
.hero-card > .row p { line-height: 1.4; }
button.cta-btn { --flow-border: #C38739 #FFF2BF 4750ms; }
```

用 `tests/fixtures/css/styles.css` 和 `tests/CssLayoutRegressionTest.zan` 验证。四边按上右下左核对，分别测试 `padding-left: 0`、`row-gap` 和 `column-gap`。字号倍数与 px 行高分开测。按不同状态和分数缩放检查末字、光标与滚动位置。生成器能读某个声明还需确认对应控件消费它。浏览器 CSS 能力不能直接套用到桌面窗口。
