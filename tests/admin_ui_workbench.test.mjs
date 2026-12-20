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

async function openWorkbench(t, mode, { width = 1440, size = 3, charts = [], config = {}, row = {}, listRows, saveField, beforeList, multiTab, stats = [] } = {}) {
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
      meta: { title: ['工作台', '客户管理'][i], order: i + 1, icon: 'lucide:users', keepAlive: true, multiTab: i === 1 && multiTab }
    })),
    summary: { stats: [{ label: '客户总数', value: 120, path: '/admin/customers' }, ...stats], showUsersCard: false, logins: [] },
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
  const configurations = [];
  const optionReads = [];
  const writes = [];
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
    if (endpoint === 'conf') configurations.push(url.pathname.split('/').at(-2));
    let data = fixtures[endpoint] ?? {};
    if (endpoint === 'conf' && url.pathname.includes('overview')) data = { pageType: 'dashboard', showGlobalMetrics: false };
    if (endpoint === 'departments' && !fixtures.departments) {
      return route.fulfill({ json: { code: 500, msg: '暂时无法读取' } });
    }
    if (endpoint === 'options') {
      const source = url.pathname.split('/').at(-2);
      optionReads.push(source);
      data = [{ id: 0, name: `${url.searchParams.get('city') || source}名称`, code: 'N', title: `${source}简称` }];
    }
    if (endpoint === 'field' || endpoint === 'save' || endpoint === 'addsave') {
      const payload = request.postDataJSON();
      writes.push(payload);
      if (saveField) return route.fulfill({ json: await saveField(payload, writes.length) });
    }
    if (endpoint === 'list') {
      const query = request.postDataJSON();
      reads.push(query);
      data = query.name ? { rows: [], total: 0 } : { rows: listRows ?? [{ id: 1, name: `客户 ${query.deptId ?? 1}`, score: 20, ...row }], total: listRows?.length ?? 120 };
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
  if (beforeList) await beforeList(page);
  scripts.clear();
  await customers.click();
  if (config.pageType === 'form') await expect(page.locator('.dynamic-form-page')).toBeVisible();
  else if (config.pageType === 'workflow' || config.pageType === 'canvas') await expect(page.locator('.wf-shell')).toBeVisible();
  else if (config.pageType === 'wiki') await expect(page.locator('.wiki-space-page')).toBeVisible();
  else if (config.pageType === 'dashboard') await expect(page.locator('.dynamic-dashboard-page')).toBeVisible();
  else if (config.pageType !== 'bi') await expect(page.locator('td[data-field=name]').first()).toHaveText('客户 1');
  return { page, reads, fixtures, departments, scripts, optionReads, writes, configurations };
}

const inputField = (page, key) => page.locator(`[data-zan-field="${key}"] input:visible`).first();

test('dynamic forms normalize defaults, focus invalid groups and omit inactive option branches', async t => {
  const { page, writes } = await openWorkbench(t, null, {
    config: {
      pageType: 'form', submitAllTabs: true, values: { revision: 7, extra: '旧分支' },
      tabs: [
        { key: 'base', label: '基本信息', formItems: [
          { field: 'limit', component: 'input-number', label: '额度', defaultValue: '12' },
          { field: 'mode', component: 'input', label: '模式', defaultValue: '普通' }
        ] },
        { key: 'detail', label: '业务配置', formItems: [
          { field: 'owner', label: '负责人', required: true,
            propsWhen: [{ when: { field: 'mode', equals: '加急' }, placeholder: '填写加急负责人' }] },
          { field: 'region', component: 'select', label: '地区', defaultValue: 'north',
            optionsWhen: [{ when: { field: 'mode', equals: '加急' }, options: [
              { value: 'north', label: '北区', fields: [{ field: 'extra', label: '附加', component: 'input' }] }
            ] }] }
        ] }
      ]
    }
  });
  await inputField(page, 'mode').press('Control+s');
  await expect(page.getByText('负责人不能为空')).toBeVisible();
  await expect(inputField(page, 'owner')).toBeFocused();
  assert.equal(writes.length, 0);
  await inputField(page, 'owner').fill('林知夏');
  await page.getByText('基本信息', { exact: true }).click();
  await inputField(page, 'mode').press('Control+s');
  await expect.poll(() => writes.length).toBe(1);
  assert.deepEqual(writes[0], { revision: 7, limit: 12, mode: '普通', owner: '林知夏', region: 'north' });
  await inputField(page, 'mode').fill('加急');
  await page.getByText('业务配置', { exact: true }).click();
  await expect(inputField(page, 'owner')).toHaveAttribute('placeholder', '填写加急负责人');
  await inputField(page, 'extra').fill('新分支');
  await inputField(page, 'extra').press('Control+s');
  await expect.poll(() => writes.length).toBe(2);
  assert.equal(writes[1].extra, '新分支');
});

