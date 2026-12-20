import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSubmitDetail,
  mapToneTagType,
  normalizeFormTabs,
  normalizeSummaryCards
} from './dynamic-form-tabs-helpers.ts';

test('mapToneTagType maps tone aliases to Naive tag types', () => {
  assert.equal(mapToneTagType('ok'), 'success');
  assert.equal(mapToneTagType('warn'), 'warning');
  assert.equal(mapToneTagType('danger'), 'error');
  assert.equal(mapToneTagType('primary'), 'info');
  assert.equal(mapToneTagType(undefined), 'default');
});

test('normalizeSummaryCards and normalizeFormTabs handle camelCase, PascalCase, and flat fallback', () => {
  assert.deepEqual(normalizeSummaryCards({ Summary: [{ label: 'Total', value: '5' }] }), [
    { label: 'Total', value: '5' }
  ]);
  assert.deepEqual(normalizeSummaryCards(null), []);

  const multi = normalizeFormTabs(
    {
      Tabs: [
        { key: 'base', label: '基础', FormItems: [{ field: 'name' }], hideSubmit: 1 },
        { FormItems: [] }
      ]
    },
    '默认标题',
    'save'
  );
  assert.equal(multi.length, 2);
  assert.equal(multi[0].key, 'base');
  assert.equal(multi[0].hideSubmit, true);
  assert.equal(multi[0].formItems.length, 1);
  assert.equal(multi[1].key, 'tab-1');
  assert.equal(multi[1].label, '分组 2');

  const single = normalizeFormTabs({ FormItems: [{ field: 'host' }], submitLabel: '应用' }, '服务设置', 'apply');
  assert.equal(single.length, 1);
  assert.equal(single[0].key, 'default');
  assert.equal(single[0].label, '服务设置');
  assert.equal(single[0].submitUrl, 'apply');
  assert.equal(single[0].submitLabel, '应用');
});

test('formatSubmitDetail pretty-prints non-empty objects and returns empty string otherwise', () => {
  assert.equal(formatSubmitDetail(null), '');
  assert.equal(formatSubmitDetail({}), '');
  assert.equal(formatSubmitDetail('ok'), '');
  assert.equal(formatSubmitDetail({ updated: 3 }), '{\n  "updated": 3\n}');
});
