# Desktop windows in Zan.Gui 2.x

Compile the Zan sources. The package declares `zan-gui-gen`, which pairs a partial `Window` subclass with its same-name HTML file and processes CSS in the view directory. A standalone HTML positional argument does not invoke this workflow. Use [the sample window](../../gui-design/references/html-window.md) and the package’s `examples/demo/` as references.

- Bind fields and instance methods with `bind`, `:disabled`, `:loading` and `@click` where the target component supports them. Keep node mutations on the window logic thread. See [binding](../../gui-design/references/html-window-binding.md) and [events](../../gui-design/references/html-window-events.md).
- Check the [CSS subset](../../gui-design/references/css-dialect.md) and [control metrics](../../gui-design/SKILL.md). Keep the size, spacing, focus and hit areas stable across built-in themes. Set density explicitly when needed.
- Use `win.SetTheme("qijin")` to select a theme, `win.LoadThemeCss` or `win.LoadThemeCssFile` to register runtime themes and `win.SetAnimatedBackdrop(false)` for static decoration. See [materials](../../gui-design/references/skin-materials.md) for palette roles, compatibility and local overrides.
- Run `bash build.sh` in the package repository. Record layout, input, CPU replay and platform rendering separately using the [verification guide](../../gui-design/references/gui-verification.md). Web and mini-program packaging uses `--target wasm32 --wasm-platform`.
