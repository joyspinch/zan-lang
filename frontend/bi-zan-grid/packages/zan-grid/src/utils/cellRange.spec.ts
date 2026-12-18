import { describe, expect, it } from 'vitest'
import {
  buildGridFillHandlePatches,
  buildGridFillHandleDragTargetState,
  buildGridCellRangeSelectionState,
  buildGridRangeFillPatches,
  buildGridRangeMatrices,
  buildGridSelectedRangeData,
  buildGridTabularText,
  buildInitialGridCellRangeDragState,
  buildInitialGridFillHandleDragState,
  canBeginGridCellRangeSelection,
  canBeginGridFillHandleDrag,
  clampGridCellRangeToRowCount,
  getActiveGridCellRanges,
  hasGridCellRangeSelectionState,
  hasGridMultiCellRangeSelection,
  isGridActiveCell,
  isGridCellInSelectedRange,
  isGridCellRangeAnchor,
  isGridCellRangeHandle,
  isGridCellRangeSameAnchor,
  normalizeGridCellRange,
  parseGridClipboardMatrix,
  resolveGridCellRangeDatasetPosition,
  resolveGridCellRangeDragUpdate,
  resolveGridFillHandleDatasetPosition,
  resolveGridFillHandleTargetRange,
  shouldPreserveGridCellRangeSelectionOnDrag,
  updateGridCellRangeSelectionsForDrag
} from './cellRange'
import type { ColumnDef } from '../types'

const fields = ['name', 'amount', 'status']
const columns: ColumnDef[] = [
  { field: 'name', header: 'Name', headerGroup: ['Info'] },
  { field: 'amount', header: 'Amount', type: 'number', headerGroup: ['Metrics', 'Money'] },
  { field: '__select', kind: 'selection' },
  { field: 'status', header: 'Status' }
]
const rows = [
  { row: { id: 1, name: 'A', amount: 10, status: 'new' }, rowId: 1, sourceIndex: 0 },
  { row: { __kind: 'group', name: 'Group' }, rowId: 'group', sourceIndex: 1 },
  { row: { __loadingRow: true }, rowId: 'loading', sourceIndex: 2 },
  { row: { id: 2, name: 'B', amount: 20, status: 'done' }, rowId: 2, sourceIndex: 3 }
]

