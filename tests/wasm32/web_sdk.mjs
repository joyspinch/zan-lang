// Run with Node 20+ against an extracted SDK. Simulate the DOM and storage
// while exercising the packaged compiler, templates, browser host and WASM.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';

const sdk = realpathSync(process.argv[2]);
const work = resolve(process.argv[3]);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const windows = process.platform === 'win32';
const tool = join(sdk, 'toolchain');
const example = join(sdk, 'examples/web_counter');
const host = ['Form.zan', 'zan-dom.js', 'zan-dom.css'].map(name => `toolchain/wasm32/web/${name}`);
const componentHost = 'toolchain/wasm32/web/zan-component.js';
const canvasHost = ['WebCanvas.zan', 'zan-canvas.js'].map(name => `toolchain/wasm32/web/${name}`);
const pwaHost = ['zan-sw.js', 'zan-icon-192.png', 'zan-icon-512.png'].map(name => `toolchain/wasm32/web/${name}`);
const read = (root, file) => readFileSync(join(root, file));
const text = (root, file) => read(root, file).toString('utf8');
for (const file of [...host, ...pwaHost, ...canvasHost, componentHost]) {
  assert.ok(read(sdk, file).equals(read(repo, file)), `Stale SDK ${file}, rebuild cross_sysroots`);
}
for (const file of ['libc.a', 'crt1.o', 'libclang_rt.builtins-wasm32.a', 'zanrt_ehtag.o']) {
  assert.ok(read(tool, `wasm32/${file}`).length, file);
}
const guide = text(example, 'README.md').replaceAll('\r\n', '\n');
assert.match(guide, /--target web --publish/);
mkdirSync(work);
function checkTopic(name, folder, files) {
  assert.ok(text(sdk, 'llms.txt').includes(`${folder}/README.md`));
  const request = {jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'zan_example', arguments: {topic: name}}};
  const mcp = spawnSync(join(sdk, 'tools/zan-mcp.exe'), ['--stdio', work, '--read-only', '--no-exec'],
    {input: JSON.stringify(request) + '\n', encoding: 'utf8', cwd: work, timeout: 30000});
  if (mcp.error) throw mcp.error;
  assert.equal(mcp.status, 0, mcp.stderr);
  const response = JSON.parse(mcp.stdout).result;
  assert.ok(!response.isError, mcp.stdout);
  const topic = JSON.parse(response.content[0].text);
  assert.equal(topic.topic, name);
  for (const file of files) {
    const entry = topic.files.find(e => e.path === `${folder}/${file}`);
    assert.equal(entry?.content, text(sdk, `${folder}/${file}`), file);
  }
}
const orders = 'templates/web/web-orders';
if (windows) {
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /--target web --publish/);
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /WebStorage\.GetAsync/);
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /--pwa/);
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /--web-canvas/);
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /--web-module/);
  checkTopic('web-components', 'examples/web_components',
    ['Board.zan', 'Board.html', 'Board.css', 'Tracker.zan', 'Tracker.html', 'Tracker.css', 'README.md']);
  checkTopic('web-canvas', 'examples/web_canvas', ['Reading.zan', 'Reading.html', 'Reading.css', 'README.md']);
  checkTopic('web-counter', 'examples/web_counter', ['Counter.zan', 'Counter.html', 'Counter.css', 'assets/book.svg', 'README.md']);
  checkTopic('web-orders', orders, ['src/Orders.zan', 'src/Orders.html', 'src/Orders.css', 'zan.proj', 'README.md']);
}

