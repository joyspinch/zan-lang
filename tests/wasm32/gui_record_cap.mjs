// Pure unit test for the wasm32 GUI host record stream & renderers (toolchain/wasm32/web), no wasm needed:
//  - the page caps a record's text payload so one record always fits the program's 64 KiB read
//    buffer (an oversized paste used to stall the stream and busy-loop poll_oneoff);
//  - the worker splits the no-SharedArrayBuffer seed into records and skips a record that can
//    never fit instead of returning 0 forever;
//  - a held Ctrl+V keydown is delivered before its keyup;
//  - the refresh rate comes from a free-running rAF sampler, not from the program's own frame pace;
//  - wheel DPR scaling, subpixel trackpad remainder accumulation, and horizontal wheel button=1;
//  - nested SetClip/ResetClip intersection stack & DrawText block ellipsis in presentHtml;
//  - nested SetClip/ResetClip stack & DrawImage(offscreenCanvas: null, ih !== h) in renderDrawBatchToCanvas2D;
//  - touch vs mouse pointer routing, mobile soft-keyboard ime_open lifecycle, Space preventDefault, and Worker hash routing.
//   node tests/wasm32/gui_record_cap.mjs   (registered as ctest case_wasm32_gui_record_cap)

import { ZanGuiHost, capRecordPayload, MAX_RECORD_BYTES, RefreshSampler, medianRateCenti, keyToVk } from '../../toolchain/wasm32/web/zan-gui-page.js';
import { ZanGuiWorkerRuntime, splitRecords } from '../../toolchain/wasm32/web/zan-gui-worker.js';
import { renderDrawBatchToCanvas2D } from '../../toolchain/wasm32/web/zan-gui-canvas2d.js';

let failed = 0;
const check = (cond, what) => { if (!cond) { failed++; console.log('FAIL ' + what); } else { console.log('ok   ' + what); } };
const HEADER = 32;

// 1. capRecordPayload: short payload untouched; long payload trimmed on a UTF-8 boundary.
const enc = new TextEncoder();
const short = enc.encode('hello');
check(capRecordPayload(short) === short, 'short payload untouched');
const big = enc.encode('中'.repeat(30000)); // 90000 bytes, 3 bytes per char
const capped = capRecordPayload(big);
check(HEADER + ((capped.length + 3) & ~3) <= MAX_RECORD_BYTES, 'capped record fits read buffer');
check(capped.length % 3 === 0 && capped.length > 60000, 'cut on code-point boundary (' + capped.length + ')');
check(new TextDecoder('utf-8', { fatal: true }).decode(capped).length === capped.length / 3, 'capped payload is valid UTF-8');

// 2. Host push in seed mode (no SharedArrayBuffer path) records a capped record.
const host = Object.create(ZanGuiHost.prototype);
host.encoder = enc; host.shared = false; host.seed = [];
host.push(1005, 0, 0, 0, 0, 0, 0, 'x'.repeat(200000));
check(host.seed.length === 1 && host.seed[0].length <= MAX_RECORD_BYTES, 'host push caps clipboard record');

// 3. splitRecords: concatenated seed → individual records.
function rec(kind, text) {
  const p = text ? enc.encode(text) : new Uint8Array(0);
  const r = new Uint8Array(HEADER + ((p.length + 3) & ~3));
  const dv = new DataView(r.buffer);
  dv.setInt32(0, kind, true); dv.setInt32(28, p.length, true);
  r.set(p, HEADER);
  return r;
}
const parts = [rec(7), rec(1005, 'abcde'), rec(8)];
const all = new Uint8Array(parts.reduce((n, r) => n + r.length, 0));
let off = 0; for (const r of parts) { all.set(r, off); off += r.length; }
const split = splitRecords(all);
check(split.length === 3 && split[1].length === HEADER + 8, 'seed split into whole records');

