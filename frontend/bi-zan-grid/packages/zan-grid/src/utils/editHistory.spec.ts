import { describe, expect, test } from 'vitest'
import { buildEditHistoryEntries, pushUndoEntries, shiftRedoToUndo, shiftUndoToRedo } from './editHistory'

describe('editHistory utils', () => {
  test('buildEditHistoryEntries drops no-op changes and tags operation id', () => {
    expect(buildEditHistoryEntries([
      { rowId: 1, field: 'name', oldValue: 'A', newValue: 'B' },
      { rowId: 2, field: 'status', oldValue: 'same', newValue: 'same' }
    ], 99)).toEqual([
      { operationId: 99, rowId: 1, field: 'name', oldValue: 'A', newValue: 'B' }
    ])
  })

  test('pushUndoEntries drops no-op and truncates by max size', () => {
    const first = pushUndoEntries([], [{ operationId: 1, rowId: 1, field: 'name', oldValue: 'A', newValue: 'B' }], 2)
    const second = pushUndoEntries(first, [{ operationId: 2, rowId: 1, field: 'name', oldValue: 'B', newValue: 'B' }], 2)
    const third = pushUndoEntries(second, [{ operationId: 3, rowId: 2, field: 'age', oldValue: 1, newValue: 2 }], 2)
    const fourth = pushUndoEntries(third, [{ operationId: 4, rowId: 3, field: 'age', oldValue: 2, newValue: 3 }], 2)

    expect(second).toHaveLength(1)
    expect(fourth).toHaveLength(2)
    expect(fourth[0].rowId).toBe(2)
    expect(fourth[1].rowId).toBe(3)
  })

  test('shift undo/redo between stacks', () => {
    const undoStack = [
      { operationId: 10, rowId: 1, field: 'name', oldValue: 'A', newValue: 'B' },
      { operationId: 11, rowId: 1, field: 'age', oldValue: 1, newValue: 2 },
      { operationId: 11, rowId: 1, field: 'city', oldValue: 'A', newValue: 'B' }
    ]

    const shiftedUndo = shiftUndoToRedo(undoStack, [])
    expect(shiftedUndo).not.toBeNull()
    expect(shiftedUndo?.entries).toHaveLength(2)
    expect(shiftedUndo?.entries[0].field).toBe('age')
    expect(shiftedUndo?.undoStack).toHaveLength(1)
    expect(shiftedUndo?.redoStack).toHaveLength(2)

    const shiftedRedo = shiftRedoToUndo(shiftedUndo!.undoStack, shiftedUndo!.redoStack)
    expect(shiftedRedo).not.toBeNull()
    expect(shiftedRedo?.entries).toHaveLength(2)
    expect(shiftedRedo?.entries[1].field).toBe('city')
    expect(shiftedRedo?.undoStack).toHaveLength(3)
    expect(shiftedRedo?.redoStack).toHaveLength(0)
  })
})
