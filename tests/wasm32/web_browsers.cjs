// Optional Playwright acceptance of actual published pages under a subpath.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {mkdirSync, readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium, firefox, webkit} = require('playwright');
const pwa = require('./web_pwa.cjs');
const components = require('./web_components.cjs');

const [compiler, work, ...names] = process.argv.slice(2);
const engines = {chrome: [chromium, 'chrome'], edge: [chromium, 'msedge'], firefox: [firefox], webkit: [webkit]};
const pages = {dom: 'web_dom/Program.zan', counter: '../../examples/web_counter/Counter.zan',
  books: 'web_app/Books.zan', orders: '../../templates/web/web-orders/src/Orders.zan'};
const files = new Map(), compressed = new Map();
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
      if (name === 'orders') compressed.set(`/demo/${name}/${path}`, readFileSync(join(output, path + '.gz')));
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
    const send = () => {
      const mime = path === '/demo/counter/app.wasm' ? 'application/octet-stream' : types[path.split('.').at(-1)];
      if (compressed.has(path) && req.headers['accept-encoding']?.includes('gzip')) {
        res.writeHead(200, {'Content-Type': mime, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding'}).end(compressed.get(path));
      } else res.writeHead(200, {'Content-Type': mime}).end(bytes);
    };
    if (path === '/demo/dom/app.wasm') onWasm(send);
    else send();
  });
  const bounded = promise => Promise.race([promise, new Promise((_, reject) => {
    setTimeout(() => reject(new Error('Missing HTTP request')), 15000).unref();
  })]);
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/demo/`;
    const context = await browser.newContext({viewport: {width: 375, height: 800}});
    context.setDefaultTimeout(15000);
    // On Windows, WebKit may start a separate process for a second tab.
    const navigation = {timeout: name === 'webkit' ? 60000 : 15000};
    context.setDefaultNavigationTimeout(navigation.timeout);
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.streams = 0;
      const stream = WebAssembly.instantiateStreaming;
      if (location.pathname.includes('/books/')) WebAssembly.instantiateStreaming = undefined;
      else if (stream) WebAssembly.instantiateStreaming = (...args) => {
        window.streams++;
        return stream(...args);
      };
    });
    page.on('pageerror', error => { errors.push(String(error)); console.error(name, error); });
    page.on('console', msg => { if (msg.type() === 'error' && !/404|Failed to load resource/.test(msg.text())) console.error(name, msg.text()); });
    await page.route('https://example.org/**', route => route.abort());
    await Promise.all([
      page.waitForRequest(r => r.url().includes('/dom/app.wasm?'), navigation),
      page.goto(base + 'dom/index.html', {waitUntil: 'domcontentloaded'}),
    ]);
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
    // Only the DOM fixture references an external image. Leave subsequent
    // requests, especially the cancellation test, on the native network path.
    await page.unroute('https://example.org/**');
    await page.goto(base + 'counter/index.html');
    await page.waitForSelector('html[data-zan=ready]');
    assert.equal(await page.evaluate(() => window.streams), 0);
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
    for (const area of ['local', 'session', 'indexed']) {
      await page.click('#' + area);
      await page.waitForFunction(expected => document.querySelector('#stored').textContent === expected,
        `${area} 卷一📖 200 200 200  200 404`);
    }
    const orders = base + 'orders/index.html';
    const [download] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/orders/app.wasm?'), navigation),
      page.goto(orders + '#/orders?open=1'),
    ]);
    await page.waitForSelector('html[data-zan=ready]');
    assert.equal(download.headers()['content-encoding'], 'gzip');
    assert.equal(await page.evaluate(() => window.streams), 1);
    const enter = async clerk => {
      await page.fill('#clerk', clerk);
      await page.press('#clerk', 'Enter');
    };
    await enter('   ');
    assert.equal(await page.textContent('#error'), '请填写值班人姓名');
    await enter('小溪');
    const rows = page.locator('tbody tr');
    await page.waitForSelector('tbody tr');
    assert.equal(await rows.count(), 3);
    assert.equal(await page.textContent('nav [aria-current=page]'), '订单');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await rows.first().locator('button').click();
    await page.waitForFunction(() => document.querySelector('tbody').rows.length === 2);
    assert.equal(await rows.count(), 2);
    assert.equal(await page.textContent('[role=status]'), 'A107 已发货');
    await page.click('.toolbar button');
    await page.waitForURL(orders + '#/orders?open=0');
    await page.waitForSelector('tbody tr:nth-child(5)');
    await rows.first().locator('button').click();
    await page.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('已恢复'));
    assert.equal(await page.textContent('[role=status]'), 'A107 已恢复为待发货');
    await page.goBack();
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 3);
    await page.goForward();
    await page.waitForSelector('tbody tr:nth-child(5)');
    await page.click('nav a[href="#/"]');
    await page.waitForSelector('dl');
    assert.deepEqual(await page.locator('dd').allTextContents(), ['3', '2']);
    await page.evaluate(() => { location.hash = '#/missing'; });
    await page.waitForSelector('section[data-zweb-route="*"]');
    await page.click('section[data-zweb-route="*"] a');
    await page.click('section a.primary');
    await page.waitForSelector('tbody tr');
    await rows.first().locator('button').click();
    await page.waitForFunction(() => document.querySelector('tbody').rows.length === 2);
    await page.reload();
    await page.waitForSelector('html[data-zan=ready]');
    await page.waitForSelector('tbody tr');
    assert.equal(await rows.count(), 2);
    assert.equal(await page.textContent('.kicker span'), '小溪');
    await page.click('.toolbar button');
    await page.waitForSelector('tbody tr:nth-child(5)');
    assert.equal(await rows.first().locator('button').textContent(), '撤销');
    await page.click('.toolbar button');
    await page.waitForURL(orders + '#/orders?open=1');
    // A separate tab shares IndexedDB and preferences but has no clerk.
    const tab = await context.newPage();
    await tab.goto(orders + '#/orders');
    await tab.fill('#clerk', '小林');
    await tab.press('#clerk', 'Enter');
    await tab.waitForSelector('tbody tr');
    assert.equal(await tab.locator('tbody tr').count(), 2);
    await tab.goto(orders + '#/orders?open=0');
    await tab.waitForSelector('tbody tr:nth-child(5)');
    await tab.close();
    await page.click('.leave');
    await page.waitForURL(orders + '#/');
    await page.reload();
    await page.waitForSelector('#clerk');
    assert.equal(await page.inputValue('#clerk'), '');
    await page.addInitScript(() => {
      for (const prop of ['indexedDB', 'localStorage', 'sessionStorage']) {
        Object.defineProperty(window, prop, {get() { throw new DOMException('disabled', 'SecurityError'); }});
      }
    });
    await page.reload();
    await enter('临时值班');
    await page.click('section a.primary');
    await rows.first().locator('button').click();
    await page.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('未保存'));
    assert.equal(await rows.count(), 2);
    assert.match(await page.innerText('aside'), /重新登记/);
    for (const path of files.keys()) if (!path.endsWith('.html')) assert.ok(loaded.has(path), path);
    assert.deepEqual(errors, []);
    await context.close();
    await pwa.check(browser, channel);
    await components.check(browser);
    console.log(`${name} ${browser.version()} passed`);
  } finally {
    await browser.close();
    server.close();
  }
}

(async () => {
  publish();
  pwa.publish(compiler, work);
  components.publish(compiler, work);
  for (const name of names.length ? names : Object.keys(engines)) {
    try { await check(name); }
    catch (error) { console.error(name, error); process.exitCode = 1; }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
