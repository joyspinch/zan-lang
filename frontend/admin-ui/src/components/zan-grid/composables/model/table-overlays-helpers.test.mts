import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFilterStrategyTableKey,
  resolveRowByDomMeta,
  toggleRowInSelection
} from './table-overlays-helpers.ts';

test('buildFilterStrategyTableKey uses JSON scope for default provider and :: key for external', () => {
  assert.equal(
    buildFilterStrategyTableKey({
      isDefaultProvider: true,
      accountKey: 'acct-1',
      memoryScope: 'mem',
      layoutScope: 'grid:v1:abc',
      activeTabKey: 'all',
      currentApiRoot: '/api/orders',
      tableName: 'Orders',
      propTab: 'open'
    }),
    JSON.stringify(['acct-1', 'grid:v1:abc', 'all'])
  );

  assert.equal(
    buildFilterStrategyTableKey({
      isDefaultProvider: true,
      accountKey: '',
      memoryScope: 'mem',
      layoutScope: 'grid:v1:abc',
      activeTabKey: '',
      currentApiRoot: '/api/orders',
      tableName: 'Orders',
      propTab: ''
    }),
    JSON.stringify(['mem', 'grid:v1:abc', ''])
  );

  assert.equal(
    buildFilterStrategyTableKey({
      isDefaultProvider: false,
      accountKey: 'acct-1',
      memoryScope: 'mem',
      layoutScope: 'grid:v1:abc',
      activeTabKey: 'all',
      currentApiRoot: '',
      tableName: '',
      propTab: ''
    }),
    'unknown-api::zan-table::all'
  );
});

test('resolveRowByDomMeta prefers matching source index, falls back to id scan, then candidate', () => {
  const rows = [
    { id: '10', name: 'A' },
    { id: '20', name: 'B' },
    { id: '30', name: 'C' }
  ];
  const getId = (r: { id: string }) => r.id;

  assert.equal(resolveRowByDomMeta(rows, getId, '20', '1'), rows[1]);
  assert.equal(resolveRowByDomMeta(rows, getId, '30', '0'), rows[2]);
  assert.equal(resolveRowByDomMeta(rows, getId, 'missing', '1'), rows[1]);
  assert.equal(resolveRowByDomMeta(rows, getId, 'missing', null), undefined);
});

test('toggleRowInSelection adds absent row and removes existing row without mutation', () => {
  const a = { id: 1 };
  const b = { id: 2 };
  const getId = (r: { id: number }) => r.id;
  const initial = [a];

  assert.deepEqual(toggleRowInSelection(initial, b, getId), [a, b]);
  assert.deepEqual(toggleRowInSelection([a, b], a, getId), [b]);
  assert.deepEqual(initial, [a]);
});
