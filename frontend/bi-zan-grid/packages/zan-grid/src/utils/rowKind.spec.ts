import { describe, expect, it } from 'vitest'
import {
  buildGridRenderRows,
  canRenderGridTreeToggle,
  cloneGridRows,
  getGridRenderRowKey,
  isGridDetailRowData,
  isGridGroupRowData,
  isGridLoadingRowData,
  isGridPivotRowData,
  isGridSelectableLeafRow,
  isGridSyntheticRowData,
  isGridTreeRowData
} from './rowKind'

describe('row kind helpers', () => {
  it('clones row objects defensively without deep cloning nested values', () => {
    const nested = { enabled: true }
    const rows = [{ id: 1, nested }, null, 2]
    const cloned = cloneGridRows(rows)

    expect(cloned).toEqual(rows)
    expect(cloned[0]).not.toBe(rows[0])
    expect(cloned[0].nested).toBe(nested)
    expect(cloned[1]).toBeNull()
    expect(cloned[2]).toBe(2)
  })

  it('classifies synthetic and loading rows', () => {
    expect(isGridGroupRowData({ __kind: 'group' })).toBe(true)
    expect(isGridDetailRowData({ __kind: 'detail' })).toBe(true)
    expect(isGridTreeRowData({ __kind: 'tree' })).toBe(true)
    expect(isGridPivotRowData({ __kind: 'pivot' })).toBe(true)
    expect(isGridLoadingRowData({ __kind: 'loading' })).toBe(true)
    expect(isGridLoadingRowData({ __loadingRow: true })).toBe(true)
    expect(isGridSyntheticRowData({ __kind: 'group' })).toBe(true)
    expect(isGridSyntheticRowData({ __kind: 'detail' })).toBe(true)
    expect(isGridSyntheticRowData({ __kind: 'pivot' })).toBe(true)
    expect(isGridSyntheticRowData({ __kind: 'tree' })).toBe(false)
  })

  it('resolves tree toggle and selectable leaf rows', () => {
    expect(canRenderGridTreeToggle({ __kind: 'tree', __treeHasChildren: true })).toBe(true)
    expect(canRenderGridTreeToggle({ __kind: 'tree', __treeHasChildren: false })).toBe(false)
    expect(isGridSelectableLeafRow({ id: 1 })).toBe(true)
    expect(isGridSelectableLeafRow({ __kind: 'group' })).toBe(false)
    expect(isGridSelectableLeafRow({ __loadingRow: true })).toBe(false)
  })

  it('builds stable render row keys for synthetic and data rows', () => {
    expect(getGridRenderRowKey({ __kind: 'group', __groupKey: 'country:CN' }, 3, 'ignored')).toBe('group:country:CN:header')
    expect(getGridRenderRowKey({ __kind: 'group', __groupKey: 'country:CN', __groupFooter: true }, 3, 'ignored')).toBe('group:country:CN:footer')
    expect(getGridRenderRowKey({ __kind: 'detail', __detailParentId: 9 }, 4, 'ignored')).toBe('detail:9:4')
    expect(getGridRenderRowKey({ id: 9 }, 4, 9)).toBe('9')
  })

  it('builds client render rows with source and data indexes', () => {
    const rows = [
      { id: 1 },
      { __kind: 'group', __groupKey: 'status:open' },
      { id: 2 }
    ]

    const result = buildGridRenderRows({
      rowModelType: 'client',
      start: 0,
      end: 3,
      pagedRows: rows,
      getServerRowAt: () => null,
      resolveRowId: row => row.id || row.__groupKey
    })

    expect(result.map(item => item.sourceIndex)).toEqual([0, 1, 2])
    expect(result.map(item => item.dataIndex)).toEqual([0, -1, 1])
    expect(result.map(item => item.rowKey)).toEqual(['1', 'group:status:open:header', '2'])
  })

  it('preserves accurate dataIndex when virtual window starts past synthetic group rows', () => {
    const rows = [
      { __kind: 'group', __groupKey: 'g:A' },
      { id: 1 },
      { id: 2 },
      { __kind: 'group', __groupKey: 'g:B' },
      { id: 3 },
      { id: 4 }
    ]

    const sliced = buildGridRenderRows({
      rowModelType: 'client',
      start: 3,
      end: 6,
      pagedRows: rows,
      getServerRowAt: () => null,
      resolveRowId: row => row.id || row.__groupKey
    })

    expect(sliced.map(item => item.sourceIndex)).toEqual([3, 4, 5])
    expect(sliced.map(item => item.dataIndex)).toEqual([-1, 2, 3])
  })

  it('builds server render rows with loading placeholders', () => {
    const result = buildGridRenderRows({
      rowModelType: 'server',
      start: 2,
      end: 5,
      pagedRows: [],
      getServerRowAt: index => (index === 3 ? { id: 'loaded' } : null),
      resolveRowId: row => row.id
    })

    expect(result.map(item => item.rowId)).toEqual(['loading_2', 'loaded', 'loading_4'])
    expect(result.map(item => item.dataIndex)).toEqual([2, 3, 4])
    expect(result.map(item => item.rowKey)).toEqual(['loading:2', 'loaded', 'loading:4'])
  })
})
