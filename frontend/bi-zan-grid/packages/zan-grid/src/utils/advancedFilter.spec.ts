import { describe, expect, it } from 'vitest'
import {
  appendGridAdvancedFilterDraftCondition,
  applyAdvancedFilter,
  cloneAdvancedFilterModel,
  createGridAdvancedFilterDraftState,
  getGridAdvancedFilterActiveSummary,
  getGridAdvancedFilterAvailableColumns,
  GRID_ADVANCED_FILTER_OPERATOR_OPTIONS
} from './advancedFilter'
import type { GridAdvancedFilterModel } from '../types'

describe('advanced filter', () => {
  const rows = [
    { id: 1, name: 'Alice', age: 20, country: 'CN' },
    { id: 2, name: 'Bob', age: 32, country: 'US' },
    { id: 3, name: 'Alicia', age: 41, country: '' },
    { id: 4, name: null, age: 28, country: 'DE' }
  ]

  it('filters rows by nested and/or groups', () => {
    const model: GridAdvancedFilterModel = {
      relation: 'and',
      conditions: [
        { field: 'name', operator: 'contains', value: 'ali' },
        {
          relation: 'or',
          conditions: [
            { field: 'age', operator: 'lt', value: 30 },
            { field: 'country', operator: 'equals', value: 'US' }
          ]
        }
      ]
    }

    expect(applyAdvancedFilter(rows, model)).toEqual([
      { id: 1, name: 'Alice', age: 20, country: 'CN' }
    ])
  })

  it('supports between, in and blank operators', () => {
    expect(applyAdvancedFilter(rows, {
      relation: 'and',
      conditions: [
        { field: 'age', operator: 'between', value: 25, valueTo: 40 },
        { field: 'country', operator: 'in', value: ['US', 'DE'] }
      ]
    })).toEqual([
      { id: 2, name: 'Bob', age: 32, country: 'US' },
      { id: 4, name: null, age: 28, country: 'DE' }
    ])

    expect(applyAdvancedFilter(rows, {
      relation: 'and',
      conditions: [{ field: 'country', operator: 'blank' }]
    })).toEqual([
      { id: 3, name: 'Alicia', age: 41, country: '' }
    ])
  })

  it('normalizes invalid or empty model to null', () => {
    expect(cloneAdvancedFilterModel({
      relation: 'and',
      conditions: [
        { field: '', operator: 'contains', value: 'x' },
        { field: 'name', operator: 'bad' as any, value: 'ali' }
      ]
    })).toEqual({
      relation: 'and',
      conditions: [
        { field: 'name', operator: 'contains', value: 'ali', valueTo: undefined }
      ]
    })

    expect(cloneAdvancedFilterModel({
      relation: 'and',
      conditions: [{ field: '', operator: 'contains' }]
    })).toBeNull()
  })

  it('builds summaries, draft defaults and appended draft conditions', () => {
    const model: GridAdvancedFilterModel = {
      relation: 'or',
      conditions: [
        { field: 'name', operator: 'contains', value: 'ali' }
      ]
    }

    expect(getGridAdvancedFilterActiveSummary(null)).toBe('未启用高级筛选')
    expect(getGridAdvancedFilterActiveSummary(model)).toBe('OR / 1 条条件')
    expect(createGridAdvancedFilterDraftState({
      model,
      columns: [
        { field: '__rowNumber', kind: 'rowNumber' },
        { field: 'name' }
      ],
      isAvailableColumn: column => column.kind !== 'rowNumber'
    })).toEqual({
      relation: 'or',
      field: 'name',
      operator: 'contains',
      value: '',
      valueTo: ''
    })

    expect(appendGridAdvancedFilterDraftCondition(model, {
      relation: 'and',
      field: 'age',
      operator: 'between',
      value: '20',
      valueTo: '40'
    })).toEqual({
      relation: 'and',
      conditions: [
        { field: 'name', operator: 'contains', value: 'ali', valueTo: undefined },
        { field: 'age', operator: 'between', value: '20', valueTo: '40' }
      ]
    })

    expect(appendGridAdvancedFilterDraftCondition(model, {
      relation: 'and',
      field: ' ',
      operator: 'contains',
      value: 'x',
      valueTo: ''
    })).toBe(model)
  })

  it('resolves available columns for advanced filter UI', () => {
    const columns = [
      { field: '__select', kind: 'selection' as const },
      { field: 'name' },
      { field: 'age' }
    ]

    expect(getGridAdvancedFilterAvailableColumns(columns).map(column => column.field)).toEqual(['__select', 'name', 'age'])
    expect(getGridAdvancedFilterAvailableColumns(
      columns,
      column => column.kind !== 'selection'
    ).map(column => column.field)).toEqual(['name', 'age'])
  })

  it('exposes ordered operator options for the advanced filter UI', () => {
    expect(GRID_ADVANCED_FILTER_OPERATOR_OPTIONS).toEqual([
      { value: 'contains', label: '包含' },
      { value: 'notContains', label: '不包含' },
      { value: 'equals', label: '等于' },
      { value: 'notEquals', label: '不等于' },
      { value: 'startsWith', label: '开头是' },
      { value: 'endsWith', label: '结尾是' },
      { value: 'gt', label: '大于' },
      { value: 'gte', label: '大于等于' },
      { value: 'lt', label: '小于' },
      { value: 'lte', label: '小于等于' },
      { value: 'between', label: '区间' },
      { value: 'in', label: '属于' },
      { value: 'blank', label: '空值' },
      { value: 'notBlank', label: '非空' }
    ])
  })
})
