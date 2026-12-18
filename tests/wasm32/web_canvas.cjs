// Exercise the standard Progress control, including the CPU -> RGBA bridge.
const assert = require('node:assert/strict');

exports.check = async (browser, base, disconnect) => {
  const context = await browser.newContext({viewport: {width: 375, height: 800}, deviceScaleFactor: 2});
  context.setDefaultTimeout(20000);
  context.setDefaultNavigationTimeout(60000);
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    await page.addInitScript(() => {
      let count = 0;
      const put = CanvasRenderingContext2D.prototype.putImageData;
      CanvasRenderingContext2D.prototype.putImageData = function(image, ...args) {
        let fill = 0;
        for (let i = 0; i < image.data.length; i += 4) {
          if (image.data[i] === 0 && image.data[i+1] === 117 &&
              image.data[i+2] === 104 && image.data[i+3] === 255) fill++;
        }
        window.frame = {count: ++count, fill, width: image.width, height: image.height};
        return put.call(this, image, ...args);
      };
    });
    await page.goto(base);
    await page.waitForSelector('html[data-zan=ready] canvas[data-zan-canvas=ready]');
    assert.equal(await page.evaluate(() => !!crossOriginIsolated), false);
    const first = await page.evaluate(() => window.frame);
    assert.deepEqual([first.width, first.height], [448, 448]);
    assert.ok(first.fill > 1000, JSON.stringify(first));
    await page.press('#pages', 'End');
    assert.equal(await page.textContent('output'), '100');
    await page.waitForFunction(n => window.frame.fill > n * 2.45, first.fill);
    const el = page.locator('canvas');
    await el.evaluate(c => { c.style.display = 'none'; });
    await page.click('button');
    assert.equal(await page.textContent('output'), '0');
    await el.evaluate(c => { c.style.width = c.style.height = '160px'; c.style.display = ''; });
    await page.waitForFunction(() => window.frame.width === 320 && window.frame.fill === 0);
    await el.evaluate(c => { c.style.width = '3000px'; });
    await page.waitForSelector('canvas[data-zan-canvas=error]');
    await el.evaluate(c => { c.style.width = '160px'; });
    await page.waitForSelector('canvas[data-zan-canvas=ready]');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    disconnect();
    await page.reload();
    await page.waitForSelector('canvas[data-zan-canvas=ready]');
    assert.equal(await page.evaluate(() => window.frame.fill), first.fill);
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.reload();
    await page.waitForSelector('html[data-zan=ready] canvas[data-zan-canvas=error]');
    await page.click('button');
    assert.equal(await page.textContent('output'), '0');
    assert.deepEqual(errors, []);
    console.log('Canvas pixels, scale, visibility, bounds, offline restart and DOM fallback passed');
  } finally {
    await context.close();
  }
};