// 4. Worker deviceRead skips a ring record larger than the read buffer instead of stalling.
const rt = Object.create(ZanGuiWorkerRuntime.prototype);
rt.memory = new WebAssembly.Memory({ initial: 4 });
const cap = 1 << 18;
const sab = new SharedArrayBuffer(64 + cap);
rt.ring = new Int32Array(sab); rt.ringBytes = new Uint8Array(sab); rt.ring[3] = cap;
let tail = 0;
const write = (r) => { for (let i = 0; i < r.length; i++) rt.ringBytes[64 + ((tail + i) % cap)] = r[i]; tail = (tail + r.length) % cap; };
write(rec(1005, 'y'.repeat(100000))); // oversized (e.g. from an older page script)
write(rec(4));
Atomics.store(rt.ring, 1, tail);
const n = rt.deviceRead([{ ptr: 1024, len: 65536 }]);
check(n === HEADER && new DataView(rt.memory.buffer).getInt32(1024, true) === 4, 'oversized ring record skipped, next delivered');
check(!rt.ringAvailable(), 'ring drained (no busy loop)');

// 5. Seed path: oversized seed record dropped, the rest delivered.
rt.ring = null;
rt.seedQueue = splitRecords((() => { const a = rec(1005, 'z'.repeat(70000)); const b = rec(7); const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; })());
const m = rt.deviceRead([{ ptr: 1024, len: 65536 }]);
check(m === HEADER && new DataView(rt.memory.buffer).getInt32(1024, true) === 7, 'oversized seed record dropped, next delivered');

// 6. Held Ctrl+V: keyup arriving before the paste is queued behind the keydown.
const keys = [];
const h2 = Object.create(ZanGuiHost.prototype);
h2.push = (kind, x, y, b, code) => keys.push(kind + ':' + code);
h2.sendKey = (vk) => keys.push('4:' + vk);
h2.heldPaste = { vk: 86, m: 1 };
h2.heldPaste.upMods = 1; // what the keyup listener records while the paste is held
h2.releaseHeldPaste();
check(keys.join(',') === '4:86,5:86', 'held paste releases DOWN then UP (' + keys.join(',') + ')');

// 7. RefreshSampler: free-running rAF measures the display, whatever pace the program renders at.
function fakeRaf(periodMs) {
  const q = []; let t = 1000;
  const raf = (cb) => q.push(cb);
  raf.step = (n = 1, jitter = null) => {
    for (let i = 0; i < n && q.length; i++) {
      t += jitter ? jitter(i) : periodMs;
      const batch = q.splice(0, q.length);
      for (const cb of batch) cb(t);
    }
  };
  raf.pending = () => q.length;
  return raf;
}
const r144 = fakeRaf(1000 / 144);
const s144 = new RefreshSampler(r144);
s144.start();
r144.step(100);
check(s144.rateCenti === 14400, '144 Hz panel sampled as 144 Hz (' + s144.rateCenti + ')');
check(!s144.running && r144.pending() === 0, 'sampler stops after its window (no perpetual rAF)');

// The old estimator measured the program's requestFrame pace: 10 ms frames on 144 Hz read ~72 Hz.
// The host now reports the sampler's rate no matter how often the program asks for frames.
const hostR = fakeRaf(1000 / 144);
const h3 = Object.create(ZanGuiHost.prototype);
h3.raf = hostR; h3.refresh = new RefreshSampler(hostR); h3.frameWanted = false;
const frames = []; h3.push = (kind, x, y, b, code) => frames.push(code);
h3.refresh.start();
for (let i = 0; i < 40; i++) { if (i % 2 === 0) h3.requestFrame(); hostR.step(1); } // app renders every other vblank
check(frames.length > 0 && frames[frames.length - 1] === 14400, 'host FRAME carries display rate, not app pace (' + frames[frames.length - 1] + ')');

// Jank: a few doubled frames don't move the median; background gaps (> 50 ms) are ignored.
const rj = fakeRaf(1000 / 60);
const sj = new RefreshSampler(rj);
sj.start();
rj.step(60, (i) => (i % 7 === 3 ? 2000 / 60 : (i === 10 ? 400 : 1000 / 60)));
check(Math.abs(sj.rateCenti - 6000) <= 1, 'jank and hidden gaps filtered (' + sj.rateCenti + ')');

