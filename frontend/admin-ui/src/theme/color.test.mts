import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addColorAlpha,
  getColorPalette,
  getHex,
  getPaletteColorByNumber,
  getRgb,
  isValidColor,
  mixColor,
  transformColorWithOpacity
} from './color.ts';

test('color engine parses hex, rgb(), modern space-separated rgb() and named colors', () => {
  assert.equal(isValidColor('#2b5cff'), true);
  assert.equal(isValidColor('rgb(245, 247, 252)'), true);
  assert.equal(isValidColor('rgb(32 41 56 / 0.5)'), true);
  assert.equal(isValidColor('black'), true);
  assert.equal(isValidColor('not-a-color'), false);

  assert.deepEqual(getRgb('#2b5cff'), { r: 43, g: 92, b: 255, a: 1 });
  assert.deepEqual(getRgb('rgb(15, 20, 40)'), { r: 15, g: 20, b: 40, a: 1 });
  assert.equal(getHex('rgb(255, 255, 255)'), '#ffffff');
  assert.equal(addColorAlpha('#2b5cff', 0.1), '#2b5cff1a');
});

test('color mixing, opacity compositing and 11-step HSV palette remain deterministic', () => {
  assert.equal(mixColor('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(transformColorWithOpacity('#000000', 0.1, '#ffffff'), '#e6e6e6');

  const palette = getColorPalette('#2b5cff');
  assert.equal(palette.size, 11);
  assert.equal(palette.get(500), '#2b5cff');
  assert.equal(getPaletteColorByNumber('#2b5cff', 500), '#2b5cff');
  assert.notEqual(palette.get(100), palette.get(700));
});
