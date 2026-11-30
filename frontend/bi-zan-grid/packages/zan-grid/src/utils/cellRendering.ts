import type { ColumnDef } from '../types'

export interface GridCellRendererViewportState {
  limitCellRenderersToViewport?: boolean
  virtualEnabled?: boolean
  viewportRowStartIndex?: number
  viewportRowEndIndex?: number
  columnVirtualEnabled?: boolean
  centerViewportColumnFieldSet?: Set<string>
}

export interface GridCellRendererState extends GridCellRendererViewportState {
  deferCellRenderersOnScroll?: boolean
  cellRendererScrollActive?: boolean
}

export interface GridEditingCellState {
  rowId: string | number
  field: string
}

export interface GridCellRowState {
  isSyntheticRow?: boolean
  isLoadingRow?: boolean
  isSpecialColumn?: boolean
}

export interface GridCellDisplayContentInput {
  row: any
  rowId: string | number
  rowIndex: number
  pageIndexOffset?: number
  column: ColumnDef
  isExcludedRow: (row: any) => boolean
  shouldRenderCellRenderer: (row: any, rowIndex: number, column: ColumnDef) => boolean
  getCellRendererFallbackContent: (
    row: any,
    rowId: string | number,
    rowIndex: number,
    column: ColumnDef
  ) => any
  formatCell: (row: any, column: ColumnDef) => any
}

export type GridCellClickStructuralAction =
  | 'ignore'
  | 'toggleTree'
  | 'toggleDetail'
  | 'toggleGroup'
  | null

export const resolveGridCellClickStructuralAction = (
  column: ColumnDef,
  isGroupRow: boolean
): GridCellClickStructuralAction => {
  if (column.kind === 'selection') {
    return 'ignore'
  }
  if (column.kind === 'treeToggle') {
    return 'toggleTree'
  }
  if (column.kind === 'detailToggle') {
    return 'toggleDetail'
  }
  if (column.kind === 'groupTree' && isGroupRow) {
    return 'toggleGroup'
  }
  return null
}

export const shouldSuppressGridCellClickAfterRangeDrag = (input: {
  suppressNextClick: boolean
  hasCellRangeSelection: boolean
  inSelectedRange: boolean
}): boolean => {
  return input.suppressNextClick
    && input.hasCellRangeSelection
    && input.inSelectedRange
}

export const shouldClearGridCellRangeOnCellClick = (input: {
  hasCellRangeSelection: boolean
  inSelectedRange: boolean
}): boolean => {
  return input.hasCellRangeSelection && !input.inSelectedRange
}

export const canStartGridCellEditorFromClick = (input: {
  editable: boolean
  hasCellEditor: boolean
  cellRangeDragActive: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}): boolean => {
  return input.editable
    && input.hasCellEditor
    && !input.cellRangeDragActive
    && !input.altKey
    && !input.ctrlKey
    && !input.metaKey
    && !input.shiftKey
}

export const canStartGridCellEdit = (input: {
  rowId: string | number
  row?: any
  syntheticRow?: boolean
  loadingRow?: boolean
}): boolean => {
  if (String(input.rowId).startsWith('loading_')) {
    return false
  }
  if (!input.row) {
    return true
  }
  return !input.syntheticRow && !input.loadingRow
}

export const isGridEditingCellMatch = (
  editingCell: GridEditingCellState | null | undefined,
  rowId: string | number,
  field: string
): boolean => {
  return editingCell?.rowId === rowId && editingCell.field === field
}

export const parseGridEditorValue = (row: any, column: ColumnDef, rawValue: any) => {
  if (column.valueParser) {
    return column.valueParser(rawValue, row, column)
  }
  if (column.type === 'number') {
    if (rawValue === '' || rawValue === null || rawValue === undefined) {
      return null
    }
    const numeric = Number(rawValue)
    return Number.isFinite(numeric) ? numeric : rawValue
  }
  if (column.type === 'date') {
    return rawValue === '' ? null : rawValue
  }
  return rawValue
}

export const getGridEditorInputValue = (row: any, column: ColumnDef) => {
  const value = row?.[column.field]
  if (value === null || value === undefined) {
    return ''
  }
  return String(value)
}

export const isGridCellRendererInViewport = (
  rowIndex: number,
  column: ColumnDef,
  state: GridCellRendererViewportState
): boolean => {
  if (state.limitCellRenderersToViewport === false) {
    return true
  }

  if (column.cellRendererViewportOnly === false) {
    return true
  }

  if (state.virtualEnabled) {
    const start = state.viewportRowStartIndex ?? 0
    const end = state.viewportRowEndIndex ?? 0
    if (rowIndex < start || rowIndex >= end) {
      return false
    }
  }

  if (!state.columnVirtualEnabled || column.pinned === 'left' || column.pinned === 'right') {
    return true
  }

  return !!state.centerViewportColumnFieldSet?.has(column.field)
}

export const shouldRenderGridCellRenderer = (
  rowIndex: number,
  column: ColumnDef,
  state: GridCellRendererState
): boolean => {
  if (!column.cellRenderer) {
    return false
  }

  if (state.deferCellRenderersOnScroll === false) {
    return isGridCellRendererInViewport(rowIndex, column, state)
  }

  if (column.cellRendererDeferOnScroll === false) {
    return isGridCellRendererInViewport(rowIndex, column, state)
  }

  if (state.cellRendererScrollActive) {
    return false
  }

  return isGridCellRendererInViewport(rowIndex, column, state)
}

export const shouldRenderGridCellRendererForRow = (
  rowIndex: number,
  column: ColumnDef,
  state: GridCellRendererState & GridCellRowState
): boolean => {
  if (
    state.isSyntheticRow
    || state.isLoadingRow
    || column.kind === 'rowNumber'
    || column.kind === 'selection'
    || column.kind === 'groupTree'
    || column.kind === 'treeToggle'
    || column.kind === 'detailToggle'
  ) {
    return false
  }
  return shouldRenderGridCellRenderer(rowIndex, column, state)
}

export const shouldRenderGridSparklineCell = (
  column: ColumnDef,
  state: GridCellRowState
): boolean => {
  if (typeof column.sparkline === 'object' && column.sparkline?.enabled === false) {
    return false
  }
  return !!column.sparkline
    && !column.cellRenderer
    && !state.isSpecialColumn
    && !state.isSyntheticRow
    && !state.isLoadingRow
}

export const getGridCellDisplayContent = (input: GridCellDisplayContentInput): any => {
  if (input.column.kind === 'rowNumber') {
    if (input.isExcludedRow(input.row)) {
      return ''
    }
    return (input.pageIndexOffset || 0) + input.rowIndex + 1
  }

  if (
    input.column.kind === 'selection'
    || input.column.kind === 'treeToggle'
    || input.column.kind === 'detailToggle'
  ) {
    return ''
  }

  if (input.column.cellRenderer && !input.shouldRenderCellRenderer(input.row, input.rowIndex, input.column)) {
    return input.getCellRendererFallbackContent(input.row, input.rowId, input.rowIndex, input.column)
  }

  return input.formatCell(input.row, input.column)
}
