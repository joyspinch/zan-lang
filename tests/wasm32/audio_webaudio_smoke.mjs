// Headless smoke for the wasm32 WebAudio backend (AudioDevice.Wasm.zan + the zan-audio section of
// toolchain/wasm32/web/zan-gui-worker.js + zan-audio-worklet.js). Runs a compiled
// tests/wasm32/audio_webaudio_smoke.zan in a Node worker_thread through the real worker runtime;
// this thread stands in for the AudioWorklet and drains the shared PCM ring with the real
// zanAudioPull() at 48 kHz-ish pacing, capturing what it plays.
//
//   node tests/wasm32/audio_webaudio_smoke.mjs <smoke.wasm>
//
// Checks: OPEN arrives with 48000 Hz / 2 ch and a ring; PCM frames arrive as interleaved
// float32 carrying the program's ramp (left = k/100, right = -left, k counting up mod 100);
// STOP pauses and drops the queue (nothing plays while stopped); START resumes; CLOSE arrives
// and the program exits 0. The sleep/delay phases never call Pump and still keep the ring fed.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { zanAudioPull, ZAN_AUDIO_RING_HEADER, ZAN_AUDIO_RING_SLOTS } from '../../toolchain/wasm32/web/zan-audio-worklet.js';

const wasmPath = process.argv[2];
if (!wasmPath) { console.error('usage: audio_webaudio_smoke.mjs <smoke.wasm>'); process.exit(2); }

const stdout = [];
const events = [];
let exitInfo = null;
let ring = null;
let data = null;
let channels = 0;
const captured = [[], []];
let playedWhileStopped = 0;
let stoppedWithQueue = 0;
let sawStop = false;
const marks = {};

const worker = new Worker(new URL('../../toolchain/wasm32/web/zan-gui-worker.js', import.meta.url));
worker.on('message', (m) => {
  if (m.t === 'stdout') { stdout.push(m.text); if (m.text.startsWith('phase ') && ring) marks[m.text] = { w: Atomics.load(ring, 0), u: Atomics.load(ring, 6), t: performance.now() }; }
  else if (m.t === 'stderr') console.error('[wasm] ' + m.text);
  else if (m.t === 'exit') exitInfo = { code: m.code, error: m.error };
  else if (m.t === 'audio') {
    events.push(m.op);
    if (m.op === 'open') {
      ring = new Int32Array(m.ring, 0, ZAN_AUDIO_RING_SLOTS);
      data = new Float32Array(m.ring, ZAN_AUDIO_RING_HEADER);
      channels = m.channels;
      events.push('rate=' + m.sampleRate + ' ch=' + m.channels);
    }
    if (m.op === 'stop') sawStop = true;
  }
});
worker.on('error', (e) => { exitInfo = { code: -1, error: String(e && e.stack || e) }; });
worker.postMessage({ t: 'start', wasm: readFileSync(wasmPath), args: ['smoke.wasm'] });

