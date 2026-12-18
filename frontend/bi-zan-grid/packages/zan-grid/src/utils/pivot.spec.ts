import { describe, expect, test } from 'vitest'
import {
  arePivotFieldItemsEqual,
  buildPivotChartData,
  buildGridPivotRuntimeResult,
  buildPivotResult,
  clonePivotFieldItems,
  createEmptyPivotResult,
  resolveActivePivotValueColumns,
  resolvePivotValueColumns
} from './pivot'
import type { ColumnDef } from '../types'

describe('pivot utils', () => {
  const rows = [
    { country: 'CN', status: '启用', score: 10, total: 100 },
    { country: 'CN', status: '暂停', score: 20, total: 200 },
    { country: 'US', status: '启用', score: 30, total: 300 },
    { country: 'US', status: '启用', score: 50, total: 500 }
  ]

  const columns: ColumnDef[] = [
    { field: 'country', header: '国家', sortable: true, filterable: true },
    { field: 'status', header: '状态', sortable: true, filterable: true },
    { field: 'score', header: '分数', type: 'number', sortable: true, aggFunc: 'sum' },
    { field: 'total', header: 'Total', type: 'number', sortable: true, aggFunc: 'avg' }
  ]

  test('resolves built-in value columns only', () => {
    const valueColumns = resolvePivotValueColumns(columns)
    expect(valueColumns).toEqual([
      { field: 'score', header: '分数', aggFunc: 'sum' },
      { field: 'total', header: 'Total', aggFunc: 'avg' }
    ])
  })

  test('resolves active pivot value columns and runtime result by pivot mode', () => {
    expect(createEmptyPivotResult()).toEqual({
      rows: [],
      columns: [],
      pivotColumnPaths: []
    })
    expect(resolveActivePivotValueColumns(false, columns)).toEqual([])
    expect(resolveActivePivotValueColumns(true, columns)).toEqual([
      { field: 'score', header: '分数', aggFunc: 'sum' },
      { field: 'total', header: 'Total', aggFunc: 'avg' }
    ])

    expect(buildGridPivotRuntimeResult({
      pivotMode: false,
      rows,
      rowGroupFields: ['country'],
      pivotFields: ['status'],
      baseColumns: columns
    })).toEqual(createEmptyPivotResult())

    expect(buildGridPivotRuntimeResult({
      pivotMode: true,
      rows,
      rowGroupFields: ['country'],
      pivotFields: ['status'],
      baseColumns: columns
    }).columns.map(column => column.field)).toContain('__pivot_total__::score')
  })

  test('builds pivot matrix with row groups and multiple value columns', () => {
    const result = buildPivotResult({
      rows,
      rowGroupFields: ['country'],
      pivotFields: ['status'],
      valueColumns: resolvePivotValueColumns(columns),
      baseColumns: columns
    })

    expect(result.columns.map(column => column.field)).toEqual([
      '__pivot_group__:country',
      '启用::score',
      '启用::total',
      '暂停::score',
      '暂停::total',
      '__pivot_total__::score',
      '__pivot_total__::total'
    ])

    expect(result.columns[1].headerGroup).toEqual(['启用', '分数 (求和)'])
    expect(result.columns[4].headerGroup).toEqual(['暂停', 'Total (平均)'])

    expect(result.rows).toHaveLength(2)
    expect(result.rows[0]).toMatchObject({
      __kind: 'pivot',
      '__pivot_group__:country': 'CN',
      '暂停::score': 20,
      '暂停::total': 200,
      '启用::score': 10,
      '启用::total': 100,
      '__pivot_total__::score': 30,
      '__pivot_total__::total': 150
    })
    expect(result.rows[1]).toMatchObject({
      __kind: 'pivot',
      '__pivot_group__:country': 'US',
      '启用::score': 80,
      '启用::total': 400,
      '__pivot_total__::score': 80,
      '__pivot_total__::total': 400
    })
    expect(result.rows[1]['暂停::score']).toBeUndefined()
    expect(result.rows[1]['暂停::total']).toBeUndefined()
  })

  test('supports pivot without row groups', () => {
    const result = buildPivotResult({
      rows,
      rowGroupFields: [],
      pivotFields: ['country'],
      valueColumns: [{ field: 'score', header: '分数', aggFunc: 'sum' }],
      baseColumns: columns
    })

    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      'CN::score': 30,
      'US::score': 80,
      '__pivot_total__::score': 110
    })
  })

  test('builds pivot chart data from visible pivot output columns and rows', () => {
    const result = buildPivotResult({
      rows,
      rowGroupFields: ['country'],
      pivotFields: ['status'],
      valueColumns: [{ field: 'score', header: '分数', aggFunc: 'sum' }],
      baseColumns: columns
    })

    expect(buildPivotChartData({
      isPivotMode: true,
      columns: [
        { field: '__row', kind: 'rowNumber' },
        ...result.columns,
        { field: 'hidden', header: 'Hidden', hide: true }
      ],
      rows: [
        { __kind: 'group' },
        ...result.rows
      ],
      isExcludedColumn: column => column.kind === 'rowNumber'
    })).toEqual({
      columns: result.columns.map(column => ({
        field: column.field,
        header: column.header,
        type: column.type
      })),
      rows: result.rows
    })
  })

  test('does not build pivot chart data outside client pivot output', () => {
    expect(buildPivotChartData({
      isPivotMode: false,
      columns,
      rows
    })).toBeNull()

    expect(buildPivotChartData({
      isPivotMode: true,
      columns,
      rows
    })).toBeNull()
  })

  test('normalizes and compares pivot field items', () => {
    expect(clonePivotFieldItems(['status', 123 as any])).toEqual(['status', '123'])
    expect(clonePivotFieldItems(undefined)).toEqual([])

    expect(arePivotFieldItemsEqual(['status', 123 as any], ['status', '123'])).toBe(true)
    expect(arePivotFieldItemsEqual(['status'], ['country'])).toBe(false)
    expect(arePivotFieldItemsEqual(null, [])).toBe(true)
  })
})
