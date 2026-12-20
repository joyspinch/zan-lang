import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DICT_DATA,
  buildDictConfig,
  getOwnDictEntry,
  parseServerDictPayload,
  resolveDictLabel
} from './dict-helpers.ts';

test('parseServerDictPayload extracts valid Content maps and returns null for non-objects', () => {
  assert.equal(parseServerDictPayload(null), null);
  assert.equal(parseServerDictPayload('bad'), null);
  assert.deepEqual(
    parseServerDictPayload({
      Status: { DictName: '状态', Content: { '0': '禁用', '1': '启用' } },
      Empty: { DictName: '空' },
      Bad: { Content: 'not-object' }
    }),
    {
      Status: { '0': '禁用', '1': '启用' }
    }
  );
});

test('buildDictConfig assigns value, label, and semantic tone', () => {
  const config = buildDictConfig(DEFAULT_DICT_DATA);
  assert.equal(config.Status.length, 3);
  assert.deepEqual(config.Status[0], { value: '0', label: '禁用', type: 'error' });
  assert.deepEqual(config.Status[1], { value: '1', label: '启用', type: 'success' });
  assert.deepEqual(config.Status[2], { value: '2', label: '待审核', type: 'warning' });
});

test('getOwnDictEntry and resolveDictLabel guard prototype keys and fall back safely', () => {
  assert.equal(resolveDictLabel(DEFAULT_DICT_DATA, 'Status', 1), '启用');
  assert.equal(resolveDictLabel(DEFAULT_DICT_DATA, 'Status', 99), '99');
  assert.equal(resolveDictLabel(DEFAULT_DICT_DATA, 'Status', 'toString'), 'toString');
  assert.equal(getOwnDictEntry(DEFAULT_DICT_DATA, 'constructor', 'name'), undefined);
  assert.equal(resolveDictLabel(DEFAULT_DICT_DATA, 'Missing', 'abc'), 'abc');
});
