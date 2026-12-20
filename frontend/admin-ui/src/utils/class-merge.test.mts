import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeButtonIconClass } from './class-merge.ts';
import { unwrapListPayload } from './payload.ts';

test('mergeButtonIconClass keeps defaults when extraClass is empty or non-conflicting', () => {
  assert.equal(mergeButtonIconClass('h-[36px] text-icon'), 'h-[36px] text-icon');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', '   '), 'h-[36px] text-icon');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'text-red-500 px-2'), 'h-[36px] text-icon text-red-500 px-2');
});

test('mergeButtonIconClass overrides conflicting height and text-size classes', () => {
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'h-8'), 'text-icon h-8');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'size-10 text-lg'), 'size-10 text-lg');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', '!text-[18px]'), 'h-[36px] !text-[18px]');
});

test('unwrapListPayload unwraps bare arrays and standard envelope keys', () => {
  assert.deepEqual(unwrapListPayload([1, 2]), [1, 2]);
  assert.deepEqual(unwrapListPayload({ data: ['a'] }), ['a']);
  assert.deepEqual(unwrapListPayload({ items: ['b'] }), ['b']);
  assert.deepEqual(unwrapListPayload({ rows: ['c'] }), ['c']);
  assert.deepEqual(unwrapListPayload({ list: ['d'] }), ['d']);
  assert.deepEqual(unwrapListPayload(null), []);
  assert.deepEqual(unwrapListPayload({ total: 10 }), []);
});
