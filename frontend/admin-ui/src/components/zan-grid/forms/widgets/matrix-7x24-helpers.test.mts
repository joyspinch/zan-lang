import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMatrixBatchFill,
  applyMatrixPreset,
  cycleMatrixCell,
  makeEmptyMatrix,
  normalizeMatrixData,
  normalizeMatrixVal
} from './matrix-7x24-helpers.ts';

const DEFAULT_OPTS = { binaryOnly: false, maxValue: 500, defaultCell: 100 };

test('normalizeMatrixVal clamps, rounds, and handles binaryOnly mode', () => {
  assert.equal(normalizeMatrixVal(120.6, DEFAULT_OPTS), 121);
  assert.equal(normalizeMatrixVal(-10, DEFAULT_OPTS), 0);
  assert.equal(normalizeMatrixVal(999, DEFAULT_OPTS), 500);
  assert.equal(normalizeMatrixVal(Number.NaN, DEFAULT_OPTS), 100);
  assert.equal(normalizeMatrixVal(99, { binaryOnly: true, maxValue: 100, defaultCell: 100 }), 0);
  assert.equal(normalizeMatrixVal(100, { binaryOnly: true, maxValue: 100, defaultCell: 100 }), 100);
});

test('normalizeMatrixData builds 7x24 grid and fills missing cells with defaultCell', () => {
  const empty = normalizeMatrixData(null, DEFAULT_OPTS);
  assert.equal(empty.length, 7);
  assert.equal(empty[0].length, 24);
  assert.equal(empty[3][12], 100);

  const partial = Array.from({ length: 7 }, () => [50]);
  const normalized = normalizeMatrixData(partial, DEFAULT_OPTS);
  assert.equal(normalized[0][0], 50);
  assert.equal(normalized[0][1], 100);
});

test('cycleMatrixCell and applyMatrixBatchFill update targeted cells immutably', () => {
  const base = makeEmptyMatrix(100, DEFAULT_OPTS);
  const cycled = cycleMatrixCell(base, 0, 2, [0, 50, 100, 120]);
  assert.equal(cycled[0][2], 120);
  assert.equal(base[0][2], 100);

  const filled = applyMatrixBatchFill(
    base,
    { dayMode: 'weekend', startHour: 18, endHour: 20, fillValue: 150 },
    DEFAULT_OPTS
  );
  assert.equal(filled[5][18], 150);
  assert.equal(filled[6][20], 150);
  assert.equal(filled[4][18], 100);
});

test('applyMatrixPreset applies rule fills and ignores out-of-range days', () => {
  const result = applyMatrixPreset(
    {
      label: '测试',
      fill: [{ days: [-1, 0, 7], startHour: 22, endHour: 25, value: 200 }]
    },
    DEFAULT_OPTS
  );
  assert.equal(result[0][22], 200);
  assert.equal(result[0][23], 200);
  assert.equal(result[0][21], 100);
});
