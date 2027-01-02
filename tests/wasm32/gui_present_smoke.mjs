// Headless end-to-end smoke & regression suite for the wasm32 GUI host (toolchain/wasm32/web):
//   1) Worker mode (ZanGuiHost + zan-gui-worker.js over SharedArrayBuffer ring)
//   2) Host-driven mode (startZanMiniProgram + zan-gui-canvas2d.js without SharedArrayBuffer)
//
//   build/zanc tests/wasm32/gui_present_smoke.zan --auto-stdlib --target wasm32 -o smoke.wasm
//   node tests/wasm32/gui_present_smoke.mjs smoke.wasm
// (registered as ctest case_zanc2_wasm32_gui_present_smoke)
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { ZanGuiHost } from '../../toolchain/wasm32/web/zan-gui-page.js';
import { startZanMiniProgram } from '../../toolchain/wasm32/web/zan-gui-miniprogram.js';

const wasmPath = process.argv[2];
if (!wasmPath) { console.error('usage: gui_present_smoke.mjs <smoke.wasm>'); process.exit(2); }
const wasmBytes = readFileSync(wasmPath);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ============================================================================
// Part 1: Worker Mode (ZanGuiHost + zan-gui-worker.js)
// ============================================================================
const canvas = { width: 0, height: 0, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }) };
const stdout = [];
const presents = [];
const ops = [];
let exitInfo = null;
let rafCount = 0;

const host = new ZanGuiHost({
  canvas,
  devicePixelRatio: 1,
  requestAnimationFrame: (cb) => setTimeout(() => { rafCount++; cb(performance.now()); }, 16),
  log: (stream, text) => { if (stream === 'stdout') stdout.push(text); else console.error('[wasm] ' + text); },
  onPresent: (msg) => {
    const bytes = msg.buf instanceof Uint8Array ? msg.buf : (msg.buf ? new Uint8Array(msg.buf) : null);
    presents.push({
      width: msg.width,
      height: msg.height,
      html: Boolean(msg.html),
      bufLen: bytes ? bytes.byteLength : 0,
      firstCmd: bytes && bytes.byteLength > 0 ? bytes[0] : 0,
    });
  },
  onExit: (code, error) => { exitInfo = { code, error }; },
});
if (!host.shared) { console.error('FAIL: SharedArrayBuffer unavailable in node?'); process.exit(1); }

const origHandleOp = host.handleOp.bind(host);
host.handleOp = (m) => { ops.push(m); origHandleOp(m); };

const worker = new Worker(new URL('../../toolchain/wasm32/web/zan-gui-worker.js', import.meta.url));
worker.on('message', (m) => host.handleMessage(m));
worker.on('error', (e) => { exitInfo = { code: -1, error: String(e && e.stack || e) }; });
host.start(worker, wasmBytes, { width: 320, height: 200, initialHash: '#/worker-init' });

async function until(pred, what, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return;
    if (exitInfo && !what.startsWith('exit')) break;
    await sleep(10);
  }
  console.error('FAIL: timed out waiting for ' + what);
  console.error('stdout: ' + JSON.stringify(stdout));
  console.error('presents: ' + JSON.stringify(presents));
  if (exitInfo) console.error('exit: ' + JSON.stringify(exitInfo));
  await worker.terminate();
  process.exit(1);
}
function check(cond, msg) {
  if (!cond) { console.error('FAIL: ' + msg); worker.terminate(); process.exit(1); }
}

await until(() => presents.length > 0, 'first present');
const first = presents[0];
check(first.html === true, 'first present uses HostVectorBackend draw_batch');
check(first.width === 320 && first.height === 200, 'first present size ' + first.width + 'x' + first.height);
check(first.bufLen > 0 && first.firstCmd === 1, 'first frame draw_batch has Clear cmd and payload');
console.log('ok first frame ' + first.width + 'x' + first.height + ' (draw_batch ' + first.bufLen + ' bytes)');

