import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyColumnPin,
  applyVisibleColumnSet,
  buildColumnChooserOptions,
  resolveActiveColumnPresetKey
} from './table-preferences-helpers.ts';

test('buildColumnChooserOptions maps labels and filters by label or field case-insensitively', () => {
  const layout = [
    { field: 'userName', pinned: 'left' as const },
    { field: 'deptId' },
    { field: 'status' }
  ];
  const labels = new Map([
    ['userName', '用户名'],
    ['deptId', '部门']
  ]);

  assert.deepEqual(buildColumnChooserOptions(layout, labels, '  '), [
    { field: 'userName', pinned: 'left', label: '用户名' },
    { field: 'deptId', pinned: undefined, label: '部门' },
    { field: 'status', pinned: undefined, label: 'status' }
  ]);
  assert.deepEqual(buildColumnChooserOptions(layout, labels, 'DEPT'), [
    { field: 'deptId', pinned: undefined, label: '部门' }
  ]);
  assert.deepEqual(buildColumnChooserOptions(layout, labels, '用户'), [
    { field: 'userName', pinned: 'left', label: '用户名' }
  ]);
});

test('resolveActiveColumnPresetKey matches exact field sets regardless of order', () => {
  const presets = [
    { key: 'compact', label: 'Compact', fields: ['a', 'b'] },
    { key: 'full', label: 'Full', fields: ['a', 'b', 'c'] }
  ];
  assert.equal(resolveActiveColumnPresetKey(presets, ['b', 'a']), 'compact');
  assert.equal(resolveActiveColumnPresetKey(presets, ['a', 'b', 'c']), 'full');
  assert.equal(resolveActiveColumnPresetKey(presets, ['a']), undefined);
});

test('applyVisibleColumnSet updates hide flag without mutating original layout', () => {
  const layout = [
    { field: 'a', hide: false },
    { field: 'b', hide: true },
    { field: 'c', hide: false }
  ];
  const next = applyVisibleColumnSet(layout, ['b', 'c']);
  assert.deepEqual(next, [
    { field: 'a', hide: true },
    { field: 'b', hide: false },
    { field: 'c', hide: false }
  ]);
  assert.equal(layout[0].hide, false);
});

test('applyColumnPin sets left/right pin or clears on other values', () => {
  const layout = [
    { field: 'a', pinned: 'left' as const },
    { field: 'b' }
  ];
  assert.deepEqual(applyColumnPin(layout, 'b', 'right'), [
    { field: 'a', pinned: 'left' },
    { field: 'b', pinned: 'right' }
  ]);
  assert.deepEqual(applyColumnPin(layout, 'a', 'none'), [
    { field: 'a', pinned: undefined },
    { field: 'b' }
  ]);
});
