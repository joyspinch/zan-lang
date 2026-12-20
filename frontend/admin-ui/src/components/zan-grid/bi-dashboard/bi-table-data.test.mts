import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBiTables } from './bi-table-data.ts';

test('resolveBiTables returns liveData.tables directly when confTables is empty', () => {
  const liveTables = [{ title: '实时表', rows: [{ id: 1 }] }];
  assert.deepEqual(resolveBiTables([], { tables: liveTables }), liveTables);
  assert.deepEqual(resolveBiTables(null, null), []);
});

test('resolveBiTables merges confTables with liveData dataField, liveTbl.rows, and static fallback rows', () => {
  const confTables = [
    { title: '设备告警', dataField: 'alertRows', rows: [{ id: 'fallback' }] },
    { title: '在线节点', rows: [{ id: 'static' }] },
    { title: '静态表', rows: [{ id: 'kept' }] }
  ];
  const liveData = {
    alertRows: [{ id: 'live-alert' }],
    tables: [
      { subtitle: '最近 1h' },
      { rows: [{ id: 'live-node' }] }
    ]
  };

  const merged = resolveBiTables(confTables, liveData);
  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0].rows, [{ id: 'live-alert' }]);
  assert.equal(merged[0].subtitle, '最近 1h');
  assert.deepEqual(merged[1].rows, [{ id: 'live-node' }]);
  assert.deepEqual(merged[2].rows, [{ id: 'kept' }]);
});
