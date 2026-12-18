// The browser suite covers real template cloning and keyed DOM identity.
// This CPU-only case checks the coroutine and request protocol without a network.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const [compiler, output] = process.argv.slice(2);
const source = fileURLToPath(new URL('web_app/Books.zan', import.meta.url));
execFileSync(compiler, [source, '--auto-stdlib', '--target', 'web', '--publish', '-o', output]);
const read = name => readFileSync(join(output, name));
const html = read('index.html').toString();
assert.match(html, /data-zweb-repeat="\d+"/);
assert.match(html, /data-zweb-cell-if="\d+"/);
const {mount} = await import('data:text/javascript;base64,' + read('zan-web.js').toString('base64'));
const root = new EventTarget();
const controls = {};
for (const [, tag, id, attrs] of html.matchAll(/<(button|output) id="(\w+)"([^>]*)>/g)) {
  const el = controls[id] = new EventTarget();
  el.localName = tag;
  el.attributes = Array.from(attrs.matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => ({name, value}));
  el.getAttribute = key => el.attributes.find(a => a.name === key)?.value ?? null;
}
root.querySelectorAll = () => Object.values(controls);
const local = new Map(), session = new Map();
const storage = map => ({
  getItem: key => map.get(key) ?? null,
  setItem: (key, value) => map.set(key, value),
  removeItem: key => map.delete(key),
});
root.defaultView = {
  location: {pathname: '/books/index.html'},
  localStorage: storage(local), sessionStorage: storage(session),
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const click = id => controls[id].dispatchEvent(new Event('click'));
const status = () => controls.status.textContent;
const original = globalThis.fetch;
const pending = [];
globalThis.fetch = (url, options) => new Promise((resolve, reject) => pending.push({url, options, resolve, reject}));
try {
  await mount(root, read('app.wasm'));
  for (const area of ['local', 'session']) {
    click(area);
    await tick();
    assert.equal(controls.stored.textContent, `${area} 卷一📖 200 200 200  200 404`);
    assert.equal(local.size + session.size, 0);
  }
  root.defaultView.localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  click('local');
  await tick();
  assert.equal(controls.stored.textContent, '507');
  click('indexed');
  await tick();
  assert.equal(controls.stored.textContent, '503');
  // Completing a put request does not guarantee a committed transaction.
  // Deliver a late quota abort and check the suspended handler resumes once.
  let transaction;
  root.defaultView.indexedDB = {open(name) {
    assert.equal(name, 'zan-web:/books/:v1');
    const request = {result: {
      transaction(table, mode) {
        assert.equal(table, 'items');
        assert.equal(mode, 'readwrite');
        transaction = {
          objectStore: () => ({put(value, key) {
            assert.deepEqual([key, value], ['图书📚', '卷一📖']);
            return {result: key};
          }}),
        };
        return transaction;
      },
    }};
    queueMicrotask(() => request.onsuccess());
    return request;
  }};
  click('indexed');
  await tick();
  assert.equal(controls.stored.textContent, '503');
  transaction.error = new DOMException('rollback', 'QuotaExceededError');
  transaction.onabort();
  await tick();
  assert.equal(controls.stored.textContent, '507');
  assert.equal(pending.length, 0);
  click('delay');
  assert.equal(status(), 'sleep');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(status(), 'awake');
  click('save');
  click('hold');
  await tick();
  assert.equal(status(), 'waiting');
  const [save, hold] = pending;
  assert.equal(save.url, 'save');
  assert.equal(save.options.method, 'POST');
  assert.equal(new Headers(save.options.headers).get('X-View'), 'books');
  assert.deepEqual(JSON.parse(save.options.body), {Id: 10, Title: '第一本', Favorite: true});
  click('cancel');
  await tick();
  assert.equal(status(), '-1');
  assert.ok(hold.options.signal.aborted);
  assert.ok(!save.options.signal.aborted);
  save.resolve(new Response('bad input', {status: 422}));
  await tick();
  assert.equal(status(), '422');
  hold.resolve(new Response('late'));
  await tick();
  assert.equal(status(), '422');
  click('timeout');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(status(), '-2');
  assert.ok(pending.at(-1).options.signal.aborted);
  click('save');
  await tick();
  pending.at(-1).reject(new TypeError('offline'));
  await tick();
  assert.equal(status(), '0');
  click('save');
  await tick();
  pending.at(-1).resolve(Response.json({Id: 30, Title: '新增', Favorite: false}, {status: 201}));
  await tick();
  assert.equal(status(), '201');
} finally { globalThis.fetch = original; }
console.log('Web async handlers, storage, timers, cancellation, timeout and JSON POST passed');