// Restart (resize / visibility): previous rate kept until the new window completes, then replaced.
const rm = fakeRaf(1000 / 60);
const sm = new RefreshSampler(rm);
sm.start(); rm.step(40);
const before = sm.rateCenti;
rm.step(0);
const rm2 = fakeRaf(1000 / 120); sm.raf = rm2;
sm.start(); rm2.step(3);
check(before === 6000 && sm.rateCenti === 6000 && sm.running, 'old rate kept while resampling');
rm2.step(60);
check(sm.rateCenti === 12000, 'moved to 120 Hz monitor -> 120 Hz (' + sm.rateCenti + ')');

// Superseded chain stops; throttled tab (every interval > 50 ms) gives up and keeps the old rate.
const rs = fakeRaf(1000 / 60);
const ss = new RefreshSampler(rs);
ss.start(); rs.step(2); ss.start();
check(rs.pending() === 2, 'restart queues a new chain; old one pending once');
rs.step(1);
check(rs.pending() === 1, 'superseded chain does not re-arm');
const rt2 = fakeRaf(1000);
const st = new RefreshSampler(rt2);
st.rateCenti = 6000; st.start(); rt2.step(200);
check(!st.running && st.rateCenti === 6000 && rt2.pending() === 0, 'throttled tab: sampler gives up, rate kept');
check(medianRateCenti([16.6, 16.7]) === 0, 'too few samples -> 0 (unknown)');

