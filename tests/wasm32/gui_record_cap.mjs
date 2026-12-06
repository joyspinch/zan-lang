// Pure unit test for the wasm32 GUI host record stream (toolchain/wasm32/web), no wasm needed:
//  - the page caps a record's text payload so one record always fits the program's 64 KiB read
//    buffer (an oversized paste used to stall the stream and busy-loop poll_oneoff);
//  - the worker splits the no-SharedArrayBuffer seed into records and skips a record that can
//    never fit instead of returning 0 forever;
//  - a held Ctrl+V keydown is delivered before its keyup;
//  - the refresh rate comes from a free-running rAF sampler, not from the program's own frame pace.
//   node tests/wasm32/gui_record_cap.mjs   (registered as ctest case_wasm32_gui_record_cap)
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', 'toolchain', 'wasm32', 'web');
const { ZanGuiHost, capRecordPayload, MAX_RECORD_BYTES, RefreshSampler, medianRateCenti } = await import(join(web, 'zan-gui-page.js'));
const { ZanGuiWorkerRuntime, splitRecords } = await import(join(web, 'zan-gui-worker.js'));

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

if (failed) { console.log(failed + ' failure(s)'); process.exit(1); }
console.log('all passed');