describe('cell range helpers', () => {
  it('parses cell dataset positions defensively', () => {
    expect(resolveGridCellRangeDatasetPosition('name', '3')).toEqual({ field: 'name', rowIndex: 3 })
    expect(resolveGridCellRangeDatasetPosition('', '3')).toBeNull()
    expect(resolveGridCellRangeDatasetPosition('name', '')).toBeNull()
    expect(resolveGridCellRangeDatasetPosition('name', 'bad')).toBeNull()
    expect(resolveGridCellRangeDatasetPosition('name', '3.7')).toEqual({ field: 'name', rowIndex: 3 })

    expect(resolveGridFillHandleDatasetPosition('amount', '3.7')).toEqual({ field: 'amount', rowIndex: 3.7 })
    expect(resolveGridFillHandleDatasetPosition('amount', 'bad')).toBeNull()
    expect(resolveGridFillHandleDatasetPosition('', '3')).toBeNull()
  })

  it('normalizes row and column direction', () => {
    expect(normalizeGridCellRange(4, 1, 'status', 'name', fields)).toEqual({
      startRowIndex: 1,
      endRowIndex: 4,
      startField: 'name',
      endField: 'status'
    })
    expect(normalizeGridCellRange(1, 2, 'missing', 'name', fields)).toBeNull()
  })

  it('resolves active ranges and cell hits', () => {
    const range = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!
    expect(getActiveGridCellRanges([], range)).toEqual([range])
    expect(getActiveGridCellRanges([range], null)).toEqual([range])
    expect(hasGridCellRangeSelectionState([], null)).toBe(false)
    expect(hasGridCellRangeSelectionState([], range)).toBe(true)
    expect(hasGridCellRangeSelectionState([range], null)).toBe(true)
    expect(isGridCellInSelectedRange(2, 'amount', [range], fields)).toBe(true)
    expect(isGridCellInSelectedRange(2, 'status', [range], fields)).toBe(false)
    expect(isGridCellInSelectedRange(5, 'amount', [range], fields)).toBe(false)
    expect(isGridCellInSelectedRange(2, 'amount', [range], ['status'])).toBe(false)
  })

  it('detects anchor and fill handle cells', () => {
    const range = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!
    expect(isGridCellRangeAnchor(1, 'name', [range])).toBe(true)
    expect(isGridCellRangeAnchor(1, 'amount', [range])).toBe(false)
    expect(isGridActiveCell({ rowId: 1, field: 'name' }, 1, 'name')).toBe(true)
    expect(isGridActiveCell({ rowId: 1, field: 'name' }, 1, 'amount')).toBe(false)
    expect(isGridActiveCell(null, 1, 'name')).toBe(false)
    expect(isGridCellRangeHandle(3, 'amount', range, false)).toBe(true)
    expect(isGridCellRangeHandle(3, 'amount', range, true)).toBe(false)
    expect(isGridCellRangeHandle(3, 'amount', null, false)).toBe(false)
  })

  it('resolves cell range drag preserve and replacement rules', () => {
    const single = normalizeGridCellRange(1, 1, 'name', 'name', fields)!
    const multi = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!
    const next = normalizeGridCellRange(2, 4, 'amount', 'status', fields)!

    expect(hasGridMultiCellRangeSelection([single])).toBe(false)
    expect(hasGridMultiCellRangeSelection([single, multi])).toBe(true)
    expect(shouldPreserveGridCellRangeSelectionOnDrag({
      selections: [multi],
      rowIndex: 2,
      field: 'amount',
      visibleFields: fields
    })).toBe(true)
    expect(shouldPreserveGridCellRangeSelectionOnDrag({
      selections: [multi],
      rowIndex: 2,
      field: 'amount',
      visibleFields: fields,
      ctrlKey: true
    })).toBe(false)
    expect(shouldPreserveGridCellRangeSelectionOnDrag({
      selections: [multi],
      rowIndex: 2,
      field: 'status',
      visibleFields: fields
    })).toBe(false)
    expect(isGridCellRangeSameAnchor(single, { rowIndex: 1, field: 'name' })).toBe(true)
    expect(isGridCellRangeSameAnchor(multi, { rowIndex: 1, field: 'name' })).toBe(false)
    expect(updateGridCellRangeSelectionsForDrag([single], next)).toEqual([next])
    expect(updateGridCellRangeSelectionsForDrag([single, multi], next)).toEqual([single, next])
  })

  it('builds cell range selection and drag update state immutably', () => {
    const single = normalizeGridCellRange(1, 1, 'name', 'name', fields)!
    const multi = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!

    expect(buildInitialGridCellRangeDragState({
      rowIndex: 2,
      field: 'missing',
      visibleFields: fields,
      currentSelections: []
    })).toBeNull()
    expect(buildInitialGridCellRangeDragState({
      rowIndex: 2,
      field: 'amount',
      visibleFields: fields,
      currentSelections: [single],
      ctrlKey: true
    })).toEqual({
      anchor: { rowIndex: 2, field: 'amount' },
      preserveSelectionOnDrag: false,
      selectionState: {
        selection: {
          startRowIndex: 2,
          endRowIndex: 2,
          startField: 'amount',
          endField: 'amount'
        },
        selections: [
          single,
          {
            startRowIndex: 2,
            endRowIndex: 2,
            startField: 'amount',
            endField: 'amount'
          }
        ]
      }
    })
    expect(buildInitialGridCellRangeDragState({
      rowIndex: 2,
      field: 'amount',
      visibleFields: fields,
      currentSelections: [multi]
    })).toEqual({
      anchor: { rowIndex: 2, field: 'amount' },
      preserveSelectionOnDrag: true,
      selectionState: null
    })

    expect(buildGridCellRangeSelectionState(multi, false, [single])).toEqual({
      selection: multi,
      selections: [multi]
    })
    expect(buildGridCellRangeSelectionState(multi, true, [single])).toEqual({
      selection: multi,
      selections: [single, multi]
    })
    expect(resolveGridCellRangeDragUpdate({
      active: false,
      anchor: { rowIndex: 1, field: 'name' },
      preserveSelectionOnDrag: false,
      selections: [single],
      targetRowIndex: 3,
      targetField: 'amount',
      visibleFields: fields
    })).toBeNull()
    expect(resolveGridCellRangeDragUpdate({
      active: true,
      anchor: null,
      preserveSelectionOnDrag: false,
      selections: [single],
      targetRowIndex: 3,
      targetField: 'amount',
      visibleFields: fields
    })).toBeNull()
    expect(resolveGridCellRangeDragUpdate({
      active: true,
      anchor: { rowIndex: 1, field: 'name' },
      preserveSelectionOnDrag: true,
      selections: [single],
      targetRowIndex: 1,
      targetField: 'name',
      visibleFields: fields
    })).toBeNull()
    expect(resolveGridCellRangeDragUpdate({
      active: true,
      anchor: { rowIndex: 1, field: 'name' },
      preserveSelectionOnDrag: true,
      selections: [single, multi],
      targetRowIndex: 4,
      targetField: 'status',
      visibleFields: fields
    })).toEqual({
      selection: {
        startRowIndex: 1,
        endRowIndex: 4,
        startField: 'name',
        endField: 'status'
      },
      selections: [
        single,
        {
          startRowIndex: 1,
          endRowIndex: 4,
          startField: 'name',
          endField: 'status'
        }
      ],
      preserveSelectionOnDrag: false
    })
  })

  it('resolves fill handle target ranges defensively', () => {
    const sourceRange = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!

    expect(resolveGridFillHandleTargetRange({
      sourceRange,
      targetRowIndex: 5,
      targetField: 'status',
      visibleFields: fields
    })).toEqual({
      startRowIndex: 1,
      endRowIndex: 5,
      startField: 'name',
      endField: 'status'
    })
    expect(resolveGridFillHandleTargetRange({
      sourceRange,
      targetRowIndex: 2,
      targetField: '',
      visibleFields: fields
    })).toEqual(sourceRange)
    expect(resolveGridFillHandleTargetRange({
      sourceRange,
      targetRowIndex: Number.NaN,
      targetField: 'status',
      visibleFields: fields
    })).toBeNull()
    expect(resolveGridFillHandleTargetRange({
      sourceRange,
      targetRowIndex: 5,
      targetField: 'missing',
      visibleFields: fields
    })).toBeNull()
  })

  it('checks fill handle drag begin eligibility', () => {
    const range = normalizeGridCellRange(1, 3, 'name', 'amount', fields)!

    expect(canBeginGridFillHandleDrag(range, 3, 'amount', 0)).toBe(true)
    expect(canBeginGridFillHandleDrag(range, 2, 'amount', 0)).toBe(false)
    expect(canBeginGridFillHandleDrag(range, 3, 'name', 0)).toBe(false)
    expect(canBeginGridFillHandleDrag(range, 3, 'amount', 2)).toBe(false)
    expect(canBeginGridFillHandleDrag(null, 3, 'amount', 0)).toBe(false)
    expect(buildInitialGridFillHandleDragState(range, 3, 'amount', 0)).toEqual({
      sourceRange: range,
      targetRange: range
    })
    expect(buildInitialGridFillHandleDragState(range, 3, 'amount', 2)).toBeNull()
    expect(buildGridFillHandleDragTargetState({
      dragState: { sourceRange: range, targetRange: range },
      targetRowIndex: 5,
      targetField: 'status',
      visibleFields: fields
    })).toEqual({
      sourceRange: range,
      targetRange: {
        startRowIndex: 1,
        endRowIndex: 5,
        startField: 'name',
        endField: 'status'
      }
    })
    expect(buildGridFillHandleDragTargetState({
      dragState: null,
      targetRowIndex: 5,
      targetField: 'status',
      visibleFields: fields
    })).toBeNull()
    expect(buildGridFillHandleDragTargetState({
      dragState: { sourceRange: range, targetRange: range },
      targetRowIndex: 5,
      targetField: 'missing',
      visibleFields: fields
    })).toBeNull()
  })

  it('checks cell range selection begin eligibility', () => {
    const base = {
      columnResizeActive: false,
      editingActive: false,
      syntheticRow: false,
      mouseButton: 0,
      suppressNextClick: false,
      inSelectedRange: false
    }

    expect(canBeginGridCellRangeSelection(base)).toBe(true)
    expect(canBeginGridCellRangeSelection({ ...base, columnResizeActive: true })).toBe(false)
    expect(canBeginGridCellRangeSelection({ ...base, editingActive: true })).toBe(false)
    expect(canBeginGridCellRangeSelection({ ...base, syntheticRow: true })).toBe(false)
    expect(canBeginGridCellRangeSelection({ ...base, mouseButton: 2 })).toBe(false)
    expect(canBeginGridCellRangeSelection({
      ...base,
      suppressNextClick: true,
      inSelectedRange: true
    })).toBe(false)
    expect(canBeginGridCellRangeSelection({
      ...base,
      suppressNextClick: true,
      inSelectedRange: false
    })).toBe(true)
  })

  it('clamps ranges to the available row count', () => {
    const range = normalizeGridCellRange(1, 5, 'name', 'status', fields)!

    expect(clampGridCellRangeToRowCount(range, 10, fields)).toBe(range)
    expect(clampGridCellRangeToRowCount(range, 4, fields)).toEqual({
      startRowIndex: 1,
      endRowIndex: 3,
      startField: 'name',
      endField: 'status'
    })
    expect(clampGridCellRangeToRowCount(range, 1, fields)).toBeNull()
    expect(clampGridCellRangeToRowCount(range, 4, ['missing'])).toBeNull()
  })

  it('builds range matrices while excluding structural columns and synthetic rows', () => {
    const range = normalizeGridCellRange(0, 3, 'name', 'status', columns.map(column => column.field))!
    const matrices = buildGridRangeMatrices([range], columns, rows, {
      excludeColumn: column => column.kind === 'selection',
      excludeRow: row => row?.__kind === 'group' || row?.__loadingRow === true
    })

    expect(matrices).toHaveLength(1)
    expect(matrices[0].columns.map(column => column.field)).toEqual(['name', 'amount', 'status'])
    expect(matrices[0].entries.map(entry => entry.rowId)).toEqual([1, 2])
    expect(matrices[0].rows.map(row => row.name)).toEqual(['A', 'B'])
  })

  it('builds selected range data from a matrix', () => {
    const range = normalizeGridCellRange(0, 3, 'name', 'status', columns.map(column => column.field))!
    const [matrix] = buildGridRangeMatrices([range], columns, rows, {
      excludeColumn: column => column.kind === 'selection',
      excludeRow: row => row?.__kind === 'group' || row?.__loadingRow === true
    })

    expect(buildGridSelectedRangeData(matrix, {
      excludeColumn: column => column.field === 'status'
    })).toEqual({
      columns: [
        { field: 'name', header: 'Name', type: undefined },
        { field: 'amount', header: 'Amount', type: 'number' }
      ],
      rows: [
        { name: 'A', amount: 10 },
        { name: 'B', amount: 20 }
      ],
      fieldOrder: ['name', 'amount']
    })
  })

  it('builds clipboard text with optional group headers and formatted values', () => {
    expect(buildGridTabularText([rows[0].row], [columns[0], columns[1]], {
      includeHeaders: true,
      includeGroupHeaders: true,
      getHeaderGroupPath: column => Array.isArray(column.headerGroup) ? column.headerGroup : [],
      formatCell: (row, column) => column.type === 'number' ? `$${row[column.field]}` : row[column.field]
    })).toBe('Info\tMetrics / Money\nName\tAmount\nA\t$10')
  })

  it('parses tabular clipboard text without keeping the trailing empty row', () => {
    expect(parseGridClipboardMatrix('A\tB\r\nC\tD\n')).toEqual([
      ['A', 'B'],
      ['C', 'D']
    ])
    expect(parseGridClipboardMatrix('A\tB\n\n')).toEqual([
      ['A', 'B'],
      ['']
    ])
  })

  it('builds range fill patches from a source cell', () => {
    const dataColumns = [columns[0], columns[1]]
    const dataRows = [rows[0], rows[3]]
    const matrix = buildGridRangeMatrices(
      [normalizeGridCellRange(0, 3, 'name', 'amount', columns.map(column => column.field))!],
      dataColumns,
      dataRows
    )[0]
    const parseCalls: Array<{ rowId: string | number; field: string; value: any }> = []

    expect(buildGridRangeFillPatches({
      matrix,
      sourceRow: dataRows[0],
      sourceColumn: dataColumns[0],
      parseValue: (row, column, value) => {
        parseCalls.push({ rowId: row.id, field: column.field, value })
        return column.type === 'number' ? Number(value || 0) : String(value)
      }
    })).toEqual([
      { rowId: 1, column: dataColumns[0], value: 'A' },
      { rowId: 1, column: dataColumns[1], value: Number.NaN },
      { rowId: 2, column: dataColumns[0], value: 'A' },
      { rowId: 2, column: dataColumns[1], value: Number.NaN }
    ])
    expect(parseCalls).toEqual([
      { rowId: 1, field: 'name', value: 'A' },
      { rowId: 1, field: 'amount', value: 'A' },
      { rowId: 2, field: 'name', value: 'A' },
      { rowId: 2, field: 'amount', value: 'A' }
    ])
    expect(buildGridRangeFillPatches({
      matrix,
      sourceRow: dataRows[0],
      sourceColumn: columns[2],
      parseValue: () => '',
      isExcludedColumn: column => column.kind === 'selection'
    })).toEqual([])
  })

  it('builds fill handle patches for rows outside the source matrix', () => {
    const amountColumn: ColumnDef = { field: 'amount', type: 'number' }
    const sourceRows = [
      { row: { id: 1, name: 'A', amount: 10 }, rowId: 1, sourceIndex: 0 },
      { row: { id: 2, name: 'B', amount: 20 }, rowId: 2, sourceIndex: 1 }
    ]
    const targetRows = [
      ...sourceRows,
      { row: { id: 3, name: '', amount: 0 }, rowId: 3, sourceIndex: 2 },
      { row: { id: 4, name: '', amount: 0 }, rowId: 4, sourceIndex: 3 },
      { row: { id: 5, name: '', amount: 0 }, rowId: 5, sourceIndex: 4 }
    ]
    const sourceMatrix = {
      columns: [columns[0], amountColumn],
      rows: sourceRows.map(item => item.row),
      entries: sourceRows
    }
    const targetMatrix = {
      columns: [columns[0], amountColumn, { field: 'readonly', editable: false }],
      rows: targetRows.map(item => item.row),
      entries: targetRows
    }

    expect(buildGridFillHandlePatches({
      sourceMatrix,
      targetMatrix,
      parseValue: (_row, column, value) => column.type === 'number' ? Number(value) : String(value)
    })).toEqual([
      { rowId: 3, column: columns[0], value: 'A' },
      { rowId: 3, column: amountColumn, value: 10 },
      { rowId: 4, column: columns[0], value: 'B' },
      { rowId: 4, column: amountColumn, value: 20 },
      { rowId: 5, column: columns[0], value: 'A' },
      { rowId: 5, column: amountColumn, value: 10 }
    ])
    expect(buildGridFillHandlePatches({
      sourceMatrix,
      targetMatrix: sourceMatrix,
      parseValue: () => ''
    })).toEqual([])
  })
})
