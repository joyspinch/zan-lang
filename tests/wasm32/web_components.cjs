// Browser acceptance for independently built WebComponents under a PWA scope.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');

const scope = '/library/board/';
const modulePath = scope + 'modules/book-tracker/';
const files = new Map();
const mime = {html: 'text/html;charset=utf-8', css: 'text/css', js: 'text/javascript',
  wasm: 'application/wasm', webmanifest: 'application/manifest+json', png: 'image/png'};

exports.publish = (compiler, work) => {
  const sample = join(__dirname, '../../examples/web_components');
  const tracker = join(work, 'tracker'), site = join(work, 'board');
  const flags = ['--auto-stdlib', '--target', 'web', '--publish'];
  execFileSync(compiler, [join(sample, 'Tracker.zan'), ...flags, '--web-component', 'book-tracker', '-o', tracker]);
  execFileSync(compiler, [join(sample, 'Board.zan'), ...flags, '--pwa', '--web-module', tracker, '-o', site]);
  for (const file of ['index.html', 'app.css', 'app.wasm', 'zan-web.js', 'zan-sw.js', 'manifest.webmanifest',
    'zan-icon-192.png', 'zan-icon-512.png', 'modules/book-tracker/app.css', 'modules/book-tracker/app.wasm']) {
    files.set(scope + file, readFileSync(join(site, file)));
  }
};

exports.check = async browser => {
  let corrupt = true, offline = false, downloads = 0, failures = 0, styles = 0;
  const server = createServer((req, res) => {
    if (offline) return req.socket.destroy();
    const {pathname} = new URL(req.url, 'http://localhost');
    const path = pathname === scope ? scope + 'index.html' : pathname;
    const bytes = files.get(path);
    if (!bytes) return res.writeHead(404).end();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', mime[path.split('.').at(-1)]);
    if (path === modulePath + 'app.css') styles++;
    if (path === modulePath + 'app.wasm') {
      if (corrupt) {
        failures++;
        const altered = Buffer.from(bytes);
        altered[altered.length - 1] ^= 1;
        return res.end(altered);
      }
      downloads++;
    }
    res.end(bytes);
  });
  const context = await browser.newContext({viewport: {width: 760, height: 850}});
  context.setDefaultTimeout(20000);
  context.setDefaultNavigationTimeout(60000);
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}${scope}`;
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.waitForSelector('html[data-zan=ready]');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    assert.deepEqual([failures, downloads, styles], [0, 0, 0]);
    await page.fill('input[type=text]', '飞鸟集');
    await page.click('#start');
    const both = state => page.waitForFunction(s =>
      document.querySelectorAll(`book-tracker[data-zan=${s}]`).length === 2, state);
    await both('error');
    assert.ok(failures > 0);
    assert.equal(await page.evaluate(async url => !!await caches.match(url), base + 'modules/book-tracker/app.wasm'), false);
    corrupt = false;
    await page.evaluate(() => document.querySelectorAll('[data-zan-load]').forEach(button => button.click()));
    await both('ready');
    assert.equal(downloads, 1);
    const counts = () => page.locator('book-tracker output').allTextContents();
    const click = i => page.locator('book-tracker article button').nth(i).click();
    assert.deepEqual(await page.locator('book-tracker h2').allTextContents(), ['飞鸟集', '小王子']);
    await click(0);
    await click(1);
    assert.deepEqual(await counts(), ['5', '2']);
    assert.equal(await page.textContent('[role=status]'), '小王子 · 已读 2 页');
    await page.fill('input[type=text]', '<b>星空</b> 📖');
    assert.equal(await page.locator('book-tracker h2').first().textContent(), '<b>星空</b> 📖');
    const closed = page.waitForEvent('console', msg => msg.text().includes('Tracker closed'));
    await page.uncheck('input[type=checkbox]');
    await closed;
    await page.check('input[type=checkbox]');
    await both('ready');
    assert.deepEqual(await counts(), ['5', '0']);
    await page.evaluate(() => {
      const el = document.createElement('book-tracker');
      el.setAttribute('loading', 'manual');
      el.id = 'manual';
      document.body.append(el);
    });
    assert.equal(await page.getAttribute('#manual', 'data-zan'), 'idle');
    await page.evaluate(() => {
      const el = document.getElementById('manual');
      el.load();
      el.remove();
      document.body.append(el);
      return el.load();
    });
    assert.equal(await page.getAttribute('#manual', 'data-zan'), 'ready');
    await click(2);
    assert.deepEqual(await counts(), ['5', '0', '1']);
    assert.equal(downloads, 1);
    await page.waitForFunction(async () => !!await caches.match('modules/book-tracker/app.css'));
    offline = true;
    await page.reload();
    await both('ready');
    await click(0);
    assert.deepEqual(await counts(), ['5', '0']);
    await page.waitForFunction(() => {
      const article = document.querySelector('book-tracker').shadowRoot.querySelector('article');
      return getComputedStyle(article).backgroundColor === 'rgb(255, 255, 255)';
    });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    server.close();
  }
};
