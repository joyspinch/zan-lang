import { describe, expect, test } from 'vitest'
import {
  applyFilters,
  applyQuickFilter,
  buildDateFilterConditionValue,
  buildNumberFilterConditionValue,
  cloneFilterModelItems,
  cloneFilterValue,
  compileFilterItemPredicate,
  createClearedGridFilterRuntimeState,
  removeFilterModelItemsByField,
  updateDateFilterModel,
  updateNumberFilterModel,
  updateSetFilterModel,
  updateTextConditionFilterModel,
  updateTextFilterModel
} from './filter'

describe('filter utils', () => {
  test('blank numeric bounds do not turn into zero', () => {
    expect(buildNumberFilterConditionValue('  ', 'eq')).toBeNull()
    expect(buildNumberFilterConditionValue('8', 'between', '')).toBeNull()
    expect(buildNumberFilterConditionValue('8', 'between', '0')).toEqual({ operator: 'between', from: 0, to: 8 })
  })

  test('compiled comparisons retain their original boundaries and set membership', () => {
    const amount = { min: '0', max: 9 }
    const date = { operator: 'gt', value: '2026-12-01' }
    const selected = ['1', '2']
    const inRange = compileFilterItemPredicate({ field: 'a', type: 'number', value: amount })
    const after = compileFilterItemPredicate({ field: 'b', type: 'date', value: date })
    const included = compileFilterItemPredicate({ field: 'c', type: 'set', value: selected })
    amount.max = 0
    date.value = '2026-12-31'
    selected.pop()
    expect([null, '', false, -1, 0, '9', 10].filter(inRange)).toEqual([0, '9'])
    expect(['2026-12-01T23:59:00', '2026-12-02', null].filter(after)).toEqual(['2026-12-02'])
    expect([1, 2, 3].filter(included)).toEqual([1, 2])
  })

  const rows = [
    { id: 1, name: 'Alice', age: 20 },
    { id: 2, name: 'Bob', age: 30 },
    { id: 3, name: 'Alicia', age: 40 }
  ]

  test('apply text filter', () => {
    const result = applyFilters(rows, [{ field: 'name', type: 'text', value: 'ali' }])
    expect(result).toHaveLength(2)
  })

  test('text filter supports multi-condition and relation', () => {
    const result = applyFilters(rows, [{
      field: 'name',
      type: 'text',
      value: {
        relation: 'and',
        conditions: [
          { mode: 'fuzzy', value: 'ali' },
          { mode: 'fuzzy', value: 'cia' }
        ]
      }
    }])
    expect(result).toEqual([{ id: 3, name: 'Alicia', age: 40 }])
  })

  test('text filter supports exact match in multi-condition mode', () => {
    const result = applyFilters(rows, [{
      field: 'name',
      type: 'text',
      value: {
        relation: 'or',
        conditions: [
          { mode: 'exact', value: 'bob' },
          { mode: 'exact', value: 'alice' }
        ]
      }
    }])
    expect(result).toEqual([
      { id: 1, name: 'Alice', age: 20 },
      { id: 2, name: 'Bob', age: 30 }
    ])
  })

  test('apply number range filter', () => {
    const result = applyFilters(rows, [{ field: 'age', type: 'number', value: { min: 25, max: 35 } }])
    expect(result).toEqual([{ id: 2, name: 'Bob', age: 30 }])
  })

  test('apply exact number filter', () => {
    const result = applyFilters(rows, [{ field: 'age', type: 'number', value: 40 }])
    expect(result).toEqual([{ id: 3, name: 'Alicia', age: 40 }])
  })

  test('number operator filter supports gt', () => {
    const result = applyFilters(rows, [{
      field: 'age',
      type: 'number',
      value: { operator: 'gt', value: 30 }
    }])
    expect(result).toEqual([{ id: 3, name: 'Alicia', age: 40 }])
  })

  test('number operator filter supports lt', () => {
    const result = applyFilters(rows, [{
      field: 'age',
      type: 'number',
      value: { operator: 'lt', value: 30 }
    }])
    expect(result).toEqual([{ id: 1, name: 'Alice', age: 20 }])
  })

  test('number operator filter supports between', () => {
    const result = applyFilters(rows, [{
      field: 'age',
      type: 'number',
      value: { operator: 'between', from: 20, to: 30 }
    }])
    expect(result).toEqual([
      { id: 1, name: 'Alice', age: 20 },
      { id: 2, name: 'Bob', age: 30 }
    ])
  })

  test('apply exact date filter', () => {
    const dateRows = [
      { id: 1, day: '2026-02-10' },
      { id: 2, day: '2026-02-11' }
    ]
    const result = applyFilters(dateRows, [{ field: 'day', type: 'date', value: '2026-02-10' }])
    expect(result).toEqual([{ id: 1, day: '2026-02-10' }])
  })

  test('date filter keeps yyyy-mm-dd stable across timezone', () => {
    const dateRows = [
      { id: 1, day: '2026-02-10T23:30:00+08:00' },
      { id: 2, day: '2026-02-11T00:30:00+08:00' }
    ]
    const result = applyFilters(dateRows, [{ field: 'day', type: 'date', value: '2026-02-10' }])
    expect(result).toEqual([{ id: 1, day: '2026-02-10T23:30:00+08:00' }])
  })

  test('date range filter supports ymd string compare', () => {
    const dateRows = [
      { id: 1, day: '2026-02-09' },
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ]
    const result = applyFilters(dateRows, [{
      field: 'day',
      type: 'date',
      value: { from: '2026-02-10', to: '2026-02-11' }
    }])
    expect(result).toEqual([
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ])
  })

  test('date operator filter supports gt', () => {
    const dateRows = [
      { id: 1, day: '2026-02-09' },
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ]
    const result = applyFilters(dateRows, [{
      field: 'day',
      type: 'date',
      value: { operator: 'gt', value: '2026-02-10' }
    }])
    expect(result).toEqual([{ id: 3, day: '2026-02-11' }])
  })

  test('date operator filter supports lt', () => {
    const dateRows = [
      { id: 1, day: '2026-02-09' },
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ]
    const result = applyFilters(dateRows, [{
      field: 'day',
      type: 'date',
      value: { operator: 'lt', value: '2026-02-10' }
    }])
    expect(result).toEqual([{ id: 1, day: '2026-02-09' }])
  })

  test('date operator filter supports between', () => {
    const dateRows = [
      { id: 1, day: '2026-02-09' },
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ]
    const result = applyFilters(dateRows, [{
      field: 'day',
      type: 'date',
      value: { operator: 'between', from: '2026-02-10', to: '2026-02-11' }
    }])
    expect(result).toEqual([
      { id: 2, day: '2026-02-10' },
      { id: 3, day: '2026-02-11' }
    ])
  })

  test('apply quick filter', () => {
    const result = applyQuickFilter(rows, ['name'], 'bo')
    expect(result).toEqual([{ id: 2, name: 'Bob', age: 30 }])
  })

  test('apply set filter', () => {
    const setRows = [
      { id: 1, country: 'CN' },
      { id: 2, country: 'US' },
      { id: 3, country: 'DE' },
      { id: 4, country: 'CN' }
    ]

    const result = applyFilters(setRows, [{ field: 'country', type: 'set', value: ['CN', 'DE'] }])
    expect(result).toEqual([
      { id: 1, country: 'CN' },
      { id: 3, country: 'DE' },
      { id: 4, country: 'CN' }
    ])
  })

  test('set filter supports empty values', () => {
    const setRows = [
      { id: 1, country: 'CN' },
      { id: 2, country: '' },
      { id: 3, country: null },
      { id: 4, country: 'US' }
    ]

    const result = applyFilters(setRows, [{ field: 'country', type: 'set', value: [''] }])
    expect(result).toEqual([
      { id: 2, country: '' },
      { id: 3, country: null }
    ])
  })

  test('group rows resolve grouped field values from group path metadata', () => {
    const groupedRows = [
      {
        __kind: 'group',
        __groupField: 'country',
        __groupValue: 'CN',
        __groupPathFields: ['country'],
        __groupPathValues: ['CN']
      },
      {
        __kind: 'group',
        __groupField: 'status',
        __groupValue: '启用',
        __groupPathFields: ['country', 'status'],
        __groupPathValues: ['CN', '启用']
      },
      {
        id: 1,
        country: 'CN',
        status: '启用'
      }
    ]

    expect(applyFilters(groupedRows, [{ field: 'country', type: 'text', value: 'CN' }])).toEqual(groupedRows)
    expect(applyFilters(groupedRows, [{ field: 'status', type: 'set', value: ['启用'] }])).toEqual([
      groupedRows[1],
      groupedRows[2]
    ])
  })

  test('updates text filter model and replaces set filter on same field', () => {
    expect(updateTextFilterModel([
      { field: 'name', type: 'set', value: ['Alice'] },
      { field: 'age', type: 'number', value: 20 }
    ], 'name', 'ali')).toEqual([
      { field: 'age', type: 'number', value: 20 },
      { field: 'name', type: 'text', value: 'ali' }
    ])

    expect(updateTextFilterModel([
      { field: 'name', type: 'text', value: 'ali' }
    ], 'name', '  ')).toEqual([])
  })

  test('creates a cleared filter runtime state snapshot', () => {
    const cleared = createClearedGridFilterRuntimeState()
    expect(cleared).toEqual({
      columnFilterInputMap: {},
      sideBarConditionFilterStateMap: {},
      filterModel: [],
      advancedFilterModel: null
    })
    expect(createClearedGridFilterRuntimeState()).not.toBe(cleared)
  })

  test('updates text condition filter model', () => {
    expect(updateTextConditionFilterModel([], 'name', 'or', [
      { mode: 'exact', value: 'Alice' },
      { mode: 'fuzzy', value: 'bo' }
    ])).toEqual([{
      field: 'name',
      type: 'text',
      value: {
        relation: 'or',
        conditions: [
          { mode: 'exact', value: 'Alice' },
          { mode: 'fuzzy', value: 'bo' }
        ]
      }
    }])

    expect(updateTextConditionFilterModel([], 'name', 'and', [
      { mode: 'fuzzy', value: 'ali' }
    ])).toEqual([{ field: 'name', type: 'text', value: 'ali' }])
  })

  test('builds and updates number condition filter model', () => {
    expect(buildNumberFilterConditionValue('30', 'gt')).toEqual({ operator: 'gt', value: 30 })
    expect(buildNumberFilterConditionValue('40', 'between', '20')).toEqual({ operator: 'between', from: 20, to: 40 })
    expect(buildNumberFilterConditionValue('bad', 'eq')).toBeNull()

    expect(updateNumberFilterModel([
      { field: 'age', type: 'set', value: ['20'] }
    ], 'age', '30', 'lt')).toEqual([
      { field: 'age', type: 'number', value: { operator: 'lt', value: 30 } }
    ])
  })

  test('builds and updates date condition filter model', () => {
    expect(buildDateFilterConditionValue('2026-02-10', 'eq')).toEqual({ operator: 'eq', value: '2026-02-10' })
    expect(buildDateFilterConditionValue('2026-02-11', 'between', '2026-02-10')).toEqual({
      operator: 'between',
      from: '2026-02-10',
      to: '2026-02-11'
    })
    expect(buildDateFilterConditionValue('bad', 'eq')).toBeNull()

    expect(updateDateFilterModel([
      { field: 'day', type: 'set', value: ['2026-02-10'] }
    ], 'day', '2026-02-10', 'eq')).toEqual([
      { field: 'day', type: 'date', value: { operator: 'eq', value: '2026-02-10' } }
    ])
  })

  test('updates set filter model and de-duplicates values', () => {
    expect(updateSetFilterModel([
      { field: 'country', type: 'text', value: 'CN' },
      { field: 'age', type: 'number', value: 20 }
    ], 'country', ['CN', 'US', 'CN'])).toEqual([
      { field: 'age', type: 'number', value: 20 },
      { field: 'country', type: 'set', value: ['CN', 'US'] }
    ])
  })

  test('clones filter values without keeping nested references', () => {
    const date = new Date('2026-02-10T00:00:00.000Z')
    const value = {
      range: [1, date],
      nested: { enabled: true },
      symbol: Symbol('x')
    }
    const cloned = cloneFilterValue(value)

    expect(cloned).toEqual({
      range: [1, '2026-02-10T00:00:00.000Z'],
      nested: { enabled: true },
      symbol: 'Symbol(x)'
    })
    expect(cloned).not.toBe(value)
    expect(cloned.nested).not.toBe(value.nested)
  })

  test('clones filter model with normalized type and field', () => {
    expect(cloneFilterModelItems([
      { field: 'age', type: 'number', value: { operator: 'gt', value: 20 } },
      { field: 123 as any, type: 'bad' as any, value: 'abc' }
    ])).toEqual([
      { field: 'age', type: 'number', value: { operator: 'gt', value: 20 } },
      { field: '123', type: 'text', value: 'abc' }
    ])

    expect(cloneFilterModelItems(undefined)).toEqual([])
  })

  test('removes all filter model items for one field', () => {
    expect(removeFilterModelItemsByField([
      { field: 'name', type: 'text', value: 'a' },
      { field: 'name', type: 'set', value: ['Alice'] },
      { field: 'age', type: 'number', value: 20 }
    ], 'name')).toEqual([
      { field: 'age', type: 'number', value: 20 }
    ])
  })
})
