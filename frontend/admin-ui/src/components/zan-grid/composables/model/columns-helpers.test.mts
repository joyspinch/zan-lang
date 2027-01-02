import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAutoActionColumnWidth,
  estimateActionLabelPx,
  isColumnEditableByType,
  resolveColumnBaseWidth
} from './columns-helpers.ts';

test('isColumnEditableByType blocks display/action types and honors editable flag', () => {
  assert.equal(isColumnEditableByType(true, 'text'), true);
  assert.equal(isColumnEditableByType(false, 'text'), false);
  assert.equal(isColumnEditableByType(true, 'button'), false);
  assert.equal(isColumnEditableByType(true, 'switch'), false);
  assert.equal(isColumnEditableByType(true, 'media-info'), false);
  assert.equal(isColumnEditableByType(true, 'progress'), false);
});

test('resolveColumnBaseWidth prefers width, then scaled flex, then 140', () => {
  assert.equal(resolveColumnBaseWidth({ width: 220, flex: 2 }), 220);
  assert.equal(resolveColumnBaseWidth({ flex: 2 }), 240);
  assert.equal(resolveColumnBaseWidth({ flex: 0.5 }), 120);
  assert.equal(resolveColumnBaseWidth({}), 140);
});

test('estimateActionLabelPx weights CJK wider than ASCII', () => {
  const cjk = estimateActionLabelPx('编辑');
  const ascii = estimateActionLabelPx('Edit');
  assert.ok(cjk > 30);
  assert.ok(ascii > 35);
  assert.equal(estimateActionLabelPx(''), 8);
});

test('computeAutoActionColumnWidth clamps between 92 and 280 and reserves overflow space', () => {
  assert.equal(computeAutoActionColumnWidth([{ Name: '改' }]), 92);
  const twoBtns = computeAutoActionColumnWidth([{ Name: '编辑' }, { Name: '删除' }]);
  const threeBtns = computeAutoActionColumnWidth([{ Name: '编辑' }, { Name: '删除' }, { Name: '详情' }]);
  assert.ok(threeBtns > twoBtns);
  const longBtns = computeAutoActionColumnWidth([
    { Name: '这是一个非常非常长的按钮名称操作一' },
    { Name: '这是一个非常非常长的按钮名称操作二' },
    { Name: '更多' }
  ]);
  assert.equal(longBtns, 280);
});
