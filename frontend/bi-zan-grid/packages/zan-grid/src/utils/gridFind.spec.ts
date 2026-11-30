import { describe, expect, it } from 'vitest'
import {
  buildGridClientFindRowEntries,
  buildGridFindMatches,
  buildGridFindMatchKeySet,
  getActiveGridFindMatchKey,
  getNextGridFindIndex,
  getGridFindMatchKey
} from './gridFind'

describe('grid find', () => {
  it('builds matches from row entries and visible columns', () => {
    const matches = buildGridFindMatches(' al ', [
      { row: { name: 'Alpha', city: 'Hangzhou' }, rowId: 1, sourceIndex: 0 },
      { row: { name: 'Beta', city: 'Almaty' }, rowId: 2, sourceIndex: 1 },
      { row: { name: null, city: 'Shanghai' }, rowId: 3, sourceIndex: 2 }
    ], [
      { field: 'name' },
      { field: 'city' }
    ])

    expect(matches).toEqual([
      { rowId: 1, field: 'name', sourceIndex: 0 },
      { rowId: 2, field: 'city', sourceIndex: 1 }
    ])
  })

  it('builds client find row entries while preserving source indexes', () => {
    const rows = [
      { id: 1, name: 'Alpha' },
      { id: 'group', __kind: 'group' },
      { id: 2, name: 'Beta' }
    ]

    expect(buildGridClientFindRowEntries({
      rows,
      getRowId: row => row.id,
      isExcludedRow: row => row.__kind === 'group'
    })).toEqual([
      { row: rows[0], rowId: 1, sourceIndex: 0 },
      { row: rows[2], rowId: 2, sourceIndex: 1 }
    ])
  })

  it('resolves next find index with wraparound and empty state', () => {
    expect(getNextGridFindIndex(-1, 3, 1)).toBe(0)
    expect(getNextGridFindIndex(-1, 3, -1)).toBe(2)
    expect(getNextGridFindIndex(1, 3, 1)).toBe(2)
    expect(getNextGridFindIndex(2, 3, 1)).toBe(0)
    expect(getNextGridFindIndex(0, 3, -1)).toBe(2)
    expect(getNextGridFindIndex(3, 3, 1)).toBe(0)
    expect(getNextGridFindIndex(0, 0, 1)).toBe(-1)
  })

  it('resolves empty queries and match keys', () => {
    expect(buildGridFindMatches(' ', [{ row: { name: 'Alpha' }, rowId: 1 }], [{ field: 'name' }])).toEqual([])
    expect(getGridFindMatchKey(1, 'name')).toBe('1::name')
    expect([...buildGridFindMatchKeySet([
      { rowId: 1, field: 'name' },
      { rowId: 2, field: 'city' }
    ])].sort()).toEqual(['1::name', '2::city'])
    expect(getActiveGridFindMatchKey({ rowId: 1, field: 'name' })).toBe('1::name')
    expect(getActiveGridFindMatchKey(null)).toBe('')
  })
})
