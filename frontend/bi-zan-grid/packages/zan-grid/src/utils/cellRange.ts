import type { ColumnDef, GridSelectedRangeData } from '../types'

export interface GridCellRange {
  startRowIndex: number
  endRowIndex: number
  startField: string
  endField: string
}

export interface GridCellRangeSelectionState {
  selection: GridCellRange | null
  selections: GridCellRange[]
}

export interface GridActiveCellState {
  rowId: string | number
  field: string
}

export interface GridRangeRowEntry {
  row: any
  rowId: string | number
  sourceIndex: number
}

export interface GridRangeMatrix {
  columns: ColumnDef[]
  rows: any[]
  entries: GridRangeRowEntry[]
}

export interface GridRangeCellPatch {
  rowId: string | number
  column: ColumnDef
  value: any
}

export interface GridRenderRowLike {
  row: any
  rowId: string | number
  sourceIndex: number
}

export interface GridRangeMatrixOptions {
  excludeColumn?: (column: ColumnDef) => boolean
  excludeRow?: (row: any) => boolean
}

export interface GridTabularTextOptions {
  includeHeaders?: boolean
  includeGroupHeaders?: boolean
  formatCell?: (row: any, column: ColumnDef) => any
  getHeaderGroupPath?: (column: ColumnDef) => string[]
}