test('dialog fields share dependent options and refresh once for changed parameters', async t => {
  const { page, optionReads, writes } = await openWorkbench(t, null, {
    config: { Filters: [], Tools: [{ Action: 'Add', Name: '新建客户', schema: { sections: [{ fields: [
      { field: 'city', label: '城市', component: 'input', defaultValue: '上海' },
      { field: 'note', label: '备注', component: 'input' },
      ...['owner', 'reviewer'].map(field => ({
        field, label: field, component: 'select', props: { optionsUrl: '/staff/options', dependsOn: 'city' }
      }))
    ] }] } }] }
  });
  await page.getByText('新建客户', { exact: true }).click();
  await expect(inputField(page, 'city')).toHaveValue('上海');
  assert.deepEqual(optionReads, ['staff']);
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname.endsWith('/staff/options') && url.searchParams.get('city') === '宁波', async route => {
    await delayed;
    await route.fulfill({ json: { code: 0, data: [{ id: 1, name: '旧候选' }] } });
  });
  try {
    const slow = page.waitForRequest(request => new URL(request.url()).searchParams.get('city') === '宁波');
    await inputField(page, 'city').fill('宁波');
    await slow;
    await inputField(page, 'city').fill('杭州');
    await expect.poll(() => optionReads.length).toBe(2);
  } finally {
    release();
  }
  for (const key of ['owner', 'reviewer']) {
    const select = page.locator(`[data-zan-field=${key}] .n-base-selection`);
    await select.click();
    await page.locator('.n-base-select-option:visible').getByText('杭州名称').click();
    await expect(page.locator('.n-base-select-menu:visible')).toHaveCount(0);
    await expect(select).toContainText('杭州名称');
  }
  await inputField(page, 'note').fill('保留输入');
  await inputField(page, 'note').press('Control+Enter');
  await expect(page.locator('.form-renderer-container')).toBeHidden();
  assert.deepEqual(optionReads, ['staff', 'staff']);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].owner, 0);
  assert.equal(writes[0].reviewer, 0);
  assert.equal(writes[0].city, '杭州');
  assert.equal(writes[0].note, '保留输入');
});

test('saving a group keeps sibling drafts through a rejected save, retry and server readback', async t => {
  const { page, writes, fixtures } = await openWorkbench(t, null, {
    config: {
      pageType: 'form', dataUrl: 'settings',
      tabs: [
        { key: 'base', label: '基本信息', formItems: [{ field: 'company', label: '公司' }] },
        { key: 'address', label: '联系信息', FormItems: [{ Field: 'city', Label: '城市', DefaultValue: '北京' }] }
      ]
    },
    saveField: (_, n) => {
      if (n === 1) return { code: 500, msg: '公司已存在' };
      fixtures.settings = { company: '赞科技有限公司', city: '服务端旧值' };
      return { code: 0 };
    }
  });
  await page.getByText('联系信息', { exact: true }).click();
  const city = inputField(page, 'city');
  await expect(city).toHaveValue('北京');
  await city.fill('南京');
  await page.getByText('基本信息', { exact: true }).click();
  const company = inputField(page, 'company');
  await company.fill('赞');
  await company.press('Control+s');
  await expect(page.locator('.dynamic-form-page .n-alert')).toContainText('公司已存在');
  await expect(company).toHaveValue('赞');
  await company.fill('赞科技');
  await company.press('Control+s');
  await expect(company).toHaveValue('赞科技有限公司');
  await page.getByText('联系信息', { exact: true }).click();
  await expect(city).toHaveValue('南京');
  assert.deepEqual(writes, [{ company: '赞' }, { company: '赞科技' }]);
});

