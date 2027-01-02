import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cloneFilterStrategyState,
  hasFilterStrategyState,
  summarizeFilterStrategyState
} from './filter-strategy-storage.ts';

test('cloneFilterStrategyState deep-clones models and normalizes unknown column types to text', () => {
  const original = {
    filterModel: [
      { field: 'name', type: 'unknown' as any, value: { relation: 'and', conditions: [{ mode: 'contains', value: 'foo' }] } },
      { field: 'amount', type: 'number' as const, value: { operator: 'gt', value: 100 } }
    ],
    advancedFilterModel: {
      relation: 'and' as const,
      conditions: [{ field: 'status', operator: 'equals' as const, value: 'active' }]
    }
  };

  const cloned = cloneFilterStrategyState(original);
  assert.equal(cloned.filterModel[0].type, 'text');
  assert.equal(cloned.filterModel[1].type, 'number');
  (cloned.filterModel[0].value as any).conditions[0].value = 'mutated';
  assert.equal((original.filterModel[0].value as any).conditions[0].value, 'foo');
});

test('hasFilterStrategyState detects empty, column-only, and advanced-only filter states', () => {
  assert.equal(hasFilterStrategyState(null), false);
  assert.equal(hasFilterStrategyState({ filterModel: [], advancedFilterModel: null }), false);
  assert.equal(
    hasFilterStrategyState({ filterModel: [{ field: 'a', type: 'text', value: 'x' }], advancedFilterModel: null }),
    true
  );
  assert.equal(
    hasFilterStrategyState({
      filterModel: [],
      advancedFilterModel: { relation: 'or', conditions: [{ field: 'b', operator: 'blank' }] }
    }),
    true
  );
});

test('summarizeFilterStrategyState formats text, number/date, set, and nested advanced conditions', () => {
  assert.equal(summarizeFilterStrategyState(null), '未配置筛选条件');

  const summary = summarizeFilterStrategyState({
    filterModel: [
      { field: 'status', type: 'set', value: ['open', 'pending'] },
      { field: 'price', type: 'number', value: { operator: 'between', from: 10, to: 50 } },
      { field: 'title', type: 'text', value: { relation: 'or', conditions: [{ mode: 'exact', value: 'A' }, { mode: 'contains', value: 'B' }] } }
    ],
    advancedFilterModel: {
      relation: 'and',
      conditions: [
        { field: 'deletedAt', operator: 'blank' },
        { field: 'score', operator: 'between', value: 60, valueTo: 100 }
      ]
    }
  });

  assert.equal(
    summary,
    'status 属于 open, pending ; price 区间 10 ~ 50 ; (title = A OR title 包含 B) ; (deletedAt 为空 AND score 区间 60 ~ 100)'
  );
});
