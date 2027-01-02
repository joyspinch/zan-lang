import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildActionDownloadUrl,
  buildLeftPanelEffectiveItem,
  resolveActionLayerDefaults,
  resolveActionMode
} from './action-dispatcher-helpers.ts';

test('resolveActionMode prioritizes explicit mode and falls back to action name', () => {
  assert.equal(resolveActionMode('Edit', { mode: 'confirm' }), 'confirm');
  assert.equal(resolveActionMode('Edit', { Mode: 'IFRAME' }), 'iframe');
  assert.equal(resolveActionMode('navigate:/Orders', {}), 'navigate');
  assert.equal(resolveActionMode('switchTab', {}), 'switchtab');
  assert.equal(resolveActionMode('DeleteForm', {}), 'confirm');
  assert.equal(resolveActionMode('batchConfirm', {}), 'confirm');
  assert.equal(resolveActionMode('Detail', {}), 'detail');
  assert.equal(resolveActionMode('view', {}), 'detail');
  assert.equal(resolveActionMode('picker', {}), 'picker');
  assert.equal(resolveActionMode('download', {}), 'download');
  assert.equal(resolveActionMode('Add', {}), 'form');
});

test('buildActionDownloadUrl appends non-empty query params safely', () => {
  assert.equal(buildActionDownloadUrl('/api/export', {}), '/api/export');
  assert.equal(
    buildActionDownloadUrl('/api/export', { a: 1, b: '', c: null, d: undefined, e: 'ok' }),
    '/api/export?a=1&e=ok'
  );
  assert.equal(buildActionDownloadUrl('/api/export?type=csv', { page: 2 }), '/api/export?type=csv&page=2');
});

test('buildLeftPanelEffectiveItem injects left panel fields only for table actions', () => {
  const baseItem = { Name: 'Add', payload: { status: 1 } };
  const panel = { paramField: 'orgId', defaultPayloadField: 'departmentId' } as any;

  assert.equal(buildLeftPanelEffectiveItem(baseItem, panel, 42, 'panel'), baseItem);
  assert.equal(buildLeftPanelEffectiveItem(baseItem, panel, null, 'table'), baseItem);
  assert.equal(buildLeftPanelEffectiveItem(baseItem, null, 42, 'table'), baseItem);

  const enriched = buildLeftPanelEffectiveItem(baseItem, panel, 42, 'table');
  assert.deepEqual(enriched.payload, {
    orgId: 42,
    departmentId: 42,
    deptId: 42,
    status: 1
  });
});

test('resolveActionLayerDefaults computes size and chrome flags per mode', () => {
  const confirmDefaults = resolveActionLayerDefaults('confirm');
  assert.equal(confirmDefaults.width, '520px');
  assert.equal(confirmDefaults.height, 'auto');
  assert.equal(confirmDefaults.maxmin, false);
  assert.equal(confirmDefaults.resize, true);
  assert.equal(confirmDefaults.shade, true);
  assert.equal(confirmDefaults.shadeClose, false);
  assert.equal(confirmDefaults.move, true);
  assert.equal(confirmDefaults.closeBtn, true);

  const overridden = resolveActionLayerDefaults(
    'iframe',
    { Width: '1024px' },
    { Height: '700px', Maxmin: false, Resize: false, ShadeClose: true, Fixed: true, ShowCloseButton: false, Anim: 2 }
  );
  assert.equal(overridden.width, '1024px');
  assert.equal(overridden.height, '700px');
  assert.equal(overridden.maxmin, false);
  assert.equal(overridden.resize, false);
  assert.equal(overridden.shadeClose, true);
  assert.equal(overridden.move, false);
  assert.equal(overridden.closeBtn, false);
  assert.equal(overridden.anim, 2);
});
