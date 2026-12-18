import { shallowRef, watch } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useGridEditing } from './useGridEditing'

function createEditor(rows: Array<{ id: string | number } & Record<string, unknown>>) {
  const localRows = shallowRef(rows)
  const editing = useGridEditing({
    getRowModelType: () => 'client',
    getBatchEditProp: () => true,
    getServerDatasource: () => undefined,
    getGridRootEl: () => null,
    localRows,
    localColumns: shallowRef([]),
    getRenderColumns: () => [],
    getProcessedRows: () => localRows.value,
    setActiveCell: vi.fn(),
    clearSortedRowsState: vi.fn(),
    isStructuralColumn: () => false,
    resolveRowId: row => row.id,
    evaluateDiffRows: (_, next) => next,
    escapeAttrSelector: String,
    findServerCachedRowById: () => null,
    patchServerCachedRow: () => null,
    queueServerRefreshAfterMutation: vi.fn(),
    emitClientRowsUpdate: vi.fn(),
    emitCurrentRowsUpdate: vi.fn(),
    emitBatchEditCommit: vi.fn(),
    emitBatchEditRollback: vi.fn()
  })
  return { ...editing, localRows }
}

describe('batch editing', () => {
  it('keeps numeric and string IDs distinct through commit, undo and redo', () => {
    const rows = [{ id: 1, name: 'a' }, { id: '1', name: 'b' }]
    const edit = createEditor(rows)
    edit.stageBatchEditRowPatches([
      { rowId: 1, data: { name: 'A' } },
      { rowId: '1', data: { name: 'B' } }
    ])
    expect(edit.localRows.value).toBe(rows)
    expect(edit.commitBatchEdit().changeCount).toBe(2)
    const updated = [{ id: 1, name: 'A' }, { id: '1', name: 'B' }]
    expect(edit.localRows.value).toEqual(updated)
    expect(edit.undoLastEdit()).toBe(true)
    expect(edit.localRows.value).toEqual(rows)
    expect(edit.undoLastEdit()).toBe(false)
    expect(edit.redoLastEdit()).toBe(true)
    expect(edit.localRows.value).toEqual(updated)
  })

  it('retains null originals and independent keys when reverting and discarding edits', () => {
    const rows = [{ id: 'a::b', c: null }, { id: 'a', 'b::c': 0 }]
    const edit = createEditor(rows)
    expect(edit.stageBatchEditRowPatches([{ rowId: 'missing', data: { c: 1 } }])).toBe(false)
    edit.stageBatchEditRowPatches([
      { rowId: 'a::b', data: { c: 1 } },
      { rowId: 'a', data: { 'b::c': 2 } }
    ])
    const snapshot = edit.batchEditChangeMap.value
    edit.stageBatchEditRowPatches([
      { rowId: 'a::b', data: { c: 3 } },
      { rowId: 'a', data: { 'b::c': 0 } }
    ])
    expect([...snapshot.values()].map(change => change.newValue)).toEqual([1, 2])
    expect(edit.rollbackBatchEdit().changes).toEqual([{ rowId: 'a::b', field: 'c', oldValue: null, newValue: 3 }])
    expect(edit.localRows.value).toBe(rows)
    expect(edit.batchEditChangeMap.value.size).toBe(0)
  })

  it('publishes one complete snapshot for a range paste', () => {
    const rows = Array.from({ length: 1500 }, (_, id) => ({ id }))
    const edit = createEditor(rows)
    const sizes: number[] = []
    const stop = watch(edit.batchEditChangeMap, map => sizes.push(map.size), { flush: 'sync' })
    edit.stageBatchEditRowPatches(rows.map(({ id }) => ({ rowId: id, data: { a: id, b: id + 1 } })))
    stop()
    expect(sizes).toEqual([3000])
  })
})
