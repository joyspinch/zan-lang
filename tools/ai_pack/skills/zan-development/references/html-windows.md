# Desktop windows in HTML

Windows can be described in plain HTML + CSS instead of hand-built control
trees — use it whenever the user says "用网页/HTML 写界面" or the layout is
web-shaped. One path (the compile-time HTML channel was removed; zanc
rejects `.html` input with a targeted error):

- **Runtime**: `Control root = app.LoadHtmlWith(html, handlers, baseDir);`
  (fragments are fine — a missing body gets an implicit one). Ship the
  markup inside the exe: publish with `--embed <file>=<alias>` — payloads
  are compressed+encrypted and read back in memory (no loose files, no
  temp extraction).

Protocols: containers map to `Element` (UA stylesheet supplies web defaults
— never write `display: block` by hand), `button`/`textarea`/`input`/`img`
map to real widgets, `select` is a placeholder box. Events:
`data-on-click="save"` wires the handler registered as
`handlers.Add("save", ...)`; unknown names silently no-op by design.
Handler args: `data-arg="apple"` on the same node passes the literal
`"apple"` to an `handlers.AddArg("save", (string a) => ...)` entry
(creation-time value snapshot — row identity goes through `data-bind`,
not the arg; template rows share the prototype's arg).
`style` attributes become `.zgen-N` class rules (class-level specificity,
not browser inline specificity). Idempotent pitfalls: Button routes "Click"
to its dedicated `Click` field — assert `((Button)b).Click.Count`, not
`b.On.Click`; engine ledgers (inline x stepping ±3px, line-height rounding,
block strut font-size) apply — write explicit `line-height`/`font-size`
in fixtures. Lists and conditional visibility are declarative too
(P8): `<template data-for="items">` clones its element children per array
item (rows inserted right after the template; row binds scope to the item
first, so `<span data-bind="name">` shows `item.name` — Element's default
bind property is `text`), and `data-if="flag"` toggles `SetShown` by the
path's truthiness (null/false/0/"" are false). Both are **consumed only by
a model-hosting ChildWindow** (`SetRoot(tree, model)` + `Wire`); without
a model they are inert (prototype stays hidden, conditions stay visible).
Nested templates are not supported v1.
Full spec: [HTML windows](../../gui-design/references/html-window.md) and [CSS dialect](../../gui-design/references/css-dialect.md).

## Designer documents

The visual window designer's storage format is HTML — a doc whose
`<body>` carries the bare `data-zan-design` marker. Every shipped
GUI form template uses .html (the compile-time HTML
channels were removed entirely: zanc rejects .html input with a targeted
error; convert with `DesignerHtml.FromJsonDoc`, the canonical
.html→.html converter); the JSON doc model is an internal
representation (undo/redo snapshots, the JSON drawer, the LSP
feed) — don't hand-write it, and write new designs as .html.

- **Load channel**: every design doc is projected at runtime —
  `FormBuilder.BuildWith`/`ProjectInto` for windows and designed
  controls, `App.LoadHtmlWith` for pages. Publish bakes docs via
  `--embed` (compressed+encrypted, in-memory).
- **Round-trip is key-faithful** (tested): doc-level keys become body
  `data-<kebab>` attrs, `on<Event>` becomes `data-on-<kebab>` (Pascal
  restored on read), pass-through objects (`props`, `columns`) ride
  `data-x-<kebab>` as compact JSON. Bare attributes mean `true` on read.
- **Designer API**: `Designer.SaveHtml` / `LoadHtmlText(text)`. Loading
  a non-design HTML imports it (tags fall back to kinds) — HTML has no
  "corrupt" form, so `loadError` is nearly unreachable for .html input.
- **Zan trap hit here**: `((char)c).ToString` returns the code point
  ("M" -> "77") — capitalize via `char + string` concatenation instead
  (`(char)(c - 32) + rest`).

## Per-control inline CSS

Any control takes inline CSS declarations via `ctl.SetProp("style",
"background:#c00; padding:8px; border-radius:6px")` — one call applies them
immediately (visual keys win over class rules; colors/functions reuse the
full CSS parser). `GetProp`-driven docs and the HTML `style` attribute land
on the same channel. Designer fields carry the same thing as the `style`
key / element `style` attr, editable line-by-line in the Inspector's STYLE
section.

- **Design geometry owns layout**: for designer-placed fields the emitted
  `logW`/`Prefer`/`logPad` (from X/Y/W/H, span, dock rows) is re-applied
  every measure, so `width`/`height`/`x`/`y`/`dock`/`gap`/`pad` inside
  `style` only stick where the design is silent. Visual keys (background/
  color/border/border-radius/box-shadow/font-size/transition) always win
  over class rules. Don't fight this by re-applying style after geometry.