// 8. Wheel DOM listener + Touch/IME/Space/Hash DOM wiring.
{
  const listeners = new Map();
  const imeListeners = new Map();
  let imeFocusCalls = 0;
  let imeBlurCalls = 0;
  const fakeIme = {
    style: {},
    inputMode: 'text',
    value: '',
    setAttribute: () => {},
    addEventListener: (t, fn) => imeListeners.set(t, fn),
    focus: () => { imeFocusCalls++; },
    blur: () => { imeBlurCalls++; },
  };
  const prevWin = globalThis.window, prevDoc = globalThis.document, prevLoc = globalThis.location;
  globalThis.location = { hash: '#/dashboard', pathname: '/app' };
  globalThis.window = { devicePixelRatio: 2, addEventListener: (t, fn) => listeners.set('win:' + t, fn), matchMedia: null };
  globalThis.document = {
    hidden: false, pointerLockElement: null, hasFocus: () => true,
    body: { appendChild: () => {} },
    createElement: (tag) => (tag === 'textarea' ? fakeIme : { style: {}, setAttribute: () => {}, addEventListener: () => {} }),
    addEventListener: () => {},
  };
  const pushed = [];
  const wh = new ZanGuiHost({
    canvas: {
      style: {}, parentElement: globalThis.document.body, setPointerCapture: () => {},
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 300 }),
      addEventListener: (t, fn) => listeners.set(t, fn),
    },
    shared: false,
    devicePixelRatio: 2,
    pushSink: (kind, x, y, button, code, mods, flag, text) => pushed.push({ kind, x, y, button, code, mods, flag, text }),
  });
  wh.attachDom();

  // 8a. Wheel DPR scaling, subpixel accumulation, horizontal button=1.
  const onWheel = listeners.get('wheel');
  const wheelRecs = () => pushed.filter((r) => r.kind === 13);
  onWheel({ clientX: 60, clientY: 120, deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault: () => {} });
  let wr = wheelRecs();
  check(wr.length === 1 && wr[0].x === 100 && wr[0].y === 200 && wr[0].button === 0 && wr[0].code === -240 && wr[0].mods === 0,
    'vertical wheel scaled by dpr (code=-240, button=0, mods=0)');
  pushed.length = 0;
  for (let i = 0; i < 5; i++) {
    onWheel({ clientX: 60, clientY: 120, deltaX: 0, deltaY: 0.25, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault: () => {} });
  }
  wr = wheelRecs();
  const subSum = wr.reduce((acc, r) => acc + r.code, 0);
  check(subSum === -3, 'subpixel trackpad wheel accumulates without loss (sum=' + subSum + ')');
  pushed.length = 0;
  onWheel({ clientX: 60, clientY: 120, deltaX: 50, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault: () => {} });
  wr = wheelRecs();
  check(wr.length === 1 && wr[0].button === 1 && wr[0].code === -120 && wr[0].mods === 0,
    'horizontal wheel uses button=1 without fabricating ModShift');

  // 8b. Touch vs Mouse pointer routing & soft keyboard ime_open lifecycle.
  pushed.length = 0;
  imeFocusCalls = 0; imeBlurCalls = 0;
  listeners.get('pointerdown')({ pointerType: 'touch', pointerId: 7, button: 0, clientX: 30, clientY: 40, preventDefault: () => {} });
  listeners.get('pointermove')({ pointerType: 'touch', pointerId: 7, button: 0, clientX: 35, clientY: 70 });
  listeners.get('pointerup')({ pointerType: 'touch', pointerId: 7, button: 0, clientX: 35, clientY: 70 });
  listeners.get('pointerleave')({ pointerType: 'touch', pointerId: 7, buttons: 0 });
  check(imeFocusCalls === 0, 'touch tap on non-input does NOT focus hidden IME textarea');
  check(pushed.length === 3
    && pushed[0].kind === 2 && pushed[0].code === 7 && pushed[0].flag === 1
    && pushed[1].kind === 1 && pushed[1].code === 7 && pushed[1].flag === 1
    && pushed[2].kind === 3 && pushed[2].code === 7 && pushed[2].flag === 1,
    'touch pointerdown/move/up carry flag=1 and pointerId without trailing pointerleave');

  pushed.length = 0;
  listeners.get('pointercancel')({ pointerType: 'touch', pointerId: 9, clientX: 20, clientY: 30 });
  check(pushed.length === 1 && pushed[0].kind === 3 && pushed[0].code === 9 && pushed[0].flag === 2,
    'touch pointercancel emits EV.UP with flag=2');

  wh.handleOp({ op: 'ime_open', a: 1, b: 1 }); // SoftKeyboardType.Number = 1
  check(wh.imeWanted === true && fakeIme.inputMode === 'numeric' && imeFocusCalls === 1,
    'ime_open(1, Number) sets inputMode=numeric and focuses IME');
  listeners.get('pointerup')({ pointerType: 'touch', pointerId: 7, button: 0, clientX: 35, clientY: 70 });
  check(imeFocusCalls === 2, 'touch pointerup focuses IME inside user gesture when imeWanted');
  wh.handleOp({ op: 'ime_open', a: 0, b: 0 });
  check(wh.imeWanted === false && imeBlurCalls === 1, 'ime_open(0) blurs IME when last pointer was touch');

  // Desktop mouse click focuses IME and ime_open(0) keeps IME focused for keyboard navigation.
  listeners.get('pointerdown')({ pointerType: 'mouse', pointerId: 1, button: 0, clientX: 30, clientY: 40, preventDefault: () => {} });
  check(imeFocusCalls === 3 && pushed[pushed.length - 1].flag === 0 && pushed[pushed.length - 1].code === 0,
    'mouse pointerdown focuses IME immediately with flag=0');
  wh.handleOp({ op: 'ime_open', a: 0, b: 0 });
  check(imeBlurCalls === 1, 'ime_open(0) does NOT blur IME in desktop mouse mode');

  // 8c. Space preventDefault when !imeWanted, allowed when imeWanted; Numpad keyToVk mapping.
  let spacePrevented = 0;
  imeListeners.get('keydown')({ code: 'Space', key: ' ', keyCode: 32, preventDefault: () => { spacePrevented++; } });
  check(spacePrevented === 1, 'Space keydown calls preventDefault when !imeWanted');
  wh.imeWanted = true;
  imeListeners.get('keydown')({ code: 'Space', key: ' ', keyCode: 32, preventDefault: () => { spacePrevented++; } });
  check(spacePrevented === 1, 'Space keydown allows text input when imeWanted');
  check(keyToVk('NumpadAdd', 0) === 107 && keyToVk('NumpadSubtract', 0) === 109 && keyToVk('Equal', 0) === 187,
    'keyToVk maps NumpadAdd/NumpadSubtract/Equal');

  // 8d. Worker-mode initialHash seed & hashchange listener (when pushSink is null).
  const workerListeners = new Map();
  globalThis.window.addEventListener = (t, fn) => workerListeners.set(t, fn);
  const whWorker = new ZanGuiHost({
    canvas: {
      width: 320, height: 200, style: {}, parentElement: globalThis.document.body, setPointerCapture: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }),
      addEventListener: () => {},
    },
    shared: false,
    devicePixelRatio: 1,
    requestAnimationFrame: () => {},
    log: () => {},
  });
  whWorker.attachDom();
  let postedMsg = null;
  whWorker.start({ postMessage: (msg) => { postedMsg = msg; } }, new Uint8Array([0, 97, 115, 109]), { width: 320, height: 200 });
  const seeded = splitRecords(new Uint8Array(postedMsg.seed));
  const hashRec = seeded.find((r) => new DataView(r.buffer, r.byteOffset, r.byteLength).getInt32(0, true) === 1022);
  const hashLen = hashRec ? new DataView(hashRec.buffer, hashRec.byteOffset, hashRec.byteLength).getInt32(28, true) : 0;
  const hashStr = hashRec ? new TextDecoder().decode(hashRec.subarray(HEADER, HEADER + hashLen)) : '';
  check(hashStr === '#/dashboard' && workerListeners.has('hashchange'),
    'Worker start seeds initialHash (#/dashboard) and registers hashchange listener');

  globalThis.window = prevWin; globalThis.document = prevDoc; globalThis.location = prevLoc;
}