test('collapsed filters defer controls and share option reads while keeping per-field labels and values', async t => {
  const select = (Field, OptionsUrl, extra) => ({ Type: 'select', Name: Field, Field, OptionsUrl, ...extra });
  const { page, optionReads, scripts, reads } = await openWorkbench(t, null, {
    width: 1680,
    config: { Filters: [
      select('owner', '/staff'), select('reviewer', '/staff/', { OptionsLabelField: 'title', OptionsValueField: 'code' }),
      select('kind', '/unused', { Options: [{ label: '固定', value: 1 }] }),
      select('region', '/regions'), { Type: 'date', Name: '日期', Field: 'day' }
    ] }
  });
  const fields = page.locator('.inline-filter-item');
  const selectOption = async (index, label) => {
    await fields.nth(index).locator('.n-base-selection').click();
    await page.locator('.n-base-select-option').getByText(label, { exact: true }).click();
  };
  const calendar = () => [...scripts].some(name => name.startsWith('naive-date-'));
  await expect(fields.nth(2)).toBeVisible();
  await expect.poll(() => optionReads.length).toBeGreaterThan(0);
  t.diagnostic(`initial options=${optionReads.join(',')} fields=${await fields.count()} calendar=${calendar()}`);
  assert.deepEqual(optionReads, ['staff']);
  assert.equal(calendar(), false);
  await expect(fields).toHaveCount(3);
  await selectOption(0, 'staff名称');
  await selectOption(1, 'staff简称');
  await expect.poll(() => reads.at(-1).reviewer).toBe('N');
  assert.equal(reads.at(-1).owner, 0);
  await page.getByText('更多筛选').click();
  await expect(fields.nth(4).locator('.n-date-picker')).toBeVisible();
  assert.ok(calendar());
  await selectOption(3, 'regions名称');
  await page.getByText('收起筛选').click();
  await expect(page.locator('.active-filters')).toContainText('region');
  await page.getByText('更多筛选').click();
  await expect(fields.nth(3)).toContainText('regions名称');
  assert.deepEqual(optionReads, ['staff', 'regions']);
  assert.equal(reads.length, 4);
});

const editColumns = [
  { label: '客户名称', field: 'name', editable: true },
  { label: '启用', field: 'enabled', type: 'switch' }
];

test('numeric and string row keys support switch saves and failures never trigger a second write', async t => {
  for (const id of [1, 'c1']) {
    const { page, writes, reads } = await openWorkbench(t, null, {
      row: { id, enabled: 0 }, config: { Filters: [], Columns: editColumns },
      saveField: (_, n) => n === 1 ? { code: 0 } : { code: 500, msg: '无法修改状态' }
    });
    const toggle = page.locator('td[data-field=enabled] .n-switch');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(page.getByText('无法修改状态')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    assert.deepEqual(writes.map(w => [w.data.id, w.field, w.value]), [[id, 'enabled', 1], [id, 'enabled', 0]]);
    assert.equal(reads.length, 1);
  }
});

function wideList(rowCount) {
  return {
    listRows: Array.from({ length: rowCount }, (_, i) => ({ id: `client-${i}`, name: `客户 ${i + 1}`, score: i })),
    config: { Filters: [], Conf: { showPages: false }, Columns: [
      { field: 'name', label: '客户名称', pinned: 'left', width: 150 },
      ...Array.from({ length: 160 }, (_, i) => ({ field: `m${i}`, label: `指标 ${i}`, width: 130, editable: true })),
      { field: 'score', label: '积分', pinned: 'right', width: 110 }
    ] }
  };
}

const customerTabs = page => page.locator('.tab-viewport [data-tab-id]').filter({ hasText: '客户管理' });
const overviewTab = page => page.locator('.tab-viewport [data-tab-id]').filter({ hasText: '工作台' });
const customerCell = page => page.locator('td[data-field=name]').first();
const reloadTab = page => page.getByRole('button', { name: '刷新页面', exact: true });

async function chooseTabAction(page, tab, label) {
  await tab.click({ button: 'right' });
  await page.getByText(label, { exact: true }).click();
}

test('refreshing one tab never evicts the dashboard or reloads the page being closed', async t => {
  const { page, reads, configurations } = await openWorkbench(t);
  const cell = customerCell(page);
  for (let i = 0; i < 10; i++) {
    const previous = await cell.elementHandle();
    await reloadTab(page).click();
    await expect.poll(() => previous.evaluate(el => el.isConnected)).toBe(false);
    await expect(cell).toHaveText('客户 1');
  }
  assert.equal(reads.length, 11);
  await customerTabs(page).press('Delete');
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await expect(customerTabs(page)).toHaveCount(0);
  t.diagnostic(`configuration requests after 10 refreshes and close: ${configurations.join(', ')}`);
  assert.equal(configurations.filter(name => name === 'overview').length, 1);
  assert.equal(configurations.filter(name => name === 'customers').length, 11);
});

test('query-specific tabs retain independent drafts and close only their own page', async t => {
  const { page, reads } = await openWorkbench(t, null, {
    multiTab: true,
    stats: [{ label: '第二部门', value: 20, path: '/admin/customers?deptId=2' }]
  });
  const input = page.getByPlaceholder('请输入客户名称');
  const tabs = customerTabs(page);
  await input.fill('全体草稿');
  await overviewTab(page).click();
  await page.getByText('第二部门', { exact: true }).click();
  await expect(customerCell(page)).toHaveText('客户 2');
  await expect(tabs).toHaveCount(2);
  await input.fill('部门草稿');
  await tabs.first().click();
  await expect(customerCell(page)).toHaveText('客户 1');
  await expect(input).toHaveValue('全体草稿');
  await reloadTab(page).click();
  await expect(input).toHaveValue('');
  await expect(customerCell(page)).toHaveText('客户 1');
  await input.fill('关闭时清除');
  await tabs.last().click();
  await expect(input).toHaveValue('部门草稿');
  await tabs.first().press('Delete');
  await expect(tabs).toHaveCount(1);
  await expect(input).toHaveValue('部门草稿');
  assert.deepEqual(reads.map(read => read.deptId), [undefined, '2', undefined]);
  await overviewTab(page).click();
  await page.getByText('客户总数', { exact: true }).click();
  await expect(customerCell(page)).toHaveText('客户 1');
  await expect(input).toHaveValue('');
  assert.equal(reads.length, 4);
});

test('close all retains pinned tabs, but changing users releases even pinned pages', async t => {
  const { page, fixtures } = await openWorkbench(t, null, {
    multiTab: true,
    stats: [{ label: '第二部门', value: 20, path: '/admin/customers?deptId=2' }]
  });
  const tabs = customerTabs(page);
  await chooseTabAction(page, tabs, '固定标签');
  await overviewTab(page).click();
  await page.getByText('第二部门', { exact: true }).click();
  await expect(customerCell(page)).toHaveText('客户 2');
  await chooseTabAction(page, tabs.last(), '关闭所有');
  await expect(tabs).toHaveCount(1);
  await expect(customerCell(page)).toHaveText('客户 1');
  await tabs.press('Delete');
  await expect(tabs).toHaveCount(1);
  await page.getByRole('button', { name: '示例用户' }).click();
  await page.getByText('退出登录', { exact: true }).click();
  await page.getByRole('button', { name: '确认', exact: true }).click();
  await page.locator('#zan-user').fill('other');
  fixtures.me = { ...fixtures.me, UserID: 12, UserName: 'other', NickName: '其他用户' };
  await page.locator('#zan-password').fill('example');
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('button', { name: '其他用户' })).toBeVisible();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await expect(tabs).toHaveCount(0);
});

