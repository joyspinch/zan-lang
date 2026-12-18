// Run by web_browsers.cjs against the same compiler as the ordinary pages.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const canvas = require('./web_canvas.cjs');

const mime = {html: 'text/html;charset=utf-8', css: 'text/css', js: 'text/javascript',
  wasm: 'application/wasm', webmanifest: 'application/manifest+json', png: 'image/png', svg: 'image/svg+xml'};
const versions = [];
const scope = '/store/desk/';

exports.publish = (compiler, work) => {
  const output = join(work, 'pwa');
  for (const version of ['counter', 'orders', 'retired', 'canvas']) {
    const source = version === 'counter' ? 'examples/web_counter/Counter.zan' : 'templates/web/web-orders/src/Orders.zan';
    const enabled = version !== 'retired';
    const input = version === 'canvas' ? 'examples/web_canvas/Reading.zan' : source;
    execFileSync(compiler, [join(__dirname, '../..', input), '--auto-stdlib', '--target', 'web',
      ...(version === 'canvas' ? ['--web-canvas'] : []),
      '--publish', ...(enabled ? ['--pwa'] : []), '-o', output]);
    const paths = ['index.html', 'app.css', 'app.wasm', 'zan-web.js', 'zan-sw.js'];
    if (enabled) paths.push('manifest.webmanifest', 'zan-icon-192.png', 'zan-icon-512.png');
    if (version === 'counter') paths.push('assets/book.svg');
    versions.push(new Map(paths.map(path => [scope + path, readFileSync(join(output, path))])));
  }
};

exports.check = async (browser, channel) => {
  let version = 0, corrupt = false, unavailable = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname === scope ? scope + 'index.html' : url.pathname;
    res.setHeader('Cache-Control', 'no-store');
    if (unavailable === 'disconnect') return req.socket.destroy();
    if (unavailable) return res.writeHead(503).end();
    if (path === '/favicon.ico') return res.writeHead(204).end();
    if (path === '/observer') return res.writeHead(200, {'Content-Type': 'text/html'}).end('outside');
    if (path === scope + 'api' || url.search === '?business' || req.method === 'POST') return res.end('dynamic ' + req.method);
    const bytes = versions[version].get(path);
    if (!bytes) return res.writeHead(404).end();
    res.setHeader('Content-Type', mime[path.split('.').at(-1)]);
    if (corrupt && path.endsWith('app.wasm')) {
      const changed = Buffer.from(bytes);
      changed[changed.length - 1] ^= 1;
      return res.end(changed);
    }
    res.end(bytes);
  });
  // Chromium rejects installation in an incognito context. Use a disposable
  // normal profile so the browser can check the actual installation criteria.
  const context = channel ? await browser.browserType().launchPersistentContext('', {channel, headless: true})
    : await browser.newContext();
  context.setDefaultTimeout(20000);
  if (browser.browserType().name() === 'webkit') context.setDefaultNavigationTimeout(60000);
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const base = origin + scope;
    const observer = await context.newPage();
    await observer.goto(origin + '/observer');
    const page = await context.newPage();
    await page.goto(base);
    await page.waitForSelector('html[data-zan=ready]');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), base + 'zan-sw.js');
    assert.equal(await observer.evaluate(() => navigator.serviceWorker.controller), null);
    if (channel) {
      const session = await context.newCDPSession(page);
      await session.send('Page.enable');
      const {errors, data} = await session.send('Page.getAppManifest');
      assert.deepEqual(errors, []);
      assert.equal(JSON.parse(data).name, '随手计数');
      const result = await session.send('Page.getInstallabilityErrors');
      assert.deepEqual(result.installabilityErrors, []);
      await session.detach();
    }
    const keys = () => observer.evaluate(() => caches.keys());
    const [first] = await keys();
    assert.ok(first.startsWith(`zan-web:${encodeURIComponent(base)}:`));
    const sibling = `zan-web:${encodeURIComponent(base + 'other/')}:keep`;
    await observer.evaluate(name => caches.open(name).then(() => true), sibling);
    assert.deepEqual(await page.evaluate(async () => Promise.all([
      fetch('api').then(r => r.text()), fetch('app.css?business').then(r => r.text()),
      fetch('app.css', {method: 'POST'}).then(r => r.text()),
    ])), ['dynamic GET', 'dynamic GET', 'dynamic POST']);
    const update = () => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const found = new Promise(resolve => registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker.addEventListener('statechange', () => {
          if (['installed', 'redundant'].includes(worker.state)) resolve(worker.state);
        });
      }, {once: true}));
      await registration.update();
      return Promise.race([found, new Promise(resolve => setTimeout(() => resolve('timeout'), 15000))]);
    });
    version = 1;
    corrupt = true;
    assert.equal(await update(), 'redundant');
    assert.deepEqual((await keys()).sort(), [first, sibling].sort());
    unavailable = true;
    await page.reload();
    await page.waitForSelector('html[data-zan=ready]');
    await page.click('[data-arg=up]');
    assert.equal(await page.textContent('output'), '1');
    assert.ok(await page.evaluate(() => document.querySelector('img').naturalWidth > 0));
    assert.equal(await page.evaluate(() => fetch('api').then(r => r.status)), 503);
    unavailable = corrupt = false;
    assert.equal(await update(), 'installed');
    assert.equal(await page.title(), '随手计数');
    assert.equal((await keys()).length, 3);
    await page.close();
    const waitFor = async predicate => {
      const deadline = Date.now() + 20000;
      while (!(await predicate())) {
        if (Date.now() > deadline) throw new Error(`Service worker transition timed out: ${await keys()}`);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    };
    // WebKit can retain a stale registration in the observer's JS realm
    // across activation. Wait for the new worker's cleanup first, then
    // verify its actual state in a fresh document outside the app scope.
    await waitFor(() => observer.evaluate(async key => !(await caches.has(key)), first));
    await observer.reload();
    await waitFor(() => observer.evaluate(async url =>
      (await navigator.serviceWorker.getRegistration(url))?.active?.state === 'activated', base));
    const second = (await keys()).find(key => key !== sibling);
    assert.ok(second && second !== first, JSON.stringify(await keys()));
    const desk = await context.newPage();
    unavailable = 'disconnect';
    if (channel) await context.setOffline(true);
    await desk.goto(base + 'index.html#/orders?open=1');
    await desk.waitForSelector('html[data-zan=ready]');
    assert.equal(await desk.evaluate(() => navigator.serviceWorker.controller?.scriptURL), base + 'zan-sw.js');
    await desk.fill('#clerk', '小溪');
    await desk.press('#clerk', 'Enter');
    await desk.waitForSelector('tbody tr:nth-child(3)');
    await desk.locator('tbody tr button').first().click();
    await desk.waitForFunction(() => document.querySelector('tbody').rows.length === 2);
    await desk.reload();
    await desk.waitForSelector('tbody tr');
    assert.equal(await desk.locator('tbody tr').count(), 2);
    if (channel) await context.setOffline(false);
    unavailable = false;
    version = 2;
    await desk.evaluate(async () => (await navigator.serviceWorker.ready).update().then(() => true));
    await desk.close();
    await waitFor(() => observer.evaluate(async () => !(await navigator.serviceWorker.getRegistrations()).length));
    assert.deepEqual(await keys(), [sibling]);
    console.log('PWA offline, rejected partial update, activation and retirement passed');
    version = 3;
    await canvas.check(browser, base, () => { unavailable = 'disconnect'; });
  } finally {
    await context.close();
    server.close();
  }
};