// Helper to build a HostVectorBackend binary draw batch for renderer tests.
function buildDrawBatch(buildFn) {
  const bytes = [];
  const u8 = (v) => bytes.push(v & 255);
  const i32 = (v) => {
    const b = new ArrayBuffer(4);
    new DataView(b).setInt32(0, v | 0, true);
    const u = new Uint8Array(b);
    bytes.push(u[0], u[1], u[2], u[3]);
  };
  const str = (s) => {
    const u = enc.encode(s);
    i32(u.length);
    for (let i = 0; i < u.length; i++) bytes.push(u[i]);
  };
  buildFn({ u8, i32, str, raw: (arr) => { for (let i = 0; i < arr.length; i++) bytes.push(arr[i]); } });
  return new Uint8Array(bytes);
}

// 9. presentHtml: nested intersecting SetClip/ResetClip stack & DrawText block ellipsis CSS.
{
  const prevDoc = globalThis.document;
  const makeEl = (tag) => ({
    tag,
    style: { cssText: '' },
    children: [],
    textContent: '',
    setAttribute: () => {},
    appendChild(ch) { this.children.push(ch); },
    replaceChildren(frag) { this.children = [...frag.children]; },
  });
  const fakeRoot = makeEl('div');
  globalThis.document = {
    body: makeEl('body'),
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => makeEl('#frag'),
  };
  const htmlHost = Object.create(ZanGuiHost.prototype);
  htmlHost.domRoot = fakeRoot;
  htmlHost.dpr = 1;
  htmlHost.lastHtmlBuf = null;
  htmlHost.textDecoder = new TextDecoder();
  htmlHost.ensureHtmlRoot = () => fakeRoot;

  const buf = buildDrawBatch(({ u8, i32, str }) => {
    u8(1); i32(0xff102030);                                     // Clear
    u8(2); i32(10); i32(20); i32(100); i32(80);                 // Outer clip [10,20,110,100]
    u8(4); i32(15); i32(25); i32(30); i32(20); i32(0xff112233); // FillRect in outer clip
    u8(2); i32(60); i32(50); i32(100); i32(100);                // Inner clip -> intersected to [60,50,110,100] (50x50)
    u8(15); i32(65); i32(55); i32(40); i32(20); i32(0xffffffff); i32(14); i32(0); str('Ellipsis Text');
    u8(3);                                                      // Pop inner -> restores outer [10,20,110,100]
    u8(4); i32(20); i32(30); i32(25); i32(15); i32(0xff445566); // FillRect still clipped by outer!
    u8(3);                                                      // Pop outer -> unclipped root
    u8(4); i32(2); i32(4); i32(10); i32(10); i32(0xff778899);   // Unclipped FillRect
  });
  htmlHost.presentHtml({ width: 200, height: 150, scale: 100, buf });

  check(fakeRoot.children.length === 4, 'presentHtml preserves sequential z-order across nested clips (4 top nodes)');
  const [outer1, inner, outer2, unclipped] = fakeRoot.children;
  check(outer1.style.cssText.includes('left:10.000px;top:20.000px;width:100.000px;height:80.000px;overflow:hidden;'),
    'outer clip 1 bounds [10,20,100x80]');
  check(inner.style.cssText.includes('left:60.000px;top:50.000px;width:50.000px;height:50.000px;overflow:hidden;'),
    'nested inner clip intersected with outer clip to [60,50,50x50]');
  const span = inner.children[0];
  check(span && span.style.cssText.includes('display:block;')
    && span.style.cssText.includes('width:40.000px;')
    && span.style.cssText.includes('line-height:20.000px;')
    && span.style.cssText.includes('text-overflow:ellipsis;')
    && !span.style.cssText.includes('display:flex'),
    'DrawText uses display:block + line-height + text-overflow:ellipsis');
  check(outer2.style.cssText.includes('left:10.000px;top:20.000px;width:100.000px;height:80.000px;overflow:hidden;')
    && outer2.children.length === 1
    && outer2.children[0].style.cssText.includes('left:10.000px;top:10.000px;'),
    'inner ResetClip restores outer clip bounds and offsets');
  check(!unclipped.style.cssText.includes('overflow:hidden')
    && unclipped.style.cssText.includes('left:2.000px;top:4.000px;'),
    'outer ResetClip returns to unclipped root');

  globalThis.document = prevDoc;
}