test('workspace restores open tabs after browser reload with the latest single-tab query', async t => {
  const { page, reads, fixtures } = await openWorkbench(t, null, {
    stats: [{ label: '第二部门', value: 20, path: '/admin/customers?deptId=2' }]
  });
  await overviewTab(page).click();
  await page.getByText('第二部门', { exact: true }).click();
  await expect(customerCell(page)).toHaveText('客户 2');
  await expect(customerTabs(page)).toHaveCount(1);
  await overviewTab(page).click();
  await page.reload();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await expect(customerTabs(page)).toHaveCount(1);
  await customerTabs(page).click();
  await expect(customerCell(page)).toHaveText('客户 2');
  assert.deepEqual(reads.map(read => read.deptId), [undefined, '2', '2']);
  await overviewTab(page).click();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  fixtures.menu.pop();
  await page.reload();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await expect(customerTabs(page)).toHaveCount(0);
});

test('switching tenant discards the old workspace before the browser saves tabs on unload', async t => {
  const { page, fixtures } = await openWorkbench(t);
  fixtures.meta = {
    tenantSwitcher: {
      currentId: 0, switchUrl: '/api/shell/switch',
      options: [{ value: 0, label: '平台' }, { value: 1, label: '企业甲' }]
    }
  };
  fixtures.switch = { activeTenantId: 1, redirect: '/admin/overview' };
  await page.reload();
  await expect(customerCell(page)).toHaveText('客户 1');
  await page.locator('#saas-tenant-switcher .n-select').click();
  await page.getByText('企业甲', { exact: true }).click();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await expect(customerTabs(page)).toHaveCount(0);
});

test('hiding the tab strip keeps live drafts and disabling persistence clears the saved workspace', async t => {
  const { page, fixtures, reads } = await openWorkbench(t);
  fixtures.prefs = { Theme: JSON.stringify({ tab: { visible: false, cache: false } }) };
  await page.reload();
  await expect(customerCell(page)).toHaveText('客户 1');
  await expect(page.locator('.tab-viewport')).toBeHidden();
  const input = page.getByPlaceholder('请输入客户名称');
  await input.fill('临时筛选');
  await page.goBack();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  await page.goForward();
  await expect(input).toHaveValue('临时筛选');
  assert.equal(reads.length, 2);
  await page.goBack();
  await expect(page.getByText('客户总数', { exact: true })).toBeVisible();
  fixtures.prefs = { Theme: JSON.stringify({ tab: { visible: true, cache: true } }) };
  await page.reload();
  await expect(overviewTab(page)).toBeVisible();
  await expect(customerTabs(page)).toHaveCount(0);
});

