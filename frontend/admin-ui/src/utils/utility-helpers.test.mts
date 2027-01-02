import assert from 'node:assert/strict';
import test from 'node:test';
import { getColorPalette } from '../theme/color.ts';
import { mergeButtonIconClass } from './class-merge.ts';
import { parseOtherServiceBaseUrl } from './service.ts';

test('mergeButtonIconClass overrides height and text size tokens without dropping unrelated classes', () => {
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', ''), 'h-[36px] text-icon');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'px-12px'), 'h-[36px] text-icon px-12px');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'h-[28px] text-16px'), 'h-[28px] text-16px');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', 'size-32px text-primary'), 'text-icon size-32px text-primary');
  assert.equal(mergeButtonIconClass('h-[36px] text-icon', '!text-[20px] custom'), 'h-[36px] !text-[20px] custom');
});

test('parseOtherServiceBaseUrl handles empty, JSON, JSON5-style, and malformed values safely', () => {
  assert.deepEqual(parseOtherServiceBaseUrl(''), {});
  assert.deepEqual(parseOtherServiceBaseUrl(undefined), {});
  assert.deepEqual(parseOtherServiceBaseUrl('{}'), {});
  assert.deepEqual(parseOtherServiceBaseUrl('{"demo":"http://localhost:9528"}'), {
    demo: 'http://localhost:9528'
  });
  assert.deepEqual(parseOtherServiceBaseUrl("{ demo: 'http://localhost:9528', }"), {
    demo: 'http://localhost:9528'
  });
  assert.deepEqual(parseOtherServiceBaseUrl('not-valid'), {});
});

test('getColorPalette derives 11-step Zan color scale without external palette dependencies', () => {
  const volt = getColorPalette('#2b5cff');
  const indigo = getColorPalette('#646cff');

  assert.equal(volt.size, 11);
  assert.equal(indigo.size, 11);
  assert.equal(volt.get(500)?.toLowerCase(), '#2b5cff');
  assert.equal(indigo.get(500)?.toLowerCase(), '#646cff');
  assert.match(volt.get(50) || '', /^#[0-9a-f]{6}$/i);
  assert.match(volt.get(950) || '', /^#[0-9a-f]{6}$/i);
});