export interface GridRangeFillPatchInput {
  matrix: GridRangeMatrix | null | undefined
  sourceRow: GridRangeRowEntry | null | undefined
  sourceColumn: ColumnDef | null | undefined
  parseValue: (row: any, column: ColumnDef, value: any) => any
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export interface GridFillHandlePatchInput {
  sourceMatrix: GridRangeMatrix | null | undefined
  targetMatrix: GridRangeMatrix | null | undefined
  parseValue: (row: any, column: ColumnDef, value: any) => any
}

export interface GridFillHandleTargetRangeInput {
  sourceRange: GridCellRange
  targetRowIndex: number
  targetField?: string | null
  visibleFields: string[]
}

export interface GridFillHandleDragState {
  sourceRange: GridCellRange
  targetRange: GridCellRange
}

export interface GridCellRangeDragAnchor {
  rowIndex: number
  field: string
}

export interface GridCellRangeDragUpdateInput {
  active: boolean
  anchor: GridCellRangeDragAnchor | null | undefined
  preserveSelectionOnDrag: boolean
  selections: GridCellRange[]
  targetRowIndex: number
  targetField: string
  visibleFields: string[]
}

export interface GridCellRangeDragUpdateState extends GridCellRangeSelectionState {
  preserveSelectionOnDrag: boolean
}

export interface GridCellRangeDragStartInput {
  rowIndex: number
  field: string
  visibleFields: string[]
  currentSelections: GridCellRange[]
  ctrlKey?: boolean
  metaKey?: boolean
}

export interface GridCellRangeDragStartState {
  anchor: GridCellRangeDragAnchor
  preserveSelectionOnDrag: boolean
  selectionState: GridCellRangeSelectionState | null
}

export interface GridCellDatasetPosition {
  field: string
  rowIndex: number
}

const getColumnIndex = (fields: string[], field: string): number => {
  return fields.indexOf(field)
}

export const resolveGridCellRangeDatasetPosition = (
  field: string | null | undefined,
  sourceIndex: string | null | undefined
): GridCellDatasetPosition | null => {
  const targetField = field || ''
  const rowIndex = Number.parseInt(sourceIndex || '', 10)
  if (!targetField || !Number.isFinite(rowIndex)) {
    return null
  }

  return {
    field: targetField,
    rowIndex
  }
}

export const resolveGridFillHandleDatasetPosition = (
  field: string | null | undefined,
  sourceIndex: string | null | undefined
): GridCellDatasetPosition | null => {
  const targetField = field || ''
  const rowIndex = Number(sourceIndex)
  if (!targetField || !Number.isFinite(rowIndex)) {
    return null
  }

  return {
    field: targetField,
    rowIndex
  }
}

export const normalizeGridCellRange = (
  startRowIndex: number,
  endRowIndex: number,
  startField: string,
  endField: string,
  visibleFields: string[]
): GridCellRange | null => {
  const startColumnIndex = getColumnIndex(visibleFields, startField)
  const endColumnIndex = getColumnIndex(visibleFields, endField)

  if (startColumnIndex < 0 || endColumnIndex < 0) {
    return null
  }

  const minRowIndex = Math.min(startRowIndex, endRowIndex)
  const maxRowIndex = Math.max(startRowIndex, endRowIndex)
  const minColumnIndex = Math.min(startColumnIndex, endColumnIndex)
  const maxColumnIndex = Math.max(startColumnIndex, endColumnIndex)
  const minColumnField = visibleFields[minColumnIndex]
  const maxColumnField = visibleFields[maxColumnIndex]
  if (!minColumnField || !maxColumnField) {
    return null
  }

  return {
    startRowIndex: minRowIndex,
    endRowIndex: maxRowIndex,
    startField: minColumnField,
    endField: maxColumnField
  }
}

export const getActiveGridCellRanges = (
  selections: GridCellRange[],
  fallbackSelection: GridCellRange | null
): GridCellRange[] => {
  if (selections.length > 0) {
    return selections
  }
  return fallbackSelection ? [fallbackSelection] : []
}

export const buildGridCellRangeSelectionState = (
  range: GridCellRange,
  append: boolean,
  currentSelections: GridCellRange[]
): GridCellRangeSelectionState => {
  return {
    selection: range,
    selections: append
      ? [...currentSelections, range]
      : [range]
  }
}

export const hasGridCellRangeSelectionState = (
  selections: GridCellRange[],
  fallbackSelection: GridCellRange | null | undefined
): boolean => {
  return !!fallbackSelection || selections.length > 0
}

export const isGridCellInSelectedRange = (
  rowIndex: number,
  field: string,
  selections: GridCellRange[],
  visibleFields: string[],
  visibleFieldIndexMap?: ReadonlyMap<string, number>
): boolean => {
  if (selections.length === 0) {
    return false
  }

  const getIndex = (targetField: string) => (
    visibleFieldIndexMap ? (visibleFieldIndexMap.get(targetField) ?? -1) : getColumnIndex(visibleFields, targetField)
  )

  const targetColumnIndex = getIndex(field)
  if (targetColumnIndex < 0) {
    return false
  }

  for (let i = 0; i < selections.length; i += 1) {
    const selection = selections[i]
    if (rowIndex < selection.startRowIndex || rowIndex > selection.endRowIndex) {
      continue
    }

    const startColumnIndex = getIndex(selection.startField)
    const endColumnIndex = getIndex(selection.endField)
    if (startColumnIndex < 0 || endColumnIndex < 0) {
      continue
    }

    if (targetColumnIndex >= startColumnIndex && targetColumnIndex <= endColumnIndex) {
      return true
    }
  }

  return false
}

export const isGridCellRangeAnchor = (
  rowIndex: number,
  field: string,
  selections: GridCellRange[]
): boolean => {
  return selections.some(selection => rowIndex === selection.startRowIndex && field === selection.startField)
}

export const isGridActiveCell = (
  activeCell: GridActiveCellState | null | undefined,
  rowId: string | number,
  field: string
): boolean => {
  return activeCell?.rowId === rowId && activeCell.field === field
}

export const isGridCellRangeHandle = (
  rowIndex: number,
  field: string,
  selection: GridCellRange | null,
  disabled: boolean
): boolean => {
  if (disabled || !selection) {
    return false
  }
  return rowIndex === selection.endRowIndex && field === selection.endField
}

export const hasGridMultiCellRangeSelection = (
  selections: GridCellRange[]
): boolean => {
  return selections.some(selection => (
    selection.startRowIndex !== selection.endRowIndex
    || selection.startField !== selection.endField
  ))
}

export const shouldPreserveGridCellRangeSelectionOnDrag = (
  input: {
    ctrlKey?: boolean
    metaKey?: boolean
    selections: GridCellRange[]
    rowIndex: number
    field: string
    visibleFields: string[]
  }
): boolean => {
  return !input.ctrlKey
    && !input.metaKey
    && hasGridMultiCellRangeSelection(input.selections)
    && isGridCellInSelectedRange(input.rowIndex, input.field, input.selections, input.visibleFields)
}

export const isGridCellRangeSameAnchor = (
  selection: GridCellRange,
  anchor: { rowIndex: number; field: string }
): boolean => {
  return selection.startRowIndex === anchor.rowIndex
    && selection.endRowIndex === anchor.rowIndex
    && selection.startField === anchor.field
    && selection.endField === anchor.field
}

export const updateGridCellRangeSelectionsForDrag = (
  selections: GridCellRange[],
  nextSelection: GridCellRange
): GridCellRange[] => {
  if (selections.length > 1) {
    return [...selections.slice(0, -1), nextSelection]
  }
  return [nextSelection]
}

export const buildInitialGridCellRangeDragState = (
  input: GridCellRangeDragStartInput
): GridCellRangeDragStartState | null => {
  const normalized = normalizeGridCellRange(
    input.rowIndex,
    input.rowIndex,
    input.field,
    input.field,
    input.visibleFields
  )
  if (!normalized) {
    return null
  }

  const preserveSelectionOnDrag = shouldPreserveGridCellRangeSelectionOnDrag({
    ctrlKey: input.ctrlKey,
    metaKey: input.metaKey,
    selections: input.currentSelections,
    rowIndex: input.rowIndex,
    field: input.field,
    visibleFields: input.visibleFields
  })

  return {
    anchor: {
      rowIndex: input.rowIndex,
      field: input.field
    },
    preserveSelectionOnDrag,
    selectionState: preserveSelectionOnDrag
      ? null
      : buildGridCellRangeSelectionState(
        normalized,
        !!input.ctrlKey || !!input.metaKey,
        input.currentSelections
      )
  }
}

export const resolveGridCellRangeDragUpdate = (
  input: GridCellRangeDragUpdateInput
): GridCellRangeDragUpdateState | null => {
  if (!input.active || !input.anchor) {
    return null
  }

  const normalized = normalizeGridCellRange(
    input.anchor.rowIndex,
    input.targetRowIndex,
    input.anchor.field,
    input.targetField,
    input.visibleFields
  )
  if (!normalized) {
    return null
  }

  if (
    input.preserveSelectionOnDrag
    && isGridCellRangeSameAnchor(normalized, input.anchor)
  ) {
    return null
  }

  return {
    selection: normalized,
    selections: updateGridCellRangeSelectionsForDrag(input.selections, normalized),
    preserveSelectionOnDrag: false
  }
}

export const resolveGridFillHandleTargetRange = (
  input: GridFillHandleTargetRangeInput
): GridCellRange | null => {
  if (!Number.isFinite(input.targetRowIndex)) {
    return null
  }

  return normalizeGridCellRange(
    input.sourceRange.startRowIndex,
    Math.max(input.targetRowIndex, input.sourceRange.endRowIndex),
    input.sourceRange.startField,
    input.targetField || input.sourceRange.endField,
    input.visibleFields
  )
}

export const canBeginGridFillHandleDrag = (
  selection: GridCellRange | null | undefined,
  rowIndex: number,
  field: string,
  mouseButton: number
): selection is GridCellRange => {
  if (mouseButton !== 0 || !selection) {
    return false
  }

  return rowIndex === selection.endRowIndex && field === selection.endField
}

export const buildInitialGridFillHandleDragState = (
  selection: GridCellRange | null | undefined,
  rowIndex: number,
  field: string,
  mouseButton: number
): GridFillHandleDragState | null => {
  if (!canBeginGridFillHandleDrag(selection, rowIndex, field, mouseButton)) {
    return null
  }

  return {
    sourceRange: selection,
    targetRange: selection
  }
}

export const buildGridFillHandleDragTargetState = (input: {
  dragState: GridFillHandleDragState | null | undefined
  targetRowIndex: number
  targetField?: string | null
  visibleFields: string[]
}): GridFillHandleDragState | null => {
  if (!input.dragState) {
    return null
  }

  const targetRange = resolveGridFillHandleTargetRange({
    sourceRange: input.dragState.sourceRange,
    targetRowIndex: input.targetRowIndex,
    targetField: input.targetField,
    visibleFields: input.visibleFields
  })
  if (!targetRange) {
    return null
  }

  return {
    ...input.dragState,
    targetRange
  }
}

export const canBeginGridCellRangeSelection = (input: {
  columnResizeActive: boolean
  editingActive: boolean
  syntheticRow: boolean
  mouseButton: number
  suppressNextClick: boolean
  inSelectedRange: boolean
}): boolean => {
  if (input.columnResizeActive || input.editingActive || input.syntheticRow) {
    return false
  }

  if (input.mouseButton !== 0) {
    return false
  }

  return !(input.suppressNextClick && input.inSelectedRange)
}

export const clampGridCellRangeToRowCount = (
  selection: GridCellRange,
  rowCount: number,
  visibleFields: string[]
): GridCellRange | null => {
  const maxRowIndex = Math.max(0, Math.round(Number(rowCount) || 0) - 1)
  if (maxRowIndex <= 0) {
    return null
  }

  if (selection.endRowIndex <= maxRowIndex) {
    return selection
  }

  return normalizeGridCellRange(
    Math.min(selection.startRowIndex, maxRowIndex),
    maxRowIndex,
    selection.startField,
    selection.endField,
    visibleFields
  )
}

export const buildGridRangeMatrix = (
  selection: GridCellRange,
  columns: ColumnDef[],
  renderRows: GridRenderRowLike[],
  options: GridRangeMatrixOptions = {}
): GridRangeMatrix | null => {
  const startColumnIndex = getColumnIndex(columns.map(column => column.field), selection.startField)
  const endColumnIndex = getColumnIndex(columns.map(column => column.field), selection.endField)
  if (startColumnIndex < 0 || endColumnIndex < 0) {
    return null
  }

  const minColumnIndex = Math.min(startColumnIndex, endColumnIndex)
  const maxColumnIndex = Math.max(startColumnIndex, endColumnIndex)
  const columnsInRange = columns
    .slice(minColumnIndex, maxColumnIndex + 1)
    .filter(column => !options.excludeColumn?.(column))

  const rowsBySourceIndex = new Map<number, GridRenderRowLike>()
  renderRows.forEach((row) => {
    rowsBySourceIndex.set(row.sourceIndex, row)
  })

  const entries: GridRangeRowEntry[] = []
  const startRowIndex = Math.min(selection.startRowIndex, selection.endRowIndex)
  const endRowIndex = Math.max(selection.startRowIndex, selection.endRowIndex)
  for (let rowIndex = startRowIndex; rowIndex <= endRowIndex; rowIndex += 1) {
    const item = rowsBySourceIndex.get(rowIndex)
    if (!item || options.excludeRow?.(item.row)) {
      continue
    }
    entries.push({
      row: item.row,
      rowId: item.rowId,
      sourceIndex: item.sourceIndex
    })
  }

  if (columnsInRange.length === 0 || entries.length === 0) {
    return null
  }

  return {
    columns: columnsInRange,
    rows: entries.map(item => item.row),
    entries
  }
}

export const buildGridRangeMatrices = (
  selections: GridCellRange[],
  columns: ColumnDef[],
  renderRows: GridRenderRowLike[],
  options: GridRangeMatrixOptions = {}
): GridRangeMatrix[] => {
  return selections
    .map(selection => buildGridRangeMatrix(selection, columns, renderRows, options))
    .filter((matrix): matrix is GridRangeMatrix => !!matrix)
}

export const buildGridRangeMatrixFromResolver = (
  selection: GridCellRange,
  columns: ColumnDef[],
  resolveRowByIndex: (rowIndex: number) => GridRenderRowLike | null,
  options: GridRangeMatrixOptions = {}
): GridRangeMatrix | null => {
  const columnFields = columns.map(column => column.field)
  const startColumnIndex = getColumnIndex(columnFields, selection.startField)
  const endColumnIndex = getColumnIndex(columnFields, selection.endField)
  if (startColumnIndex < 0 || endColumnIndex < 0) {
    return null
  }

  const minColumnIndex = Math.min(startColumnIndex, endColumnIndex)
  const maxColumnIndex = Math.max(startColumnIndex, endColumnIndex)
  const columnsInRange = columns
    .slice(minColumnIndex, maxColumnIndex + 1)
    .filter(column => !options.excludeColumn?.(column))

  if (columnsInRange.length === 0) {
    return null
  }

  const entries: GridRangeRowEntry[] = []
  const startRowIndex = Math.min(selection.startRowIndex, selection.endRowIndex)
  const endRowIndex = Math.max(selection.startRowIndex, selection.endRowIndex)
  for (let rowIndex = startRowIndex; rowIndex <= endRowIndex; rowIndex += 1) {
    const item = resolveRowByIndex(rowIndex)
    if (!item || options.excludeRow?.(item.row)) {
      continue
    }
    entries.push({
      row: item.row,
      rowId: item.rowId,
      sourceIndex: item.sourceIndex
    })
  }

  if (entries.length === 0) {
    return null
  }

  return {
    columns: columnsInRange,
    rows: entries.map(item => item.row),
    entries
  }
}

export const buildGridRangeMatricesFromResolver = (
  selections: GridCellRange[],
  columns: ColumnDef[],
  resolveRowByIndex: (rowIndex: number) => GridRenderRowLike | null,
  options: GridRangeMatrixOptions = {}
): GridRangeMatrix[] => {
  const result: GridRangeMatrix[] = []
  for (let i = 0; i < selections.length; i += 1) {
    const matrix = buildGridRangeMatrixFromResolver(selections[i], columns, resolveRowByIndex, options)
    if (matrix) {
      result.push(matrix)
    }
  }
  return result
}

export const buildGridSelectedRangeData = (
  matrix: GridRangeMatrix | null,
  options: GridRangeMatrixOptions = {}
): GridSelectedRangeData | null => {
  if (!matrix || matrix.columns.length === 0 || matrix.rows.length === 0) {
    return null
  }

  const dataColumns = matrix.columns.filter(column => !options.excludeColumn?.(column))
  if (dataColumns.length === 0) {
    return null
  }

  const rows = matrix.rows
    .filter(row => !options.excludeRow?.(row))
    .map((row) => {
      const nextRow: Record<string, any> = {}
      dataColumns.forEach((column) => {
        nextRow[column.field] = row?.[column.field]
      })
      return nextRow
    })

  if (rows.length === 0) {
    return null
  }

  return {
    columns: dataColumns.map(column => ({
      field: column.field,
      header: column.header,
      type: column.type
    })),
    rows,
    fieldOrder: dataColumns.map(column => column.field)
  }
}

export const escapeGridTabularValue = (value: any) => {
  const raw = String(value ?? '')
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

export const buildGridTabularText = (
  rows: any[],
  columns: ColumnDef[],
  options: GridTabularTextOptions = {}
) => {
  const lines: string[] = []

  if (options.includeGroupHeaders) {
    const headerGroups = columns.map((column) => {
      return (options.getHeaderGroupPath?.(column) || []).join(' / ')
    })
    if (headerGroups.some(text => text.length > 0)) {
      lines.push(headerGroups.map(value => escapeGridTabularValue(value)).join('\t'))
    }
  }

  if (options.includeHeaders) {
    lines.push(columns.map(column => escapeGridTabularValue(column.header || column.field)).join('\t'))
  }

  rows.forEach((row) => {
    lines.push(columns.map((column) => {
      const value = options.formatCell ? options.formatCell(row, column) : row?.[column.field]
      return escapeGridTabularValue(value)
    }).join('\t'))
  })

  return lines.join('\n')
}

export const parseGridClipboardMatrix = (text: string): string[][] => {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line, index, lines) => line.length > 0 || index < lines.length - 1)
    .map(line => line.split('\t'))
}