async function trackTableObservers(page) {
  await page.evaluate(() => {
    const targets = new Map();
    window.tableObserverCount = () => targets.size;
    window.ResizeObserver = class extends ResizeObserver {
      observe(element, options) {
        if (element.matches('.zan-table-page, .zan-table-main, .zan-grid-body')) targets.set(element, this);
        super.observe(element, options);
      }
      unobserve(element) {
        targets.delete(element);
        super.unobserve(element);
      }
      disconnect() {
        for (const [element, observer] of targets) if (observer === this) targets.delete(element);
        super.disconnect();
      }
    };
  });
}

test('cached lists release global events and observers and resume the same virtual viewport', async t => {
  const options = wideList(1000);
  delete options.config.Filters;
  const { page, reads } = await openWorkbench(t, null, { ...options, beforeList: trackTableObservers });
  const cdp = await page.context().newCDPSession(page);
  const gridScripts = new Set();
  cdp.on('Debugger.scriptParsed', script => {
    if (/\/zan-grid-[^/]+\.js$/.test(script.url)) gridScripts.add(script.scriptId);
  });
  await cdp.send('Debugger.enable');
  const resources = async () => {
    const types = [];
    for (const expression of ['window', 'document']) {
      const { result: { objectId } } = await cdp.send('Runtime.evaluate', { expression });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId });
      for (const listener of listeners) if (gridScripts.has(listener.scriptId)) types.push(listener.type);
      await cdp.send('Runtime.releaseObject', { objectId });
    }
    return { events: types.sort(), observed: await page.evaluate(() => window.tableObserverCount()) };
  };
  const body = page.locator('.zan-grid-body');
  const input = page.getByPlaceholder('请输入客户名称');
  await input.fill('未提交');
  await body.evaluate(el => { el.scrollLeft = 79 * 130; el.scrollTop = el.scrollHeight / 2; });
  const cell = body.locator('td[data-source-index="505"][data-field=m80]');
  await cell.click();
  await expect(page.getByText('已选 1 项', { exact: true })).toBeVisible();
  const position = () => body.evaluate(el => [el.scrollLeft, el.scrollTop]);
  const initial = await position();
  const originalBody = await body.elementHandle();
  const active = await resources();
  assert.ok(active.events.includes('keydown') && active.observed > 0);
  assert.ok(!active.events.includes('mousemove') && !active.events.includes('mouseup'));
  const tab = page.locator('.tab-viewport [data-tab-id]').filter({ hasText: '客户管理' });
  const overview = page.getByText('客户总数', { exact: true });
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(overview).toBeVisible();
    if (i) await page.setViewportSize({ width: 1240, height: 900 });
    const cached = await resources();
    if (!i) t.diagnostic(`Grid listeners ${active.events.length} → ${cached.events.length}, observed elements ${active.observed} → ${cached.observed}`);
    assert.deepEqual(cached, { events: [], observed: 0 });
    await page.keyboard.press('ArrowRight');
    await tab.click();
    await expect(cell).toBeVisible();
    assert.ok(await originalBody.evaluate(el => el.isConnected));
    await expect.poll(position).toEqual(initial);
    const header = page.locator('th.zan-grid-header-main-cell[data-field=m80]');
    await expect.poll(async () => Math.abs((await header.boundingBox()).x - (await cell.boundingBox()).x)).toBeLessThan(2);
    await expect(input).toHaveValue('未提交');
    await expect(page.getByText('已选 1 项', { exact: true })).toBeVisible();
    assert.deepEqual(await resources(), active);
  }
  await cell.focus();
  await page.keyboard.press('ArrowRight');
  await expect(body.locator('td[data-source-index="505"][data-field=m81]')).toBeFocused();
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  const tail = body.locator('td[data-source-index="999"][data-field=m81]');
  await expect(tail).toBeInViewport();
  await page.goBack();
  await expect(overview).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 960 });
  await tab.click();
  await expect(tail).toBeInViewport();
  await expect.poll(() => body.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
  assert.equal(reads.length, 1);

  await page.goBack();
  await expect(overview).toBeVisible();
  await tab.press('Delete');
  await expect(tab).toHaveCount(0);
  await overview.click();
  await expect(body.locator('td[data-source-index="0"][data-field=name]')).toHaveText('客户 1');
  await expect(input).toHaveValue('');
  assert.equal(await originalBody.evaluate(el => el.isConnected), false);
  assert.deepEqual(await resources(), active);
  assert.equal(reads.length, 2);
});