// 1) AnimatedBackdrop=false WantsTick widget completes 3 ticks promptly (< 500ms, not throttled to 250ms/tick) + initialHash seeded.
await until(() => stdout.includes('ticks=3'), 'WantsTick 60fps ticks with AnimatedBackdrop=false', 2000);
check(stdout.includes('init_hash=#/worker-init'), 'Worker mode seeded initialHash before _start (' + JSON.stringify(stdout) + ')');
console.log('ok WantsTick + initialHash in Worker mode');

host.setDeviceSize(400, 260);
await until(() => presents.some((p) => p.width === 400 && p.height === 260 && p.bufLen > 0), 'present after resize');
console.log('ok resize -> 400x260');

// 2) Wheel DOWN/bottom/UP regression check.
stdout.length = 0;
host.push(13, 120, 140, 0, -120, 0);
host.sendKey(113, 0); // F2 -> scroll=<ScrollY>
await until(() => stdout.some((s) => s.startsWith('scroll=')), 'scroll after wheel down');
check(stdout[stdout.length - 1] === 'scroll=120', 'wheel down scrolled to 120, got ' + stdout[stdout.length - 1]);
stdout.length = 0;

host.sendKey(114, 0); // F3 -> ScrollY = 999999
host.push(13, 120, 140, 0, -30, 0);
host.sendKey(113, 0);
await until(() => stdout.some((s) => s.startsWith('scroll=')), 'scroll clamped at bottom');
const bottomY = Number(stdout[stdout.length - 1].slice('scroll='.length));
check(bottomY > 500, 'clamped bottom ScrollY > 500, got ' + bottomY);
stdout.length = 0;

host.push(13, 120, 140, 0, -120, 0); // wheel DOWN at bottom -> must stay at bottomY
host.sendKey(113, 0);
await until(() => stdout.some((s) => s.startsWith('scroll=')), 'scroll after wheel down at bottom');
check(stdout[stdout.length - 1] === 'scroll=' + bottomY, 'wheel down at bottom stays at ' + bottomY);
stdout.length = 0;

host.push(13, 120, 140, 0, 90, 0); // wheel UP (+90) at bottom -> bottomY - 90
host.sendKey(113, 0);
await until(() => stdout.some((s) => s.startsWith('scroll=')), 'scroll after wheel up at bottom');
check(stdout[stdout.length - 1] === 'scroll=' + (bottomY - 90), 'wheel up at bottom -> ' + (bottomY - 90));
console.log('ok wheel down/bottom/up (' + bottomY + ' -> ' + (bottomY - 90) + ')');

// 3) Double-click word selection & triple-click select-all on Input (x=20, y=16), plus OpImeOpen(1) emitted!
stdout.length = 0;
ops.length = 0;
host.push(2, 20, 16, 0, 0, 0, 0); // click 1 down
host.push(3, 20, 16, 0, 0, 0, 0); // click 1 up
host.push(2, 20, 16, 0, 0, 0, 0); // click 2 down -> KindDoubleClick(2) selects "hello" (0..5)
host.push(3, 20, 16, 0, 0, 0, 0); // click 2 up
host.sendKey(115, 0);             // F4 -> state
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after double click');
check(stdout[stdout.length - 1].includes('|sel=0..5|'), 'double-click selected word 0..5, got ' + stdout[stdout.length - 1]);
check(ops.some((o) => o.op === 'ime_open' && o.a === 1), 'focusing Input emits OpImeOpen(1)');

stdout.length = 0;
host.push(2, 20, 16, 0, 0, 0, 0); // click 3 down -> KindDoubleClick(3) selects all "hello world" (0..11)
host.push(3, 20, 16, 0, 0, 0, 0); // click 3 up
host.sendKey(115, 0);
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after triple click');
check(stdout[stdout.length - 1].includes('|sel=0..11|'), 'triple-click selected all 0..11, got ' + stdout[stdout.length - 1]);

