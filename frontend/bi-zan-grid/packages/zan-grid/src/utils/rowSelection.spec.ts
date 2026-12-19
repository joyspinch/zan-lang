import { describe, expect, it } from 'vitest'
import {
  areGridRowIdSetsEqual,
  buildGridHeaderSelectableRowItems,
  buildGridSelectableRowItems,
  canBeginGridRowNumberSelection,
  canClickGridRowNumberCell,
  getGridGroupLeafRowIds,
  getGridGroupRowSelectionState,
  getGridHeaderSelectionState,
  getGridSelectedRowCount,
  getGridSelectedRows,
  getGridSelectableVisibleRowsInRange,
  getGridServerSelectedRowCount,
  isGridMultipleRowSelectionMode,
  isGridRowSelectionChecked,
  isGridRowVisualSelectionActive,
  isGridServerRowSelected,
  pruneGridClientSelectedRowIdSet,
  resolveGridRowClickAction,
  resolveGridRowRangeSelectionAnchorIndex,
  resolveGridRowSelectionToggleAction,
  shouldRenderGridSelectionCheckbox,
  toggleGridRowSelectionSet,
  updateGridRowClickSelectionSet,
  updateGridGroupSelectionSet,
  updateGridRowSelectionSet,
  updateGridVisibleRangeSelectionSet,
  updateGridVisibleSelectionSet
} from './rowSelection'