test('leaving during column resize or fill cancels the preview without saving edits', async t => {
  const options = wideList(8);
  options.listRows.forEach((row, i) => { row.m0 = `值 ${i}`; });
  const { page, reads, writes } = await openWorkbench(t, null, options);
  const header = page.locator('th.zan-grid-header-main-cell[data-field=m0]');
  const first = page.locator('td[data-field=m0][data-source-index="0"]');
  const last = page.locator('td[data-field=m0][data-source-index="3"]');
  const leaveDuringDrag = async () => {
    await page.goBack();
    const overview = page.getByText('客户总数', { exact: true });
    await expect(overview).toBeVisible();
    await page.mouse.up();
    await overview.click();
    await expect(first).toBeVisible();
  };
  await header.locator('.zan-grid-col-resizer').hover();
  await page.mouse.down();
  const box = await header.boundingBox();
  await page.mouse.move(box.x + box.width + 45, box.y + 10);
  await expect(header).not.toHaveCSS('width', '130px');
  await leaveDuringDrag();
  await expect(header).toHaveCSS('width', '130px');
  await expect(page.locator('.zan-grid-body')).not.toHaveClass(/is-resizing/);

  await first.click();
  await first.locator('.zan-grid-fill-handle').hover();
  await page.mouse.down();
  await last.hover();
  await expect(last).toHaveClass(/is-range-selected/);
  await leaveDuringDrag();
  await expect(first).toHaveClass(/is-range-selected/);
  await expect(last).not.toHaveClass(/is-range-selected/);
  await expect(last).toHaveText('值 3');
  assert.deepEqual(writes, []);
  assert.equal(reads.length, 1);
});

test('wide grids keep columns virtual during resize and align headers with resized cells', async t => {
  const { page, reads } = await openWorkbench(t, null, wideList(8));
  const body = page.locator('.zan-grid-body');
  const headers = page.locator('.zan-grid-header-main-cell[data-field]');
  const header = page.locator('th.zan-grid-header-main-cell[data-field=m80]');
  await body.evaluate(el => { el.scrollLeft = 79 * 130; });
  await expect(header).toBeVisible();
  const initial = await headers.count();
  const handle = await header.locator('.zan-grid-col-resizer').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  let peak;
  try {
    await expect(body).toHaveClass(/is-resizing/);
    peak = await headers.count();
    for (const dx of [10, 20, 30, 42]) {
      await page.mouse.move(handle.x + handle.width / 2 + dx, handle.y + handle.height / 2);
      await expect(header).toHaveCSS('width', `${130 + dx}px`);
      peak = Math.max(peak, await headers.count());
    }
  } finally {
    await page.mouse.up();
  }
  t.diagnostic(`mounted headers before=${initial}, during resize=${peak}, after=${await headers.count()}`);
  assert.ok(initial < 24 && peak < 24);
  const cell = body.locator('td[data-field=m80]').first();
  await expect(cell).toHaveCSS('width', '172px');
  await expect.poll(async () => Math.abs((await header.boundingBox()).x - (await cell.boundingBox()).x)).toBeLessThan(2);
  assert.equal(reads.length, 1);
});

