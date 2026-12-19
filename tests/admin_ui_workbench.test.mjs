// Build frontend/admin-ui with build:zan first. Reuse the Grid UI suite's Playwright installation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const requireGrid = createRequire(new URL('../frontend/bi-zan-grid/packages/zan-grid/package.json', import.meta.url));
const { chromium, expect } = requireGrid('@playwright/test');
const dist = fileURLToPath(new URL('../frontend/admin-ui/dist/', import.meta.url));
const origin = 'http://localhost:9370';

async function openWorkbench(t, mode, { width = 1440, size = 3, charts = [], config = {}, row = {} } = {}) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  t.after(() => assert.deepEqual(errors, []));
  const profile = { UserName: 'user', UserID: 11, NickName: '示例用户', RoleID: 2 };
  const departments = Array.from({ length: size }, (_, index) => ({ id: index + 1, name: `部门 ${index + 1}` }));
  departments[1] = { id: 2, name: '业务组', parentId: 1, city: '上海' };
  const fixtures = {
    login: { ...profile, AccessToken: 'fixture' }, me: profile,
    menu: ['overview', 'customers'].map((name, i) => ({
      name, path: `/admin/${name}`, component: 'layout.base$view.vlist',
      meta: { title: ['工作台', '客户管理'][i], order: i + 1, icon: 'lucide:users', keepAlive: true }
    })),
    summary: { stats: [{ label: '客户总数', value: 120, path: '/admin/customers' }], showUsersCard: false, logins: [] },
    conf: {
      Conf: { showPages: true, pageSize: 10 },
      Charts: charts,
      Columns: [{ label: '客户名称', field: 'name', width: 180 }, { label: '积分', field: 'score', width: 180 }],
      Filters: [{ Type: 'input', Name: '客户名称', Field: 'name' }, { Type: 'date', Name: '签约日期', Field: 'day' }],
      LeftPanel: mode ? { mode, title: '部门', dataUrl: 'departments', paramField: 'deptId', subtitleField: 'city' } : null,
      ...config
    },
    departments
  };
  const reads = [];
  const scripts = new Set();
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.fulfill({ json: {} });
    if (url.pathname.startsWith('/ui/')) {
      if (url.pathname.endsWith('.js')) scripts.add(url.pathname.split('/').pop());
      const asset = resolve(dist, url.pathname.slice(4));
      const isAsset = asset.startsWith(dist) && !asset.endsWith(sep) && existsSync(asset) && asset !== resolve(dist);
      return route.fulfill({ path: isAsset ? asset : resolve(dist, 'index.html') });
    }
    const endpoint = url.pathname.split('/').pop().toLowerCase();
    let data = fixtures[endpoint] ?? {};
    if (endpoint === 'conf' && url.pathname.includes('overview')) data = { pageType: 'dashboard', showGlobalMetrics: false };
    if (endpoint === 'departments' && !fixtures.departments) {
      return route.fulfill({ json: { code: 500, msg: '暂时无法读取' } });
    }
    if (endpoint === 'list') {
      const query = request.postDataJSON();
      reads.push(query);
      data = query.name ? { rows: [], total: 0 } : { rows: [{ id: 1, name: `客户 ${query.deptId ?? 1}`, score: 20, ...row }], total: 120 };
      if (query.deptId === 1) data.summary = [{ label: '部门客户数', value: 120 }];
    }
    return route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(`${origin}/ui/login`);
  await page.locator('#zan-user').fill('user');
  await page.locator('#zan-password').fill('example');
  await page.locator('button[type=submit]').click();
  const customers = page.getByText('客户总数', { exact: true });
  await customers.waitFor();
  scripts.clear();
  await customers.click();
  if (config.pageType !== 'bi') await expect(page.locator('td[data-field=name]')).toHaveText('客户 1');
  return { page, reads, fixtures, departments, scripts };
}

async function tagColors(locator) {
  return locator.evaluateAll(nodes => nodes.map(el => {
    const css = getComputedStyle(el);
    return [css.color, css.backgroundColor];
  }));
}