// 10. renderDrawBatchToCanvas2D: nested SetClip/ResetClip save/restore stack & DrawImage without offscreenCanvas.
{
  const ops = [];
  let depth = 0;
  const fakeCtx = {
    save() { depth++; ops.push('save:' + depth); },
    restore() { ops.push('restore:' + depth); depth--; },
    setTransform() {},
    beginPath() {},
    rect(x, y, w, h) { ops.push(`rect:${x},${y},${w},${h}`); },
    clip() { ops.push('clip:' + depth); },
    fillRect(x, y, w, h) { ops.push(`fill:${x},${y},${w},${h}@${depth}`); },
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData(img, x, y) { ops.push(`putImg:${img.width}x${img.height}@${x},${y}`); },
  };
  const buf = buildDrawBatch(({ u8, i32, raw }) => {
    u8(1); i32(0xff000000);
    u8(2); i32(0); i32(0); i32(100); i32(100);   // Outer clip (depth 2)
    u8(2); i32(10); i32(10); i32(50); i32(50);   // Inner clip (depth 3, must NOT restore depth 2!)
    u8(4); i32(12); i32(12); i32(10); i32(10); i32(0xffffffff);
    u8(3);                                       // Pop inner -> depth 2 still active
    u8(4); i32(20); i32(20); i32(10); i32(10); i32(0xffffffff);
    u8(16); i32(5); i32(6); i32(20); i32(30); i32(1); i32(1); raw([255, 0, 0, 255]); // iw=1, ih=1 !== w=20, h=30 with offscreenCanvas: null
    u8(3);                                       // Pop outer -> depth 1
  });
  renderDrawBatchToCanvas2D(fakeCtx, buf, 200, 150, { offscreenCanvas: null });
  check(depth === 0, 'Canvas2D ctx.save/restore balanced to 0 (depth=' + depth + ')');
  check(ops.includes('fill:12,12,10,10@3') && ops.includes('fill:20,20,10,10@2'),
    'Canvas2D nested clips preserve parent clip depth on inner SetClip and inner ResetClip');
  check(ops.includes('putImg:1x1@5,6'),
    'Canvas2D DrawImage with offscreenCanvas=null and ih!==h falls back cleanly without TypeError');
}

