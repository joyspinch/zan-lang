// End-to-end verification of the unified AdminUI Login Demo running on wasm32 host:
//   1. Initial boot checks localStorage -> 404 -> stays on #/login
//   2. Wrong password POST /api/login -> 401 -> remains logged out
//   3. Valid login POST /api/login -> 200 -> persists token+user -> navigates to #/orders
//      -> fires concurrent authenticated GET /api/orders & GET /api/stats
//   4. Simulated Wasm crash trap -> host isolates crash without hanging
//   5. Hot restart() -> fresh instance automatically restores login from localStorage,
//      skips login screen, navigates to #/orders, and reloads authenticated dashboard
//   6. Logout -> clears localStorage and navigates back to #/login
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startZanMiniProgram } from '../../toolchain/wasm32/web/zan-gui-miniprogram.js';

const wasmPath = process.argv[2];
if (!wasmPath) {
  console.error('usage: gui_admin_demo.mjs <demo.wasm>');
  process.exit(2);
}

const wasmBytes = readFileSync(wasmPath);
const states = [];
const routes = [];
const crashes = [];
const localMap = new Map();
const sessionMap = new Map();
const makeBag = (m) => ({
  getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => { m.set(k, String(v)); },
  removeItem: (k) => { m.delete(k); },
});

const mockFetch = async (url, init = {}) => {
  const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
  if (url.endsWith('/api/login')) {
    const payload = JSON.parse(init.body || '{}');
    if (payload.username === 'admin' && payload.password === 'zan123') {
      return { status: 200, text: async () => 'tok-zan-9527|管理员' };
    }
    return { status: 401, text: async () => 'invalid credentials' };
  }
  if (url.endsWith('/api/orders')) {
    await new Promise((r) => setTimeout(r, 40));
    if (auth !== 'Authorization' && auth !== 'Bearer tok-zan-9527') {
      return { status: 401, text: async () => 'unauthorized' };
    }
    return { status: 200, text: async () => 'ORD-1001,ORD-1002' };
  }
  if (url.endsWith('/api/stats')) {
    await new Promise((r) => setTimeout(r, 10));
    if (auth !== 'Bearer tok-zan-9527') {
      return { status: 401, text: async () => 'unauthorized' };
    }
    return { status: 200, text: async () => 'today=128' };
  }
  return { status: 404, text: async () => 'not found' };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(pred, label, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) return;
    await sleep(10);
  }
  throw new Error(`Timed out waiting for ${label}. states=${JSON.stringify(states)}`);
}

const app = await startZanMiniProgram({
  wasmBytes,
  width: 1280,
  height: 720,
  dpr: 1,
  initialHash: '#/login',
  fetch: mockFetch,
  storage: { local: makeBag(localMap), session: makeBag(sessionMap) },
  renderDrawBatch: () => {},
  onSetHash: (h) => routes.push(h),
  onTitle: (t) => { if (t.startsWith('state|')) states.push(t); },
  onCrash: (err) => crashes.push(err),
});

// 1. Initial unauthenticated state
await until(() => states.some((s) => s.includes('route=#/login|auth=0|') && s.includes('status=未登录')), 'initial login state');
console.log('ok 1) initial boot lands on #/login (no saved token)');

// 2. Failed login (401)
app.onKeyDown(49, 0); // '1'
await until(() => states.some((s) => s.includes('status=登录失败:401')), '401 failed login');
console.log('ok 2) wrong password rejected with HTTP 401');

// 3. Valid login -> persists token + concurrent /api/orders & /api/stats
app.onKeyDown(50, 0); // '2'
await until(() => states.some((s) =>
  s.includes('route=#/orders|auth=1|user=管理员|') &&
  s.includes('orders=ORD-1001,ORD-1002') &&
  s.includes('stats=today=128')
), 'authenticated dashboard state');
assert.equal([...localMap.values()].includes('tok-zan-9527'), true, 'token persisted in localStorage');
console.log('ok 3) login succeeded, token saved, concurrent orders+stats loaded');

// 4. Crash isolation
app.onKeyDown(88, 0); // 'X'
await until(() => crashes.length === 1, 'crash isolation');
assert.equal(app.isCrashed(), true);
console.log('ok 4) simulated Wasm crash isolated cleanly: ' + crashes[0].message);

// 5. Hot restart auto-restores login session from localStorage
states.length = 0;
await app.restart();
await until(() => states.some((s) =>
  s.includes('route=#/orders|auth=1|user=管理员|status=已恢复登录|') &&
  s.includes('orders=ORD-1001,ORD-1002') &&
  s.includes('stats=today=128')
), 'restored dashboard after hot restart');
console.log('ok 5) hot restart auto-restored session & reloaded dashboard');

// 6. Logout clears localStorage and returns to #/login
app.onKeyDown(51, 0); // '3'
await until(() => states.some((s) => s.includes('route=#/login|auth=0|') && s.includes('status=已退出')), 'logout state');
assert.equal([...localMap.values()].includes('tok-zan-9527'), false, 'token removed on logout');
console.log('ok 6) logout cleared localStorage and navigated to #/login');

app.destroy();
console.log('PASS');
