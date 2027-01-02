import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectAutoRowActions,
  isToolNeedRow,
  partitionToolbarTools,
  pickDefaultRowDblClickAction,
  rankRowAction
} from './table-tools-helpers.ts';

test('isToolNeedRow checks direct flags, menu Choose, and nested LayerConfig.needRow', () => {
  assert.equal(isToolNeedRow({ NeedRow: true }), true);
  assert.equal(isToolNeedRow({ needRow: true }), true);
  assert.equal(isToolNeedRow({ Choose: true }), true);
  assert.equal(isToolNeedRow({ LayerConfig: { NeedRow: true } }), true);
  assert.equal(isToolNeedRow({ layerConfig: { needRow: true } }), true);
  assert.equal(isToolNeedRow({ Name: '新增', Action: 'Add' }), false);
});

test('collectAutoRowActions deduplicates, filters by tab/mode/skips, and sorts by priority rank', () => {
  const tools = [
    { Name: '删除', Action: 'Delete', NeedRow: true },
    { Name: '刷新', Action: 'Refresh', NeedRow: true },
    { Name: '下载报表', Action: 'Download', NeedRow: true, LayerConfig: { mode: 'download' } },
    { Name: '编辑', Action: 'Edit', NeedRow: true },
    { Name: '仅Tab2', Action: 'Tab2', NeedRow: true, Tabs: ['tab2'] }
  ];
  const menuItems = [
    { name: '-', menuItem: 'separator' },
    { name: '编辑', action: 'edit' }, // duplicate
    { name: '查看详情', action: 'Detail', LayerConfig: { mode: 'detail' } },
    { name: '子菜单组', children: [{ name: '忽略叶子外层', action: 'Group' }] },
    { name: '启用', action: 'Enable' }
  ];

  const collected = collectAutoRowActions(tools, menuItems, 'tab1');
  assert.deepEqual(
    collected.map(item => item.Name || item.name),
    ['编辑', '查看详情', '启用', '删除']
  );
  assert.ok(rankRowAction({ Name: '编辑' }) < rankRowAction({ Name: '查看详情' }));
  assert.ok(rankRowAction({ Name: '查看详情' }) < rankRowAction({ Name: '删除' }));
});

test('pickDefaultRowDblClickAction prefers Edit over Detail and returns null when neither exists', () => {
  assert.equal(
    pickDefaultRowDblClickAction([
      { Name: '查看详情', LayerConfig: { mode: 'detail' } },
      { Name: '修改记录', Action: 'Edit' }
    ])?.Action,
    'Edit'
  );
  assert.equal(
    pickDefaultRowDblClickAction([{ Name: '档案详情', Action: 'Info' }])?.Action,
    'Info'
  );
  assert.equal(pickDefaultRowDblClickAction([{ Name: '删除', Action: 'Del' }]), null);
  assert.equal(pickDefaultRowDblClickAction([]), null);
});

test('partitionToolbarTools prioritizes selected row tools and enforces compact/desktop caps', () => {
  const tools = [
    { Name: '新增', Action: 'Add' },
    { Name: '导入', Action: 'Import' },
    { Name: '导出', Action: 'Export' },
    { Name: '设置', Action: 'Settings' },
    { Name: '批量删除', Action: 'BatchDelete', NeedRow: true },
    { Name: '隐藏', Action: 'Hidden', Tabs: ['other'] }
  ];

  const noSelection = partitionToolbarTools(tools, 'main', 0, false);
  assert.equal(noSelection.visible.length, 5);
  assert.deepEqual(
    noSelection.primary.map(t => t.Action),
    ['Add', 'Import', 'Export', 'Settings']
  );
  assert.deepEqual(
    noSelection.overflow.map(t => t.Action),
    ['BatchDelete']
  );

  const withSelectionCompact = partitionToolbarTools(tools, 'main', 2, true);
  assert.deepEqual(
    withSelectionCompact.primary.map(t => t.Action),
    ['BatchDelete', 'Add']
  );
  assert.deepEqual(
    withSelectionCompact.overflow.map(t => t.Action),
    ['Import', 'Export', 'Settings']
  );
});