export const buildGridRangeFillPatches = (
  input: GridRangeFillPatchInput
): GridRangeCellPatch[] => {
  const matrix = input.matrix
  const sourceRow = input.sourceRow
  const sourceColumn = input.sourceColumn
  if (!matrix || !sourceRow || !sourceColumn || input.isExcludedColumn?.(sourceColumn)) {
    return []
  }

  const sourceValue = sourceRow.row?.[sourceColumn.field]
  const patches: GridRangeCellPatch[] = []
  matrix.entries.forEach((entry) => {
    matrix.columns.forEach((column) => {
      if (column.editable === false || input.isExcludedColumn?.(column)) {
        return
      }
      patches.push({
        rowId: entry.rowId,
        column,
        value: input.parseValue(entry.row, column, sourceValue)
      })
    })
  })
  return patches
}

export const buildGridFillHandlePatches = (
  input: GridFillHandlePatchInput
): GridRangeCellPatch[] => {
  const sourceMatrix = input.sourceMatrix
  const targetMatrix = input.targetMatrix
  if (
    !sourceMatrix ||
    !targetMatrix ||
    sourceMatrix.entries.length === 0 ||
    targetMatrix.entries.length <= sourceMatrix.entries.length
  ) {
    return []
  }

  const sourceRowCount = sourceMatrix.entries.length
  const patches: GridRangeCellPatch[] = []
  targetMatrix.entries.slice(sourceRowCount).forEach((entry, index) => {
    const sourceEntry = sourceMatrix.entries[index % sourceRowCount]
    targetMatrix.columns.forEach((column) => {
      const sourceColumn = sourceMatrix.columns.find(item => item.field === column.field)
      if (!sourceColumn || column.editable === false) {
        return
      }
      patches.push({
        rowId: entry.rowId,
        column,
        value: input.parseValue(entry.row, column, sourceEntry.row?.[sourceColumn.field])
      })
    })
  })
  return patches
}
