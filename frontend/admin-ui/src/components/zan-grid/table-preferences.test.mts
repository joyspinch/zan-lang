import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionField,
  restoreTablePreferences,
  showDataColumns,
  tablePreferences,
  tableScopeKey
} from './table-preferences.ts';

test('showDataColumns updates data visibility while preserving the action column', () => {
  const layout = [
    { field: 'a', hide: false },
    { field: 'b', hide: true },
    { field: actionField, hide: false }
  ];
  const next = showDataColumns(layout, ['b', actionField]);
  assert.deepEqual(next, [
    { field: 'a', hide: true },
    { field: 'b', hide: false },
    { field: actionField, hide: false }
  ]);
  // No matching data fields returns the original layout reference unchanged.
  assert.equal(showDataColumns(layout, ['missing']), layout);
});

test('tableScopeKey sorts context keys and strips query/hash from api path', () => {
  const k1 = tableScopeKey({
    userId: 1,
    tenantId: 2,
    companyCode: 'ACME',
    context: { b: '2', a: '1' },
    api: '/api/orders?page=1#top',
    table: 'Orders',
    tab: 'all'
  });
  const k2 = tableScopeKey({
    userId: 1,
    tenantId: 2,
    companyCode: 'ACME',
    context: { a: '1', b: '2' },
    api: '/api/orders?page=5',
    table: 'Orders',
    tab: 'all'
  });
  assert.equal(k1, k2);
});

test('tablePreferences records only diffs and restoreTablePreferences validates bounds, pins, order, and sort', () => {
  const cols = [
    { field: 'a', header: 'A', width: 100, pinned: 'left' as const, hide: false, sortable: true },
    { field: 'b', header: 'B', width: 120, hide: false, sortable: false },
    { field: 'c', header: 'C', width: 140, hide: false, sortable: true }
  ];
  const diff = tablePreferences(
    cols,
    [
      { field: 'c', width: 180, pinned: 'right', hide: false },
      { field: 'a', width: 100, pinned: undefined, hide: true },
      { field: 'b', width: 120, hide: false }
    ],
    [{ field: 'c', sort: 'desc' }]
  );
  assert.deepEqual(diff, {
    order: ['c', 'a', 'b'],
    overrides: [
      { field: 'c', width: 180, pinned: 'right' },
      { field: 'a', pinned: null, hide: true }
    ],
    sort: [{ field: 'c', sort: 'desc' }]
  });

  const restored = restoreTablePreferences(cols, {
    ...diff,
    overrides: [
      ...diff.overrides!,
      { field: 'b', width: 20, pinned: 'invalid' as any, hide: false }
    ],
    sort: [
      { field: 'b', sort: 'asc' },
      { field: 'c', sort: 'desc' },
      { field: 'c', sort: 'asc' },
      { field: 'a', sort: 'nope' }
    ]
  });
  assert.equal(restored.layout.map(x => x.field).join(','), 'c,a,b');
  assert.equal(restored.layout[0].width, 180);
  assert.equal(restored.layout[0].pinned, 'right');
  assert.equal(restored.layout[1].pinned, undefined);
  assert.equal(restored.layout[1].hide, true);
  assert.equal(restored.layout[2].width, 120);
  assert.deepEqual(restored.sort, [{ field: 'c', sort: 'desc' }]);
});

test('restoreTablePreferences guarantees at least one visible data column', () => {
  const cols = [
    { field: 'a', header: 'A', hide: false },
    { field: actionField, header: 'Action', hide: false }
  ];
  const restored = restoreTablePreferences(cols, {
    overrides: [{ field: 'a', hide: true }]
  });
  assert.equal(restored.layout[0].hide, false);
});