test('keyboard navigation brings virtual cells between pinned columns and keeps string row IDs focused', async t => {
  const { page, reads } = await openWorkbench(t, null, wideList(1000));
  const body = page.locator('.zan-grid-body');
  const cell = (i, field) => body.locator(`td[data-row-id="client-${i}"][data-field="${field}"]`);
  await cell(0, 'name').focus();
  await page.keyboard.press('Control+End');
  await expect(cell(999, 'score')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(cell(999, 'm159')).toBeFocused();
  const last = await cell(999, 'm159').boundingBox();
  const right = await cell(999, 'score').boundingBox();
  assert.ok(last.x + last.width <= right.x + 1);
  const scrollLeft = await body.evaluate(el => el.scrollLeft);
  assert.ok(scrollLeft > 0);
  await page.keyboard.press('Home');
  await expect(cell(999, 'name')).toBeFocused();
  assert.equal(await body.evaluate(el => el.scrollLeft), scrollLeft);
  await page.keyboard.press('ArrowRight');
  await expect(cell(999, 'm0')).toBeFocused();
  const left = await cell(999, 'name').boundingBox();
  assert.ok((await cell(999, 'm0').boundingBox()).x >= left.x + left.width - 1);
  await page.keyboard.press('F2');
  await expect(cell(999, 'm0').locator('input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cell(999, 'm0')).toBeFocused();
  await page.keyboard.press('Control+Home');
  await expect(cell(0, 'name')).toBeFocused();
  assert.equal(reads.length, 1);
});

test('row number ranges include offscreen rows and preserve the original Shift anchor', async t => {
  const listRows = Array.from({ length: 10000 }, (_, i) => ({ id: i, name: `客户 ${i + 1}` }));
  const { page, reads } = await openWorkbench(t, null, { listRows, config: { Filters: [], Conf: { showPages: false } } });
  const number = i => page.locator(`td.is-row-number-cell[data-source-index="${i}"]`);
  const selected = n => page.getByText(`已选 ${n} 项`, { exact: true });
  const body = page.locator('.zan-grid-body');
  assert.ok(await body.locator('td.is-row-number-cell').count() < 100);
  await number(1).click();
  await expect(selected(1)).toBeVisible();
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await number(9999).click({ modifiers: ['Shift'] });
  await expect(selected(9999)).toBeVisible();
  await number(9997).click({ modifiers: ['Shift'] });
  await expect(selected(9997)).toBeVisible();
  await number(9999).click({ modifiers: ['Control'] });
  await expect(selected(9998)).toBeVisible();
  await number(9999).click({ modifiers: ['Control'] });
  await expect(selected(9997)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '全选当前结果集' })).toHaveJSProperty('indeterminate', true);
  await body.evaluate(el => { el.scrollTop = 0; });
  await expect(number(0).locator('..')).not.toHaveClass(/is-selected/);
  await expect(number(1).locator('..')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('checkbox', { name: '全选当前结果集' }).click();
  await expect(selected(10000)).toBeVisible();
  await page.getByRole('checkbox', { name: '全选当前结果集' }).click();
  await expect(page.locator('tr.is-selected')).toHaveCount(0);
  assert.equal(reads.length, 1);
});

test('a failed refresh preserves selection and a successful replacement clears it even with the same ID', async t => {
  const row = { id: 0 };
  const { page } = await openWorkbench(t, null, { row, config: { Filters: [] } });
  const cell = page.locator('td[data-field=name]');
  const refresh = page.getByRole('button', { name: '刷新列表' });
  const selected = page.getByText('已选 1 项', { exact: true });
  await cell.click();
  await expect(selected).toBeVisible();
  await page.route(url => url.pathname.endsWith('/list'), route => route.fulfill({ json: { code: 500, msg: '暂时无法加载' } }), { times: 1 });
  await refresh.click();
  await expect(page.locator('.refresh-warning')).toBeVisible();
  await expect(selected).toBeVisible();
  await expect(cell.locator('..')).toHaveAttribute('aria-selected', 'true');
  row.name = '回读后的客户';
  await refresh.click();
  await expect(cell).toHaveText(row.name);
  await expect(selected).toHaveCount(0);
  await expect(page.locator('tr.is-selected')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: '选择当前行' })).not.toBeChecked();
  await cell.click({ modifiers: ['Control'] });
  await expect(selected).toBeVisible();
});

test('rejected inline edit restores the last saved cell without a list refresh or a second write', async t => {
  const { page, writes, reads } = await openWorkbench(t, null, {
    config: { Filters: [], Columns: editColumns },
    saveField: () => ({ code: 500, msg: '名称不可用' })
  });
  const cell = page.locator('td[data-field=name]');
  await cell.click();
  const selected = page.getByText('已选 1 项', { exact: true });
  await expect(selected).toBeVisible();
  await cell.dblclick();
  await cell.locator('input').fill('重复名称');
  await cell.locator('input').press('Enter');
  await expect(page.getByText('名称不可用')).toBeVisible();
  await expect(cell).toHaveText('客户 1');
  await expect(selected).toBeVisible();
  assert.deepEqual(writes.map(w => [w.field, w.value]), [['name', '重复名称']]);
  assert.equal(reads.length, 1);
});

