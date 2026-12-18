import { describe, expect, test } from 'vitest'
import {
  clearGridSortModelField,
  cloneSortModelItems,
  multiSortRows,
  setGridSortModelField,
  toggleGridSortModelField
} from './sort'

describe('sort utils', () => {
  const columns = [
    { field: 'name', sortable: true },
    { field: 'age', sortable: true }
  ]

  test('sort ascending', () => {
    const rows = [{ name: 'Bob' }, { name: 'Alice' }]
    const result = multiSortRows(rows, [{ field: 'name', sort: 'asc' }], columns)
    expect(result.map(item => item.name)).toEqual(['Alice', 'Bob'])
  })

  test('sort descending', () => {
    const rows = [{ age: 10 }, { age: 8 }]
    const result = multiSortRows(rows, [{ field: 'age', sort: 'desc' }], columns)
    expect(result.map(item => item.age)).toEqual([10, 8])
  })

  test('keeps stable order when values equal', () => {
    const rows = [
      { name: 'same', idx: 1 },
      { name: 'same', idx: 2 },
      { name: 'same', idx: 3 }
    ]
    const result = multiSortRows(rows, [{ field: 'name', sort: 'asc' }], columns)
    expect(result.map(item => item.idx)).toEqual([1, 2, 3])
  })

  test('uses numeric-aware text sorting', () => {
    const rows = [{ name: 'item 10' }, { name: 'item 2' }, { name: 'item 1' }]
    const result = multiSortRows(rows, [{ field: 'name', sort: 'asc' }], columns)
    expect(result.map(item => item.name)).toEqual(['item 1', 'item 2', 'item 10'])
  })

  test('clones sort model with normalized direction', () => {
    expect(cloneSortModelItems([
      { field: 'name', sort: 'desc' },
      { field: 'age', sort: 'bad' as any },
      { field: null as any, sort: 'desc' }
    ])).toEqual([
      { field: 'name', sort: 'desc' },
      { field: 'age', sort: 'asc' },
      { field: '', sort: 'desc' }
    ])

    expect(cloneSortModelItems(null)).toEqual([])
  })

  test('toggles a single field sort model through asc desc none', () => {
    expect(toggleGridSortModelField([], 'name')).toEqual([{ field: 'name', sort: 'asc' }])
    expect(toggleGridSortModelField([{ field: 'name', sort: 'asc' }], 'name')).toEqual([{ field: 'name', sort: 'desc' }])
    expect(toggleGridSortModelField([{ field: 'name', sort: 'desc' }], 'name')).toEqual([])
    expect(toggleGridSortModelField([{ field: 'age', sort: 'desc' }], 'name')).toEqual([{ field: 'name', sort: 'asc' }])
    expect(toggleGridSortModelField([{ field: 'age', sort: 'bad' as any }], '')).toEqual([{ field: 'age', sort: 'asc' }])
  })

  test('sets a field sort while preserving other normalized sorts', () => {
    expect(setGridSortModelField([
      { field: 'name', sort: 'asc' },
      { field: 'age', sort: 'bad' as any }
    ], 'name', 'desc')).toEqual([
      { field: 'age', sort: 'asc' },
      { field: 'name', sort: 'desc' }
    ])
    expect(setGridSortModelField([
      { field: 'age', sort: 'desc' }
    ], 'name', 'asc')).toEqual([
      { field: 'age', sort: 'desc' },
      { field: 'name', sort: 'asc' }
    ])
    expect(setGridSortModelField([{ field: 'age', sort: 'desc' }], '', 'asc')).toEqual([
      { field: 'age', sort: 'desc' }
    ])
  })

  test('clears a field sort without mutating the source model', () => {
    const source = [
      { field: 'name', sort: 'asc' as const },
      { field: 'age', sort: 'desc' as const }
    ]

    expect(clearGridSortModelField(source, 'name')).toEqual([{ field: 'age', sort: 'desc' }])
    expect(clearGridSortModelField(source, 'missing')).toEqual(source)
    expect(clearGridSortModelField(source, '')).toEqual(source)
    expect(clearGridSortModelField(source, 'name')).not.toBe(source)
    expect(source).toEqual([
      { field: 'name', sort: 'asc' },
      { field: 'age', sort: 'desc' }
    ])
  })
})
