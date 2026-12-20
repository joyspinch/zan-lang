import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildServerMenuActionKey,
  compactContextMenuSeparators,
  findServerMenuItemByKeyInTab,
  resolveServerMenuItemsForTab,
  shouldShowServerMenuItemForTab
} from './context-menu-helpers.ts';

test('resolveServerMenuItemsForTab handles arrays, tab maps, wildcard fallback, and empty inputs', () => {
  const flat = [{ name: '编辑' }];
  assert.equal(resolveServerMenuItemsForTab(flat, 'a'), flat);
  assert.deepEqual(resolveServerMenuItemsForTab(null as any, 'a'), []);

  const mapped = {
    tab1: [{ name: '审批' }],
    '*': [{ name: '通用' }]
  };
  assert.deepEqual(resolveServerMenuItemsForTab(mapped, 'tab1'), [{ name: '审批' }]);
  assert.deepEqual(resolveServerMenuItemsForTab(mapped, 'tab2'), [{ name: '通用' }]);
  assert.deepEqual(resolveServerMenuItemsForTab({ tab1: [] }, 'tab1'), []);
});

test('compactContextMenuSeparators strips leading, trailing, duplicate separators, and empty groups', () => {
  const result = compactContextMenuSeparators([
    { key: 's1', type: 'separator' },
    { key: 'edit', label: '编辑' },
    { key: 's2', type: 'separator' },
    { key: 's3', type: 'separator' },
    { key: 'emptyGroup', label: '空分组', children: [{ key: 's4', type: 'separator' }] },
    { key: 'del', label: '删除' },
    { key: 's5', type: 'separator' }
  ]);

  assert.deepEqual(
    result.map(item => item.key),
    ['edit', 's2', 'del']
  );
});

test('findServerMenuItemByKeyInTab locates nested actions and skips hidden tabs and separators', () => {
  const items = [
    { name: '-', menuItem: 'separator' },
    { name: '仅Tab2', action: 'Tab2', Tabs: ['tab2'] },
    {
      name: '更多',
      children: [
        { name: '导出', action: 'Export' },
        { name: '删除', action: 'Delete' }
      ]
    }
  ];

  assert.equal(shouldShowServerMenuItemForTab(items[1], 'tab1'), false);
  assert.equal(shouldShowServerMenuItemForTab(items[1], 'tab2'), true);

  const key = buildServerMenuActionKey('root_2_1');
  const found = findServerMenuItemByKeyInTab(items, key, 'tab1');
  assert.equal(found?.action, 'Delete');

  const skippedKey = buildServerMenuActionKey('root_1');
  assert.equal(findServerMenuItemByKeyInTab(items, skippedKey, 'tab1'), null);
});
