import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPickerDataColumns,
  filterPickerRows,
  resolvePickerRowKey
} from './picker-table-helpers.ts';

test('filterPickerRows matches any field value case-insensitively and preserves order when empty', () => {
  const rows = [
    { id: 1, name: 'Alpha', dept: 'Sales' },
    { id: 2, name: 'Beta', dept: 'Engineering' }
  ];
  assert.equal(filterPickerRows(rows, '  '), rows);
  assert.deepEqual(filterPickerRows(rows, 'eng'), [rows[1]]);
  assert.deepEqual(filterPickerRows(rows, '1'), [rows[0]]);
  assert.deepEqual(filterPickerRows(rows, 'missing'), []);
});

test('buildPickerDataColumns uses explicit config when provided or infers up to maxAutoColumns', () => {
  const configured = buildPickerDataColumns(
    [
      { headerName: '名称', field: 'name', width: '160' },
      { key: 'code' }
    ],
    [{ ignored: true }]
  );
  assert.deepEqual(configured, [
    { title: '名称', key: 'name', width: 160, ellipsis: { tooltip: true } },
    { title: 'code', key: 'code', width: undefined, ellipsis: { tooltip: true } }
  ]);

  const inferred = buildPickerDataColumns([], [{ a: 1, b: 2, c: 3, d: 4 }], 2);
  assert.deepEqual(inferred, [
    { title: 'a', key: 'a', ellipsis: { tooltip: true } },
    { title: 'b', key: 'b', ellipsis: { tooltip: true } }
  ]);
  assert.deepEqual(buildPickerDataColumns([], []), []);
});

test('resolvePickerRowKey checks configured field, then id, then JSON fallback', () => {
  assert.equal(resolvePickerRowKey({ code: 'X1', id: 2 }, 'code'), 'X1');
  assert.equal(resolvePickerRowKey({ id: 2 }, 'code'), 2);
  assert.equal(resolvePickerRowKey({ name: 'Solo' }, 'code'), '{"name":"Solo"}');
});
