import { describe, expect, it } from 'vitest'
import {
  areGridRowIdSetsEqual,
  buildGridSelectionIndex,
  canBeginGridRowNumberSelection,
  canClickGridRowNumberCell,
  getGridGroupLeafRowIds,
  getGridGroupRowSelectionState,
  getGridHeaderSelectionState,
  getGridPageRangeSelection,
  getGridSelectedRows,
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
  updateGridRowSelectionSet
} from './rowSelection'

describe('row selection helpers', () => {
  it('keeps valid selections by reference and removes missing and filtered IDs without changing order', () => {
    const { positions } = buildGridSelectionIndex([1, 2, 3], row => row, row => row !== 2)
    const selected = new Set([3, 1])
    expect(pruneGridClientSelectedRowIdSet(selected, positions)).toBe(selected)
    const stale = new Set([2, 3, 4, 1])
    expect([...pruneGridClientSelectedRowIdSet(stale, positions)]).toEqual([3, 1])
    expect([...stale]).toEqual([2, 3, 4, 1])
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

  it('reads only sparse hits in display order and distinguishes zero from its string representation', () => {
    const source = Array.from({ length: 10000 }, (_, i) => ({ id: i === 1 ? '0' : i }))
    let reads = 0
    const rows = new Proxy(source, { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key, receiver)
    } })
    const index = buildGridSelectionIndex(rows, row => row.id, row => row.id !== 5)
    reads = 0
    expect(getGridSelectedRows(index, new Set([9999, 0, 5, -1]), rows)).toEqual([source[0], source[9999]])
    expect(getGridSelectedRows(index, new Set(['0']), rows)).toEqual([source[1]])
    expect(reads).toBe(3)
  })

  it('keeps duplicate rows and excludes non-selectable entries in sparse and bulk selection', () => {
    const rows = Array.from({ length: 64 }, (_, i) => ({ id: i === 63 ? 0 : i }))
    const index = buildGridSelectionIndex(rows, row => row.id, row => row.id !== 3)
    expect(getGridSelectedRows(index, new Set([0]), rows)).toEqual([rows[0], rows[63]])
    expect(getGridSelectedRows(index, new Set(index.positions.keys()), rows)).toEqual(rows.filter(row => row.id !== 3))
    expect(getGridSelectedRows(index, new Set(), rows)).toEqual([])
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

  it('updates group selection sets immutably', () => {
    const selected = new Set<string | number>([1, 4])
    expect([...updateGridGroupSelectionSet(selected, [2, 3], true)]).toEqual([1, 4, 2, 3])
    expect([...updateGridGroupSelectionSet(selected, [1, 4], false)]).toEqual([])
    expect([...selected]).toEqual([1, 4])
  })

  it('clamps reversed ranges to the current page, skips group rows and preserves the drag base', () => {
    const ids = [1, 2, 3, 0, undefined, '5', 6]
    const base = [2, 8]
    const page = { pageOffset: 3, pageLength: 3 }
    expect([...getGridPageRangeSelection(ids, { ...page, anchor: 2, target: 0 }, base)]).toEqual([2, 8, 0, '5'])
    expect([...getGridPageRangeSelection(ids, { ...page, anchor: -1, target: 4 })]).toEqual([0, '5'])
    expect([...getGridPageRangeSelection(ids, { ...page, anchor: 0, target: 1 }, base)]).toEqual([2, 8, 0])
    expect([...getGridPageRangeSelection(ids)]).toEqual([1, 2, 3, 0, '5', 6])
    expect(base).toEqual([2, 8])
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
  })

  it('resolves header selection state for client and server rows', () => {
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: false,
      displayedRowCount: 2,
      selectedRowCount: 2
    })).toEqual({ checked: false, indeterminate: false })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      displayedRowCount: 2,
      selectedRowCount: 1
    })).toEqual({ checked: false, indeterminate: true })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      displayedRowCount: 2,
      selectedRowCount: 2
    })).toEqual({ checked: true, indeterminate: false })
    expect(getGridHeaderSelectionState({
      hasSelectionColumn: true,
      displayedRowCount: 5,
      selectedRowCount: 3
    })).toEqual({ checked: false, indeterminate: true })
  })
})
