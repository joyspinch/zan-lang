// Exercise the published JS and real WASM together under Node, without a
// browser installation. Only the DOM surface of this fixed fixture is mocked.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';

const [compiler, dest] = process.argv.slice(2);
mkdirSync(dirname(dest), {recursive: true});
const src = fileURLToPath(new URL('web_dom/', import.meta.url));
function compile(...args) {
  const p = spawnSync(compiler, [join(src, 'Program.zan'), '--auto-stdlib', '--target', 'web',
    '--publish', '-o', dest, ...args], {encoding: 'utf8'});
  if (p.error) throw p.error;
  return p;
}
const bad = compile('--check-only', '--define', 'BAD_HANDLER');
assert.notEqual(bad.status, 0);
assert.match(bad.stderr, /@click.*Step/);
const badItems = compile('--check-only', '--define', 'BAD_ITEMS');
assert.notEqual(badItems.status, 0);
assert.match(badItems.stderr, /:items.*List<string>.*entries/);
const badRoute = compile('--check-only', '--define', 'BAD_ROUTE');
assert.notEqual(badRoute.status, 0);
assert.match(badRoute.stderr, /OnRoute requires one string/);
const invalid = join(dirname(dest), 'invalid-surface');
mkdirSync(invalid, {recursive: true});
writeFileSync(join(invalid, 'View.zan'), `using Zan.Gui.Markup.Forms;
partial class View : Form { private WebCanvas ring; private int amount; }`);
for (const [args, html, diagnostic] of [
  [['--target', 'wasm32', '--web-canvas'], '', /--web-canvas requires --target web/],
  [['--target', 'web'], '<canvas :surface="ring"></canvas>', /:surface requires --web-canvas/],
  [[], '<canvas></canvas>', /--web-canvas requires a canvas/],
  [[], '<canvas :surface="amount"></canvas>', /WebCanvas field: amount/],
  [[], '<div :surface="ring"></div>', /requires a canvas outside templates/],
  [[], '<canvas :surface="ring"></canvas>'.repeat(2), /duplicate canvas surface/],
  [[], '<canvas :surface="ring" :surface="ring"></canvas>', /only one :surface/],
]) {
  writeFileSync(join(invalid, 'View.html'), html);
  const flags = args.length ? args : ['--target', 'web', '--web-canvas'];
  const bad = spawnSync(compiler, [join(invalid, 'View.zan'), '--auto-stdlib', '--check-only', ...flags],
    {encoding: 'utf8'});
  assert.notEqual(bad.status, 0, html);
  assert.match(bad.stderr, diagnostic);
}
const result = compile('--emit-deps', dest + '.deps');
assert.equal(result.status, 0, result.stdout + result.stderr);
assert.doesNotMatch(result.stderr, /signature mismatch/);
const deps = readFileSync(dest + '.deps', 'utf8');
for (const path of ['Page.html', 'Page.css', 'assets/tile.svg', 'Form.zan', 'zan-dom.js']) assert.ok(deps.includes(path), path);
assert.doesNotMatch(deps, /packages\/Zan\.Gui\/|WebCanvas\.zan|zan-canvas\.js/);
const read = file => readFileSync(join(dest, file));
for (const file of ['index.html', 'app.css', 'zan-web.js', 'app.wasm']) {
  const gz = read(file + '.gz');
  assert.equal(gz.readUInt32LE(4), 0);
  assert.deepEqual(gunzipSync(gz), read(file), file);
}
assert.ok(read('app.wasm.gz').length < read('app.wasm').length);
const html = read('index.html').toString();
assert.match(html, /<h1>静态首屏<\/h1>/);
const hash = file => createHash('sha256').update(read(file)).digest('hex').slice(0, 16);
const tile = hash('assets/tile.svg');
assert.ok(html.includes(`href="app.css?v=${hash('app.css')}"`));
assert.ok(html.includes(`src="./zan-web.js?v=${hash('zan-web.js')}&amp;wasm=${hash('app.wasm')}"`));
assert.ok(html.includes(`src="./assets/tile.svg?v=${tile}#tile"`));
assert.ok(html.includes('src="assets/tile.svg?fixed=1"'));
assert.ok(html.includes('src="https://example.org/assets/tile.svg"'));
assert.doesNotMatch(html, /@click="Step"|<canvas/);
assert.equal(read('app.css').toString(), readFileSync(join(src, 'Page.css'), 'utf8')
  .replace('url(assets/tile.svg)', `url(assets/tile.svg?v=${tile})`)
  .replace('./assets/tile.svg#tile', `./assets/tile.svg?v=${tile}#tile`));
