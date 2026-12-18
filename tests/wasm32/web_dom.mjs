// Exercise the published JS and real WASM together under Node, without a
// browser installation. Only the DOM surface of this fixed fixture is mocked.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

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
const result = compile('--emit-deps', dest + '.deps');
assert.equal(result.status, 0, result.stdout + result.stderr);
assert.doesNotMatch(result.stderr, /signature mismatch/);
const deps = readFileSync(dest + '.deps', 'utf8');
for (const path of ['Page.html', 'Page.css', 'assets/tile.svg', 'Form.zan', 'zan-dom.js']) assert.ok(deps.includes(path), path);
assert.doesNotMatch(deps, /packages\/Zan\.Gui\//);
const read = file => readFileSync(join(dest, file));
const html = read('index.html').toString();
assert.match(html, /<h1>静态首屏<\/h1>/);
assert.match(html, /href="app.css"/);
assert.match(html, /src="\.\/zan-web.js"/);
assert.doesNotMatch(html, /@click="Step"|<canvas/);
assert.deepEqual(read('app.css'), readFileSync(join(src, 'Page.css')));
assert.deepEqual(read('assets/tile.svg'), readFileSync(join(src, 'assets/tile.svg')));
const js = read('zan-web.js');
assert.doesNotMatch(js.toString(), /SharedArrayBuffer|innerHTML|new Worker/);
const {mount} = await import('data:text/javascript;base64,' + js.toString('base64'));
const elements = {};
for (const line of html.split('\n')) {
  const match = line.match(/<(input|button|span|output) id="(\w+)"/);
  if (!match) continue;
  const [, localName, id] = match;
  const attributes = Array.from(line.matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => ({name, value}));
  const el = elements[id] = new EventTarget();
  el.localName = localName;
  el.attributes = attributes;
  el.getAttribute = key => attributes.find(a => a.name === key)?.value ?? null;
  el.type = el.getAttribute('type');
  if (localName === 'input') {
    el.defaultValue = '';
    el.value = el.type === 'range' ? '50' : '';
    el.defaultChecked = el.checked = false;
  }
}
const root = new EventTarget();
root.querySelectorAll = () => Object.values(elements);
await mount(root, read('app.wasm'));
const {more, summary, topicInput, lock, level, slider} = elements;
assert.equal(slider.value, '60');
assert.equal(level.textContent, '60');
slider.value = '91';
slider.dispatchEvent(new Event('input'));
assert.equal(level.textContent, '91');
more.dispatchEvent(new Event('click'));
assert.equal(summary.textContent, '阅读 2');
assert.equal(summary.hidden, false);
topicInput.value = 'Zan 📚 <b>文字</b>';
topicInput.dispatchEvent(new Event('input'));
more.dispatchEvent(new Event('click'));
assert.equal(summary.textContent, topicInput.value + ' 3');
lock.checked = true;
lock.dispatchEvent(new Event('change'));
assert.equal(more.disabled, true);
console.log('Zan static DOM and WebAssembly bindings passed');
