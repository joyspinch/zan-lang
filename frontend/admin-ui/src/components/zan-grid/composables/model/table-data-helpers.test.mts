import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildListRequestParams,
  computeDefaultHiddenFields,
  extractListResponseData,
  extractSharedFilterParams,
  resolveListErrorMessage
} from './table-data-helpers.ts';

test('buildListRequestParams merges precedence, normalizes NaN and joins arrays', () => {
  const result = buildListRequestParams(
    { tenantId: 1, page: 99 },
    2,
    20,
    { status: 'NaN', tags: ['a', 'b'], keyword: 'abc' },
    { keyword: 'override' }
  );
  assert.deepEqual(result, {
    tenantId: 1,
    page: 2,
    pageSize: 20,
    status: undefined,
    tags: 'a,b',
    keyword: 'override'
  });
});

test('extractListResponseData unwraps bare arrays and envelope variants with total fallback', () => {
  assert.deepEqual(extractListResponseData([{ id: 1 }]), { rows: [{ id: 1 }], total: 1 });
  assert.deepEqual(extractListResponseData({ data: [{ id: 1 }], total: 10 }), { rows: [{ id: 1 }], total: 10 });
  assert.deepEqual(extractListResponseData({ Data: [{ id: 2 }], Count: 8 }), { rows: [{ id: 2 }], total: 8 });
  assert.deepEqual(extractListResponseData({ rows: [{ id: 3 }], count: 5 }), { rows: [{ id: 3 }], total: 5 });
  assert.deepEqual(extractListResponseData({ items: [{ id: 4 }] }), { rows: [{ id: 4 }], total: 1 });
  assert.deepEqual(extractListResponseData(null), { rows: [], total: 0 });
});

test('extractSharedFilterParams keeps only non-empty shared keys', () => {
  const preserved = extractSharedFilterParams(
    { deptId: 10, keyword: '', region: null, date: '2026-12-01', extra: 'ignore' },
    ['deptId', 'keyword', 'region', 'date']
  );
  assert.deepEqual(preserved, { deptId: 10, date: '2026-12-01' });
  assert.deepEqual(extractSharedFilterParams({ a: 1 }, undefined), {});
});

test('computeDefaultHiddenFields uses first preset when present, otherwise fallback', () => {
  const cols = [{ field: 'a' }, { prop: 'b' }, { field: 'c' }];
  assert.deepEqual(
    [...computeDefaultHiddenFields(cols, [{ key: 'p1', label: 'P1', fields: ['a', 'c'] }], ['a'])],
    ['b']
  );
  assert.deepEqual([...computeDefaultHiddenFields(cols, [], ['c'])], ['c']);
});

test('resolveListErrorMessage extracts server msg, error message, or default text', () => {
  assert.equal(resolveListErrorMessage({ response: { data: { msg: '参数错误' } }, message: 'err' }), '参数错误');
  assert.equal(resolveListErrorMessage({ message: 'timeout' }), 'timeout');
  assert.equal(resolveListErrorMessage({}), '请检查网络后重试');
});