assert.deepEqual(read('assets/tile.svg'), readFileSync(join(src, 'assets/tile.svg')));
const js = read('zan-web.js');
assert.doesNotMatch(js.toString(), /SharedArrayBuffer|innerHTML|new Worker/);
const {mount} = await import('data:text/javascript;base64,' + js.toString('base64'));
const elements = {};
for (const line of html.split('\n')) {
  const match = line.match(/<(input|button|span|output|ul) id="(\w+)"/);
  if (!match) continue;
  const [, localName, id] = match;
  const attributes = Array.from(line.matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => ({name, value}));
  const el = elements[id] = new EventTarget();
  el.localName = localName;
  el.attributes = attributes;
  el.getAttribute = key => attributes.find(a => a.name === key)?.value ?? null;
  el.type = el.getAttribute('type');
  if (localName === 'ul') {
    el.children = [];
    el.ownerDocument = {createElement(tag) {
      assert.equal(tag, 'li');
      return {remove() { assert.equal(el.children.pop(), this); }};
    }};
    el.appendChild = li => el.children.push(li);
    Object.defineProperty(el, 'lastElementChild', {get: () => el.children.at(-1)});
  }
  if (localName === 'input') {
    el.defaultValue = '';
    el.value = el.type === 'range' ? '50' : '';
    el.defaultChecked = el.checked = false;
  }
}
const root = new EventTarget();
root.querySelectorAll = () => Object.values(elements);
// Count actual bridge calls without requiring debug instrumentation in the host.
let reads = 0, batches = 0, starts = 0;
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = async (...args) => {
  const {instance: {exports: wasm}} = await instantiate(...args);
  return {instance: {exports: {...wasm,
    __wasm_call_ctors() { starts++; return wasm.__wasm_call_ctors(); },
    main(...args) { assert.equal(starts, 1); return wasm.main(...args); },
    zan_read() { reads++; return wasm.zan_read(); },
    zan_next() { const slot = wasm.zan_next(); if (!slot) batches++; return slot; },
  }}};
};
try { await mount(root, read('app.wasm')); }
finally { WebAssembly.instantiate = instantiate; }
const {more, summary, topicInput, lock, level, slider, mirror, rows, append, edit, remove,
  load, reply, second, echo} = elements;
const click = el => el.dispatchEvent(new Event('click'));
const values = () => rows.children.map(li => li.textContent);
assert.deepEqual(values(), ['首行']);
assert.equal(slider.value, '60');
assert.equal(level.textContent, '60');
slider.value = '91';
reads = 0;
slider.dispatchEvent(new Event('input'));
assert.equal(reads, 1);
assert.equal(level.textContent, '91');
assert.equal(mirror.textContent, '91');
slider.dispatchEvent(new Event('change'));
assert.equal(reads, 1);
more.dispatchEvent(new Event('click'));
assert.equal(summary.textContent, '阅读 2');
assert.equal(summary.hidden, false);
topicInput.value = 'Zan 📚 <b>文字</b>';
batches = 0;
topicInput.dispatchEvent(Object.assign(new Event('input'), {isComposing: true}));
assert.equal(batches, 0);
topicInput.dispatchEvent(new Event('input'));
assert.equal(batches, 1);
assert.equal(echo.textContent, topicInput.value);
more.dispatchEvent(new Event('click'));
assert.equal(summary.textContent, topicInput.value + ' 3');
lock.checked = true;
lock.dispatchEvent(new Event('change'));
assert.equal(more.disabled, true);
const first = rows.children[0];
click(append);
assert.equal(rows.children[0], first);
assert.deepEqual(values(), ['首行', topicInput.value]);
reads = 0;
click(edit);
assert.equal(reads, 1);
assert.equal(rows.children[0], first);
assert.deepEqual(values(), [topicInput.value, topicInput.value]);
click(remove);
click(remove);
assert.deepEqual(values(), []);