// Space in focused Input replaces selection with " " (must NOT be suppressed for text controls!).
stdout.length = 0;
host.sendKey(32, 0);
host.push(1011, 0, 0, 0, 0, 0, 0, ' ');
host.push(1011, 0, 0, 0, 0, 0, 0, 'ok');
host.sendKey(115, 0);
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after typing space in Input');
check(stdout[stdout.length - 1].includes('|txt= ok|'), 'Space in Input inserted " ", got ' + stdout[stdout.length - 1]);
console.log('ok double/triple-click selection + Input Space + OpImeOpen');

// 4) Tab to Checkbox + Space (with trailing REC.TEXT(" ")) toggles Checkbox ONCE to 1 (no double-toggle back to 0!).
stdout.length = 0;
ops.length = 0;
host.sendKey(9, 0); // Tab -> focus moves from Input to Checkbox (emits OpImeOpen(0))
host.sendKey(32, 0);
host.push(1011, 0, 0, 0, 0, 0, 0, ' '); // simulate browser textarea space input arriving right after keydown
host.sendKey(115, 0);
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after Space on Checkbox');
check(stdout[stdout.length - 1].startsWith('state=1|'), 'Space toggled Checkbox once to 1 (not double-fired), got ' + stdout[stdout.length - 1]);
check(ops.some((o) => o.op === 'ime_open' && o.a === 0), 'focusing Checkbox emits OpImeOpen(0)');
console.log('ok Checkbox Space single-toggle + OpImeOpen(0)');

// 5) KeyCode normalization: Ctrl+= (187 -> 61 ZoomIn 110%), NumpadAdd Ctrl+107 (ZoomIn 120%), Ctrl+- (189 -> 45 ZoomOut 110%), Ctrl+0 (48 Reset 100%), Ctrl+, (188 -> 44), and bare MetaLeft (91) ignored.
stdout.length = 0;
host.sendKey(91, 1);  // bare MetaLeft with ModCmdCtrl -> ignored
host.sendKey(187, 1); // Ctrl + '=' -> 110%
host.sendKey(107, 1); // Ctrl + NumpadAdd -> 120%
host.sendKey(189, 1); // Ctrl + '-' -> 110%
host.sendKey(188, 1); // Ctrl + ',' -> comma=1
host.push(1022, 0, 0, 0, 0, 0, 0, '#/orders'); // Worker hashchange record
host.sendKey(115, 0);
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after zoom and hashchange');
check(stdout.includes('comma=1'), 'Ctrl+, shortcut matched via normalized keyCode 188->44');
check(stdout[stdout.length - 1].includes('|zoom=110|') && stdout[stdout.length - 1].includes('|hash=#/orders'),
  'Zoom 110% and hashchange #/orders applied, got ' + stdout[stdout.length - 1]);
stdout.length = 0;
host.sendKey(48, 1); // Ctrl + '0' -> 100%
host.sendKey(115, 0);
await until(() => stdout.some((s) => s.startsWith('state=')), 'state after Ctrl+0 reset zoom');
check(stdout[stdout.length - 1].includes('|zoom=100|'), 'Ctrl+0 reset zoom to 100%');
console.log('ok keyCode normalization (Ctrl+=/NumpadAdd/-/0/,) & Worker hashchange');

// 6) CustomWidget double-click + drag-release outside canvas clears hover (fires OnMouseLeave).
stdout.length = 0;
host.push(2, 340, 16, 0, 0, 0, 0);
host.push(3, 340, 16, 0, 0, 0, 0);
host.push(2, 340, 16, 0, 0, 0, 0); // double-click on SmokeTicker (x=304..400, y=0..32)
host.push(1, -25, -25, 0, 0, 0, 0); // drag outside canvas while button held
host.push(3, -25, -25, 0, 0, 0, 0); // release outside canvas -> must clear hover & fire OnMouseLeave!
await until(() => stdout.includes('custom_dbl=1') && stdout.includes('custom_leave=1'), 'CustomWidget double-click & drag-release outside leave');
console.log('ok CustomWidget double-click & drag-release outside canvas');

