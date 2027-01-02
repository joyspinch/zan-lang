import assert from 'node:assert/strict';
import test from 'node:test';
import {
  indexDictColumn,
  normalizeLegacyOptions,
  resolveLegacyEditorConfig
} from './legacy-column-compat-core.ts';

test('normalizeLegacyOptions supports array aliases, object maps, and skips invalid entries', () => {
  assert.deepEqual(normalizeLegacyOptions(null), []);
  assert.deepEqual(
    normalizeLegacyOptions([
      { label: '启用', value: 1, type: 'success' },
      { Name: '禁用', Id: 0, Type: 'error' },
      { text: '草稿', key: 'draft' },
      { label: '缺值' },
      null,
      'invalid'
    ]),
    [
      { label: '启用', value: 1, type: 'success' },
      { label: '禁用', value: 0, type: 'error' },
      { label: '草稿', value: 'draft' }
    ]
  );

  assert.deepEqual(normalizeLegacyOptions({ open: '打开', closed: '关闭' }), [
    { label: '打开', value: 'open' },
    { label: '关闭', value: 'closed' }
  ]);
});

test('indexDictColumn deduplicates by stringified value and resolves dictKey fallback', () => {
  const withOptions = indexDictColumn({
    options: [
      { label: '首个', value: 1 },
      { label: '重复', value: '1' },
      { label: '第二个', value: 2 }
    ]
  });
  assert.equal(withOptions.dictKey, '');
  assert.equal(withOptions.byValue.get('1')?.label, '首个');
  assert.equal(withOptions.byValue.get('2')?.label, '第二个');

  const withoutOptions = indexDictColumn({});
  assert.equal(withoutOptions.dictKey, 'Status');

  const explicitDict = indexDictColumn({ DictKey: 'OrderStatus' });
  assert.equal(explicitDict.dictKey, 'OrderStatus');
});

test('resolveLegacyEditorConfig maps icon, dict, single/multi select, and ignores plain text', () => {
  assert.deepEqual(resolveLegacyEditorConfig({ type: 'icon-picker' }), { kind: 'icon' });

  const dictOptions = [{ label: '正常', value: 'ok' }];
  assert.deepEqual(resolveLegacyEditorConfig({ type: 'dict' }, dictOptions), {
    kind: 'select',
    options: dictOptions,
    multiple: false
  });

  assert.deepEqual(
    resolveLegacyEditorConfig({
      type: 'checkbox-group',
      Options: [{ label: 'A', value: 'a' }]
    }),
    {
      kind: 'select',
      options: [{ label: 'A', value: 'a' }],
      multiple: true
    }
  );

  assert.deepEqual(
    resolveLegacyEditorConfig({
      type: 'select',
      Multiple: true,
      context: { data: { x: '选项X' } }
    }),
    {
      kind: 'select',
      options: [{ label: '选项X', value: 'x' }],
      multiple: true
    }
  );

  assert.equal(resolveLegacyEditorConfig({ type: 'input' }), null);
});
