// Run with Node 20+ against an extracted SDK. Only the fixed counter's DOM
// is simulated. The compiler, example, browser host and WASM must work together.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, realpathSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const sdk = realpathSync(process.argv[2]);
const work = resolve(process.argv[3]);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const windows = process.platform === 'win32';
const tool = join(sdk, 'toolchain');
const example = join(sdk, 'examples/web_counter');
const host = ['Form.zan', 'zan-dom.js', 'zan-dom.css'].map(name => `toolchain/wasm32/web/${name}`);
const read = (root, file) => readFileSync(join(root, file));
const text = (root, file) => read(root, file).toString('utf8');
for (const file of host) {
  assert.ok(read(sdk, file).equals(read(repo, file)), `Stale SDK ${file}, rebuild cross_sysroots`);
}
for (const file of ['libc.a', 'crt1.o', 'libclang_rt.builtins-wasm32.a', 'zanrt_ehtag.o']) {
  assert.ok(read(tool, `wasm32/${file}`).length, file);
}
assert.match(text(example, 'README.md'), /--target web --publish/);
mkdirSync(work);
if (windows) {
  assert.match(text(sdk, 'ai/skills/zan-development/SKILL.md'), /--target web --publish/);
  assert.match(text(sdk, 'llms.txt'), /examples\/web_counter\/README.md/);
  const request = {jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'zan_example', arguments: {topic: 'web-counter'}}};
  const mcp = spawnSync(join(sdk, 'tools/zan-mcp.exe'), ['--stdio', work, '--read-only', '--no-exec'],
    {input: JSON.stringify(request) + '\n', encoding: 'utf8', cwd: work, timeout: 30000});
  if (mcp.error) throw mcp.error;
  assert.equal(mcp.status, 0, mcp.stderr);
  const response = JSON.parse(mcp.stdout).result;
  assert.ok(!response.isError, mcp.stdout);
  const topic = JSON.parse(response.content[0].text);
  assert.equal(topic.topic, 'web-counter');
  for (const file of ['Counter.zan', 'Counter.html', 'Counter.css', 'assets/book.svg', 'README.md']) {
    const entry = topic.files.find(e => e.path === `examples/web_counter/${file}`);
    assert.equal(entry?.content, text(example, file), file);
  }
}

const site = join(work, 'site');
const env = {ZAN_RUNTIME_CACHE_DIR: join(work, 'cache')};
for (const key of ['SystemRoot', 'TMP', 'TEMP', 'HOME', 'TMPDIR', 'LC_ALL']) {
  if (process.env[key]) env[key] = process.env[key];
}
env.PATH = windows ? join(env.SystemRoot, 'System32') : '/usr/bin:/bin';
const result = spawnSync(join(tool, windows ? 'zanc.exe' : 'zanc'), [
  join(example, 'Counter.zan'), '--auto-stdlib', '--target', 'web', '--publish',
  '-o', site, '--emit-deps', join(work, 'web.deps'),
], {cwd: work, env, encoding: 'utf8', timeout: 120000});
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stdout + result.stderr);
const deps = new Set(text(work, 'web.deps').trim().split(/\r?\n/).map(p => realpathSync(resolve(work, p))));
for (const path of deps) assert.ok(path.startsWith(sdk + sep), `Dependency outside SDK: ${path}`);
for (const file of host) assert.ok(deps.has(realpathSync(join(sdk, file))), file);

const html = text(site, 'index.html');
assert.match(html, /<h1\b[^>]*>阅读页数<\/h1>/);
assert.match(html, /href="app.css"/);
assert.match(html, /src="\.\/zan-web.js"/);
assert.deepEqual(read(site, 'assets/book.svg'), read(example, 'assets/book.svg'));
assert.deepEqual(read(site, 'app.css'), read(example, 'Counter.css'));
const js = read(site, 'zan-web.js');
assert.deepEqual(js, read(tool, 'wasm32/web/zan-dom.js'));
const {mount} = await import('data:text/javascript;base64,' + js.toString('base64'));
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
console.log(`SDK web-counter passed (${wasm.length} WASM bytes, ${deps.size} SDK dependencies)`);
