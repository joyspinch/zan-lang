# web_canvas — Zan Web Canvas Surface Example

Demonstrates a Zan `Form` compiled to WebAssembly (`--target web --web-canvas`) that binds a `<canvas :surface="ring">` element to a `Zan.Gui.Markup.Forms.WebCanvas` ARGB32 pixel buffer.

## Build & Publish

```bash
zanc examples/web_canvas/Reading.zan --auto-stdlib --target web --web-canvas --publish -o /tmp/web_canvas_out
```

## How It Works

- `Reading.html` declares `<canvas :surface="ring" ...>` alongside standard data-bound HTML controls (`data-bind="pages"`, `data-on-input="Change"`, `data-on-click="Reset"`).
- `Reading.zan` creates `new WebCanvas(this.PaintRing)` and animates state transitions with `this.ring.Animate(this.Tick)`.
- `PaintRing(uint[] pixels, int w, int h, int scale)` renders the anti-aliased progress ring directly into the ARGB32 pixel buffer owned by `WebCanvas`, which `zan-canvas.js` blits onto the HTML `<canvas>` at full DPR.
