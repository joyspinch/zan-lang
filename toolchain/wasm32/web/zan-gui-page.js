// zan-gui-page.js — page (main thread) side of the Zan wasm32 GUI host.
//
//   build/zanc2 app.zan --auto-stdlib --target wasm32 -o app.wasm   (pure-Zan compiler; not Stage0 build/zanc)
//
//   import { startZanGui } from './zan-gui-page.js';
//   const app = await startZanGui({ canvas, wasm: 'app.wasm' });
//
// Owns the <canvas>, DOM input, requestAnimationFrame and the clipboard; the program itself
// runs in zan-gui-worker.js. Input and frame ticks are written into a SharedArrayBuffer ring
// (needs a cross-origin isolated page: COOP same-origin + COEP require-corp; serve.mjs sets
// both). Without SharedArrayBuffer only the records queued before start reach the program.
// Record layout and kinds: packages/Zan.Gui/src/Gui/Platform/Wasm/WasmHostProtocol.zan.

import { ZanAudioOutput } from './zan-audio-page.js'; // zan-audio

const HEADER = 32;
const RING_DATA = 64;
// One record must fit the program's single read buffer (WasmPlatform.Host.zan ReadBufBytes);
// a larger record could never be consumed and would stall the record stream.
export const MAX_RECORD_BYTES = 65536;

// Trim a UTF-8 payload so HEADER + padded payload <= MAX_RECORD_BYTES, cutting on a code-point boundary.
export function capRecordPayload(payload) {
  const limit = MAX_RECORD_BYTES - HEADER;
  if (!payload || payload.length <= limit) return payload;
  let cut = limit;
  while (cut > 0 && (payload[cut] & 0xC0) === 0x80) cut--;
  return payload.subarray(0, cut);
}
const REC = { FRAME: 1001, DPI: 1002, FOCUS: 1003, VISIBILITY: 1004, CLIPBOARD: 1005, COMPOSITION: 1006,
  MOUSE_DELTA: 1007, POINTER_LOCK: 1008, SAFE_AREA: 1009, THEME: 1010, TEXT: 1011, FILE_DIALOG: 1020 };
const EV = { MOVE: 1, DOWN: 2, UP: 3, KEY_DOWN: 4, KEY_UP: 5, CHAR: 6, RESIZE: 7, CLOSE: 8, BLUR: 9, WHEEL: 13, LAYOUT: 14 };
const POINTER_OUTSIDE = -10000;
const CURSORS = ['default', 'pointer', 'text', 'ew-resize', 'ns-resize', 'crosshair', 'grabbing', 'grab', 'not-allowed'];
// KeyboardEvent.code -> Windows virtual key, for keys whose legacy keyCode is missing or ambiguous.
const CODE_VK = { Backspace: 8, Tab: 9, Enter: 13, NumpadEnter: 13, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17,
  ControlRight: 17, AltLeft: 18, AltRight: 18, Pause: 19, CapsLock: 20, Escape: 27, Space: 32, PageUp: 33,
  PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45,
  Delete: 46, MetaLeft: 91, MetaRight: 92, ContextMenu: 93, Semicolon: 186, Equal: 187, Comma: 188, Minus: 189,
  Period: 190, Slash: 191, Backquote: 192, BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222 };

// Display refresh rate (hundredths of Hz) from a median of rAF intervals. 0 = not enough samples.
export function medianRateCenti(deltas) {
  if (deltas.length < 5) return 0;
  const sorted = [...deltas].sort((a, b) => a - b);
  return Math.round(100000 / sorted[sorted.length >> 1]);
}

// Measures the display's refresh rate with its own free-running rAF chain, independent of the
// frames the program asks for. Sampling the program's own requestFrame callbacks measured the
// program's pace instead (10 ms frames on a 144 Hz panel read as 72 Hz, and App.Render's
// stale-vsync check then locked it there). Runs for a short window at startup and again on
// resize / DPR change / becoming visible (the window may have moved to another monitor); the
// last good rate is kept while a new window is sampling.
export class RefreshSampler {
  constructor(raf, frames = 24) {
    this.raf = raf;
    this.frames = frames;
    this.rateCenti = 0;
    this.gen = 0;
    this.running = false;
  }

