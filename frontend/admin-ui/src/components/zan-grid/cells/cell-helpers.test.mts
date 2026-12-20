import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampProgressPercentage,
  formatIconLabel,
  isDestructiveActionName,
  normalizeSwitchValue,
  resolveInlineActionType,
  splitInlineRowActions
} from './cell-helpers.ts';

test('normalizeSwitchValue handles booleans, numeric flags, and string flags', () => {
  assert.equal(normalizeSwitchValue(true), true);
  assert.equal(normalizeSwitchValue(1), true);
  assert.equal(normalizeSwitchValue('1'), true);
  assert.equal(normalizeSwitchValue('true'), true);
  assert.equal(normalizeSwitchValue(false), false);
  assert.equal(normalizeSwitchValue(0), false);
  assert.equal(normalizeSwitchValue('0'), false);
  assert.equal(normalizeSwitchValue('false'), false);
  assert.equal(normalizeSwitchValue(null), false);
});

test('resolveInlineActionType and isDestructiveActionName classify button tones', () => {
  assert.equal(isDestructiveActionName('删除用户'), true);
  assert.equal(isDestructiveActionName('编辑用户'), false);
  assert.equal(resolveInlineActionType({ Type: 'danger', Name: '处理' }), 'error');
  assert.equal(resolveInlineActionType({ Name: '移出团队' }), 'error');
  assert.equal(resolveInlineActionType({ Name: '重置密码' }), 'warning');
  assert.equal(resolveInlineActionType({ Type: 'warning', Name: '操作' }), 'warning');
  assert.equal(resolveInlineActionType({ Name: '启用账号' }), 'success');
  assert.equal(resolveInlineActionType({ Name: '编辑' }), 'primary');
});

test('splitInlineRowActions filters by visibleWhen and splits primary/overflow', () => {
  const actions = [
    { Name: '查看' },
    { Name: '编辑', visibleWhen: { field: 'status', equals: 'open' } },
    { Name: '审核' },
    { Name: '删除' }
  ];
  const open = splitInlineRowActions(actions, { status: 'open' });
  assert.deepEqual(open.primaryButtons.map(a => a.Name), ['查看', '编辑']);
  assert.deepEqual(open.overflowButtons.map(a => a.Name), ['审核', '删除']);

  const closed = splitInlineRowActions(actions, { status: 'closed' });
  assert.deepEqual(closed.primaryButtons.map(a => a.Name), ['查看', '审核']);
  assert.deepEqual(closed.overflowButtons.map(a => a.Name), ['删除']);
});

test('formatIconLabel strips mdi prefix and clampProgressPercentage bounds 0..100', () => {
  assert.equal(formatIconLabel('mdi:account-circle'), 'account-circle');
  assert.equal(formatIconLabel('carbon:settings'), 'carbon:settings');
  assert.equal(clampProgressPercentage(-12), 0);
  assert.equal(clampProgressPercentage(45.6), 46);
  assert.equal(clampProgressPercentage(180), 100);
  assert.equal(clampProgressPercentage('not-a-number'), 0);
});