test('late save failure cannot overwrite refreshed rows with the same primary key', async t => {
  const row = { name: '客户 1' };
  let rejectEdit;
  const pending = new Promise(resolve => { rejectEdit = () => resolve({ code: 500, msg: '原记录已更新' }); });
  const { page, writes, reads } = await openWorkbench(t, null, {
    row, config: { Filters: [], Columns: editColumns }, saveField: () => pending
  });
  const cell = page.locator('td[data-field=name]');
  try {
    await cell.dblclick();
    await cell.locator('input').fill('待保存');
    await cell.locator('input').press('Enter');
    await expect.poll(() => writes.length).toBe(1);
    row.name = '新记录';
    await page.getByRole('button', { name: '刷新列表' }).click();
    await expect(cell).toHaveText('新记录');
  } finally {
    rejectEdit();
  }
  await expect(page.getByText('原记录已更新')).toBeVisible();
  await expect(cell).toHaveText('新记录');
  assert.equal(writes.length, 1);
  assert.equal(reads.length, 2);
});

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
  const { page, reads, optionReads } = await openWorkbench(t, null, {
    config: {
      pageType: 'bi', Filters: [
        { type: 'select', field: 'seller', optionsUrl: 'staff' },
        { type: 'dropdown', field: 'buyer', optionsUrl: '/staff/', optionsLabelField: 'title' }
      ],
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
  await page.locator('.bi-dashboard-page .n-base-selection').nth(1).click();
  await expect(page.locator('.n-base-select-option').getByText('staff简称')).toBeVisible();
  assert.deepEqual(optionReads, ['staff']);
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

test('workflow canvas supports adding nodes from palette, editing inspector properties, and undo/redo', async t => {
  const { page } = await openWorkbench(t, null, {
    config: { pageType: 'workflow', scenario: 'ai-video' }
  });
  const nodes = page.locator('.wf-node');
  const initialCount = await nodes.count();
  assert.ok(initialCount > 0);

  // Add a node from the left palette
  await page.locator('.wf-palette-item').first().click();
  await expect(nodes).toHaveCount(initialCount + 1);

  // Edit node title in right inspector panel
  const titleInput = page.locator('.wf-inspector input').first();
  await titleInput.fill('自定义校验节点');
  await expect(nodes.last()).toContainText('自定义校验节点');

  // Undo removes the newly added node
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(nodes).toHaveCount(initialCount);

  // Redo restores it
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(nodes).toHaveCount(initialCount + 1);
});

test('wiki space page renders sanitized HTML and strips active XSS payloads', async t => {
  const { page } = await openWorkbench(t, null, {
    config: { pageType: 'wiki', canCreate: false, canUpdate: false, canDelete: false },
    beforeList: async p => {
      await p.route(url => /\/(spaces|docs|doc)$/.test(url.pathname), async route => {
        const ep = new URL(route.request().url()).pathname.split('/').pop();
        if (ep === 'spaces') {
          return route.fulfill({ json: { code: 0, data: [{ id: 1, name: '研发规范', description: '内部知识库', count: 1 }] } });
        }
        if (ep === 'docs') {
          return route.fulfill({ json: { code: 0, data: [{ id: 101, spaceId: 1, title: '安全基线', summary: '白名单测试', rev: 3, views: 12, status: 1, updatedBy: 'admin', updatedAt: '2026-12-19' }] } });
        }
        return route.fulfill({
          json: {
            code: 0,
            data: {
              id: 101,
              spaceId: 1,
              spaceName: '研发规范',
              title: '安全基线',
              rev: 3,
              views: 13,
              minutes: 2,
              updatedBy: 'admin',
              updatedAt: '2026-12-19',
              tagList: ['安全'],
              body: '安全正文',
              bodyHtml: '<p style="color:red" id="x"><strong>安全正文</strong></p><script>window.__xss=1</script><svg onload="window.__xss=2"></svg><a href="javascript:alert(1)">恶意链接</a>'
            }
          }
        });
      });
    }
  });
  await page.getByText('安全基线', { exact: true }).click();
  const prose = page.locator('.wiki-prose');
  await expect(prose).toContainText('安全正文');
  await expect(prose.locator('script')).toHaveCount(0);
  await expect(prose.locator('svg')).toHaveCount(0);
  assert.equal(await prose.locator('p').first().getAttribute('style'), null);
  assert.equal(await prose.locator('p').first().getAttribute('id'), null);
  assert.equal(await prose.locator('a').first().getAttribute('href'), null);
  assert.equal(await page.evaluate(() => window.__xss || 0), 0);
});

test('dynamic dashboard monitor mode renders KPI cards and refreshes cleanly', async t => {
  let todayCalls = 0;
  const { page } = await openWorkbench(t, null, {
    config: { pageType: 'dashboard', mode: 'monitor', title: '实时监控中心' },
    beforeList: async p => {
      await p.route(url => /\/(today|snapshot|series)$/.test(url.pathname), async route => {
        const ep = new URL(route.request().url()).pathname.split('/').pop();
        if (ep === 'today') {
          todayCalls += 1;
          return route.fulfill({ json: { day: '2026-12-19', calls: 1200 + todayCalls, errors: 2, avgUs: 4200, points: [], top: [] } });
        }
        if (ep === 'snapshot') return route.fulfill({ json: { uptime_ms: 60000, requests: { count: 1200, errors: 2, avg_us: 4200 } } });
        return route.fulfill({ json: { points: [] } });
      });
    }
  });
  await expect(page.locator('.dash-hero-title')).toHaveText('实时监控中心');
  await expect.poll(() => todayCalls).toBeGreaterThanOrEqual(1);
  const beforeRefresh = todayCalls;
  await page.getByRole('button', { name: '查询 / 刷新' }).click();
  await expect.poll(() => todayCalls).toBeGreaterThan(beforeRefresh);
});