// 11. presentHtml: in-place DOM reconciliation reuses existing DOM nodes (0 createElement in steady state) and trims removed nodes.
{
  const prevDoc = globalThis.document;
  let creates = 0;
  let cssSets = 0;
  const makeNode = (tag) => {
    creates++;
    let _css = '';
    return {
      tag,
      childNodes: [],
      attrs: {},
      textContent: '',
      style: {
        get cssText() { return _css; },
        set cssText(v) { cssSets++; _css = v; },
      },
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.childNodes.push(c); return c; },
      insertBefore(n, ref) {
        const idx = this.childNodes.indexOf(ref);
        if (idx >= 0) this.childNodes.splice(idx, 0, n);
        else this.childNodes.push(n);
        return n;
      },
      removeChild(c) {
        const idx = this.childNodes.indexOf(c);
        if (idx >= 0) this.childNodes.splice(idx, 1);
        return c;
      },
    };
  };
  const root = makeNode('div');
  globalThis.document = {
    body: makeNode('body'),
    createElement: (t) => makeNode(t),
    createElementNS: (_ns, t) => makeNode(t),
  };
  const hh = Object.create(ZanGuiHost.prototype);
  hh.domRoot = root;
  hh.dpr = 2;
  hh.lastHtmlBuf = null;
  hh.textDecoder = new TextDecoder();
  hh.ensureHtmlRoot = () => root;

  const frame1 = buildDrawBatch(({ u8, i32, str }) => {
    u8(1); i32(0xff101820);
    u8(2); i32(0); i32(0); i32(200); i32(100);
    u8(5); i32(10); i32(12); i32(80); i32(24); i32(6); i32(0xff223344);
    u8(15); i32(16); i32(14); i32(60); i32(20); i32(0xffffffff); i32(13); i32(0); str('Row A');
    u8(18); i32(80); i32(16); i32(16); i32(16); i32(0xff38bdf8); i32(1); i32(2); str('M0 0L24 24Z');
    u8(3);
  });
  const frame2 = buildDrawBatch(({ u8, i32, str }) => {
    u8(1); i32(0xff101820);
    u8(2); i32(0); i32(0); i32(200); i32(100);
    u8(5); i32(10); i32(12); i32(80); i32(24); i32(6); i32(0xff334455); // only hover color changed!
    u8(15); i32(16); i32(14); i32(60); i32(20); i32(0xffffffff); i32(13); i32(0); str('Row A');
    u8(18); i32(80); i32(16); i32(16); i32(16); i32(0xff38bdf8); i32(1); i32(2); str('M0 0L24 24Z');
    u8(3);
  });
  const frame3 = buildDrawBatch(({ u8, i32 }) => {
    u8(1); i32(0xff101820);
    u8(4); i32(4); i32(4); i32(20); i32(20); i32(0xffabcdef); // replaces clip div with 1 unclipped box
  });

  hh.presentHtml({ width: 200, height: 100, scale: 200, buf: frame1 });
  const clipNode1 = root.childNodes[0];
  const boxNode1 = clipNode1.childNodes[0];
  const txtNode1 = clipNode1.childNodes[1];
  const svgNode1 = clipNode1.childNodes[2];
  creates = 0; cssSets = 0;

  hh.presentHtml({ width: 200, height: 100, scale: 200, buf: frame2 });
  check(creates === 0 && root.childNodes[0] === clipNode1
    && clipNode1.childNodes[0] === boxNode1 && clipNode1.childNodes[1] === txtNode1 && clipNode1.childNodes[2] === svgNode1,
    'presentHtml reuses existing DOM & SVG nodes in-place (creates=' + creates + ')');
  check(cssSets === 1, 'presentHtml mutates only the 1 dirty element style.cssText (cssSets=' + cssSets + ')');

  hh.presentHtml({ width: 200, height: 100, scale: 200, buf: frame3 });
  check(root.childNodes.length === 1 && root.childNodes[0].__zk === 'box',
    'presentHtml replaces mismatched node kind and trims surplus children');

  globalThis.document = prevDoc;
}

