import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMasterTreeOptions,
  mapMasterItemActionType,
  matchesMasterItem
} from './left-master-helpers.ts';

test('matchesMasterItem matches label, subtitle, and value fields case-insensitively', () => {
  const item = { id: 'dept-101', name: 'Core Platform', desc: 'Infrastructure Team' };
  const fields = { labelField: 'name', subtitleField: 'desc', valueField: 'id' };

  assert.equal(matchesMasterItem(item, 'platform', fields), true);
  assert.equal(matchesMasterItem(item, 'INFRA', fields), true);
  assert.equal(matchesMasterItem(item, '101', fields), true);
  assert.equal(matchesMasterItem(item, 'marketing', fields), false);
});

test('buildMasterTreeOptions nests children, promotes orphans, and guards self-parent cycles', () => {
  const items = [
    { id: 1, parentId: 0, name: '总部' },
    { id: 2, parentId: 1, name: '研发部' },
    { id: 3, parentId: 2, name: '编译器组' },
    { id: 4, parentId: 999, name: '孤儿节点' },
    { id: 5, parentId: 5, name: '自引用节点' }
  ];
  const tree = buildMasterTreeOptions(items, {
    idField: 'id',
    valueField: 'id',
    labelField: 'name',
    parentField: 'parentId'
  });

  assert.deepEqual(tree.map(n => n.key), ['1', '4', '5']);
  assert.deepEqual(tree[0].children?.map(n => n.key), ['2']);
  assert.deepEqual(tree[0].children?.[0].children?.map(n => n.key), ['3']);
});

test('mapMasterItemActionType resolves explicit types and Chinese action name fallbacks', () => {
  assert.equal(mapMasterItemActionType({ Type: 'danger', Name: '重置' }), 'error');
  assert.equal(mapMasterItemActionType({ Name: '删除节点' }), 'error');
  assert.equal(mapMasterItemActionType({ type: 'warning', name: '冻结' }), 'warning');
  assert.equal(mapMasterItemActionType({ Name: '停用部门' }), 'warning');
  assert.equal(mapMasterItemActionType({ Type: 'primary', Name: '查看' }), 'primary');
  assert.equal(mapMasterItemActionType({ Name: '编辑信息' }), 'primary');
  assert.equal(mapMasterItemActionType({ Name: '导出' }), 'default');
});