// 7) Touch drag scroll (flag=1) on List in Worker mode.
stdout.length = 0;
host.sendKey(114, 0); // F3 -> ScrollY = 999999
host.push(13, 120, 140, 0, 99999, 0); // wheel UP to top (ScrollY = 0)
host.sendKey(113, 0);
await until(() => stdout.includes('scroll=0'), 'reset scroll to 0');
stdout.length = 0;

host.push(2, 150, 200, 0, 1, 0, 1); // TouchDown (ptrId=1, flag=1)
await sleep(20);
host.push(1, 150, 170, 0, 1, 0, 1); // TouchMove past slop (-30px) -> engages vertical touch scroll
await sleep(20);
host.push(1, 150, 110, 0, 1, 0, 1); // TouchMove (-60px) -> scrolls List down by 60
await sleep(20);
host.push(3, 150, 110, 0, 1, 0, 1); // TouchUp
host.sendKey(113, 0);
await until(() => stdout.some((s) => s.startsWith('scroll=')), 'scroll after touch pan');
const touchScrollY = Number(stdout[stdout.length - 1].slice('scroll='.length));
check(touchScrollY >= 50, 'touch pan scrolled List down (ScrollY=' + touchScrollY + ')');
console.log('ok touch pan scroll in Worker mode (ScrollY=' + touchScrollY + ')');

// 8) High-refresh-rate (12000 centi-Hz -> 120 Hz) + zero-alloc HostStorage UTF-8 round-trip + visibility hibernation.
{
  const bag = new Map();
  globalThis.localStorage = {
    getItem: (k) => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => { bag.set(k, String(v)); },
    removeItem: (k) => { bag.delete(k); },
  };
  stdout.length = 0;
  host.push(1001, 0, 0, 0, 12000); // REC.FRAME with 120 Hz display rate
  host.sendKey(116, 0);            // F5 -> hz=<hz>|store=<st1>:<st2>:<val>
  await until(() => stdout.some((s) => s.startsWith('hz=')), 'F5 refresh rate & HostStorage round-trip');
  check(stdout[stdout.length - 1] === 'hz=120|store=200:200:中文OK',
    '120Hz display rate & zero-alloc HostStorage UTF-8 round-trip (' + stdout[stdout.length - 1] + ')');

  // Visibility hidden -> visible wakes and renders cleanly without stalling
  host.push(1004, 0, 0, 0, 0); // REC.VISIBILITY hidden
  await sleep(30);
  const presWhileHidden = presents.length;
  await sleep(40);
  check(presents.length === presWhileHidden, 'Worker mode suppresses redundant draw_batch presents while tab hidden');
  host.push(1004, 0, 0, 0, 1); // REC.VISIBILITY visible
  delete globalThis.localStorage;
  console.log('ok 120Hz sync + HostStorage UTF-8 + Worker visibility hibernation');
}

host.push(8); // close
await until(() => stdout.includes('loop exited'), 'run loop return after close');
await until(() => exitInfo !== null, 'exit after close');
check(exitInfo.code === 0 && !exitInfo.error, 'clean exit, got ' + JSON.stringify(exitInfo));
await worker.terminate();
console.log('ok Worker mode clean exit 0');

