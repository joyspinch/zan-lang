import { describe, expect, test } from 'vitest'
import {
  applyCellEditToRows,
  applyRowPatchToRows,
  applyFieldChangesToRows,
  createBatchEditResult,
  groupCellPatchesByRow,
  groupFieldChangesByRow,
  listBatchEditChanges,
  upsertBatchEditChange
} from './batchEdit'

describe('batchEdit utils', () => {
  test('insert and merge changes', () => {
    let map = new Map()

    map = upsertBatchEditChange(map, {
      rowId: 1,
      field: 'name',
      oldValue: 'A',
      newValue: 'B'
    })

    map = upsertBatchEditChange(map, {
      rowId: 1,
      field: 'name',
      oldValue: 'B',
      newValue: 'C'
    })

    const changes = listBatchEditChanges(map)
    expect(changes).toHaveLength(1)
    expect(changes[0].oldValue).toBe('A')
    expect(changes[0].newValue).toBe('C')
  })

  test('drop change when reverted', () => {
    let map = new Map()

    map = upsertBatchEditChange(map, {
      rowId: 1,
      field: 'score',
      oldValue: 10,
      newValue: 20
    })

    map = upsertBatchEditChange(map, {
      rowId: 1,
      field: 'score',
      oldValue: 20,
      newValue: 10
    })

    expect(listBatchEditChanges(map)).toHaveLength(0)
  })

  test('group field changes by row and keep last field value', () => {
    const grouped = groupFieldChangesByRow([
      { rowId: 2, field: 'country', oldValue: 'US', newValue: 'JP' },
      { rowId: 2, field: 'score', oldValue: 10, newValue: 20 },
      { rowId: 3, field: 'status', oldValue: 'active', newValue: 'paused' },
      { rowId: 2, field: 'score', oldValue: 20, newValue: 30 }
    ], change => change.newValue)

    expect(grouped).toEqual([
      {
        rowId: 2,
        data: {
          country: 'JP',
          score: 30
        }
      },
      {
        rowId: 3,
        data: {
          status: 'paused'
        }
      }
    ])
  })

  test('group cell patches by row while excluding non-editable and structural columns', () => {
    const grouped = groupCellPatchesByRow([
      { rowId: 2, column: { field: 'country' }, value: 'JP' },
      { rowId: 2, column: { field: 'score' }, value: 20 },
      { rowId: 3, column: { field: 'status' }, value: 'paused' },
      { rowId: 2, column: { field: 'score' }, value: 30 },
      { rowId: 2, column: { field: 'readonly', editable: false }, value: 'ignored' },
      { rowId: 2, column: { field: '__row', kind: 'rowNumber' }, value: 'ignored' }
    ], column => column.kind === 'rowNumber')

    expect(grouped).toEqual([
      {
        rowId: 2,
        data: {
          country: 'JP',
          score: 30
        }
      },
      {
        rowId: 3,
        data: {
          status: 'paused'
        }
      }
    ])
  })

  test('creates defensive batch edit result copies', () => {
    const changes = [{
      rowId: 1,
      field: 'name',
      oldValue: 'A',
      newValue: 'B'
    }]
    const result = createBatchEditResult(true, changes)

    changes[0].newValue = 'C'

    expect(result).toEqual({
      committed: true,
      changeCount: 1,
      changes: [{
        rowId: 1,
        field: 'name',
        oldValue: 'A',
        newValue: 'B'
      }]
    })
  })

  test('plans field changes against matching rows only', () => {
    const rows = [
      { id: 1, name: 'A', score: 1, formula: '=score + 1' },
      { id: 2, name: 'B', score: 2, formula: '=score + 1' }
    ]

    const result = applyFieldChangesToRows(
      rows,
      [
        { rowId: 1, field: 'score', oldValue: 1, newValue: 3 },
        { rowId: 99, field: 'score', oldValue: 0, newValue: 9 }
      ],
      'newValue',
      row => row.id,
      (row, field) => {
        const next: any = { ...row }
        if (field === 'score') {
          delete next.formula
        }
        return next
      }
    )

    expect(result.applied).toBe(true)
    expect(result.changedFields).toEqual(['score'])
    expect(result.rows).toEqual([
      { id: 1, name: 'A', score: 3 },
      { id: 2, name: 'B', score: 2, formula: '=score + 1' }
    ])
    expect(rows[0]).toEqual({ id: 1, name: 'A', score: 1, formula: '=score + 1' })
  })

  test('returns original rows when no field changes can be applied', () => {
    const rows = [{ id: 1, name: 'A' }]
    const result = applyFieldChangesToRows(
      rows,
      [{ rowId: 2, field: 'name', oldValue: 'B', newValue: 'C' }],
      'newValue',
      row => row.id
    )

    expect(result).toEqual({
      applied: false,
      rows,
      changedFields: []
    })
  })

  test('plans row patch with change list and formula cleanup', () => {
    const rows = [
      { id: 1, score: 1, status: 'old', formula: '=score + 1' },
      { id: 2, score: 2, status: 'stable' }
    ]

    const result = applyRowPatchToRows(
      rows,
      1,
      {
        score: 3,
        status: 'old'
      },
      row => row.id,
      (row, field) => {
        const next = { ...row }
        if (field === 'score') {
          delete next.formula
        }
        return next
      }
    )

    expect(result.applied).toBe(true)
    expect(result.rows).toEqual([
      { id: 1, score: 3, status: 'old' },
      { id: 2, score: 2, status: 'stable' }
    ])
    expect(result.changes).toEqual([
      { rowId: 1, field: 'score', oldValue: 1, newValue: 3 }
    ])
    expect(rows[0]).toEqual({ id: 1, score: 1, status: 'old', formula: '=score + 1' })
  })

  test('does not plan row patch for missing row or invalid patch', () => {
    const rows = [{ id: 1, score: 1 }]

    expect(applyRowPatchToRows(rows, 2, { score: 3 }, row => row.id)).toEqual({
      applied: false,
      rows,
      changes: []
    })
    expect(applyRowPatchToRows(rows, 1, null as any, row => row.id)).toEqual({
      applied: false,
      rows,
      changes: []
    })
  })

  test('uses strict row id matching for row patch to preserve grid update semantics', () => {
    const rows = [{ id: 1, score: 1 }]
    const result = applyRowPatchToRows(
      rows,
      '1',
      { score: 2 },
      row => row.id
    )

    expect(result).toEqual({
      applied: false,
      rows,
      changes: []
    })
  })

  test('plans cell edit with parser and formula cleanup', () => {
    const rows = [
      { id: 1, score: 1, formula: '=score + 1' },
      { id: 2, score: 2 }
    ]

    const result = applyCellEditToRows(
      rows,
      1,
      'score',
      '3',
      row => row.id,
      (_row, value) => Number(value),
      (row, field) => {
        const next = { ...row }
        if (field === 'score') {
          delete next.formula
        }
        return next
      }
    )

    expect(result).toEqual({
      status: 'changed',
      rows: [
        { id: 1, score: 3 },
        { id: 2, score: 2 }
      ],
      change: {
        rowId: 1,
        field: 'score',
        oldValue: 1,
        newValue: 3
      }
    })
    expect(rows[0]).toEqual({ id: 1, score: 1, formula: '=score + 1' })
  })

  test('reports missing and unchanged cell edit states', () => {
    const rows = [{ id: 1, score: 1 }]

    expect(applyCellEditToRows(rows, 2, 'score', 3, row => row.id)).toEqual({
      status: 'missing',
      rows,
      change: null
    })
    expect(applyCellEditToRows(rows, 1, 'score', 1, row => row.id)).toEqual({
      status: 'unchanged',
      rows,
      change: null
    })
    expect(applyCellEditToRows(rows, '1', 'score', 2, row => row.id)).toEqual({
      status: 'missing',
      rows,
      change: null
    })
  })
})
