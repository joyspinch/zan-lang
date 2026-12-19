import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCellValue,
  getButtonType,
  inferColumnValueTypeFromSample,
  isDateRowValue,
  isNumericRowValue,
  resolveColumnAggFormula,
  resolveColumnAggFunc,
  resolveColumnValueType
} from './column-helpers.ts';

test('getButtonType maps danger to error and falls back to default', () => {
  assert.equal(getButtonType('danger'), 'error');
  assert.equal(getButtonType('primary'), 'primary');
  assert.equal(getButtonType('warning'), 'warning');
  assert.equal(getButtonType('unknown'), 'default');
  assert.equal(getButtonType(undefined), 'default');
});

test('isNumericRowValue and isDateRowValue classify primitive, formatted, and invalid values', () => {
  assert.equal(isNumericRowValue(42), true);
  assert.equal(isNumericRowValue('-1,234.56'), true);
  assert.equal(isNumericRowValue(Number.NaN), false);
  assert.equal(isNumericRowValue('12px'), false);

  assert.equal(isDateRowValue(new Date('2026-01-15T00:00:00Z')), true);
  assert.equal(isDateRowValue('2026-01-15'), true);
  assert.equal(isDateRowValue('not-a-date'), false);
  assert.equal(isDateRowValue(''), false);
});

test('inferColumnValueTypeFromSample detects numeric and date columns while ignoring blanks', () => {
  assert.equal(
    inferColumnValueTypeFromSample([{ price: '' }, { price: '1,200' }, { price: 88.5 }], 'price'),
    'number'
  );
  assert.equal(
    inferColumnValueTypeFromSample([{ createdAt: null }, { createdAt: '2026-05-01' }], 'createdAt'),
    'date'
  );
  assert.equal(inferColumnValueTypeFromSample([{ tag: 'alpha' }, { tag: '123' }], 'tag'), null);
  assert.equal(inferColumnValueTypeFromSample([{ empty: '' }], 'empty'), null);
});

test('resolveColumnValueType prioritizes explicit value/db types over component and inferred types', () => {
  assert.equal(resolveColumnValueType({ dbType: 'DECIMAL', component: 'text' }, 'amount', {}), 'number');
  assert.equal(resolveColumnValueType({ DataType: 'DateTime' }, 'ts', {}), 'date');
  assert.equal(resolveColumnValueType({ Component: 'dateRange' }, 'range', {}), 'date');
  assert.equal(resolveColumnValueType({ component: 'text' }, 'score', { score: 'number' }), 'number');
  assert.equal(resolveColumnValueType({}, 'note', {}), 'text');
});

test('formatCellValue formats blanks, dict options, dates, datetimes, arrays, and objects', () => {
  assert.equal(formatCellValue({ field: 'name' }, { name: '' }), '-');

  const dict = new Map([['1', { label: '启用' }]]);
  assert.equal(formatCellValue({ field: 'status' }, { status: 1 }, dict), '启用');
  assert.equal(formatCellValue({ field: 'status' }, { status: 9 }, dict), '9');

  assert.equal(formatCellValue({ field: 'd', component: 'date' }, { d: '2026-12-19T10:20:30Z' }), '2026-12-19');
  assert.equal(
    formatCellValue({ field: 'dt', component: 'datetime' }, { dt: '2026-12-19T10:20:30.123Z' }),
    '2026-12-19 10:20:30'
  );
  assert.equal(formatCellValue({ field: 'tags' }, { tags: ['a', 'b'] }), 'a, b');
  assert.equal(formatCellValue({ field: 'meta' }, { meta: { k: 1 } }), '{"k":1}');
});

test('resolveColumnAggFunc and resolveColumnAggFormula parse standard and custom aggregations', () => {
  assert.equal(resolveColumnAggFunc({ AggFunc: 'SUM' }), 'sum');
  assert.equal(resolveColumnAggFunc({ pinnedBottom: 'avg' }), 'avg');
  assert.equal(resolveColumnAggFunc({ aggFunc: 'invalid' }), undefined);

  assert.equal(resolveColumnAggFormula({ aggFormula: ' sum(a) / count(b) ' }, 'custom'), 'sum(a) / count(b)');
  assert.equal(resolveColumnAggFormula({ aggFormula: 'sum(a)' }, 'sum'), undefined);
});
