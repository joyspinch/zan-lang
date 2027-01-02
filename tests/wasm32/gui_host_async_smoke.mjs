// End-to-end test for single-threaded wasm32 GUI host hardening:
//   1. Concurrent out-of-order async HTTP (fetch + AbortController)
//   2. HTTP cancellation (status -1, signal.aborted === true) & timeout (status -2)
//   3. Persistent KV storage (local & session, UTF-8 Chinese values, 404 after remove)
//   4. URL hash routing sync (initialHash -> REC.HASH_CHANGE, OP.SET_HASH -> onSetHash)
//   5. Wasm trap crash isolation (onCrash fires without killing host) + hot restart()
//      preserving persisted local storage across restarts.
//
// Usage: node tests/wasm32/gui_host_async_smoke.mjs <compiled.wasm>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startZanMiniProgram } from '../../toolchain/wasm32/web/zan-gui-miniprogram.js';

const wasmPath = process.argv[2];
if (!wasmPath) {
  console.error('usage: gui_host_async_smoke.mjs <compiled.wasm>');
  process.exit(2);
}

const wasmBytes = readFileSync(wasmPath);
const reports = [];
const httpOrder = [];
const setHashes = [];
let hangAborted = false;
let fastReqMeta = null;
const crashes = [];

const localMap = new Map();
const sessionMap = new Map();
const makeBag = (m) => ({
  getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => { m.set(k, String(v)); },
  removeItem: (k) => { m.delete(k); },
});

const mockFetch = (url, init = {}) => new Promise((resolve, reject) => {
  if (url.endsWith('/slow')) {
    const t = setTimeout(() => resolve({ status: 200, text: async () => 'slow-ok' }), 90);
    if (init.signal) init.signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
    return;
  }
  if (url.endsWith('/fast')) {
    fastReqMeta = { method: init.method, headers: init.headers, body: init.body };
    setTimeout(() => resolve({ status: 201, text: async () => 'fast-ok' }), 10);
    return;
  }
  if (url.endsWith('/hang')) {
    if (init.signal && init.signal.aborted) { hangAborted = true; reject(new Error('aborted')); return; }
    if (init.signal) init.signal.addEventListener('abort', () => { hangAborted = true; reject(new Error('aborted')); });
    return;
  }
  if (url.endsWith('/timeout')) {
    if (init.signal) init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    return;
  }
  resolve({ status: 404, text: async () => 'missing' });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(pred, label, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) return;
    await sleep(10);
  }
  throw new Error(`Timed out waiting for ${label}. reports=${JSON.stringify(reports)}`);
}

const app = await startZanMiniProgram({
  wasmBytes,
  width: 320,
  height: 200,
  dpr: 1,
  initialHash: '#/boot',
  fetch: mockFetch,
  storage: { local: makeBag(localMap), session: makeBag(sessionMap) },
  renderDrawBatch: () => {},
  onSetHash: (h) => setHashes.push(h),
  onTitle: (msg) => {
    reports.push(msg);
    if (msg.startsWith('http:')) httpOrder.push(msg);
  },
  onCrash: (err) => crashes.push(err),
});

// 1. Verify initial hash + outbound setHash + concurrent out-of-order HTTP + cancel + timeout + KV storage
await until(() =>
  reports.includes('hash:#/boot') &&
  reports.includes('http:1:200:slow-ok') &&
  reports.includes('http:2:201:fast-ok') &&
  reports.includes('http:3:-1:') &&
  reports.includes('http:4:-2:') &&
  reports.includes('kv:101:200:') &&
  reports.includes('kv:102:200:深色模式') &&
  reports.includes('kv:103:200:') &&
  reports.includes('kv:104:200:orders') &&
  reports.includes('kv:105:200:') &&
  reports.includes('kv:106:404:'),
  'initial async HTTP + KV + hash assertions'
);

assert.equal(setHashes[0], '#/orders?id=42', 'OP.SET_HASH forwarded to host');
assert.equal(fastReqMeta.method, 'POST', 'POST method preserved');
assert.equal(fastReqMeta.headers['X-Test'], 'yes', 'custom header preserved');
assert.equal(fastReqMeta.body, 'hello', 'POST body preserved');
assert.equal(hangAborted, true, 'OP.HTTP_CANCEL aborted fetch AbortController');
assert.ok(
  httpOrder.indexOf('http:2:201:fast-ok') < httpOrder.indexOf('http:1:200:slow-ok'),
  `expected fast req #2 before slow req #1, got ${JSON.stringify(httpOrder)}`
);
console.log('ok concurrent out-of-order HTTP + cancel + timeout + UTF-8 KV + hash routing');

// 2. Trigger intentional Wasm division-by-zero trap ('X' = 88) and verify crash isolation
app.onKeyDown(88, 0);
await until(() => crashes.length === 1, 'crash isolation callback');
assert.equal(app.isCrashed(), true, 'app reports crashed state');
console.log('ok Wasm trap isolated cleanly: ' + crashes[0].message);

// 3. Hot restart() without re-fetching Wasm, verify fresh instance reads persisted local storage ('R' = 82)
await app.restart();
assert.equal(app.isCrashed(), false, 'app recovered after hot restart');
app.onKeyDown(82, 0);
await until(() => reports.includes('kv:201:200:深色模式'), 'persisted local KV after hot restart');
console.log('ok hot restart() recovered cleanly and preserved localStorage');

app.destroy();
console.log('PASS');
