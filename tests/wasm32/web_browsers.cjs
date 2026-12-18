// Optional Playwright acceptance of actual published pages under a subpath.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {mkdirSync, readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium, firefox, webkit} = require('playwright');

const [compiler, work, ...names] = process.argv.slice(2);
const engines = {chrome: [chromium, 'chrome'], edge: [chromium, 'msedge'], firefox: [firefox], webkit: [webkit]};
const pages = {dom: 'web_dom/Program.zan', counter: '../../examples/web_counter/Counter.zan', books: 'web_app/Books.zan'};
const files = new Map();
const types = {html: 'text/html;charset=utf-8', js: 'text/javascript', css: 'text/css',
  wasm: 'application/wasm', svg: 'image/svg+xml'};

function publish() {
  mkdirSync(work, {recursive: true});
  for (const [name, source] of Object.entries(pages)) {
    const output = join(work, name);
    execFileSync(compiler, [join(__dirname, source), '--auto-stdlib', '--target', 'web', '--publish', '-o', output]);
    const assets = name === 'counter' ? ['assets/book.svg'] : name === 'dom' ? ['assets/tile.svg'] : [];
    for (const path of ['index.html', 'app.css', 'zan-web.js', 'app.wasm', ...assets]) {
      files.set(`/demo/${name}/${path}`, readFileSync(join(output, path)));
    }
  }
}

async function check(name) {
  const [engine, channel] = engines[name];
  const browser = await engine.launch({channel, headless: true});
  const errors = [], loaded = new Set();
  let onText, onWasm, posted;
  const pendingText = new Promise(resolve => { onText = resolve; });
  const pendingWasm = new Promise(resolve => { onWasm = resolve; });
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (path === '/demo/dom/data.txt') {
      onText(() => res.end('响应📚 <b>文本</b>'));
      return;
    }
    if (path === '/demo/books/slow' || path === '/demo/books/hold') return;
    if (path === '/demo/books/save') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', data => { body += data; });
      req.on('end', () => {
        posted = {body, headers: req.headers, method: req.method};
        res.writeHead(201, {'Content-Type': 'application/json'}).end(JSON.stringify({
          Id: 30, Title: '<b>第三本</b>', Favorite: false,
        }));
      });
      return;
    }
    const bytes = files.get(path);
    if (!bytes) return res.writeHead(404).end('暂缺');
    if (!path.endsWith('.html') && !url.searchParams.has('fixed')) {
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
      if (url.searchParams.get('v') !== hash) errors.push(req.url);
      loaded.add(path);
    }
    const send = () => res.writeHead(200, {'Content-Type': types[path.split('.').at(-1)]}).end(bytes);
    if (path === '/demo/dom/app.wasm') onWasm(send);
    else send();
  });
  const bounded = promise => Promise.race([promise, new Promise((_, reject) => {
    setTimeout(() => reject(new Error('Missing HTTP request')), 15000).unref();
  })]);
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/demo/`;
    const page = await browser.newPage({viewport: {width: 375, height: 800}});
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => { errors.push(String(error)); console.error(name, error); });
    page.on('console', msg => { if (msg.type() === 'error' && !/404|Failed to load resource/.test(msg.text())) console.error(name, msg.text()); });
    await page.route('https://example.org/**', route => route.abort());
    const wasm = page.waitForRequest(r => r.url().includes('/dom/app.wasm?'));
    await page.goto(base + 'dom/index.html', {waitUntil: 'domcontentloaded'});
    await wasm;
    assert.equal(await page.textContent('h1'), '静态首屏');
    assert.equal(await page.textContent('#rows li'), '静态占位');
    await page.fill('#topicInput', '预输入');
    (await bounded(pendingWasm))();
    await page.waitForSelector('html[data-zan=ready]');
    await page.click('#more');
    assert.equal(await page.textContent('#summary'), '预输入 2');
    await page.click('#load');
    await page.waitForFunction(() => document.querySelector('#second').textContent === '404 暂缺');
    await page.click('#append');
    assert.deepEqual(await page.locator('#rows li').allTextContents(), ['首行', '预输入']);
    (await bounded(pendingText))();
    await page.waitForSelector('#rows li:nth-child(3)');
    assert.equal(await page.locator('#rows li').last().textContent(), '响应📚 <b>文本</b>');
    assert.equal(await page.locator('#rows b').count(), 0);
    await page.goto(base + 'counter/index.html');
    await page.waitForSelector('html[data-zan=ready]');
    await page.click('[data-arg=up]');
    assert.equal(await page.textContent('output'), '1');
    await page.fill('#topic', '每日笔记');
    assert.equal(await page.textContent('h1'), '每日笔记');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.check('input[type=checkbox]');
    assert.ok(await page.locator('[data-arg=up]').isDisabled());
    await page.goto(base + 'books/index.html');
    await page.waitForSelector('html[data-zan=ready]');
    const titles = page.locator('li button');
    assert.deepEqual(await titles.allTextContents(), ['第一本', '第二本']);
    const first = await titles.first().elementHandle();
    await page.click('#swap');
    assert.ok(await first.evaluate(el => el === document.querySelectorAll('li button')[1]));
    await first.click();
    assert.equal(await page.textContent('#picked'), '10');
    await page.click('#toggle');
    assert.equal(await page.locator('p').count(), 0);
    assert.equal(await page.locator('li span').count(), 2);
    assert.deepEqual(await page.locator('aside strong').allTextContents(), ['第二本', '第一本']);
    await page.click('#toggle');
    assert.equal(await page.locator('p').count(), 1);
    assert.equal(await page.locator('li span').count(), 1);
    assert.deepEqual(await page.locator('aside strong').allTextContents(), ['第一本']);
    await page.click('#drop');
    assert.ok(await first.evaluate(el => el === document.querySelector('li button')));
    const status = value => page.waitForFunction(v => document.querySelector('#status').textContent === v, value);
    await page.click('#delay');
    await status('awake');
    await page.click('#hold');
    await status('waiting');
    await page.click('#cancel');
    await status('-1');
    await page.click('#timeout');
    await status('-2');
    await page.click('#save');
    await status('201');
    assert.equal(posted.method, 'POST');
    assert.equal(posted.headers['x-view'], 'books');
    assert.match(posted.headers['content-type'], /^application\/json/);
    assert.deepEqual(JSON.parse(posted.body), {Id: 10, Title: '第一本', Favorite: true});
    assert.deepEqual(await titles.allTextContents(), ['第一本', '<b>第三本</b>']);
    assert.equal(await page.locator('li b').count(), 0);
    for (const path of files.keys()) if (!path.endsWith('.html')) assert.ok(loaded.has(path), path);
    assert.deepEqual(errors, []);
    console.log(`${name} ${browser.version()} passed`);
  } finally {
    await browser.close();
    server.close();
  }
}

(async () => {
  publish();
  for (const name of names.length ? names : Object.keys(engines)) {
    try { await check(name); }
    catch (error) { console.error(name, error); process.exitCode = 1; }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
