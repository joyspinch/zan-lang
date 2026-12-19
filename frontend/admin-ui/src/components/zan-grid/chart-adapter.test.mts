import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPivotChartCandidate, resolveContextChartCandidate } from './chart-adapter.ts';

test('resolveContextChartCandidate prefers selected range data with category + numeric columns', () => {
  const pivotApi = {
    getPivotChartData: () => ({
      columns: [
        { field: '__pivot_group__:region', header: '区域', type: 'text' },
        { field: 'sales::sum', header: '销售额', type: 'number' }
      ],
      rows: [{ '__pivot_group__:region': '华东', 'sales::sum': 999 }]
    })
  } as any;

  const context = {
    selectedRangeData: {
      fieldOrder: ['month', 'revenue', 'orders'],
      columns: [
        { field: 'month', header: '月份', type: 'text' },
        { field: 'revenue', header: '营收', type: 'number' },
        { field: 'orders', header: '订单数', type: 'number' }
      ],
      rows: [
        { month: '1月', revenue: 120, orders: 10, extra: 'ignored' },
        { month: '2月', revenue: 180, orders: 15, extra: 'ignored' }
      ]
    }
  } as any;

  const candidate = resolveContextChartCandidate(pivotApi, context);
  assert.ok(candidate);
  assert.equal(candidate.categoryField, 'month');
  assert.deepEqual(candidate.valueFields, ['revenue', 'orders']);
  assert.deepEqual(candidate.rows, [
    { month: '1月', revenue: 120, orders: 10 },
    { month: '2月', revenue: 180, orders: 15 }
  ]);
});

test('resolveContextChartCandidate falls back to pivot data when range lacks numeric or category columns', () => {
  const pivotApi = {
    getPivotChartData: () => ({
      columns: [
        { field: '__pivot_group__:dept', header: '部门', type: 'text' },
        { field: 'amount::sum', header: '金额汇总', type: 'text' },
        { field: 'count', header: '数量', type: 'number' }
      ],
      rows: [
        { '__pivot_group__:dept': '研发', 'amount::sum': '420.5', count: 3 },
        { '__pivot_group__:dept': undefined, 'amount::sum': 'NaN', count: null }
      ]
    })
  } as any;

  const invalidRangeContext = {
    selectedRangeData: {
      columns: [{ field: 'name', header: '名称', type: 'text' }],
      rows: [{ name: 'A' }]
    }
  } as any;

  const candidate = resolveContextChartCandidate(pivotApi, invalidRangeContext);
  assert.ok(candidate);
  assert.equal(candidate.categoryField, '__pivot_group__:dept');
  assert.deepEqual(candidate.valueFields, ['amount::sum', 'count']);
  assert.deepEqual(candidate.rows, [
    { '__pivot_group__:dept': '研发', 'amount::sum': 420.5, count: 3 },
    { '__pivot_group__:dept': '透视行 2', 'amount::sum': 0, count: 0 }
  ]);
});

test('buildPivotChartCandidate returns null for empty or malformed pivot data', () => {
  assert.equal(buildPivotChartCandidate(null), null);
  assert.equal(buildPivotChartCandidate({ getPivotChartData: () => null } as any), null);
  assert.equal(
    buildPivotChartCandidate({
      getPivotChartData: () => ({
        columns: [{ field: 'normal_col', type: 'text' }],
        rows: [{ normal_col: 'x' }]
      })
    } as any),
    null
  );
  assert.equal(
    buildPivotChartCandidate({
      getPivotChartData: () => ({
        columns: [{ field: '__pivot_group__:dept', type: 'text' }],
        rows: [{ '__pivot_group__:dept': 'A' }]
      })
    } as any),
    null
  );
});