function luminance(css) {
  const channels = css.match(/[\d.]+/g).map(Number);
  assert.equal(channels.length, 3, css);
  const [r, g, b] = channels.map(channel => {
    const c = css.startsWith('rgb(') ? channel / 255 : channel;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
}

test('plain list loads dates and dialogs only on demand and shares status tags with detail', async t => {
  const options = ['未通过', '未启用', 'inactive', '2026年度', '待审核', '已完成', '草稿', '自定义'].map((label, i) => ({
    value: i + 1, label, ...(i === 7 ? { type: 'success' } : {})
  }));
  const fields = options.map(({ value }) => `state${value}`);
  const { page, reads, scripts } = await openWorkbench(t, null, {
    width: 1680,
    row: Object.fromEntries(fields.map((field, i) => [field, i + 1])),
    config: {
      Filters: [],
      Tools: [{ Name: '详情', Action: 'Detail', NeedRow: true }],
      Columns: [{ label: '客户名称', field: 'name', width: 140 },
        ...fields.map(field => ({ label: field, field, width: 108, type: 'dict', options }))]
    }
  });
  const tags = page.locator('td[data-field^="state"] .n-tag');
  await expect(tags).toHaveCount(fields.length);
  t.diagnostic([...scripts].join(', '));
  assert.equal([...scripts].some(name => /^(naive-date|zan-layer|xlsx|IconPicker)-/.test(name)), false);
  assert.deepEqual(await tags.evaluateAll(nodes => nodes.map(el => el.dataset.tone)),
    ['error', 'default', 'default', 'default', 'warning', 'success', 'info', 'success']);
  const light = await tagColors(tags);
  assert.deepEqual(light[1], light[2]);
  assert.deepEqual(light[1], light[3]);
  assert.deepEqual(light[5], light[7]);
  assert.equal(new Set(light.map(pair => pair.join())).size, 5);
  let dark;
  for (const index of [0, 1, 3, 4, 5, 2]) {
    await page.getByText('皮肤', { exact: true }).click();
    await page.locator('.skin-card').nth(index).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.n-drawer')).toBeHidden();
    dark = await tagColors(tags);
    for (const pair of dark) {
      const [a, b] = pair.map(luminance);
      const ratio = Math.max(a, b) / Math.min(a, b);
      assert.ok(ratio >= 4.5, `Skin ${index} ${pair.join(' on ')} contrast ${ratio}`);
    }
  }
  for (const [index, pair] of dark.entries()) assert.notDeepEqual(pair, light[index]);
  await page.locator('td[data-field=name]').dblclick();
  const detail = page.locator('.detail-drawer-container .n-tag');
  await expect(detail).toHaveCount(fields.length);
  assert.deepEqual(await tagColors(detail), dark);
  assert.ok([...scripts].some(name => name.startsWith('zan-layer-')));
  assert.equal(reads.length, 1);
});

test('inline icon editor is requested only when an editable cell is opened', async t => {
  const { page, scripts } = await openWorkbench(t, null, {
    row: { icon: 'carbon:search' },
    config: {
      Filters: [],
      Columns: [{ label: '客户名称', field: 'name' }, { label: '图标', type: 'icon', field: 'icon', editable: true }]
    }
  });
  const loaded = () => [...scripts].some(name => name.startsWith('IconPicker-'));
  assert.equal(loaded(), false);
  await page.locator('td[data-field=icon]').dblclick();
  await expect(page.getByPlaceholder('搜索图标（支持中文名称）...')).toBeVisible();
  assert.ok(loaded());
});

test('BI tables respect dictionary labels and explicit tones without a list request', async t => {
  const { page, reads } = await openWorkbench(t, null, {
    config: {
      pageType: 'bi', Filters: [],
      tables: [{
        title: '审核状态',
        columns: [{ field: 'status', label: '状态', type: 'dict',
          Options: [{ Value: 1, Label: '未通过' }, { Value: 2, Label: '待复核', Type: 'info' }] }],
        rows: [{ status: 1 }, { status: 2 }]
      }]
    }
  });
  const tags = page.locator('.n-data-table .n-tag');
  await expect(tags).toHaveText(['未通过', '待复核']);
  assert.deepEqual(await tags.evaluateAll(nodes => nodes.map(el => el.dataset.tone)), ['error', 'info']);
  assert.equal(reads.length, 0);
});

test('narrow tree preserves ancestors and selection during reset and failed refresh', async t => {
  const { page, reads, fixtures, departments } = await openWorkbench(t, 'tree', { width: 390 });
  const toggle = page.locator('.master-toggle');
  await expect(page.locator('.summary-kpi-label')).toHaveText('部门客户数');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  for (const selector of ['.zan-table-container', '.zan-table-pagination']) {
    assert.ok(await page.locator(selector).evaluate(el => el.clientWidth > 340 && el.scrollWidth <= el.clientWidth));
  }
  await toggle.click();
  await page.getByLabel('搜索部门').fill('上海');
  await expect(page.locator('.n-tree')).toContainText('部门 1');
  await page.getByText('业务组', { exact: true }).click();
  await expect(toggle).toBeFocused();
  await expect(page.locator('td[data-field=name]')).toHaveText('客户 2');
  await expect(page.locator('.summary-kpi-label')).toHaveCount(0);
  assert.deepEqual(reads.map(read => read.deptId), [1, 2]);

  const refresh = page.getByRole('button', { name: '刷新部门' });
  fixtures.departments = null;
  await refresh.click();
  await expect(page.locator('.master-error')).toContainText('保留上次结果');
  await expect(page.locator('td[data-field=name]')).toHaveText('客户 2');
  fixtures.departments = departments;
  await page.getByRole('button', { name: '重试' }).click();
  await expect.poll(() => reads.length).toBe(3);

  const input = page.getByPlaceholder('请输入客户名称');
  await input.fill('无匹配');
  await input.press('Enter');
  await page.getByRole('button', { name: '重置查询条件' }).click();
  await expect(input).toHaveValue('');
  await expect(page.locator('td[data-field=name]')).toHaveText('客户 2');
  assert.deepEqual(reads.at(-1), { page: 1, pageSize: 10, deptId: 2 });
  fixtures.departments = [];
  await refresh.click();
  await expect(page.locator('.table-feedback')).toContainText('暂无可用部门');
  await expect(page.locator('td[data-field=name]')).toHaveCount(0);
  await input.press('Enter');
  fixtures.departments = departments;
  await refresh.click();
  await expect(page.locator('td[data-field=name]')).toHaveText('客户 1');
  assert.deepEqual(reads.map(read => read.deptId), [1, 2, 2, 2, 2, 1]);
});

test('large category list supports keyboard navigation beyond the mounted rows', async t => {
  const { page } = await openWorkbench(t, 'list', { size: 5000 });
  const first = page.locator('.master-row button[data-row="0"]');
  await first.press('End');
  const last = page.locator('.master-row button[data-row="4999"]');
  await expect(last).toBeFocused();
  assert.ok(await page.locator('.master-row').count() < 50);
  await last.press('Enter');
  await expect(page.locator('td[data-field=name]')).toHaveText('客户 5000');
  await last.press('Home');
  await expect(first).toBeFocused();
  await first.press('ArrowDown');
  await expect(page.locator('.master-row button[data-row="1"]')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await page.getByLabel('搜索部门').fill('无匹配');
  await page.getByRole('button', { name: '清空搜索' }).click();
  await expect(page.getByLabel('搜索部门')).toHaveValue('');
});

test('six skins update grid, chart, calendar, drawer, tree and pagination without list reads', async t => {
  const { page, reads } = await openWorkbench(t, 'tree', {
    charts: [{ title: '积分', type: 'bar', height: 148, categoryField: 'name', valueFields: ['score'] }]
  });
  const background = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor);
  const collected = new Set();
  for (let i = 0; i < 6; i++) {
    await page.getByText('皮肤', { exact: true }).click();
    const card = page.locator('.skin-card').nth(i);
    await card.click();
    const panel = page.locator('.master-panel');
    const drawer = page.locator('.n-drawer');
    await expect.poll(async () => (await background(drawer)) === (await background(panel))).toBe(true);
    collected.add(await background(panel));
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    const grid = page.locator('.zan-grid');
    const { cell, surface, primary } = await grid.evaluate(el => {
      const css = getComputedStyle(el);
      return {
        cell: css.getPropertyValue('--zan-grid-cell-bg'),
        surface: css.getPropertyValue('--zan-surface'),
        primary: `rgb(${css.getPropertyValue('--primary-color').trim().split(/\s+/).join(', ')})`
      };
    });
    assert.ok(cell && cell === surface);
    await expect.poll(() => grid.locator('td[data-field=name]').evaluate(el => el.offsetHeight)).toBe(i === 5 ? 30 : 36);
    const chart = page.locator('.zan-table-container svg[role=img] rect');
    await expect.poll(() => chart.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).fill)))
      .toEqual(expect.arrayContaining([await background(panel), primary]));
    await page.locator('.n-date-picker input').first().click();
    await expect(page.locator('.n-date-panel')).toHaveCSS('background-color', await background(panel));
    await expect(page.locator('.n-pagination-item--active')).toHaveCSS('background-color', await background(page.locator('.n-tree-node--selected')));
    await page.keyboard.press('Escape');
    await expect(page.locator('.n-date-panel')).toBeHidden();
  }
  assert.equal(collected.size, 5); // Compact and Porcelain share the same surface.
  assert.equal(reads.length, 1);
});
