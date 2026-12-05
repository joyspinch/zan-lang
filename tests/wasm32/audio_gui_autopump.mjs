// Headless check that a wasm32 GUI app keeps WebAudio fed without ever calling Pump: runs a
// compiled tests/wasm32/audio_gui_autopump.zan through the real worker runtime and the real
// page-side ZanGuiHost (stub canvas, setTimeout rAF); this thread drains the PCM ring with the
// real zanAudioPull() at ~48 kHz. The app sits idle in App.Run (no input, no animation), so the
// only thing that can refill the ring is the WaitHooks pump inside the GUI event wait.
//
//   node tests/wasm32/audio_gui_autopump.mjs <app.wasm>
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', 'toolchain', 'wasm32', 'web');
const { ZanGuiHost } = await import(join(web, 'zan-gui-page.js'));
const { zanAudioPull, ZAN_AUDIO_RING_HEADER, ZAN_AUDIO_RING_SLOTS } = await import(join(web, 'zan-audio-worklet.js'));

const wasmPath = process.argv[2];
if (!wasmPath) { console.error('usage: audio_gui_autopump.mjs <app.wasm>'); process.exit(2); }

const stdout = [];
const audioOps = [];
let presents = 0;
let exitInfo = null;
let ring = null;
let data = null;

const canvas = { width: 0, height: 0, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }) };
const host = new ZanGuiHost({
  canvas,
  context: { putImageData: () => {} },
  devicePixelRatio: 1,
  requestAnimationFrame: (cb) => setTimeout(() => cb(performance.now()), 16),
  log: (stream, text) => { if (stream === 'stdout') stdout.push(text); else if (!text.startsWith('zan-audio:')) console.error('[wasm] ' + text); },
  onPresent: () => { presents++; },
  onExit: (code, error) => { exitInfo = { code, error }; },
});
if (!host.shared) { console.error('FAIL: SharedArrayBuffer unavailable in node?'); process.exit(1); }

const worker = new Worker(join(web, 'zan-gui-worker.js'));
worker.on('message', (m) => {
  if (m.t === 'audio') {
    audioOps.push(m.op);
    if (m.op === 'open') { ring = new Int32Array(m.ring, 0, ZAN_AUDIO_RING_SLOTS); data = new Float32Array(m.ring, ZAN_AUDIO_RING_HEADER); }
  }
  host.handleMessage(m); // real page routing (no AudioContext in node: ZanAudioOutput just logs)
});
worker.on('error', (e) => { exitInfo = { code: -1, error: String(e && e.stack || e) }; });
host.start(worker, readFileSync(wasmPath), { width: 320, height: 200 });

const outs = [new Float32Array(128), new Float32Array(128)];
let pulled = 0;
const pull = setInterval(() => {
  if (!ring) return;
  for (let q = 0; q < 4; q++) pulled += zanAudioPull(ring, data, outs, 128);
}, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fail(msg) {
  console.error('FAIL: ' + msg);
  console.error('stdout: ' + JSON.stringify(stdout) + ' audio: ' + JSON.stringify(audioOps));
  if (exitInfo) console.error('exit: ' + JSON.stringify(exitInfo));
  clearInterval(pull);
  await worker.terminate();
  process.exit(1);
}
async function until(pred, what, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (pred()) return; if (exitInfo) break; await sleep(10); }
  if (!pred()) await fail('timed out waiting for ' + what);
}

await until(() => stdout.includes('audio webaudio'), 'audio started');
await until(() => presents > 0, 'first present');
console.log('ok app up, audio driver webaudio');

// Let the UI go idle, then measure a quiet window with no input at all.
await sleep(300);
const w0 = Atomics.load(ring, 0);
const u0 = Atomics.load(ring, 6);
const t0 = performance.now();
await sleep(1500);
const written = (Atomics.load(ring, 0) - w0) | 0;
const dt = performance.now() - t0;
const underruns = Atomics.load(ring, 6) - u0;
const expected = dt * 48;
if (written < expected * 0.6) await fail('idle GUI wrote only ' + written + ' frames in ' + Math.round(dt) + ' ms (expected ~' + Math.round(expected) + ')');
console.log('ok idle GUI kept audio fed: ' + written + ' frames in ' + Math.round(dt) + ' ms, underrun quanta +' + underruns);

host.push(8); // close
await until(() => exitInfo !== null, 'exit after close');
clearInterval(pull);
if (exitInfo.code !== 0 || exitInfo.error) await fail('exit ' + JSON.stringify(exitInfo));
if (!stdout.includes('loop exited') || !stdout.includes('audio closed')) await fail('missing shutdown lines');
if (audioOps[audioOps.length - 1] !== 'close') await fail('device not closed: ' + JSON.stringify(audioOps));
console.log('ok close ended the loop and closed the device (' + pulled + ' frames played)');
await worker.terminate();
console.log('PASS');
