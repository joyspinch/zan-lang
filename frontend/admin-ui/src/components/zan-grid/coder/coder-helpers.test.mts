import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildColModalState,
  buildColumnSavePayload,
  buildTableModalState,
  buildTableSavePayload,
  encodeInlinePatchValue,
  extractCheckedAiDrafts
} from './coder-helpers.ts';

test('buildTableModalState and buildTableSavePayload convert numeric flags cleanly', () => {
  const defaults = buildTableModalState();
  assert.equal(defaults.visible, true);
  assert.equal(defaults.apiEnabled, true);
  assert.equal(defaults.pageSize, 20);
  assert.equal(defaults.orderDesc, 1);

  const editState = buildTableModalState({
    id: 7,
    tableName: 'orders',
    entityName: 'Order',
    title: '订单',
    section: 'sales',
    pageSize: 50,
    orderColumn: 'createdAt',
    orderDesc: 0,
    menuIcon: 'mdi:cart',
    apiEnabled: 1,
    exportEnabled: 0,
    hasCreate: 1,
    hasEdit: 1,
    hasDelete: 0,
    menuEnabled: 1
  } as any);
  assert.equal(editState.exportEnabled, false);
  assert.equal(editState.hasDelete, false);
  assert.equal(editState.orderDesc, 0);

  const payload = buildTableSavePayload(editState);
  assert.equal(payload.apiEnabled, 1);
  assert.equal(payload.exportEnabled, 0);
  assert.equal(payload.hasDelete, 0);
});

test('buildColModalState and buildColumnSavePayload set defaults, sortOrder, and numeric flags', () => {
  const fresh = buildColModalState(12, 3);
  assert.equal(fresh.tableId, 12);
  assert.equal(fresh.sortOrder, 40);
  assert.equal(fresh.inList, true);
  assert.equal(fresh.inFilter, false);

  const payload = buildColumnSavePayload(fresh);
  assert.equal(payload.inList, 1);
  assert.equal(payload.inFilter, 0);
  assert.equal(payload.inQuick, 1);
  assert.equal(payload.required, 0);
});

test('encodeInlinePatchValue and extractCheckedAiDrafts format values safely', () => {
  assert.equal(encodeInlinePatchValue(true), '1');
  assert.equal(encodeInlinePatchValue(false), '0');
  assert.equal(encodeInlinePatchValue(42), '42');
  assert.equal(encodeInlinePatchValue('abc'), 'abc');

  assert.deepEqual(
    extractCheckedAiDrafts([
      { name: 'a', kind: 'string', _checked: true },
      { name: 'b', kind: 'int', _checked: false },
      { name: 'c', kind: 'bool', _checked: true }
    ]),
    [
      { name: 'a', kind: 'string' },
      { name: 'c', kind: 'bool' }
    ]
  );
});