describe('row selection helpers', () => {
  it('prunes with no scan for empty selections and stops once all selected IDs are found', () => {
    let visited = 0
    const input = {
      rowModelType: 'client' as const,
      rows: [1, 2, 3, 4],
      selectedRowIdSet: new Set<number>(),
      getRowId: (row: number) => row,
      isSelectableRow: (row: number) => { visited += 1; return row !== 2 }
    }
    expect(pruneGridClientSelectedRowIdSet(input)).toBe(input.selectedRowIdSet)
    expect(visited).toBe(0)
    input.selectedRowIdSet = new Set([3, 1])
    expect(pruneGridClientSelectedRowIdSet(input)).toBe(input.selectedRowIdSet)
    expect(visited).toBe(3)
    input.selectedRowIdSet.add(2)
    expect([...pruneGridClientSelectedRowIdSet(input)]).toEqual([3, 1])
  })

  it('resolves row click structural actions before selection', () => {
    expect(resolveGridRowClickAction({
      groupRow: true,
      detailRow: false,
      loadingRow: false
    })).toBe('toggleGroup')
    expect(resolveGridRowClickAction({
      groupRow: false,
      detailRow: true,
      loadingRow: false
    })).toBe('ignore')
    expect(resolveGridRowClickAction({
      groupRow: false,
      detailRow: false,
      loadingRow: true
    })).toBe('ignore')
    expect(resolveGridRowClickAction({
      groupRow: false,
      detailRow: false,
      loadingRow: false
    })).toBe('select')
  })

  it('resolves row selection checkbox toggle actions before writes', () => {
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: true,
      groupRow: false,
      syntheticRow: false,
      clientGroupingSelectionEnabled: true,
      groupFooter: false
    })).toBe('ignore')
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: false,
      groupRow: true,
      syntheticRow: false,
      clientGroupingSelectionEnabled: true,
      groupFooter: false
    })).toBe('toggleGroup')
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: false,
      groupRow: true,
      syntheticRow: false,
      clientGroupingSelectionEnabled: false,
      groupFooter: false
    })).toBe('ignore')
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: false,
      groupRow: true,
      syntheticRow: false,
      clientGroupingSelectionEnabled: true,
      groupFooter: true
    })).toBe('ignore')
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: false,
      groupRow: false,
      syntheticRow: true,
      clientGroupingSelectionEnabled: true,
      groupFooter: false
    })).toBe('ignore')
    expect(resolveGridRowSelectionToggleAction({
      loadingRow: false,
      groupRow: false,
      syntheticRow: false,
      clientGroupingSelectionEnabled: true,
      groupFooter: false
    })).toBe('select')
  })

  it('resolves row number drag begin and range anchor rules', () => {
    expect(canBeginGridRowNumberSelection({
      syntheticRow: false,
      loadingRow: false,
      mouseButton: 0
    })).toBe(true)
    expect(canBeginGridRowNumberSelection({
      syntheticRow: true,
      loadingRow: false,
      mouseButton: 0
    })).toBe(false)
    expect(canBeginGridRowNumberSelection({
      syntheticRow: false,
      loadingRow: true,
      mouseButton: 0
    })).toBe(false)
    expect(canBeginGridRowNumberSelection({
      syntheticRow: false,
      loadingRow: false,
      mouseButton: 2
    })).toBe(false)
    expect(canClickGridRowNumberCell({
      syntheticRow: false,
      loadingRow: false,
      hasRowNumberColumn: true
    })).toBe(true)
    expect(canClickGridRowNumberCell({
      syntheticRow: true,
      loadingRow: false,
      hasRowNumberColumn: true
    })).toBe(false)
    expect(canClickGridRowNumberCell({
      syntheticRow: false,
      loadingRow: true,
      hasRowNumberColumn: true
    })).toBe(false)
    expect(canClickGridRowNumberCell({
      syntheticRow: false,
      loadingRow: false,
      hasRowNumberColumn: false
    })).toBe(false)

    expect(isGridMultipleRowSelectionMode(true)).toBe(true)
    expect(isGridMultipleRowSelectionMode('multiple')).toBe(true)
    expect(isGridMultipleRowSelectionMode('single')).toBe(false)
    expect(isGridMultipleRowSelectionMode(false)).toBe(false)
    expect(resolveGridRowRangeSelectionAnchorIndex(4, 1, true)).toBe(1)
    expect(resolveGridRowRangeSelectionAnchorIndex(4, null, true)).toBe(4)
    expect(resolveGridRowRangeSelectionAnchorIndex(4, 1, false)).toBe(4)
  })

  it('compares row id sets by exact membership', () => {
    expect(areGridRowIdSetsEqual(new Set([1, '2']), new Set(['2', 1]))).toBe(true)
    expect(areGridRowIdSetsEqual(new Set([1]), new Set(['1']))).toBe(false)
    expect(areGridRowIdSetsEqual(new Set([1, 2]), new Set([1]))).toBe(false)
  })

  it('builds selectable row items and counts selected items', () => {
    const rows = [
      { id: 1 },
      { id: 2, disabled: true },
      { id: 3 }
    ]
    const items = buildGridSelectableRowItems(
      rows,
      row => row.id,
      row => !row.disabled
    )

    expect(items).toEqual([
      { row: rows[0], rowId: 1, sourceIndex: 0 },
      { row: rows[2], rowId: 3, sourceIndex: 2 }
    ])
    expect(getGridSelectedRows(items, new Set([2]))).toEqual([])
    expect(getGridSelectedRows(items, new Set([3, 2, 1]))).toEqual([
      rows[0],
      rows[2]
    ])
    expect([...pruneGridClientSelectedRowIdSet({
      rowModelType: 'client',
      rows,
      selectedRowIdSet: new Set([1, 2, 3, 4]),
      getRowId: row => row.id,
      isSelectableRow: row => !row.disabled
    })]).toEqual([1, 3])
    const serverSelection = new Set<string | number>([1, 4])
    expect(pruneGridClientSelectedRowIdSet({
      rowModelType: 'server',
      rows,
      selectedRowIdSet: serverSelection,
      getRowId: row => row.id,
      isSelectableRow: row => !row.disabled
    })).toBe(serverSelection)
  })

  it('resolves header selectable rows and selected counts', () => {
    const processedRows = [
      { id: 1 },
      { id: 2, disabled: true },
      { id: 3 }
    ]
    const visibleRows = [
      { row: processedRows[0], rowId: 1, sourceIndex: 0 }
    ]
    const isSelectableRow = (row: any) => !row.disabled

    expect(buildGridHeaderSelectableRowItems({
      rowModelType: 'server',
      selectableVisibleRows: visibleRows,
      processedRows,
      getRowId: row => row.id,
      isSelectableRow
    })).toBe(visibleRows)

    const clientHeaderRows = buildGridHeaderSelectableRowItems({
      rowModelType: 'client',
      selectableVisibleRows: visibleRows,
      processedRows,
      getRowId: row => row.id,
      isSelectableRow
    })
    expect(clientHeaderRows.map(item => item.rowId)).toEqual([1, 3])
    expect(getGridSelectedRows(clientHeaderRows, new Set([1, 2, 3]))).toEqual([processedRows[0], processedRows[2]])
  })

  it('resolves row selection checked and visual active state', () => {
    const base = {
      selectedRowIdSet: new Set<string | number>([1]),
      isGroupRow: (row: any) => row.kind === 'group',
      getGroupSelectionChecked: (row: any) => row.checked,
      isServerRowSelected: (rowId: string | number) => rowId === 'server-1'
    }

    expect(isGridRowSelectionChecked({ ...base, row: { kind: 'group', checked: true }, rowId: 'g' })).toBe(true)
    expect(isGridRowSelectionChecked({ ...base, row: { id: 1 }, rowId: 1, rowModelType: 'client' })).toBe(true)
    expect(isGridRowSelectionChecked({ ...base, row: { id: 2 }, rowId: 'server-1', rowModelType: 'server' })).toBe(true)
    expect(isGridRowVisualSelectionActive({ ...base, row: { kind: 'group', checked: true }, rowId: 'g' })).toBe(false)
    expect(isGridRowVisualSelectionActive({ ...base, row: { id: 1 }, rowId: 1 })).toBe(true)
  })

  it('resolves selection checkbox visibility', () => {
    const base = {
      clientGroupingSelectionEnabled: true,
      isLoadingRow: (row: any) => row.loading,
      isGroupRow: (row: any) => row.kind === 'group',
      isSelectableLeafRow: (row: any) => !row.synthetic
    }

    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { loading: true } })).toBe(false)
    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { kind: 'group' } })).toBe(true)
    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { kind: 'group', __groupFooter: true } })).toBe(false)
    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { kind: 'group' }, clientGroupingSelectionEnabled: false })).toBe(false)
    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { id: 1 } })).toBe(true)
    expect(shouldRenderGridSelectionCheckbox({ ...base, row: { synthetic: true } })).toBe(false)
  })

  it('updates row selection sets for single and multiple modes', () => {
    const selected = new Set<string | number>([1, 2])

    expect([...updateGridRowSelectionSet(selected, 3, true, true)]).toEqual([1, 2, 3])
    expect([...updateGridRowSelectionSet(selected, 3, true, false)]).toEqual([3])
    expect([...updateGridRowSelectionSet(selected, 2, false, true)]).toEqual([1])
    expect([...toggleGridRowSelectionSet(selected, 2, true)]).toEqual([1])
    expect([...toggleGridRowSelectionSet(selected, 3, true)]).toEqual([1, 2, 3])
    expect([...toggleGridRowSelectionSet(selected, 3, false)]).toEqual([3])
    expect([...updateGridRowClickSelectionSet(selected, 2, true)]).toEqual([1])
    expect([...updateGridRowClickSelectionSet(selected, 3, 'multiple')]).toEqual([1, 2, 3])
    expect([...updateGridRowClickSelectionSet(selected, 3, 'single')]).toEqual([3])
    expect([...updateGridRowClickSelectionSet(selected, 3, false)]).toEqual([3])
    expect([...selected]).toEqual([1, 2])
  })

  it('updates group and visible row selection sets immutably', () => {
    const selected = new Set<string | number>([1, 4])
    const rows = [
      { row: { id: 1 }, rowId: 1, sourceIndex: 0 },
      { row: { id: 2 }, rowId: 2, sourceIndex: 1 },
      { row: { id: 3 }, rowId: 3, sourceIndex: 2 }
    ]

    expect([...updateGridGroupSelectionSet(selected, [2, 3], true)]).toEqual([1, 4, 2, 3])
    expect([...updateGridGroupSelectionSet(selected, [1, 4], false)]).toEqual([])
    expect([...updateGridVisibleSelectionSet(selected, rows, true)]).toEqual([1, 4, 2, 3])
    expect([...updateGridVisibleSelectionSet(selected, rows, false)]).toEqual([4])
    expect([...selected]).toEqual([1, 4])
  })

  it('updates visible row range selection sets immutably', () => {
    const selected = new Set<string | number>([1, 9])
    const rows = [
      { row: { id: 1 }, rowId: 1, sourceIndex: 0 },
      { row: { id: 2 }, rowId: 2, sourceIndex: 2 },
      { row: { id: 3 }, rowId: 3, sourceIndex: 4 },
      { row: { id: 4 }, rowId: 4, sourceIndex: 6 }
    ]

    expect(getGridSelectableVisibleRowsInRange(rows, 5, 1).map(item => item.rowId)).toEqual([2, 3])
    expect([...updateGridVisibleRangeSelectionSet(selected, rows, 1, 5, false)]).toEqual([2, 3])
    expect([...updateGridVisibleRangeSelectionSet(selected, rows, 1, 5, true)]).toEqual([1, 9, 2, 3])
    expect([...updateGridVisibleRangeSelectionSet(selected, rows, 1, 5, true, [8])]).toEqual([8, 2, 3])
    expect([...selected]).toEqual([1, 9])
  })

  it('resolves group leaf ids and selection state', () => {
    expect(getGridGroupLeafRowIds({ __kind: 'group', __groupLeafRowIds: [1, 2] }, true)).toEqual([1, 2])
    expect(getGridGroupLeafRowIds({ __kind: 'group', __groupLeafRowIds: [1, 2] }, false)).toEqual([])
    expect(getGridGroupLeafRowIds({ __kind: 'tree', __groupLeafRowIds: [1, 2] }, true)).toEqual([])
    expect(getGridGroupRowSelectionState([], new Set([1]))).toEqual({
      checked: false,
      indeterminate: false,
      leafRowIds: []
    })
    expect(getGridGroupRowSelectionState([1, 2], new Set([1]))).toEqual({
      checked: false,
      indeterminate: true,
      leafRowIds: [1, 2]
    })
    expect(getGridGroupRowSelectionState([1, 2], new Set([1, 2]))).toEqual({
      checked: true,
      indeterminate: false,
      leafRowIds: [1, 2]
    })
  })

  it('resolves server selection state and counts', () => {
    expect(isGridServerRowSelected(1, new Set([1]), false, new Set())).toBe(true)
    expect(isGridServerRowSelected(1, new Set(), true, new Set([2]))).toBe(true)
    expect(isGridServerRowSelected(1, new Set(), true, new Set([1]))).toBe(false)
    expect(getGridServerSelectedRowCount(10, new Set([1, 2]), false, new Set())).toBe(2)
    expect(getGridServerSelectedRowCount(10, new Set(), true, new Set([1, 2, 3]))).toBe(7)
    expect(getGridServerSelectedRowCount(2, new Set(), true, new Set([1, 2, 3]))).toBe(0)
    expect(getGridSelectedRowCount({
      rowModelType: 'server',
      displayedRowCount: 10,
      selectedRows: [{ id: 1 }],
      selectedRowIdSet: new Set(),
      serverSelectAllActive: true,
      serverDeselectedRowIdSet: new Set([1, 2])
    })).toBe(8)
    expect(getGridSelectedRowCount({
      rowModelType: 'client',
      displayedRowCount: 10,
      selectedRows: [{ id: 1 }, { id: 2 }],
      selectedRowIdSet: new Set(),
      serverSelectAllActive: false,
      serverDeselectedRowIdSet: new Set()
    })).toBe(2)
  })

  it('resolves header selection state for client and server rows', () => {
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: false,
      rowModelType: 'client',
      displayedRowCount: 0,
      selectableRowCount: 2,
      selectedRowCount: 2
    })).toEqual({ checked: false, indeterminate: false })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      rowModelType: 'client',
      displayedRowCount: 0,
      selectableRowCount: 2,
      selectedRowCount: 1
    })).toEqual({ checked: false, indeterminate: true })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      rowModelType: 'client',
      displayedRowCount: 0,
      selectableRowCount: 2,
      selectedRowCount: 2
    })).toEqual({ checked: true, indeterminate: false })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      rowModelType: 'server',
      displayedRowCount: 5,
      selectableRowCount: 2,
      selectedRowCount: 3
    })).toEqual({ checked: false, indeterminate: true })
  })
})
