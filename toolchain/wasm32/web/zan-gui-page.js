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
const SVG_NS = 'http://www.w3.org/2000/svg';
const RGBA_CACHE_MAX = 512;
const rgbaCache = new Map();

function rgbaCss(c) {
  let hit = rgbaCache.get(c);
  if (hit !== undefined) return hit;
  if (rgbaCache.size >= RGBA_CACHE_MAX) rgbaCache.clear();
  const a = (c >>> 24) & 255;
  const r = (c >>> 16) & 255;
  const g = (c >>> 8) & 255;
  const b = c & 255;
  hit = a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
  rgbaCache.set(c, hit);
  return hit;
}

function fnv1a32(bytes, start, len) {
  let h = 0x811c9dc5;
  const end = start + len;
  for (let i = start; i < end; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function bytesEqualFast(a, b) {
  const len = a.byteLength;
  if (len !== b.byteLength) return false;
  if ((a.byteOffset & 3) === 0 && (b.byteOffset & 3) === 0) {
    const n32 = len >>> 2;
    const uA = new Uint32Array(a.buffer, a.byteOffset, n32);
    const uB = new Uint32Array(b.buffer, b.byteOffset, n32);
    for (let i = 0; i < n32; i++) {
      if (uA[i] !== uB[i]) return false;
    }
    for (let i = n32 << 2; i < len; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const PX_BIAS = 512;
const PX_SLOTS = 4608;
let pxCachedScale = 0;
let pxTable = new Array(PX_SLOTS);

function makePxFormatter(scaleVal, inv) {
  if (pxCachedScale !== scaleVal) {
    pxCachedScale = scaleVal;
    pxTable = new Array(PX_SLOTS);
  }
  const tbl = pxTable;
  return (v) => {
    const vi = v | 0;
    if (vi === v) {
      const idx = vi + PX_BIAS;
      if (idx >= 0 && idx < PX_SLOTS) {
        let s = tbl[idx];
        if (s === undefined) {
          s = (vi * inv).toFixed(3) + 'px';
          tbl[idx] = s;
        }
        return s;
      }
    }
    return (v * inv).toFixed(3) + 'px';
  };
}

function setCss(el, css) {
  if (el.__css !== css) {
    el.style.cssText = css;
    el.__css = css;
  }
}

function setAttr(el, k, v) {
  const prop = '__a_' + k;
  if (el[prop] !== v) {
    el.setAttribute(k, v);
    el[prop] = v;
  }
}

function setText(el, t) {
  if (el.__txt !== t) {
    el.textContent = t;
    el.__txt = t;
  }
}

function kidsOf(container) {
  return container.childNodes || container.children;
}

function acquireChild(container, idx, kind, makeFn) {
  const kids = kidsOf(container);
  const cur = kids[idx];
  if (cur && cur.__zk === kind) return cur;
  const el = makeFn();
  el.__zk = kind;
  if (cur) {
    if (typeof container.insertBefore === 'function' && typeof container.removeChild === 'function') {
      container.insertBefore(el, cur);
      container.removeChild(cur);
    } else {
      kids[idx] = el;
    }
  } else {
    container.appendChild(el);
  }
  return el;
}

function trimChildren(container, count) {
  const kids = kidsOf(container);
  while (kids.length > count) {
    if (typeof container.removeChild === 'function') container.removeChild(kids[kids.length - 1]);
    else kids.pop();
  }
}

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
  MOUSE_DELTA: 1007, POINTER_LOCK: 1008, SAFE_AREA: 1009, THEME: 1010, TEXT: 1011, FILE_DIALOG: 1020, HASH_CHANGE: 1022 };
const EV = { MOVE: 1, DOWN: 2, UP: 3, KEY_DOWN: 4, KEY_UP: 5, CHAR: 6, RESIZE: 7, CLOSE: 8, BLUR: 9, WHEEL: 13, LAYOUT: 14 };
const POINTER_OUTSIDE = -10000;
const CURSORS = ['default', 'pointer', 'text', 'ew-resize', 'ns-resize', 'crosshair', 'grabbing', 'grab', 'not-allowed'];
const IME_MODES = ['text', 'numeric', 'decimal', 'tel', 'email', 'text', 'url'];
const CODE_VK = { Backspace: 8, Tab: 9, Enter: 13, NumpadEnter: 13, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17,
  ControlRight: 17, AltLeft: 18, AltRight: 18, Pause: 19, CapsLock: 20, Escape: 27, Space: 32, PageUp: 33,
  PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45,
  Delete: 46, MetaLeft: 91, MetaRight: 92, ContextMenu: 93, NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109,
  NumpadDecimal: 110, NumpadDivide: 111, Semicolon: 186, Equal: 187, Comma: 188, Minus: 189,
  Period: 190, Slash: 191, Backquote: 192, BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222 };

// Display refresh rate (hundredths of Hz) from a median of rAF intervals. 0 = not enough samples.
export function medianRateCenti(deltas) {
  if (deltas.length < 5) return 0;
  const sorted = [...deltas].sort((a, b) => a - b);
  return Math.round(100000 / sorted[sorted.length >> 1]);
}

// Measures the display's refresh rate with its own free-running rAF chain, independent of the
// frames the program asks for.
export class RefreshSampler {
  constructor(raf, frames = 24, onRate = null) {
    this.raf = raf;
    this.frames = frames;
    this.onRate = onRate;
    this.rateCenti = 0;
    this.gen = 0;
    this.running = false;
  }

  start() {
    const gen = ++this.gen;
    const deltas = [];
    const maxTicks = this.frames * 4;
    let ticks = 0;
    let last = 0;
    this.running = true;
    const tick = (ts) => {
      if (gen !== this.gen) return;
      ticks++;
      if (last > 0) {
        const d = ts - last;
        if (d > 2 && d < 50) deltas.push(d);
      }
      last = ts;
      if (deltas.length >= this.frames || ticks >= maxTicks) {
        const rate = medianRateCenti(deltas);
        if (rate > 0) {
          const prev = this.rateCenti;
          this.rateCenti = rate;
          if (rate !== prev && typeof this.onRate === 'function') this.onRate(rate);
        }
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
    this.ctx = opts.context || null;
    this.pendingHtmlMsg = null;
    this.htmlRafPending = false;
    this.lastHtmlBuf = null;
    this._gradUid = 0;
    this._hdrBytes = new Uint8Array(HEADER);
    this._hdrView = new DataView(this._hdrBytes.buffer);
    this._padZeros = new Uint8Array(4);
    this.raf = opts.requestAnimationFrame || ((cb) => requestAnimationFrame(cb));
    this.log = opts.log || ((stream, text) => (stream === 'stderr' ? console.error : console.log)(text));
    this.onExit = opts.onExit || (() => {});
    this.onPresent = opts.onPresent || null;
    this.dpr = opts.devicePixelRatio || (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    this.isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    this.shared = opts.shared !== undefined
      ? Boolean(opts.shared)
      : (typeof SharedArrayBuffer !== 'undefined' && (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated));
    this.pushSink = typeof opts.pushSink === 'function' ? opts.pushSink : null;
    const cap = opts.ringBytes || (1 << 20);
    if (this.shared && !this.pushSink) {
      this.ringBuf = new SharedArrayBuffer(RING_DATA + cap);
      this.ring = new Int32Array(this.ringBuf);
      this.ringBytes = new Uint8Array(this.ringBuf);
      this.ring[3] = cap;
    } else {
      this.seed = [];
    }
    this.encoder = new TextEncoder();
    this.frameWanted = false;
    this.exited = false;
    this.refresh = new RefreshSampler(this.raf, 24, (rate) => {
      if (!this.exited) this.push(REC.FRAME, 0, 0, 0, rate);
    });
    this.heldPaste = null;
    this.clipboard = '';
    this.deviceW = 0;
    this.deviceH = 0;
    this.wheelRemX = 0;
    this.wheelRemY = 0;
    this.wheelDirX = 0;
    this.wheelDirY = 0;
    this.lastPointerTouch = false;
    this.imeWanted = false;
  }

  // ---- records into the program ----

  _writeRing(off, cap, src, len) {
    const start = off % cap;
    const first = Math.min(len, cap - start);
    this.ringBytes.set(src.subarray(0, first), RING_DATA + start);
    if (first < len) {
      this.ringBytes.set(src.subarray(first, len), RING_DATA);
    }
  }

  push(kind, x = 0, y = 0, button = 0, code = 0, mods = 0, flag = 0, text = '') {
    if (this.pushSink) {
      this.pushSink(kind, x, y, button, code, mods, flag, text);
      return true;
    }
    const payload = text ? capRecordPayload(this.encoder.encode(text)) : null;
    const plen = payload ? payload.length : 0;
    const paddedPayload = (plen + 3) & ~3;
    const recLen = HEADER + paddedPayload;
    if (!this.shared) {
      const rec = new Uint8Array(recLen);
      const dv = new DataView(rec.buffer);
      dv.setInt32(0, kind | 0, true);
      dv.setInt32(4, x | 0, true);
      dv.setInt32(8, y | 0, true);
      dv.setInt32(12, button | 0, true);
      dv.setInt32(16, code | 0, true);
      dv.setInt32(20, mods | 0, true);
      dv.setInt32(24, flag | 0, true);
      dv.setInt32(28, plen | 0, true);
      if (payload) rec.set(payload, HEADER);
      this.seed.push(rec);
      return true;
    }
    const cap = this.ring[3];
    const head = Atomics.load(this.ring, 2);
    const tail = Atomics.load(this.ring, 1);
    const free = (head - tail - 1 + cap) % cap;
    if (recLen > free) return false; // program stalled; drop rather than block the page
    if (!this._hdrBytes) {
      this._hdrBytes = new Uint8Array(HEADER);
      this._hdrView = new DataView(this._hdrBytes.buffer);
      this._padZeros = new Uint8Array(4);
    }
    const hdv = this._hdrView;
    hdv.setInt32(0, kind | 0, true);
    hdv.setInt32(4, x | 0, true);
    hdv.setInt32(8, y | 0, true);
    hdv.setInt32(12, button | 0, true);
    hdv.setInt32(16, code | 0, true);
    hdv.setInt32(20, mods | 0, true);
    hdv.setInt32(24, flag | 0, true);
    hdv.setInt32(28, plen | 0, true);
    this._writeRing(tail, cap, this._hdrBytes, HEADER);
    if (plen > 0) {
      this._writeRing(tail + HEADER, cap, payload, plen);
      const pad = paddedPayload - plen;
      if (pad > 0) this._writeRing(tail + HEADER + plen, cap, this._padZeros, pad);
    }
    Atomics.store(this.ring, 1, (tail + recLen) % cap);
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
    if (changed && this.refresh) this.refresh.start();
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

  // ---- zan-audio: WebAudio output ----

  audioMessage(msg) {
    if (!this.audio) this.audio = new ZanAudioOutput({ log: this.log });
    this.audio.handle(msg);
  }

  // ---- messages from the worker ----

  ensureCtx() {
    if (!this.ctx && this.canvas && typeof this.canvas.getContext === 'function') {
      this.ctx = this.canvas.getContext('2d', { alpha: false });
    }
    return this.ctx;
  }

  handleMessage(msg) {
    if (msg.t === 'present') this.present(msg);
    else if (msg.t === 'present_bitmap') this.presentBitmap(msg);
    else if (msg.t === 'draw_batch') this.queueHtml(msg);
    else if (msg.t === 'op') this.handleOp(msg);
    else if (msg.t === 'stdout' || msg.t === 'stderr') this.log(msg.t, msg.text);
    else if (msg.t === 'audio') this.audioMessage(msg);
    else if (msg.t === 'download') this.download(msg);
    else if (msg.t === 'exit') {
      this.exited = true;
      if (msg.error) this.log('stderr', msg.error);
      this.onExit(msg.code, msg.error);
    }
  }

  queueHtml(msg) {
    this.pendingHtmlMsg = msg;
    if (this.htmlRafPending) return;
    this.htmlRafPending = true;
    this.raf(() => {
      this.htmlRafPending = false;
      const latest = this.pendingHtmlMsg;
      this.pendingHtmlMsg = null;
      if (latest) this.presentHtml(latest);
    });
  }

  present(msg) {
    if (this.canvas.width !== msg.width || this.canvas.height !== msg.height) {
      this.canvas.width = msg.width;
      this.canvas.height = msg.height;
    }
    const ctx = this.ensureCtx();
    for (const r of msg.rects) {
      const img = typeof ImageData !== 'undefined' ? new ImageData(r.pixels, r.w, r.h) : { data: r.pixels, width: r.w, height: r.h };
      ctx.putImageData(img, r.x, r.y);
    }
    if (this.onPresent) this.onPresent(msg);
  }

  presentBitmap(msg) {
    if (this.canvas.width !== msg.width || this.canvas.height !== msg.height) {
      this.canvas.width = msg.width;
      this.canvas.height = msg.height;
    }
    this.gpu = true;
    this.ensureCtx().drawImage(msg.bitmap, 0, 0);
    if (typeof msg.bitmap.close === 'function') msg.bitmap.close();
    if (this.onPresent) this.onPresent(Object.assign({ rects: [], gpu: true }, msg));
  }

  // HostVectorBackend: decode packed 2D command stream and reconcile in-place against live HTML/SVG DOM
  // elements rendered with native OS system fonts (zero font downloads, zero full-tree teardown).
  ensureHtmlRoot() {
    if (this.domRoot || typeof document === 'undefined') return this.domRoot;
    const parent = this.canvas.parentElement || document.body;
    if (parent && parent.style && typeof getComputedStyle === 'function') {
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    }
    const root = document.createElement('div');
    root.className = 'zan-html-root';
    Object.assign(root.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'hidden', pointerEvents: 'none', zIndex: '2',
      userSelect: 'none', WebkitUserSelect: 'none',
      fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
      WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale',
    });
    parent.appendChild(root);
    if (this.canvas && (this.canvas.width > 1 || this.canvas.height > 1)) {
      this.canvas.width = 1;
      this.canvas.height = 1;
    }
    this.domRoot = root;
    this.textDecoder = this.textDecoder || new TextDecoder();
    return root;
  }

  presentHtml(msg) {
    const root = this.ensureHtmlRoot();
    if (!root) {
      if (this.onPresent) this.onPresent(Object.assign({ rects: [], html: true }, msg));
      return;
    }
    const bytes = msg.buf instanceof Uint8Array ? msg.buf : new Uint8Array(msg.buf);
    const prev = this.lastHtmlBuf;
    if (prev && bytesEqualFast(prev, bytes)) {
      if (this.onPresent) this.onPresent(Object.assign({ rects: [], html: true, skipped: true }, msg));
      return;
    }
    this.lastHtmlBuf = bytes;
    if (this._gradUid === undefined) this._gradUid = 0;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const scaleVal = msg.scale || Math.round((this.dpr || 1) * 100) || 100;
    const inv = 100 / scaleVal;
    const invPx = inv.toFixed(3) + 'px';
    const px = makePxFormatter(scaleVal, inv);
    const clampR = (r, w, h) => Math.min(Math.max(0, r), Math.min(w, h) * 0.5);

    const clipStack = [];
    let rootIdx = 0;
    let activeClip = null;
    let clipIdx = 0;
    let offX = 0;
    let offY = 0;

    const closeActiveClip = () => {
      if (activeClip) {
        trimChildren(activeClip, clipIdx);
        activeClip = null;
        clipIdx = 0;
      }
    };
    const acquireNode = (kind, makeFn) => {
      if (activeClip) return acquireChild(activeClip, clipIdx++, kind, makeFn);
      return acquireChild(root, rootIdx++, kind, makeFn);
    };
    const openClipDiv = (x0, y0, x1, y1) => {
      closeActiveClip();
      const clip = acquireChild(root, rootIdx++, 'clip', () => document.createElement('div'));
      setCss(clip, `position:absolute;left:${px(x0)};top:${px(y0)};width:${px(Math.max(0, x1 - x0))};height:${px(Math.max(0, y1 - y0))};overflow:hidden;`);
      activeClip = clip;
      clipIdx = 0;
      offX = x0;
      offY = y0;
    };

    let pos = 0;
    let lineBatch = null;
    const flushLines = () => {
      if (!lineBatch) return;
      const b = lineBatch;
      lineBatch = null;
      const pad = Math.max(2, b.thick);
      const minX = b.minX - pad, minY = b.minY - pad;
      const bw = Math.max(1, b.maxX - b.minX + pad * 2);
      const bh = Math.max(1, b.maxY - b.minY + pad * 2);
      const svg = acquireNode('lines', () => {
        const s = document.createElementNS(SVG_NS, 'svg');
        s.setAttribute('shape-rendering', 'geometricPrecision');
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        s.appendChild(p);
        s.__p = p;
        return s;
      });
      setAttr(svg, 'viewBox', `0 0 ${bw} ${bh}`);
      setCss(svg, `position:absolute;left:${px(minX - b.offX)};top:${px(minY - b.offY)};width:${px(bw)};height:${px(bh)};overflow:visible;`);
      let d = '';
      let prevX = NaN, prevY = NaN;
      const segs = b.segs;
      for (let i = 0; i < segs.length; i += 4) {
        const x0 = segs[i] - minX, y0 = segs[i + 1] - minY;
        const x1 = segs[i + 2] - minX, y1 = segs[i + 3] - minY;
        if (x0 === prevX && y0 === prevY) {
          d += ` L ${x1} ${y1}`;
        } else {
          d += (d ? ' ' : '') + `M ${x0} ${y0} L ${x1} ${y1}`;
        }
        prevX = x1; prevY = y1;
      }
      const p = svg.__p;
      setAttr(p, 'd', d);
      setAttr(p, 'stroke', rgbaCss(b.argb));
      setAttr(p, 'stroke-width', String(Math.max(1, b.thick)));
    };

    const makeDiv = () => document.createElement('div');
    const makeSpan = () => document.createElement('span');
    const makeCanvas = () => document.createElement('canvas');

    const end = bytes.byteLength;
    const i32 = () => { const v = dv.getInt32(pos, true); pos += 4; return v; };
    const readStr = () => {
      const len = i32();
      if (len <= 0 || pos + len > end) return '';
      const s = this.textDecoder.decode(bytes.subarray(pos, pos + len));
      pos += len;
      return s;
    };

    while (pos < end) {
      const cmd = bytes[pos++];
      if (cmd !== 17 && lineBatch) flushLines();
      if (cmd === 1) { // Clear
        closeActiveClip();
        clipStack.length = 0;
        rootIdx = 0;
        offX = 0;
        offY = 0;
        const bg = rgbaCss(i32());
        if (root.__bg !== bg) {
          root.style.background = bg;
          root.__bg = bg;
        }
      } else if (cmd === 2) { // SetClip
        const x = i32(), y = i32(), w = i32(), h = i32();
        let nx0 = x, ny0 = y, nx1 = x + Math.max(0, w), ny1 = y + Math.max(0, h);
        if (msg.width > 0 && msg.height > 0) {
          if (nx0 < 0) nx0 = 0;
          if (ny0 < 0) ny0 = 0;
          if (nx1 > msg.width) nx1 = msg.width;
          if (ny1 > msg.height) ny1 = msg.height;
        }
        if (clipStack.length > 0) {
          const top = clipStack[clipStack.length - 1];
          if (nx0 < top.x0) nx0 = top.x0;
          if (ny0 < top.y0) ny0 = top.y0;
          if (nx1 > top.x1) nx1 = top.x1;
          if (ny1 > top.y1) ny1 = top.y1;
        }
        if (nx1 < nx0) nx1 = nx0;
        if (ny1 < ny0) ny1 = ny0;
        clipStack.push({ x0: nx0, y0: ny0, x1: nx1, y1: ny1 });
        openClipDiv(nx0, ny0, nx1, ny1);
      } else if (cmd === 3) { // ResetClip
        if (clipStack.length > 0) clipStack.pop();
        if (clipStack.length > 0) {
          const top = clipStack[clipStack.length - 1];
          openClipDiv(top.x0, top.y0, top.x1, top.y1);
        } else {
          closeActiveClip();
          offX = 0;
          offY = 0;
        }
      } else if (cmd === 4) { // FillRect
        const x = i32(), y = i32(), w = i32(), h = i32(), argb = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};background:${rgbaCss(argb)};`);
      } else if (cmd === 5) { // FillRoundRect
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), argb = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};background:${rgbaCss(argb)};`);
      } else if (cmd === 6) { // FillLinearGradient
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), ca = i32(), cb = i32(), horiz = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};background:linear-gradient(${horiz ? '90deg' : '180deg'},${rgbaCss(ca)},${rgbaCss(cb)});`);
      } else if (cmd === 7) { // DrawDropShadow
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), blur = i32(), oy = i32(), argb = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};box-shadow:0 ${px(oy)} ${px(Math.max(0, blur))} ${rgbaCss(argb)};`);
      } else if (cmd === 8) { // DrawRoundRectBorder
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), argb = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};box-shadow:inset 0 0 0 ${invPx} ${rgbaCss(argb)};`);
      } else if (cmd === 9) { // DrawFlowBorder
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), ca = i32(), cb = i32(), phaseMilli = i32();
        if (w <= 0 || h <= 0) continue;
        const rad = phaseMilli / 1000;
        const sw = Math.max(1.5, 1.5 / inv);
        const half = sw * 0.5;
        const rw = Math.max(0, w - sw), rh = Math.max(0, h - sw);
        const cr = Math.max(0, clampR(r, w, h) - half);
        const svg = acquireNode('flow', () => {
          const gid = 'zfg' + (++this._gradUid);
          const s = document.createElementNS(SVG_NS, 'svg');
          s.setAttribute('shape-rendering', 'geometricPrecision');
          const defs = document.createElementNS(SVG_NS, 'defs');
          const lg = document.createElementNS(SVG_NS, 'linearGradient');
          lg.setAttribute('id', gid);
          const s1 = document.createElementNS(SVG_NS, 'stop');
          s1.setAttribute('offset', '0%');
          const s2 = document.createElementNS(SVG_NS, 'stop');
          s2.setAttribute('offset', '100%');
          lg.appendChild(s1); lg.appendChild(s2); defs.appendChild(lg); s.appendChild(defs);
          const rect = document.createElementNS(SVG_NS, 'rect');
          rect.setAttribute('fill', 'none');
          rect.setAttribute('stroke', `url(#${gid})`);
          s.appendChild(rect);
          s.__lg = lg; s.__s1 = s1; s.__s2 = s2; s.__rect = rect;
          return s;
        });
        setAttr(svg, 'viewBox', `0 0 ${w} ${h}`);
        setCss(svg, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};overflow:visible;`);
        const dx = Math.cos(rad) * 0.5, dy = Math.sin(rad) * 0.5;
        setAttr(svg.__lg, 'x1', (0.5 - dx).toFixed(3));
        setAttr(svg.__lg, 'y1', (0.5 - dy).toFixed(3));
        setAttr(svg.__lg, 'x2', (0.5 + dx).toFixed(3));
        setAttr(svg.__lg, 'y2', (0.5 + dy).toFixed(3));
        setAttr(svg.__s1, 'stop-color', rgbaCss(ca));
        setAttr(svg.__s2, 'stop-color', rgbaCss(cb));
        const rect = svg.__rect;
        const halfStr = half.toFixed(2);
        const crStr = cr.toFixed(2);
        setAttr(rect, 'x', halfStr);
        setAttr(rect, 'y', halfStr);
        setAttr(rect, 'width', rw.toFixed(2));
        setAttr(rect, 'height', rh.toFixed(2));
        setAttr(rect, 'rx', crStr);
        setAttr(rect, 'ry', crStr);
        setAttr(rect, 'stroke-width', sw.toFixed(2));
      } else if (cmd === 10) { // BlurRoundRect
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), blur = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        const bpx = px(Math.max(1, blur));
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};backdrop-filter:blur(${bpx});-webkit-backdrop-filter:blur(${bpx});`);
      } else if (cmd === 11) { // DrawSpotlight
        const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), mx = i32(), my = i32(), sr = i32(), argb = i32();
        if (w <= 0 || h <= 0) continue;
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};border-radius:${px(clampR(r, w, h))};background:radial-gradient(circle ${px(Math.max(1, sr))} at ${px(mx - x)} ${px(my - y)},${rgbaCss(argb)},transparent);`);
      } else if (cmd === 12) { // DrawRadialOrb
        const cx = i32(), cy = i32(), r = i32(), argb = i32(), maxA = i32();
        if (r <= 0) continue;
        const cr = (argb >>> 16) & 255, cg = (argb >>> 8) & 255, cb = argb & 255;
        const alpha = (Math.max(0, Math.min(255, maxA)) / 255).toFixed(3);
        const el = acquireNode('box', makeDiv);
        setCss(el, `position:absolute;left:${px(cx - r - offX)};top:${px(cy - r - offY)};width:${px(r * 2)};height:${px(r * 2)};border-radius:50%;background:radial-gradient(circle,rgba(${cr},${cg},${cb},${alpha}) 0%,rgba(${cr},${cg},${cb},0) 70%);`);
      } else if (cmd === 13) { // FillCircle
        const cx = i32(), cy = i32(), r = i32(), argb = i32();
        if (r <= 0) continue;
        const d = r * 2;
        const svg = acquireNode('circ', () => {
          const s = document.createElementNS(SVG_NS, 'svg');
          s.setAttribute('shape-rendering', 'geometricPrecision');
          const c = document.createElementNS(SVG_NS, 'circle');
          s.appendChild(c);
          s.__c = c;
          return s;
        });
        setAttr(svg, 'viewBox', `0 0 ${d} ${d}`);
        setCss(svg, `position:absolute;left:${px(cx - r - offX)};top:${px(cy - r - offY)};width:${px(d)};height:${px(d)};overflow:visible;`);
        const rStr = String(r);
        setAttr(svg.__c, 'cx', rStr);
        setAttr(svg.__c, 'cy', rStr);
        setAttr(svg.__c, 'r', rStr);
        setAttr(svg.__c, 'fill', rgbaCss(argb));
      } else if (cmd === 14) { // DrawSpinner
        const cx = i32(), cy = i32(), r = i32(), thick = i32(), argb = i32(), phaseMilli = i32();
        if (r <= 0) continue;
        const sw = Math.max(1.5, thick);
        const pad = Math.ceil(sw * 0.5) + 1;
        const d = (r + pad) * 2;
        const c = r + pad;
        const innerR = Math.max(1, r - sw * 0.5);
        const circLen = 2 * Math.PI * innerR;
        const arcLen = circLen * 0.68;
        const svg = acquireNode('spin', () => {
          const s = document.createElementNS(SVG_NS, 'svg');
          s.setAttribute('shape-rendering', 'geometricPrecision');
          const ci = document.createElementNS(SVG_NS, 'circle');
          ci.setAttribute('fill', 'none');
          ci.setAttribute('stroke-linecap', 'round');
          s.appendChild(ci);
          s.__c = ci;
          return s;
        });
        setAttr(svg, 'viewBox', `0 0 ${d} ${d}`);
        setCss(svg, `position:absolute;left:${px(cx - c - offX)};top:${px(cy - c - offY)};width:${px(d)};height:${px(d)};overflow:visible;transform:rotate(${(phaseMilli / 1000).toFixed(3)}rad);`);
        const cStr = String(c);
        setAttr(svg.__c, 'cx', cStr);
        setAttr(svg.__c, 'cy', cStr);
        setAttr(svg.__c, 'r', innerR.toFixed(2));
        setAttr(svg.__c, 'stroke', rgbaCss(argb));
        setAttr(svg.__c, 'stroke-width', sw.toFixed(2));
        setAttr(svg.__c, 'stroke-dasharray', `${arcLen.toFixed(2)} ${circLen.toFixed(2)}`);
      } else if (cmd === 15) { // DrawText
        const x = i32(), y = i32(), maxW = i32(), maxH = i32(), argb = i32(), fontSize = i32(), flags = i32();
        const text = readStr();
        if (!text) continue;
        const bold = (flags & 1) !== 0;
        const centered = (flags & 2) !== 0;
        const el = acquireNode('txt', makeSpan);
        setText(el, text);
        const hCss = maxH > 0 ? `height:${px(maxH)};` : '';
        const lhCss = maxH > 0 ? px(maxH) : '1';
        const clipCss = maxW > 0 ? `width:${px(maxW)};text-align:${centered ? 'center' : 'left'};overflow:hidden;text-overflow:ellipsis;` : '';
        setCss(el, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};display:block;${hCss}${clipCss}color:${rgbaCss(argb)};font-size:${px(fontSize)};font-weight:${bold ? 600 : 400};line-height:${lhCss};white-space:pre;`);
      } else if (cmd === 16) { // DrawImage
        const x = i32(), y = i32(), w = i32(), h = i32(), iw = i32(), ih = i32();
        const byteLen = iw * ih * 4;
        if (iw > 0 && ih > 0 && pos + byteLen <= end) {
          const cv = acquireNode('img', makeCanvas);
          const hash = fnv1a32(bytes, pos, byteLen);
          if (cv.__iw !== iw || cv.__ih !== ih || cv.__hash !== hash) {
            if (cv.width !== iw) cv.width = iw;
            if (cv.height !== ih) cv.height = ih;
            const c2d = typeof cv.getContext === 'function' ? cv.getContext('2d') : null;
            if (c2d) {
              const cp = new Uint8ClampedArray(byteLen);
              cp.set(bytes.subarray(pos, pos + byteLen));
              c2d.putImageData(new ImageData(cp, iw, ih), 0, 0);
            }
            cv.__iw = iw;
            cv.__ih = ih;
            cv.__hash = hash;
          }
          setCss(cv, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};`);
        }
        pos += Math.max(0, byteLen);
      } else if (cmd === 17) { // DrawLine (batch consecutive matching segments into one smooth SVG <path>)
        const x0 = i32(), y0 = i32(), x1 = i32(), y1 = i32(), thick = i32(), argb = i32();
        const curContainer = activeClip || root;
        if (lineBatch && (lineBatch.thick !== thick || lineBatch.argb !== argb || lineBatch.container !== curContainer)) {
          flushLines();
        }
        if (!lineBatch) {
          lineBatch = {
            thick, argb, container: curContainer, offX, offY,
            minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
            minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
            segs: [x0, y0, x1, y1],
          };
        } else {
          if (x0 < lineBatch.minX) lineBatch.minX = x0;
          if (x1 < lineBatch.minX) lineBatch.minX = x1;
          if (x0 > lineBatch.maxX) lineBatch.maxX = x0;
          if (x1 > lineBatch.maxX) lineBatch.maxX = x1;
          if (y0 < lineBatch.minY) lineBatch.minY = y0;
          if (y1 < lineBatch.minY) lineBatch.minY = y1;
          if (y0 > lineBatch.maxY) lineBatch.maxY = y0;
          if (y1 > lineBatch.maxY) lineBatch.maxY = y1;
          lineBatch.segs.push(x0, y0, x1, y1);
        }
      } else if (cmd === 18) { // DrawPath (24x24 vector space, geometricPrecision)
        const x = i32(), y = i32(), w = i32(), h = i32(), argb = i32(), fill = i32(), sw = i32();
        const d = readStr();
        if (!d || w <= 0 || h <= 0) continue;
        const svg = acquireNode('path', () => {
          const s = document.createElementNS(SVG_NS, 'svg');
          s.setAttribute('viewBox', '0 0 24 24');
          s.setAttribute('preserveAspectRatio', 'none');
          s.setAttribute('shape-rendering', 'geometricPrecision');
          const p = document.createElementNS(SVG_NS, 'path');
          s.appendChild(p);
          s.__p = p;
          return s;
        });
        setCss(svg, `position:absolute;left:${px(x - offX)};top:${px(y - offY)};width:${px(w)};height:${px(h)};overflow:visible;`);
        const p = svg.__p;
        setAttr(p, 'd', d);
        const col = rgbaCss(argb);
        if (fill) {
          setAttr(p, 'fill', col);
          setAttr(p, 'stroke', 'none');
        } else {
          setAttr(p, 'fill', 'none');
          setAttr(p, 'stroke', col);
          setAttr(p, 'stroke-width', (Math.max(1, sw) * inv).toFixed(2));
          setAttr(p, 'vector-effect', 'non-scaling-stroke');
          setAttr(p, 'stroke-linecap', 'round');
          setAttr(p, 'stroke-linejoin', 'round');
        }
      } else {
        break;
      }
    }
    if (lineBatch) flushLines();
    closeActiveClip();
    trimChildren(root, rootIdx);
    if (this.onPresent) this.onPresent(Object.assign({ rects: [], html: true }, msg));
  }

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
      case 'ime_open':
        this.imeWanted = Boolean(m.a);
        if (this.ime) {
          this.ime.inputMode = IME_MODES[m.b] || 'text';
          if (this.imeWanted) this.ime.focus({ preventScroll: true });
          else if (this.lastPointerTouch) this.ime.blur();
        }
        break;
      case 'file_dialog': this.fileDialog(m); break;
      case 'ime_caret':
        if (this.ime) { this.ime.style.left = (m.a / this.dpr) + 'px'; this.ime.style.top = (m.b / this.dpr) + 'px'; }
        break;
      case 'http_req': this.startHttp(m); break;
      case 'http_cancel': this.cancelHttp(m.reqId); break;
      case 'storage_op': this.handleStorage(m); break;
      case 'set_hash': {
        const h = m.text ? (m.text.startsWith('#') ? m.text : '#' + m.text) : '';
        if (typeof location !== 'undefined' && location.hash !== h) location.hash = h;
        break;
      }
      default: break;
    }
  }

  startHttp(m) {
    if (!this._pendingHttp) this._pendingHttp = new Map();
    const reqId = m.reqId | 0;
    const timeoutMs = m.timeoutMs | 0;
    const method = (m.method || 'GET').toUpperCase();
    const headers = {};
    if (m.headers) {
      for (const line of m.headers.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    this.cancelHttp(reqId, false);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let settled = false, timedOut = false, cancelled = false;
    const finish = (status, body) => {
      if (settled) return;
      settled = true;
      const e = this._pendingHttp.get(reqId);
      if (e && e.timerId !== null) clearTimeout(e.timerId);
      this._pendingHttp.delete(reqId);
      this.push(1020, reqId, 0, 0, status, 0, 0, body || '');
    };
    const entry = { timerId: null, abort: () => { cancelled = true; if (ctrl) ctrl.abort(); } };
    if (timeoutMs > 0) {
      entry.timerId = setTimeout(() => { timedOut = true; if (ctrl) ctrl.abort(); finish(-2, ''); }, timeoutMs);
    }
    this._pendingHttp.set(reqId, entry);
    if (typeof fetch !== 'function') { Promise.resolve().then(() => finish(0, '')); return; }
    const init = { method, headers };
    if (ctrl) init.signal = ctrl.signal;
    if (method !== 'GET' && method !== 'HEAD' && m.body) init.body = m.body;
    fetch(m.url || '', init).then((r) => r.text().then((t) => finish(r.status | 0, t))).catch(() => {
      finish(timedOut ? -2 : (cancelled ? -1 : 0), '');
    });
  }

  cancelHttp(reqId, notify = true) {
    if (!this._pendingHttp) return;
    const entry = this._pendingHttp.get(reqId | 0);
    if (!entry) return;
    if (entry.timerId !== null) clearTimeout(entry.timerId);
    this._pendingHttp.delete(reqId | 0);
    try { entry.abort(); } catch (_) {}
    if (notify) this.push(1020, reqId | 0, 0, 0, -1, 0, 0, '');
  }

  handleStorage(m) {
    const reqId = m.reqId | 0;
    const prefix = 'zan-gui:' + (typeof location !== 'undefined' && location.pathname ? location.pathname : '/') + ':';
    const fullKey = prefix + (m.key || '');
    let status = 200, value = '';
    try {
      const store = m.store === 1 ? globalThis.sessionStorage : globalThis.localStorage;
      if (!store) { status = 503; }
      else if (m.action === 1) { const v = store.getItem(fullKey); if (v === null) status = 404; else value = v; }
      else if (m.action === 2) { store.setItem(fullKey, m.value || ''); }
      else if (m.action === 3) { store.removeItem(fullKey); }
    } catch (e) {
      status = (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) ? 507 : 503;
    }
    this.push(1021, reqId, 0, 0, status, 0, 0, value);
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
    const isTouch = (e) => (e.pointerType === 'touch' ? 1 : 0);
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const t = isTouch(e);
      this.lastPointerTouch = t === 1;
      if (!this.lastPointerTouch) ime.focus({ preventScroll: true });
      const [x, y] = pos(e);
      this.push(EV.DOWN, x, y, btn(e.button), t ? (e.pointerId | 0) : 0, this.mods(e), t);
      e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === c) {
        this.push(REC.MOUSE_DELTA, Math.round(e.movementX * this.dpr), Math.round(e.movementY * this.dpr));
      }
      const t = isTouch(e);
      const [x, y] = pos(e);
      this.push(EV.MOVE, x, y, 0, t ? (e.pointerId | 0) : 0, this.mods(e), t);
    });
    c.addEventListener('pointerup', (e) => {
      const t = isTouch(e);
      const [x, y] = pos(e);
      this.push(EV.UP, x, y, btn(e.button), t ? (e.pointerId | 0) : 0, this.mods(e), t);
      if (t && this.imeWanted) ime.focus({ preventScroll: true });
    });
    c.addEventListener('pointercancel', (e) => {
      const t = isTouch(e);
      const [x, y] = pos(e);
      this.push(EV.UP, x, y, 0, t ? (e.pointerId | 0) : 0, 0, t ? 2 : 0);
    });
    c.addEventListener('pointerleave', (e) => {
      this.wheelRemX = 0; this.wheelRemY = 0; this.wheelDirX = 0; this.wheelDirY = 0;
      if (e.pointerType !== 'touch' && e.buttons === 0) {
        this.push(EV.MOVE, POINTER_OUTSIDE, POINTER_OUTSIDE, 0, 0, this.mods(e), 0);
      }
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      const [x, y] = pos(e);
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1.2;
      const scale = unit * this.dpr;
      const m = this.mods(e);
      if (e.deltaY) {
        const rawY = -e.deltaY * scale;
        const dirY = rawY > 0 ? 1 : -1;
        if (this.wheelDirY !== 0 && this.wheelDirY !== dirY) this.wheelRemY = 0;
        this.wheelDirY = dirY;
        this.wheelRemY += rawY;
        const dy = Math.round(this.wheelRemY) | 0;
        if (dy !== 0) {
          this.wheelRemY -= dy;
          this.push(EV.WHEEL, x, y, 0, dy, m);
        }
      }
      if (e.deltaX) {
        const rawX = -e.deltaX * scale;
        const dirX = rawX > 0 ? 1 : -1;
        if (this.wheelDirX !== 0 && this.wheelDirX !== dirX) this.wheelRemX = 0;
        this.wheelDirX = dirX;
        this.wheelRemX += rawX;
        const dx = Math.round(this.wheelRemX) | 0;
        if (dx !== 0) {
          this.wheelRemX -= dx;
          this.push(EV.WHEEL, x, y, 1, dx, m);
        }
      }
      e.preventDefault();
    }, { passive: false });
    ime.addEventListener('keydown', (e) => this.onKeyDown(e));
    ime.addEventListener('keyup', (e) => {
      if (e.isComposing) return;
      const vk = keyToVk(e.code, e.keyCode);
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
    window.addEventListener('blur', () => { this.wheelRemX = 0; this.wheelRemY = 0; this.wheelDirX = 0; this.wheelDirY = 0; this.push(REC.FOCUS, 0, 0, 0, 0); });
    if (!this.pushSink && typeof location !== 'undefined') {
      window.addEventListener('hashchange', () => this.push(REC.HASH_CHANGE, 0, 0, 0, 0, 0, 0, location.hash || ''));
    }
    document.addEventListener('visibilitychange', () => {
      this.wheelRemX = 0; this.wheelRemY = 0; this.wheelDirX = 0; this.wheelDirY = 0;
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
    if (document.hidden) this.push(REC.VISIBILITY, 0, 0, 0, 0);
  }

  onKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const vk = keyToVk(e.code, e.keyCode);
    const m = this.mods(e);
    const ctrl = (m & 1) !== 0;
    const alt = (m & 4) !== 0;
    if (ctrl && !alt && vk === 86) {
      this.heldPaste = { vk, m };
      setTimeout(() => this.releaseHeldPaste(), 100);
      return;
    }
    this.sendKey(vk, m);
    const named = e.key && e.key.length > 1;
    if (named || ctrl || (this.isMac && e.metaKey) || (vk === 32 && !alt && !this.imeWanted)) {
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
    this.push(REC.DPI, 0, 0, 0, Math.round(this.dpr * 100));
    if (opts.width && opts.height) this.setDeviceSize(opts.width, opts.height);
    else this.measureCanvas();
    this.push(EV.LAYOUT);
    const initHash = typeof opts.initialHash === 'string'
      ? opts.initialHash
      : (typeof location !== 'undefined' && location.hash ? location.hash : '');
    if (initHash) this.push(REC.HASH_CHANGE, 0, 0, 0, 0, 0, 0, initHash);
    this.refresh.start();
    const msg = { t: 'start', args: opts.args || ['app.wasm'], env: opts.env || {}, files: opts.files || {}, fonts: (opts.fonts || []).map((u) => String(new URL(u, typeof location !== 'undefined' ? location.href : undefined))) };
    msg.webgl = opts.webgl !== false;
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
