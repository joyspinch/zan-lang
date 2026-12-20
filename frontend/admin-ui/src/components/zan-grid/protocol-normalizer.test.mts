import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchesConditionRules,
  normalizeColumnPresets,
  normalizeHeaderCharts,
  normalizeTableConfResponse
} from './protocol-normalizer.ts';

test('normalizeColumnPresets filters invalid entries, applies fallback key/label, and drops blank fields', () => {
  assert.deepEqual(normalizeColumnPresets(null), []);
  const presets = normalizeColumnPresets([
    null,
    { key: 'no-fields' },
    { fields: ['a', '', 'b'] },
    { name: 'compact', title: '精简视图', fields: ['a'] },
    { key: 't', title: '标题兜底', fields: ['b'] }
  ]);
  assert.deepEqual(presets, [
    { key: 'preset_0', label: '视图 1', fields: ['a', 'b'] },
    { key: 'compact', label: 'compact', fields: ['a'] },
    { key: 't', label: '标题兜底', fields: ['b'] }
  ]);
});

test('normalizeHeaderCharts supports series fallback, type normalization, and default height', () => {
  assert.deepEqual(normalizeHeaderCharts('bad'), []);
  const charts = normalizeHeaderCharts([
    null,
    { title: 'Missing axis' },
    {
      xField: 'day',
      type: 'PIE',
      series: ['orders', { field: 'gmv' }, {}]
    },
    {
      title: 'Revenue',
      categoryField: 'month',
      type: 'AREA',
      valueFields: ['rev'],
      height: '300'
    }
  ]);
  assert.deepEqual(charts, [
    {
      title: '图表 1',
      type: 'line',
      categoryField: 'day',
      valueFields: ['orders', 'gmv'],
      columns: undefined,
      data: undefined,
      metrics: undefined,
      height: 220
    },
    {
      title: 'Revenue',
      type: 'area',
      categoryField: 'month',
      valueFields: ['rev'],
      columns: undefined,
      data: undefined,
      metrics: undefined,
      height: 300
    }
  ]);
});

test('matchesConditionRules evaluates exists, equals, notEquals, in, notIn, and rule arrays', () => {
  assert.equal(matchesConditionRules({ a: 1 }, null), true);
  assert.equal(matchesConditionRules({ a: 1 }, []), true);
  assert.equal(matchesConditionRules({ a: 'x' }, { field: 'a', exists: true }), true);
  assert.equal(matchesConditionRules({ a: '' }, { field: 'a', exists: true }), false);
  assert.equal(matchesConditionRules({ a: null }, { field: 'a', exists: false }), true);
  assert.equal(matchesConditionRules(null, { field: 'a', exists: false }), true);
  assert.equal(
    matchesConditionRules({ status: 2, role: 'admin' }, [
      { field: 'status', in: [1, 2], notEquals: 3 },
      { field: 'role', notIn: ['guest'] }
    ]),
    true
  );
  assert.equal(
    matchesConditionRules({ status: 2, role: 'guest' }, [
      { field: 'status', in: [1, 2] },
      { field: 'role', notIn: ['guest'] }
    ]),
    false
  );
});

test('normalizeTableConfResponse parses leftPanel, pageType, hiddenFields, and sharedFilterFields', () => {
  const res = normalizeTableConfResponse({
    pageType: ' DASHBOARD ',
    Conf: {
      pageSizes: [10, 30],
      sharedFilterFields: ['deptId', '', 'tenantId'],
      TreeData: 1
    },
    Columns: [
      { field: 'id', hide: true },
      { prop: 'secret', hidden: true },
      { field: 'name' }
    ],
    leftPanel: {
      title: '部门',
      dataUrl: '/api/depts',
      mode: 'tree',
      width: '280',
      searchable: false
    }
  });
  assert.equal(res.pageType, 'dashboard');
  assert.equal(res.conf?.pageSizes, '10,30');
  assert.equal(res.conf?.TreeData, true);
  assert.deepEqual(res.conf?.sharedFilterFields, ['deptId', 'tenantId']);
  assert.deepEqual(res.hiddenFields, ['id', 'secret']);
  assert.deepEqual(res.leftPanel, {
    title: '部门',
    dataUrl: '/api/depts',
    mode: 'tree',
    width: 280,
    idField: 'id',
    valueField: undefined,
    labelField: 'name',
    parentField: 'parentId',
    badgeField: undefined,
    subtitleField: undefined,
    paramField: 'parentId',
    defaultPayloadField: undefined,
    searchable: false,
    tools: [],
    itemActions: []
  });
});
