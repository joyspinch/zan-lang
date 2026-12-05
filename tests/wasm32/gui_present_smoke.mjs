// Headless smoke for the wasm32 GUI host (toolchain/wasm32/web): runs a compiled
// tests/wasm32/gui_present_smoke.zan in a Node worker_thread through the real worker
// runtime and the real page-side ZanGuiHost, with a stub canvas and a setTimeout rAF.
//
//   build/zanc2 tests/wasm32/gui_present_smoke.zan --auto-stdlib --target wasm32 -o smoke.wasm
//   node tests/wasm32/gui_present_smoke.mjs smoke.wasm
// (registered as ctest case_zanc2_wasm32_gui_present_smoke)
//
// Checks: first frame presents full-surface RGBA at the seeded size; a resize re-presents at
// the new size; a key reaches the program through the shared ring; a focus record changes
// the platform focus state; a close
// event ends the run loop and the program exits 0.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', 'toolchain', 'wasm32', 'web');
const { ZanGuiHost } = await import(join(web, 'zan-gui-page.js'));

const wasmPath = process.argv[2];
if (!wasmPath) { console.error('usage: gui_present_smoke.mjs <smoke.wasm>'); process.exit(2); }

const puts = [];
const canvas = { width: 0, height: 0, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }) };
const ctx = { putImageData: (img, x, y) => puts.push({ x, y, w: img.width, h: img.height, len: img.data.length, data: img.data }) };
const stdout = [];
const presents = [];
let exitInfo = null;
let rafCount = 0;

const host = new ZanGuiHost({
  canvas,
  context: ctx,
  devicePixelRatio: 1,
  requestAnimationFrame: (cb) => setTimeout(() => { rafCount++; cb(performance.now()); }, 16),
  log: (stream, text) => { if (stream === 'stdout') stdout.push(text); else console.error('[wasm] ' + text); },
  onPresent: (msg) => presents.push({ width: msg.width, height: msg.height, rects: msg.rects.length }),
  onExit: (code, error) => { exitInfo = { code, error }; },
});
if (!host.shared) { console.error('FAIL: SharedArrayBuffer unavailable in node?'); process.exit(1); }

const worker = new Worker(join(web, 'zan-gui-worker.js'));
worker.on('message', (m) => host.handleMessage(m));
worker.on('error', (e) => { exitInfo = { code: -1, error: String(e && e.stack || e) }; });
host.start(worker, readFileSync(wasmPath), { width: 320, height: 200 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
check(first.width === 320 && first.height === 200, 'first present size ' + first.width + 'x' + first.height);
check(canvas.width === 320 && canvas.height === 200, 'canvas resized to surface');
const full = puts[0];
check(full && full.x === 0 && full.y === 0 && full.w === 320 && full.h === 200 && full.len === 320 * 200 * 4, 'first frame is one full RGBA rect');
let opaque = true;
for (let i = 3; i < full.data.length; i += 4) { if (full.data[i] !== 255) { opaque = false; break; } }
check(opaque, 'presented pixels are opaque');
console.log('ok first frame ' + first.width + 'x' + first.height + ' (' + puts.length + ' rect)');

host.setDeviceSize(400, 260);
await until(() => presents.some((p) => p.width === 400 && p.height === 260), 'present after resize');
console.log('ok resize -> 400x260');

host.push(1, 50, 40);                 // pointer move
host.sendKey(65, 0);                  // 'A' keydown (+ no char: unmodified letters come as text)
host.push(5, 0, 0, 0, 65, 0);         // keyup
await until(() => stdout.includes('key 65'), 'key event in program');
console.log('ok key delivered');

host.push(1003, 0, 0, 0, 0);          // host focus record: window lost focus
host.sendKey(66, 0);                  // 'B' asks the program to report its focus state
await until(() => stdout.includes('focused no'), 'focus record applied');
console.log('ok focus state delivered');

host.push(8);                          // close
await until(() => stdout.includes('loop exited'), 'run loop return after close');
console.log('ok close ended the run loop');
await until(() => exitInfo !== null, 'exit after close');
check(exitInfo.code === 0 && !exitInfo.error, 'clean exit, got ' + JSON.stringify(exitInfo));
console.log('ok exit 0 (rAF ticks served: ' + rafCount + ', presents: ' + presents.length + ')');
await worker.terminate();
console.log('PASS');