const site = join(work, 'site');
const env = {ZAN_RUNTIME_CACHE_DIR: join(work, 'cache')};
for (const key of ['SystemRoot', 'TMP', 'TEMP', 'HOME', 'TMPDIR', 'LC_ALL']) {
  if (process.env[key]) env[key] = process.env[key];
}
env.PATH = windows ? join(env.SystemRoot, 'System32') : '/usr/bin:/bin';
function publish(source, output, allowed = [], pwa = false, canvas = false, args = []) {
  const result = spawnSync(join(tool, windows ? 'zanc.exe' : 'zanc'), [
    source, '--auto-stdlib', '--target', 'web', '--publish', ...(pwa ? ['--pwa'] : []),
    ...(canvas ? ['--web-canvas'] : []), ...args, '-o', output, '--emit-deps', output + '.deps',
  ], {cwd: work, env, encoding: 'utf8', timeout: 120000});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const deps = new Set(readFileSync(output + '.deps', 'utf8').trim().split(/\r?\n/).map(p => realpathSync(resolve(work, p))));
  for (const path of deps) {
    assert.ok(path.startsWith(sdk + sep) || allowed.includes(path), `Dependency outside SDK: ${path}`);
  }
  for (const file of host) assert.ok(deps.has(realpathSync(join(sdk, file))), file);
  for (const file of pwaHost) assert.equal(deps.has(realpathSync(join(sdk, file))), pwa, file);
  for (const file of canvasHost) assert.equal(deps.has(realpathSync(join(sdk, file))), canvas, file);
  assert.equal(deps.has(realpathSync(join(sdk, componentHost))), args.includes('--web-module'));
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(read(output, 'app.wasm')));
  assert.equal(exports.some(e => e.name === 'zan_present'), canvas);
  if (args.includes('--web-component')) {
    assert.match(text(output, 'component.html'), /^<!-- zan-web-v1 book-tracker dom /);
    return deps;
  }
  for (const file of ['index.html', 'app.css', 'zan-web.js', 'app.wasm']) {
    assert.deepEqual(gunzipSync(read(output, file + '.gz')), read(output, file), file);
  }
  return deps;
}
const deps = publish(join(example, 'Counter.zan'), site);
const tracker = join(work, 'tracker'), board = join(work, 'board');
const components = join(sdk, 'examples/web_components');
publish(join(components, 'Tracker.zan'), tracker, [], false, false, ['--web-component', 'book-tracker']);
const inputs = ['component.html', 'app.css', 'app.wasm'].map(file => realpathSync(join(tracker, file)));
const boardDeps = publish(join(components, 'Board.zan'), board, inputs, true, false, ['--web-module', tracker]);
for (const input of inputs) assert.ok(boardDeps.has(input), input);
assert.ok(text(board, 'zan-web.js').includes(text(sdk, componentHost)));
for (const file of ['app.css', 'app.wasm']) {
  const path = `modules/book-tracker/${file}`;
  const bytes = read(tracker, file);
  assert.deepEqual(read(board, path), bytes);
  assert.deepEqual(gunzipSync(read(board, path + '.gz')), bytes);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.ok(text(board, 'index.html').includes(`${path}?v=${digest.slice(0, 16)}`));
  assert.ok(text(board, 'zan-sw.js').includes(digest));
}
const reading = join(work, 'reading');
publish(join(sdk, 'examples/web_canvas/Reading.zan'), reading, [], false, true);
assert.match(text(reading, 'index.html'), /data-zweb-surface="\d+"/);
assert.ok(text(reading, 'zan-web.js').endsWith(text(tool, 'wasm32/web/zan-canvas.js')));
const desk = join(work, 'orders-site');
assert.match(text(sdk, orders + '/README.md'), /--target web --publish/);
assert.match(text(sdk, orders + '/README.md'), /--pwa/);
publish(join(sdk, orders, 'src/Orders.zan'), desk, [], true);
const manifest = JSON.parse(text(desk, 'manifest.webmanifest'));
assert.equal(manifest.name, '发货台 · 溪岸书店');
assert.equal(manifest.start_url, './index.html');
assert.equal(manifest.scope, './');
assert.equal(manifest.display, 'standalone');
assert.match(text(desk, 'index.html'), /rel="manifest" href="manifest.webmanifest\?v=[0-9a-f]{16}"/);
assert.match(text(desk, 'zan-web.js'), /serviceWorker\.register/);
const worker = text(desk, 'zan-sw.js');
assert.ok(worker.endsWith(text(tool, 'wasm32/web/zan-sw.js')));
for (const size of [192, 512]) {
  const icon = manifest.icons.find(icon => icon.sizes === `${size}x${size}`);
  const png = read(desk, icon.src.split('?')[0]);
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
  assert.ok(worker.includes(createHash('sha256').update(png).digest('hex')));
}
assert.match(text(desk, 'index.html'), /data-zweb-route="\/orders"/);
assert.match(text(desk, 'index.html'), /data-zweb-routing/);
assert.ok(WebAssembly.validate(read(desk, 'app.wasm')));