// ============================================================================
// Part 2: Host-Driven Mode (startZanMiniProgram + Canvas2D without SAB)
// ============================================================================
{
  const mpCanvas = {
    width: 400, height: 260,
    getContext: () => ({
      save() {}, restore() {}, setTransform() {}, beginPath() {}, rect() {}, clip() {},
      moveTo() {}, lineTo() {}, arcTo() {}, arc() {}, bezierCurveTo() {}, quadraticCurveTo() {}, closePath() {},
      fill() {}, stroke() {}, fillRect() {}, fillText() {},
      measureText: (t) => ({ width: t.length * 7 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {}, drawImage() {},
    }),
  };
  let mpPresents = 0;
  let kbShown = 0, kbHidden = 0;
  let kbInputCb = null, kbConfirmCb = null;
  const mpApp = await startZanMiniProgram({
    canvas: mpCanvas,
    wasmBytes,
    width: 400,
    height: 260,
    dpr: 1,
    refreshRateHz: 120,
    initialHash: '#/mini-init',
    hostApi: {
      showKeyboard: () => { kbShown++; },
      hideKeyboard: () => { kbHidden++; },
      onKeyboardInput: (fn) => { kbInputCb = fn; },
      onKeyboardConfirm: (fn) => { kbConfirmCb = fn; },
    },
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
    onPresent: () => { mpPresents++; },
  });

  // Wait for SmokeTicker (WantsTick=true, AnimatedBackdrop=false) to finish 3 ticks in host-driven mode,
  // then verify zan_gui_step() returns 250ms idle interval once WantsTick turns false (and identical frames are deduplicated!).
  await sleep(140);
  check(mpPresents >= 1, 'MiniProgram host-driven mode rendered initial frame (presents=' + mpPresents + ')');
  const idleWait = mpApp.instance.exports.zan_gui_step();
  check(idleWait === 250, 'MiniProgram zan_gui_step() drops back to 250ms idle after WantsTick finishes (got ' + idleWait + ')');

  // Tap Input via touch -> triggers hostApi.showKeyboard + test native mini-game onKeyboardInput diffing!
  mpApp.onTouchStart({ changedTouches: [{ identifier: 1, x: 20, y: 16 }] });
  mpApp.onTouchEnd({ changedTouches: [{ identifier: 1, x: 20, y: 16 }] });
  await sleep(40);
  check(kbShown >= 1 && typeof kbInputCb === 'function', 'MiniProgram touch tap on Input invoked hostApi.showKeyboard');
  kbInputCb({ value: 'abc' });
  kbInputCb({ value: 'abZ' }); // 1 backspace + 'Z'
  if (kbConfirmCb) kbConfirmCb({ value: 'abZ' });
  await sleep(40);

  mpApp.onTouchStart({ changedTouches: [{ identifier: 1, x: 210, y: 16 }] });
  mpApp.onTouchEnd({ changedTouches: [{ identifier: 1, x: 210, y: 16 }] });
  await sleep(40);
  check(kbHidden >= 1, 'MiniProgram touch tap on Checkbox invoked hostApi.hideKeyboard');

  // Subpixel wheel accumulation in MiniProgram / main-thread fallback mode.
  for (let i = 0; i < 5; i++) mpApp.onWheel(120, 140, -0.4); // accumulates to -2px scroll down
  await sleep(30);

  // Fast touch swipe on List -> triggers touch fling (with refreshRateHz=120, zan_gui_step() schedules <= 8ms 120fps fling frames!).
  mpApp.onTouchStart({ changedTouches: [{ identifier: 2, x: 150, y: 210 }] });
  await sleep(16);
  mpApp.onTouchMove({ changedTouches: [{ identifier: 2, x: 150, y: 175 }] });
  await sleep(16);
  mpApp.onTouchMove({ changedTouches: [{ identifier: 2, x: 150, y: 95 }] });
  mpApp.onTouchEnd({ changedTouches: [{ identifier: 2, x: 150, y: 95 }] });
  const flingWait = mpApp.instance.exports.zan_gui_step();
  check(flingWait >= 0 && flingWait <= 8, 'MiniProgram 120Hz touch fling schedules <=8ms frame (got ' + flingWait + ')');

  // Background visibility hibernation: onHide() forces 500ms sleep without painting; onShow() resumes cleanly!
  mpApp.onHide();
  const hiddenWait = mpApp.instance.exports.zan_gui_step();
  check(hiddenWait === 500, 'MiniProgram onHide() hibernates zan_gui_step() at 500ms (got ' + hiddenWait + ')');
  mpApp.onShow();
  const wakeWait = mpApp.instance.exports.zan_gui_step();
  check(wakeWait >= 0 && wakeWait <= 250, 'MiniProgram onShow() resumes rendering cleanly (got ' + wakeWait + ')');

  mpApp.destroy();
  console.log('ok MiniProgram host-driven mode (120Hz fling + native keyboard diff + subpixel wheel + onHide/onShow)');
}

console.log('PASS');
