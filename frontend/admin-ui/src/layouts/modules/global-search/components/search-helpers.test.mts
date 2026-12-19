import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSearchEntries,
  filterSearchMenus,
  isSafeSearchLink,
  normalizeRemoteSearchHits,
  stepSearchActiveIndex
} from './search-helpers.ts';

test('filterSearchMenus matches translated titles and route paths case-insensitively', () => {
  const menus = [
    { routePath: '/system/users', label: 'Users', i18nKey: 'route.users' },
    { routePath: '/iot/devices', label: '设备管理', i18nKey: null }
  ];
  const resolveTitle = (m: (typeof menus)[number]) => (m.i18nKey === 'route.users' ? '用户管理' : m.label);

  assert.deepEqual(filterSearchMenus(menus, '', resolveTitle), []);
  assert.deepEqual(filterSearchMenus(menus, '用户', resolveTitle).map(m => m.routePath), ['/system/users']);
  assert.deepEqual(filterSearchMenus(menus, 'IOT', resolveTitle).map(m => m.routePath), ['/iot/devices']);
});

test('normalizeRemoteSearchHits unwraps payloads and rejects unsafe or empty links', () => {
  const payload = {
    items: [
      { module: 'crm', group: '客户', title: ' 字节科技 ', link: '/crm/customer/1' },
      { module: 'docs', title: 'External Doc', link: 'https://example.com/doc' },
      { module: 'xss', title: 'Bad JS', link: 'javascript:alert(1)' },
      { module: 'open', title: 'Protocol Relative', link: '//evil.example.com/phish' },
      { module: 'empty', title: '   ', link: '/valid' }
    ]
  };

  const hits = normalizeRemoteSearchHits(payload);
  assert.deepEqual(hits, [
    { module: 'crm', group: '客户', title: '字节科技', link: '/crm/customer/1' },
    { module: 'docs', group: '业务', title: 'External Doc', link: 'https://example.com/doc' }
  ]);
  assert.equal(isSafeSearchLink('/admin'), true);
  assert.equal(isSafeSearchLink('//evil.com'), false);
  assert.equal(isSafeSearchLink('javascript:void(0)'), false);
});

test('buildSearchEntries flattens menu and remote entries with stable keys', () => {
  const entries = buildSearchEntries(
    [{ routePath: '/home', label: 'Home' }],
    [{ module: 'order', group: '订单', title: 'ORD-001', link: '/order/1' }]
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, 'menu:/home');
  assert.equal(entries[1].id, 'remote:order:/order/1:0');
});

test('stepSearchActiveIndex wraps cleanly across bounds and handles empty lists', () => {
  assert.equal(stepSearchActiveIndex(0, 0, 1), -1);
  assert.equal(stepSearchActiveIndex(0, 3, -1), 2);
  assert.equal(stepSearchActiveIndex(2, 3, 1), 0);
  assert.equal(stepSearchActiveIndex(1, 3, 1), 2);
  assert.equal(stepSearchActiveIndex(1, 3, -1), 0);
});