// Stand-in AudioWorklet: drain 128-frame quanta at 48 kHz. A 10 ms timer can
// tick at 16 ms or later on Windows. Keep fractional frames between callbacks
// and discard missed deadlines instead of draining more than one queue lead.
const outs = [new Float32Array(128), new Float32Array(128)];
let lastPull = performance.now();
let pendingFrames = 0;
const pull = setInterval(() => {
  const now = performance.now();
  const elapsed = now - lastPull;
  lastPull = now;
  if (!ring) return;
  pendingFrames += elapsed * 48;
  const quanta = Math.min(16, Math.floor(pendingFrames / 128));
  pendingFrames %= 128;
  for (let q = 0; q < quanta; q++) {
    const n = zanAudioPull(ring, data, outs, 128);
    if (Atomics.load(ring, 4) === 0) playedWhileStopped += n;
    // Stopped and flush applied => the queue must be empty (STOP drops it). Indices are read
    // before re-checking the flag, so a START + write racing this check cannot fake a failure.
    const w = Atomics.load(ring, 0);
    const r = Atomics.load(ring, 1);
    if (Atomics.load(ring, 4) === 0 && Atomics.load(ring, 5) === 0 && sawStop && ((w - r) | 0) !== 0) stoppedWithQueue++;
    for (let i = 0; i < n; i++) { captured[0].push(outs[0][i]); captured[1].push(outs[1][i]); }
  }
}, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const end = Date.now() + 60000;
while (!exitInfo && Date.now() < end) await sleep(10);
clearInterval(pull);
await worker.terminate();

function fail(msg) {
  console.error('FAIL: ' + msg);
  console.error('stdout: ' + JSON.stringify(stdout));
  console.error('events: ' + JSON.stringify(events));
  if (exitInfo) console.error('exit: ' + JSON.stringify(exitInfo));
  process.exit(1);
}
if (!exitInfo) fail('timed out waiting for exit');
if (exitInfo.code !== 0 || exitInfo.error) fail('program exit ' + JSON.stringify(exitInfo));

const expectOut = ['driver webaudio rate 48000 ch 2', 'pumped some', 'running no pump-after-stop 0', 'restart ok', 'pumped-again some',
  'phase sleep', 'phase delay', 'phase end', 'closed open=no'];
if (JSON.stringify(stdout) !== JSON.stringify(expectOut)) fail('program output');
console.log('ok program output (' + stdout.length + ' lines)');

const wantEvents = ['open', 'rate=48000 ch=2', 'start', 'stop', 'start', 'stop', 'close'];
if (JSON.stringify(events) !== JSON.stringify(wantEvents)) fail('device events ' + JSON.stringify(events));
if (channels !== 2) fail('channels ' + channels);
console.log('ok device events ' + events.join(','));

const frames = captured[0].length;
if (frames < 2048) fail('only ' + frames + ' frames reached the worklet');
let breaks = 0;
for (let i = 0; i < frames; i++) {
  const l = captured[0][i];
  const r = captured[1][i];
  const k = Math.round(l * 100);
  if (k < 0 || k > 99 || Math.abs(l - k / 100) > 1e-6) fail('left sample ' + l + ' at ' + i + ' is not a ramp value');
  if (r !== -l) fail('right sample ' + r + ' != -left ' + l + ' at ' + i);
  if (i > 0) {
    const prev = Math.round(captured[0][i - 1] * 100);
    if (k !== (prev + 1) % 100) breaks++;
  }
}
// The ramp is continuous except where STOP dropped queued frames (one splice per stop/start).
if (breaks > 2) fail(breaks + ' discontinuities in the captured ramp');
console.log('ok ' + frames + ' float32 stereo frames, ramp intact (' + breaks + ' splice at stop/start)');
if (playedWhileStopped !== 0) fail(playedWhileStopped + ' frames played while stopped');
if (stoppedWithQueue !== 0) fail('queue not dropped after STOP (' + stoppedWithQueue + ' checks)');
console.log('ok stop pauses and drops the queue');

// Auto-pump: during Thread.Sleep and Task.Delay(..).Wait() the program never calls Pump, yet the
// ring must keep receiving frames at roughly real time (48 kHz). Without WaitHooks the writes stop
// once the 2048-frame lead is full.
for (const [from, to, what] of [['phase sleep', 'phase delay', 'Thread.Sleep'], ['phase delay', 'phase end', 'Task.Delay().Wait()']]) {
  const a = marks[from];
  const b = marks[to];
  if (!a || !b) fail('missing phase marks ' + from + ' / ' + to);
  const written = (b.w - a.w) | 0;
  const expected = (b.t - a.t) * 48;
  if (written < expected * 0.45) fail(what + ': only ' + written + ' frames written in ' + Math.round(b.t - a.t) + ' ms (expected ~' + Math.round(expected) + ')');
  console.log('ok auto-pump during ' + what + ': ' + written + ' frames in ' + Math.round(b.t - a.t) + ' ms, underrun quanta +' + (b.u - a.u));
}
console.log('PASS');