const html = text(site, 'index.html');
assert.match(html, /<h1\b[^>]*>阅读页数<\/h1>/);
const hash = file => createHash('sha256').update(read(site, file)).digest('hex').slice(0, 16);
assert.ok(html.includes(`href="app.css?v=${hash('app.css')}"`));
assert.ok(html.includes(`src="./zan-web.js?v=${hash('zan-web.js')}&amp;wasm=${hash('app.wasm')}"`));
assert.ok(html.includes(`src="assets/book.svg?v=${hash('assets/book.svg')}"`));
assert.deepEqual(read(site, 'assets/book.svg'), read(example, 'assets/book.svg'));
assert.deepEqual(read(site, 'app.css'), read(example, 'Counter.css'));
const js = read(site, 'zan-web.js');
assert.deepEqual(js, read(tool, 'wasm32/web/zan-dom.js'));
const {mount} = await import('data:text/javascript;base64,' + js.toString('base64'));
// The real browser suite covers IndexedDB commits. With IndexedDB absent,
// the bundled template should still read preferences and the current shift.
const deskRoot = new EventTarget();
const deskWindow = deskRoot.defaultView = new EventTarget();
deskWindow.location = {pathname: '/demo/index.html', hash: '#/orders'};
const lookups = [];
deskWindow.sessionStorage = {getItem(key) { lookups.push(key); return '小溪'; }};
deskWindow.localStorage = {getItem(key) { lookups.push(key); return '1'; }};
const deskHtml = text(desk, 'index.html');
const output = pattern => ({attributes: [{name: 'data-zweb-text', value: deskHtml.match(pattern)[1]}]});
const clerk = output(/<span data-zweb-text="(\d+)"/);
const filter = output(/<button [^>]*data-zweb-text="(\d+)"[^>]*><\/button>/);
const routing = {attributes: [{name: 'data-zweb-routing', value: ''}]};
deskRoot.querySelectorAll = () => [clerk, filter, routing];
await mount(deskRoot, read(desk, 'app.wasm'));
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(lookups, ['zan-web:/demo/:orders.clerk', 'zan-web:/demo/:orders.open']);
assert.equal(clerk.textContent, '小溪');
assert.equal(filter.textContent, '查看全部订单');
const root = new EventTarget();
const nodes = [];
for (const [, localName, attrs] of html.matchAll(/<(button|output|input|h1)\b([^>]*)>/g)) {
  const el = new EventTarget();
  el.localName = localName;
  el.attributes = Array.from(attrs.matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => ({name, value}));
  el.getAttribute = name => el.attributes.find(a => a.name === name)?.value ?? null;
  if (localName === 'input') {
    el.type = el.getAttribute('type') ?? 'text';
    el.value = el.defaultValue = el.getAttribute('value') ?? '';
    el.checked = el.defaultChecked = false;
  }
  nodes.push(el);
}
root.querySelectorAll = () => nodes;
const wasm = read(site, 'app.wasm');
await mount(root, wasm);
const plus = nodes.find(n => n.getAttribute('data-arg') === 'up');
const count = nodes.find(n => n.localName === 'output');
const lock = nodes.find(n => n.type === 'checkbox');
const input = nodes.find(n => n.type === 'text');
assert.equal(count.textContent, '0');
plus.dispatchEvent(new Event('click'));
plus.dispatchEvent(new Event('click'));
assert.equal(count.textContent, '2');
input.value = '阅读 📖';
input.dispatchEvent(new Event('input'));
assert.equal(nodes.find(n => n.localName === 'h1').textContent, input.value);
lock.checked = true;
lock.dispatchEvent(new Event('change'));
assert.equal(plus.disabled, true);

// Compile the actual snippets shipped in the guide. No network access or
// package lookup outside the SDK is needed to exercise the asynchronous path.
const snippet = lang => {
  const block = guide.split('```' + lang + '\n')[1];
  assert.ok(block, `Missing ${lang} example in web_counter/README.md`);
  return block.split('```')[0];
};
const source = join(work, 'Notes.zan'), view = join(work, 'Notes.html');
const notes = join(work, 'notes-site');
writeFileSync(source, `using System;
using System.Collections.Generic;
using Zan.Gui.Markup.Forms;
partial class Notes : Form {
${snippet('zan')}
}`);
writeFileSync(view, snippet('html'));
publish(source, notes, [realpathSync(source), realpathSync(view)]);
assert.deepEqual(read(notes, 'zan-web.js'), js);
const notesHtml = text(notes, 'index.html');
const button = new EventTarget();
button.localName = 'button';
button.getAttribute = () => null;
button.attributes = [{name: 'data-zweb-on-click', value: notesHtml.match(/data-zweb-on-click="(\d+)"/)[1]}];
const list = {localName: 'ol', children: [],
  attributes: [{name: 'data-zweb-items', value: notesHtml.match(/data-zweb-items="(\d+)"/)[1]}],
  ownerDocument: {createElement: localName => ({localName})},
  appendChild(el) { this.children.push(el); },
};
root.querySelectorAll = () => [button, list];
await mount(root, read(notes, 'app.wasm'));
const originalFetch = globalThis.fetch;
let requested;
try {
  globalThis.fetch = async url => { requested = url; return new Response('阅读 📚'); };
  button.dispatchEvent(new Event('click'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requested, 'assets/note.txt');
  assert.deepEqual(list.children, [{localName: 'li', textContent: '阅读 📚'}]);
} finally { globalThis.fetch = originalFetch; }
console.log(`SDK web-components, web-canvas, web-orders, web-counter and notes passed (${wasm.length} counter WASM bytes, ${deps.size} SDK dependencies)`);
