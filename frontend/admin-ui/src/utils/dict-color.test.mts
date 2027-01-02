import assert from 'node:assert/strict';
import test from 'node:test';
import { dictTone } from './dict-color.ts';

test('dictTone honors valid explicit tone overrides and ignores unknown ones', () => {
  assert.equal(dictTone(0, '禁用', 'primary'), 'primary');
  assert.equal(dictTone(1, '启用', 'warning'), 'warning');
  assert.equal(dictTone(1, '启用', 'invalid-tone'), 'success');
});

test('dictTone matches complete Chinese and English labels without substring false positives', () => {
  assert.equal(dictTone('x', '已通过'), 'success');
  assert.equal(dictTone('x', 'Rejected'), 'error');
  assert.equal(dictTone('x', '审核中'), 'warning');
  assert.equal(dictTone('x', 'Draft'), 'info');
  assert.equal(dictTone('x', '未启用'), 'default');

  // Phrases merely containing keywords should stay neutral.
  assert.equal(dictTone('1', '成功率为0'), 'default');
  assert.equal(dictTone('0', '2026年错误码表'), 'default');
});

test('dictTone resolves known dictionary code maps and Status/On numeric defaults', () => {
  assert.equal(dictTone(10, '', undefined, 'MoneyStatus'), 'success');
  assert.equal(dictTone(0, '', undefined, 'MoneyStatus'), 'warning');
  assert.equal(dictTone(30, '', undefined, 'MoneyStatus'), 'error');
  assert.equal(dictTone(99, '', undefined, 'MoneyStatus'), 'default');

  assert.equal(dictTone(20, '', undefined, 'OrderStatus'), 'success');
  assert.equal(dictTone(80, '', undefined, 'OrderStatus'), 'error');

  assert.equal(dictTone(1, '', undefined, 'Status'), 'success');
  assert.equal(dictTone(0, '', undefined, 'On'), 'error');
  assert.equal(dictTone(2, ''), 'warning');
});