const pending = new Map();
const tick = () => new Promise(resolve => setImmediate(resolve));
const originalFetch = globalThis.fetch;
globalThis.fetch = url => new Promise((resolve, reject) => pending.set(url, {resolve, reject}));
try {
  click(load);
  await tick();
  assert.equal(pending.size, 2);
  click(append);
  assert.deepEqual(values(), [topicInput.value]);
  pending.get('other.txt').resolve(new Response('没有找到', {status: 404}));
  await tick();
  assert.equal(second.textContent, '404 没有找到');
  assert.equal(reply.textContent, '');
  pending.get('data.txt').resolve(new Response('完成 📚'));
  await tick();
  assert.equal(reply.textContent, '200 完成 📚');
  assert.deepEqual(values(), [topicInput.value, '完成 📚']);
  click(load);
  await tick();
  pending.get('data.txt').reject(new TypeError('offline'));
  pending.get('other.txt').resolve(new Response(null, {status: 204}));
  await tick();
  assert.equal(reply.textContent, '0 ');
  assert.equal(second.textContent, '204 ');
} finally { globalThis.fetch = originalFetch; }
assert.doesNotMatch(html, /rel="manifest"/);
assert.doesNotMatch(js.toString(), /serviceWorker\.register/);
const wrong = compile('--target', 'wasm32', '--pwa', '--check-only');
assert.notEqual(wrong.status, 0);
assert.match(wrong.stderr, /--pwa requires --target web --publish/);
const unrelated = join(dest, 'assets', 'unrelated.txt');
writeFileSync(unrelated, 'not a source asset');
function republish(...args) {
  const result = compile(...args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return read('zan-sw.js').toString();
}
const worker = republish('--pwa');
assert.equal(JSON.parse(read('manifest.webmanifest')).name, 'Program');
assert.match(read('index.html').toString(), /<head>.*rel="manifest".*<\/head>/);
assert.doesNotMatch(worker, /unrelated\.txt/);
for (const file of ['index.html', 'app.css', 'app.wasm', 'zan-web.js', 'manifest.webmanifest', 'assets/tile.svg']) {
  assert.ok(worker.includes(createHash('sha256').update(read(file)).digest('hex')), file);
}
assert.equal(republish('--pwa'), worker);
assert.match(republish(), /const files = \[\s*\]/);
assert.deepEqual(read('zan-web.js'), js);
assert.equal(readFileSync(unrelated, 'utf8'), 'not a source asset');
assert.equal(starts, 1);
console.log('Zan static DOM and WebAssembly bindings passed');

const components = join(dirname(dest), 'web-component');
const sample = fileURLToPath(new URL('../../examples/web_components/', import.meta.url));
function componentBuild(source, name, ...args) {
  const p = spawnSync(compiler, [join(sample, `${source}.zan`), '--auto-stdlib', '--target', 'web',
    '--publish', '-o', join(components, name), ...args], {encoding: 'utf8'});
  if (p.error) throw p.error;
  return p;
}
function reject(source, diagnostic, ...args) {
  const p = componentBuild(source, 'invalid', ...args);
  assert.notEqual(p.status, 0, args.join(' '));
  assert.match(p.stderr + p.stdout, diagnostic);
}
const tracker = join(components, 'tracker');
const flags = ['--web-component', 'book-tracker'];
const include = ['--web-module', tracker];
mkdirSync(components, {recursive: true});
reject('Tracker', /--web-component/, '--check-only');
reject('Tracker', /custom element/, '--web-component', '../bad-tag', '--check-only');
reject('Tracker', /containing page/, ...flags, '--pwa', '--check-only');
reject('Board', /registered --web-module/, '--check-only');
const compiled = componentBuild('Tracker', 'tracker', ...flags);
assert.equal(compiled.status, 0, compiled.stderr);
reject('Board', /duplicate WebComponent/, ...include, ...include, '--check-only');
const built = componentBuild('Board', 'site', ...include, '--pwa');
assert.equal(built.status, 0, built.stderr);
const page = file => readFileSync(join(components, 'site', file));
assert.match(page('index.html').toString(), /<template data-zan-module="book-tracker"/);
for (const file of ['app.wasm', 'app.css']) {
  const name = `modules/book-tracker/${file}`;
  const bytes = page(name);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.ok(page('index.html').includes(`${name}?v=${digest.slice(0, 16)}`));
  assert.ok(page('zan-sw.js').includes(digest));
  assert.deepEqual(bytes, gunzipSync(page(name + '.gz')));
}
const altered = readFileSync(join(tracker, 'app.css'));
altered[0] ^= 1;
writeFileSync(join(tracker, 'app.css'), altered);
reject('Board', /inconsistent WebComponent build/, ...include, '--check-only');
const previous = page('modules/book-tracker/app.css');
const mixed = componentBuild('Board', 'site', ...include, '--pwa');
assert.notEqual(mixed.status, 0);
assert.match(mixed.stderr + mixed.stdout, /inconsistent WebComponent build/);
assert.deepEqual(page('modules/book-tracker/app.css'), previous);
console.log('WebComponent packaging, diagnostics and content versions passed');