// 12. Canvas2D: SVG path bytecode cache, ellipsis cache, state stack across SetClip/ResetClip, and clipped DrawImage blit.
{
  let measureCalls = 0;
  let fontWrites = 0;
  let drawImgCalls = 0;
  let _font = '';
  const offCtx = { putImageData() {} };
  const offCanvas = { width: 0, height: 0, getContext: () => offCtx };
  const ctx2 = {
    set font(v) { fontWrites++; _font = v; },
    get font() { return _font; },
    fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '',
    save() {}, restore() {}, setTransform() {}, beginPath() {}, rect() {}, clip() {},
    moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, closePath() {},
    fill() {}, stroke() {}, fillRect() {}, fillText() {},
    measureText: (t) => { measureCalls++; return { width: t.length * 10 }; },
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
    drawImage() { drawImgCalls++; },
  };
  const batch = buildDrawBatch(({ u8, i32, str, raw }) => {
    u8(1); i32(0xff000000);
    u8(15); i32(10); i32(10); i32(50); i32(20); i32(0xffffffff); i32(13); i32(0); str(' VeryLongTruncatedHeader ');
    u8(2); i32(0); i32(0); i32(100); i32(100);
    u8(15); i32(10); i32(30); i32(50); i32(20); i32(0xffffffff); i32(13); i32(0); str(' VeryLongTruncatedHeader ');
    u8(18); i32(10); i32(50); i32(16); i32(16); i32(0xff00ff00); i32(1); i32(1); str('M2 12A10 10 0 1 1 22 12Q12 22 2 12Z');
    u8(16); i32(12); i32(12); i32(1); i32(1); i32(1); i32(1); raw([0, 255, 0, 255]); // clipped 1x1 == 1x1 -> must blit via drawImage!
    u8(3);
    u8(15); i32(10); i32(70); i32(50); i32(20); i32(0xffffffff); i32(13); i32(0); str(' VeryLongTruncatedHeader ');
  });
  renderDrawBatchToCanvas2D(ctx2, batch, 200, 150, { offscreenCanvas: offCanvas });
  check(fontWrites === 1, 'Canvas2D state stack preserves ctx.font across SetClip/ResetClip (fontWrites=' + fontWrites + ')');
  check(drawImgCalls === 1, 'Canvas2D DrawImage inside SetClip uses drawImage via offscreenCanvas so clip applies');
  measureCalls = 0;
  renderDrawBatchToCanvas2D(ctx2, batch, 200, 150, { offscreenCanvas: offCanvas });
  check(measureCalls === 0, 'Canvas2D ellipsis cache hits with 0 measureText calls on steady frame');
}

// 13. Shared ring two-chunk wrap-around integrity (ZanGuiHost.push -> ZanGuiWorkerRuntime.deviceRead).
{
  const rh = new ZanGuiHost({ canvas: { width: 100, height: 100, style: {} }, ringBytes: 256, devicePixelRatio: 1 });
  const rrt = new ZanGuiWorkerRuntime({ post() {}, ring: rh.ringBuf });
  rrt.memory = new WebAssembly.Memory({ initial: 2 });
  let wrapOk = true;
  const dec = new TextDecoder();
  for (let i = 0; i < 40; i++) {
    const msg = `跨界消息-${i}-🌟`;
    const okPush = rh.push(1011, i, -i, 1, 200 + i, 3, 1, msg);
    const readBytes = rrt.deviceRead([{ ptr: 512, len: 4096 }]);
    const dv = new DataView(rrt.memory.buffer, 512, readBytes);
    const plen = dv.getInt32(28, true);
    const got = dec.decode(new Uint8Array(rrt.memory.buffer, 512 + HEADER, plen));
    if (!okPush || dv.getInt32(0, true) !== 1011 || dv.getInt32(4, true) !== i || dv.getInt32(8, true) !== -i || got !== msg) {
      wrapOk = false;
      break;
    }
  }
  check(wrapOk, 'two-chunk SharedArrayBuffer ring wrap-around preserves header and UTF-8 payloads across 40 wraps');
}

if (failed) { console.log(failed + ' failure(s)'); process.exit(1); }
console.log('all passed');