  start() {
    const gen = ++this.gen;
    const deltas = [];
    const maxTicks = this.frames * 4; // background/throttled tabs: give up instead of spinning forever
    let ticks = 0;
    let last = 0;
    this.running = true;
    const tick = (ts) => {
      if (gen !== this.gen) return; // superseded by a newer start()
      ticks++;
      if (last > 0) {
        const d = ts - last;
        if (d > 2 && d < 50) deltas.push(d);
      }
      last = ts;
      if (deltas.length >= this.frames || ticks >= maxTicks) {
        const rate = medianRateCenti(deltas);
        if (rate > 0) this.rateCenti = rate;
        this.running = false;
        return;
      }
      this.raf(tick);
    };
    this.raf(tick);
  }
}

export function keyToVk(code, keyCode) {
  if (code && CODE_VK[code] !== undefined) return CODE_VK[code];
  if (code && /^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
  if (code && /^Digit[0-9]$/.test(code)) return code.charCodeAt(5);
  if (code && /^Numpad[0-9]$/.test(code)) return 96 + (code.charCodeAt(6) - 48);
  if (code && /^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return 111 + Number(code.slice(1));
  return keyCode || 0;
}

export class ZanGuiHost {
  constructor(opts) {
    this.canvas = opts.canvas;
    this.ctx = opts.context || this.canvas.getContext('2d', { alpha: false });
    this.raf = opts.requestAnimationFrame || ((cb) => requestAnimationFrame(cb));
    this.log = opts.log || ((stream, text) => (stream === 'stderr' ? console.error : console.log)(text));
    this.onExit = opts.onExit || (() => {});
    this.onPresent = opts.onPresent || null;
    this.dpr = opts.devicePixelRatio || (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    this.isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    this.shared = typeof SharedArrayBuffer !== 'undefined' && (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated);
    const cap = opts.ringBytes || (1 << 20);
    if (this.shared) {
      this.ringBuf = new SharedArrayBuffer(RING_DATA + cap);
      this.ring = new Int32Array(this.ringBuf);
      this.ringBytes = new Uint8Array(this.ringBuf);
      this.ring[3] = cap;
    } else {
      this.seed = [];
    }
    this.encoder = new TextEncoder();
    this.frameWanted = false;
    this.refresh = new RefreshSampler(this.raf);
    this.heldPaste = null;
    this.clipboard = '';
    this.exited = false;
    this.deviceW = 0;
    this.deviceH = 0;
  }

  // ---- records into the program ----

  push(kind, x = 0, y = 0, button = 0, code = 0, mods = 0, flag = 0, text = '') {
    const payload = text ? capRecordPayload(this.encoder.encode(text)) : null;
    const plen = payload ? payload.length : 0;
    const rec = new Uint8Array(HEADER + ((plen + 3) & ~3));
    const dv = new DataView(rec.buffer);
    [kind, x, y, button, code, mods, flag, plen].forEach((v, i) => dv.setInt32(i * 4, v | 0, true));
    if (payload) rec.set(payload, HEADER);
    if (!this.shared) { this.seed.push(rec); return true; }
    const cap = this.ring[3];
    const head = Atomics.load(this.ring, 2);
    const tail = Atomics.load(this.ring, 1);
    const free = (head - tail - 1 + cap) % cap;
    if (rec.length > free) return false; // program stalled; drop rather than block the page
    for (let i = 0; i < rec.length; i++) this.ringBytes[RING_DATA + ((tail + i) % cap)] = rec[i];
    Atomics.store(this.ring, 1, (tail + rec.length) % cap);
    Atomics.add(this.ring, 0, 1);
    Atomics.notify(this.ring, 0);
    return true;
  }

  mods(e) {
    const ctrl = e.ctrlKey || (this.isMac && e.metaKey);
    return (ctrl ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0);
  }

  // ---- surface size / DPI ----

  setDeviceSize(w, h, dpr) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    let changed = false;
    if (dpr && Math.abs(dpr - this.dpr) > 1e-3) { this.dpr = dpr; this.push(REC.DPI, 0, 0, 0, Math.round(dpr * 100)); changed = true; }
    if (w !== this.deviceW || h !== this.deviceH) {
      this.deviceW = w;
      this.deviceH = h;
      this.push(EV.RESIZE, w, h);
      changed = true;
    }
    if (changed && this.refresh) this.refresh.start(); // may now be on a different monitor
  }

  measureCanvas() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : this.dpr;
    this.setDeviceSize(r.width * dpr, r.height * dpr, dpr);
  }

  // ---- frames ----

  requestFrame() {
    if (this.frameWanted) return;
    this.frameWanted = true;
    this.raf((ts) => {
      this.frameWanted = false;
      this.push(REC.FRAME, Math.floor(ts) | 0, 0, 0, this.refreshRateCenti());
    });
  }

  refreshRateCenti() {
    return this.refresh.rateCenti;
  }

  // ---- zan-audio: WebAudio output (zan-audio-page.js owns the AudioContext/worklet) ----

  audioMessage(msg) {
    if (!this.audio) this.audio = new ZanAudioOutput({ log: this.log });
    this.audio.handle(msg);
  }

  // ---- end zan-audio ----

  // ---- messages from the worker ----

  handleMessage(msg) {
    if (msg.t === 'present') this.present(msg);
    else if (msg.t === 'present_bitmap') this.presentBitmap(msg); // zan-webgl
    else if (msg.t === 'op') this.handleOp(msg);
    else if (msg.t === 'stdout' || msg.t === 'stderr') this.log(msg.t, msg.text);
    else if (msg.t === 'audio') this.audioMessage(msg); // zan-audio
    else if (msg.t === 'download') this.download(msg); // Gui.Dialogs
    else if (msg.t === 'exit') {
      this.exited = true;
      if (msg.error) this.log('stderr', msg.error);
      this.onExit(msg.code, msg.error);
    }
  }

  present(msg) {
    if (this.canvas.width !== msg.width || this.canvas.height !== msg.height) {
      this.canvas.width = msg.width;
      this.canvas.height = msg.height;
    }
    for (const r of msg.rects) {
      const img = typeof ImageData !== 'undefined' ? new ImageData(r.pixels, r.w, r.h) : { data: r.pixels, width: r.w, height: r.h };
      this.ctx.putImageData(img, r.x, r.y);
    }
    if (this.onPresent) this.onPresent(msg);
  }

  // zan-webgl: the worker rendered with WebGL2 and transferred the frame; one GPU drawImage.
  presentBitmap(msg) {
    if (this.canvas.width !== msg.width || this.canvas.height !== msg.height) {
      this.canvas.width = msg.width;
      this.canvas.height = msg.height;
    }
    this.gpu = true;
    this.ctx.drawImage(msg.bitmap, 0, 0);
    if (typeof msg.bitmap.close === 'function') msg.bitmap.close();
    if (this.onPresent) this.onPresent(Object.assign({ rects: [], gpu: true }, msg));
  }

  // Gui.Dialogs (WasmFileDialog): a=0 open / 2 folder, b=1 multiple, text=accept list. Reply REC.FILE_DIALOG,
  // code 0 ok / 1 cancel / 2 error, payload lines "relative name\tblob URL" the worker then imports.
  // input.click() needs the user activation of the click that opened the dialog (still live: the op
  // arrives a few ms later); browsers that drop it report cancel.
  fileDialog(m) {
    if (typeof document === 'undefined') { this.push(REC.FILE_DIALOG, 0, 0, 0, 2, 0, 0, 'no document'); return; }
    for (const u of this.pickedUrls || []) URL.revokeObjectURL(u);
    this.pickedUrls = [];
    const input = document.createElement('input');
    input.type = 'file';
    if (m.a === 2) input.webkitdirectory = true;
    else { input.multiple = m.b === 1; if (m.text) input.accept = m.text; }
    input.style.display = 'none';
    let done = false;
    const finish = (code, text) => {
      if (done) return;
      done = true;
      input.remove();
      this.push(REC.FILE_DIALOG, 0, 0, 0, code, 0, 0, text);
    };
    input.addEventListener('change', () => {
      const lines = [];
      for (const f of Array.from(input.files || [])) {
        const u = URL.createObjectURL(f);
        this.pickedUrls.push(u);
        lines.push((f.webkitRelativePath || f.name).replace(/[\t\n]/g, '_') + '\t' + u);
      }
      finish(lines.length ? 0 : 1, lines.join('\n'));
    });
    input.addEventListener('cancel', () => finish(1, ''));
    document.body.appendChild(input);
    try { input.click(); } catch (e) { finish(2, String(e)); }
  }

  // Gui.Dialogs: SaveFile on the web writes under /downloads/; the closed file becomes a download.
  download(msg) {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
    const url = URL.createObjectURL(new Blob([msg.bytes]));
    const a = document.createElement('a');
    a.href = url;
    a.download = msg.name || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  handleOp(m) {
    switch (m.op) {
      case 'request_frame': this.requestFrame(); break;
      case 'set_title': if (typeof document !== 'undefined') document.title = m.text; break;
      case 'clipboard_set':
        this.clipboard = m.text;
        if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(m.text).catch(() => {});
        break;
      case 'set_cursor': this.cursor = CURSORS[m.a] || 'default'; this.applyCursor(); break;
      case 'cursor_visible': this.cursorHidden = m.a === 0; this.applyCursor(); break;
      case 'pointer_lock':
        if (m.a && this.canvas.requestPointerLock) this.canvas.requestPointerLock();
        else if (!m.a && typeof document !== 'undefined' && document.exitPointerLock) document.exitPointerLock();
        break;
      case 'ime_open': if (this.ime) { if (m.a) this.ime.focus({ preventScroll: true }); else this.ime.blur(); } break;
      case 'file_dialog': this.fileDialog(m); break;
      case 'ime_caret':
        if (this.ime) { this.ime.style.left = (m.a / this.dpr) + 'px'; this.ime.style.top = (m.b / this.dpr) + 'px'; }
        break;
      default: break; // hello / window_size / close: nothing to do for a fill-the-container canvas
    }
  }

  applyCursor() {
    if (this.canvas.style) this.canvas.style.cursor = this.cursorHidden ? 'none' : (this.cursor || 'default');
  }

  // ---- DOM wiring (browser only) ----

  attachDom() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const ime = document.createElement('textarea');
    ime.setAttribute('autocapitalize', 'off');
    ime.setAttribute('autocomplete', 'off');
    ime.setAttribute('spellcheck', 'false');
    Object.assign(ime.style, { position: 'absolute', left: '0px', top: '0px', width: '1px', height: '1px', opacity: '0',
      padding: '0', border: '0', resize: 'none', overflow: 'hidden', zIndex: '-1' });
    (c.parentElement || document.body).appendChild(ime);
    this.ime = ime;
    const pos = (e) => {
      const r = c.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) * this.dpr), Math.round((e.clientY - r.top) * this.dpr)];
    };
    const btn = (b) => (b === 2 ? 1 : b === 1 ? 2 : b);
    const touch = (e) => (e.pointerType === 'touch' || e.pointerType === 'pen' ? 1 : 0);
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      ime.focus({ preventScroll: true });
      const [x, y] = pos(e);
      this.push(EV.DOWN, x, y, btn(e.button), 0, this.mods(e), touch(e));
      e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === c) {
        this.push(REC.MOUSE_DELTA, Math.round(e.movementX * this.dpr), Math.round(e.movementY * this.dpr));
      }
      const [x, y] = pos(e);
      this.push(EV.MOVE, x, y, 0, 0, this.mods(e), touch(e));
    });
    c.addEventListener('pointerup', (e) => {
      const [x, y] = pos(e);
      this.push(EV.UP, x, y, btn(e.button), 0, this.mods(e), touch(e));
    });
    c.addEventListener('pointercancel', (e) => {
      const [x, y] = pos(e);
      this.push(EV.UP, x, y, 0, 0, 0, touch(e));
    });
    c.addEventListener('pointerleave', (e) => {
      if (e.buttons === 0) this.push(EV.MOVE, POINTER_OUTSIDE, POINTER_OUTSIDE, 0, 0, this.mods(e), touch(e));
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      const [x, y] = pos(e);
      const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1.2;
      const m = this.mods(e);
      if (e.deltaY) this.push(EV.WHEEL, x, y, 0, Math.round(-e.deltaY * scale), m);
      if (e.deltaX) this.push(EV.WHEEL, x, y, 0, Math.round(-e.deltaX * scale), m | 2);
      e.preventDefault();
    }, { passive: false });
    ime.addEventListener('keydown', (e) => this.onKeyDown(e));
    ime.addEventListener('keyup', (e) => {
      if (e.isComposing) return;
      const vk = keyToVk(e.code, e.keyCode);
      // A held Ctrl+V keydown has not been sent yet: queue its keyup behind it so the program
      // never sees UP before DOWN (which would leave V stuck down).
      if (this.heldPaste && this.heldPaste.vk === vk) { this.heldPaste.upMods = this.mods(e); return; }
      this.push(EV.KEY_UP, 0, 0, 0, vk, this.mods(e));
    });
    ime.addEventListener('compositionupdate', (e) => this.push(REC.COMPOSITION, 0, 0, 0, 0, 0, 0, e.data || ''));
    ime.addEventListener('compositionend', (e) => {
      this.push(REC.COMPOSITION);
      if (e.data) this.push(REC.TEXT, 0, 0, 0, 0, 0, 0, e.data);
      ime.value = '';
    });
    ime.addEventListener('input', (e) => {
      if (e.isComposing) return;
      if (ime.value) this.push(REC.TEXT, 0, 0, 0, 0, 0, 0, ime.value);
      ime.value = '';
    });
    ime.addEventListener('paste', (e) => {
      const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      this.clipboard = text;
      this.push(REC.CLIPBOARD, 0, 0, 0, 0, 0, 0, text);
      this.releaseHeldPaste();
      e.preventDefault();
    });
    window.addEventListener('focus', () => { this.push(REC.FOCUS, 0, 0, 0, 1); this.syncClipboard(); });
    window.addEventListener('blur', () => this.push(REC.FOCUS, 0, 0, 0, 0));
    document.addEventListener('visibilitychange', () => {
      this.push(REC.VISIBILITY, 0, 0, 0, document.hidden ? 0 : 1);
      if (!document.hidden) this.refresh.start();
    });
    document.addEventListener('pointerlockchange', () => this.push(REC.POINTER_LOCK, 0, 0, 0, document.pointerLockElement === c ? 1 : 0));
    const dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (dark) {
      this.push(REC.THEME, 0, 0, 0, dark.matches ? 1 : 0);
      dark.addEventListener('change', () => this.push(REC.THEME, 0, 0, 0, dark.matches ? 1 : 0));
    }
    const watchDpr = () => {
      const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener('change', () => { this.measureCanvas(); watchDpr(); }, { once: true });
    };
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        const e = entries[entries.length - 1];
        const dpr = window.devicePixelRatio || 1;
        const box = e.devicePixelContentBoxSize && e.devicePixelContentBoxSize[0];
        if (box) this.setDeviceSize(box.inlineSize, box.blockSize, dpr);
        else this.setDeviceSize(e.contentRect.width * dpr, e.contentRect.height * dpr, dpr);
      });
      try { ro.observe(c, { box: 'device-pixel-content-box' }); } catch (_) { ro.observe(c); }
    } else {
      window.addEventListener('resize', () => this.measureCanvas());
    }
    if (window.matchMedia) watchDpr();
    this.push(REC.FOCUS, 0, 0, 0, document.hasFocus() ? 1 : 0);
  }

  onKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const vk = keyToVk(e.code, e.keyCode);
    const m = this.mods(e);
    const ctrl = (m & 1) !== 0;
    const alt = (m & 4) !== 0;
    // Ctrl+V: the program reads the clipboard mirror while handling the key, so hold the key
    // until the browser's paste event has delivered the text (or a short timeout).
    if (ctrl && !alt && vk === 86) {
      this.heldPaste = { vk, m };
      setTimeout(() => this.releaseHeldPaste(), 100);
      return; // default action produces the paste event
    }
    this.sendKey(vk, m);
    const named = e.key && e.key.length > 1;
    if (named || ctrl || (this.isMac && e.metaKey)) {
      if (!(ctrl && (vk === 67 || vk === 88))) e.preventDefault();
    }
  }

  sendKey(vk, m) {
    this.push(EV.KEY_DOWN, 0, 0, 0, vk, m);
    const ctrl = (m & 1) !== 0;
    const alt = (m & 4) !== 0;
    if (ctrl && !alt && vk >= 65 && vk <= 90) this.push(EV.CHAR, 0, 0, 0, vk - 64, m);
    else if (!ctrl && (vk === 8 || vk === 9 || vk === 13)) this.push(EV.CHAR, 0, 0, 0, vk, m);
  }

  releaseHeldPaste() {
    const h = this.heldPaste;
    if (!h) return;
    this.heldPaste = null;
    this.sendKey(h.vk, h.m);
    if (h.upMods !== undefined) this.push(EV.KEY_UP, 0, 0, 0, h.vk, h.upMods);
  }

  syncClipboard() {
    if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.permissions) return;
    navigator.permissions.query({ name: 'clipboard-read' }).then((st) => {
      if (st.state !== 'granted') return;
      navigator.clipboard.readText().then((text) => {
        if (text !== this.clipboard) { this.clipboard = text; this.push(REC.CLIPBOARD, 0, 0, 0, 0, 0, 0, text); }
      }).catch(() => {});
    }).catch(() => {});
  }

  // ---- start ----

  start(worker, wasm, opts = {}) {
    this.worker = worker;
    // Seed before _start: DPI, size, layout attach. Without a size the first poll sees 0x0.
    this.push(REC.DPI, 0, 0, 0, Math.round(this.dpr * 100));
    if (opts.width && opts.height) this.setDeviceSize(opts.width, opts.height);
    else this.measureCanvas();
    this.push(EV.LAYOUT);
    this.refresh.start(); // startup sampling window (no-op restart if the size seed already began one)
    const msg = { t: 'start', args: opts.args || ['app.wasm'], env: opts.env || {}, files: opts.files || {}, fonts: (opts.fonts || []).map((u) => String(new URL(u, typeof location !== 'undefined' ? location.href : undefined))) };
    msg.webgl = opts.webgl !== false; // zan-webgl: false forces the CPU backend (putImageData)
    if (wasm instanceof WebAssembly.Module) msg.module = wasm; else msg.wasm = wasm;
    if (this.shared) msg.ring = this.ringBuf;
    else {
      const total = this.seed.reduce((n, r) => n + r.length, 0);
      const all = new Uint8Array(total);
      let off = 0;
      for (const r of this.seed) { all.set(r, off); off += r.length; }
      msg.seed = all.buffer;
      this.log('stderr', 'zan-gui: SharedArrayBuffer unavailable (page not cross-origin isolated); input after start is not delivered');
    }
    worker.postMessage(msg);
  }
}

// Browser entry: create the worker next to this file and wire everything up.
export async function startZanGui(opts) {
  const host = new ZanGuiHost(opts);
  const workerUrl = opts.workerUrl || new URL('./zan-gui-worker.js', import.meta.url);
  const worker = new Worker(workerUrl, { type: 'module' });
  worker.onmessage = (ev) => host.handleMessage(ev.data);
  worker.onerror = (ev) => host.log('stderr', 'zan-gui worker error: ' + (ev.message || ev));
  if (opts.attachDom !== false) host.attachDom();
  let wasm = opts.wasm;
  if (typeof wasm === 'string' || wasm instanceof URL) wasm = await (await fetch(wasm)).arrayBuffer();
  host.start(worker, wasm, opts);
  return host;
}
