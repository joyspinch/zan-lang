export interface GridGroupRowSelectionState {
  checked: boolean
  indeterminate: boolean
  leafRowIds: Array<string | number>
}

export interface GridHeaderSelectionStateInput {
  hasSelectionColumn: boolean
  rowModelType?: 'client' | 'server'
  displayedRowCount: number
  selectableRowCount: number
  selectedRowCount: number
}

export interface GridHeaderSelectionState {
  checked: boolean
  indeterminate: boolean
}

export interface GridSelectableRowItem {
  row: any
  rowId: string | number
  sourceIndex: number
}

export interface GridRowSelectionCheckedInput {
  row: any
  rowId: string | number
  rowModelType?: 'client' | 'server'
  selectedRowIdSet: Set<string | number>
  isGroupRow: (row: any) => boolean
  getGroupSelectionChecked: (row: any) => boolean
  isServerRowSelected: (rowId: string | number) => boolean
}

export interface GridSelectionCheckboxInput {
  row: any
  clientGroupingSelectionEnabled: boolean
  isLoadingRow: (row: any) => boolean
  isGroupRow: (row: any) => boolean
  isSelectableLeafRow: (row: any) => boolean
}

export interface GridSelectedRowCountInput {
  rowModelType?: 'client' | 'server'
  displayedRowCount: number
  selectedRows: any[]
  selectedRowIdSet: Set<string | number>
  serverSelectAllActive: boolean
  serverDeselectedRowIdSet: Set<string | number>
}

export interface GridHeaderSelectableRowsInput {
  rowModelType?: 'client' | 'server'
  selectableVisibleRows: GridSelectableRowItem[]
  processedRows: any[]
  getRowId: (row: any, index: number) => string | number
  isSelectableRow: (row: any) => boolean
}

export interface GridHeaderSelectedRowCountInput {
  rowModelType?: 'client' | 'server'
  selectableHeaderRows: GridSelectableRowItem[]
  selectedRowIdSet: Set<string | number>
  serverSelectedRowCount: number
}

export interface GridClientSelectedRowPruneInput {
  rowModelType?: 'client' | 'server'
  rows: any[]
  selectedRowIdSet: Set<string | number>
  getRowId: (row: any, index: number) => string | number
  isSelectableRow: (row: any) => boolean
}

export type GridRowClickAction = 'toggleGroup' | 'ignore' | 'select'
export type GridRowSelectionToggleAction = 'toggleGroup' | 'ignore' | 'select'

export const resolveGridRowClickAction = (input: {
  groupRow: boolean
  detailRow: boolean
  loadingRow: boolean
}): GridRowClickAction => {
  if (input.groupRow) {
    return 'toggleGroup'
  }
  if (input.detailRow || input.loadingRow) {
    return 'ignore'
  }
  return 'select'
}

export const resolveGridRowSelectionToggleAction = (input: {
  loadingRow: boolean
  groupRow: boolean
  syntheticRow: boolean
  clientGroupingSelectionEnabled: boolean
  groupFooter: boolean
}): GridRowSelectionToggleAction => {
  if (input.loadingRow) {
    return 'ignore'
  }
  if (input.groupRow) {
    return input.clientGroupingSelectionEnabled && !input.groupFooter
      ? 'toggleGroup'
      : 'ignore'
  }
  if (input.syntheticRow) {
    return 'ignore'
  }
  return 'select'
}

export const canBeginGridRowNumberSelection = (input: {
  syntheticRow: boolean
  loadingRow: boolean
  mouseButton: number
}): boolean => {
  return !input.syntheticRow && !input.loadingRow && input.mouseButton === 0
}

export const canClickGridRowNumberCell = (input: {
  syntheticRow: boolean
  loadingRow: boolean
  hasRowNumberColumn: boolean
}): boolean => {
  return !input.syntheticRow && !input.loadingRow && input.hasRowNumberColumn
}

export const isGridMultipleRowSelectionMode = (
  rowSelection: boolean | 'single' | 'multiple' | undefined
): boolean => {
  return rowSelection === true || rowSelection === 'multiple'
}

export const resolveGridRowRangeSelectionAnchorIndex = (
  rowIndex: number,
  currentAnchorIndex: number | null,
  shiftKey: boolean
): number => {
  return shiftKey && currentAnchorIndex !== null
    ? currentAnchorIndex
    : rowIndex
}

export const areGridRowIdSetsEqual = (
  left: Set<string | number>,
  right: Set<string | number>
) => {
  if (left.size !== right.size) {
    return false
  }

  for (const value of left) {
    if (!right.has(value)) {
      return false
    }
  }

  return true
}

export const buildGridSelectableRowItems = (
  rows: any[],
  getRowId: (row: any, index: number) => string | number,
  isSelectableRow: (row: any) => boolean
): GridSelectableRowItem[] => {
  return rows
    .map((row, index) => ({
      row,
      rowId: getRowId(row, index),
      sourceIndex: index
    }))
    .filter(item => isSelectableRow(item.row))
}

export const countGridSelectedRowItems = (
  rows: GridSelectableRowItem[],
  selectedRowIdSet: Set<string | number>
): number => {
  return rows.filter(item => selectedRowIdSet.has(item.rowId)).length
}

export const getGridSelectedRows = (
  rows: any[],
  getRowId: (row: any, index: number) => string | number,
  isSelectableRow: (row: any) => boolean,
  selectedRowIdSet: Set<string | number>
): any[] => {
  if (selectedRowIdSet.size === 0) {
    return []
  }
  const result: any[] = []
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!isSelectableRow(row)) {
      continue
    }
    const rowId = getRowId(row, index)
    if (selectedRowIdSet.has(rowId)) {
      result.push(row)
    }
  }
  return result
}

export const countGridClientSelectedRows = (
  rows: any[],
  getRowId: (row: any, index: number) => string | number,
  isSelectableRow: (row: any) => boolean,
  selectedRowIdSet: Set<string | number>
): number => {
  if (selectedRowIdSet.size === 0) {
    return 0
  }
  let count = 0
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!isSelectableRow(row)) {
      continue
    }
    if (selectedRowIdSet.has(getRowId(row, index))) {
      count += 1
    }
  }
  return count
}

export const isGridRowSelectionChecked = (
  input: GridRowSelectionCheckedInput
): boolean => {
  if (input.isGroupRow(input.row)) {
    return input.getGroupSelectionChecked(input.row)
  }
  if (input.rowModelType === 'server') {
    return input.isServerRowSelected(input.rowId)
  }
  return input.selectedRowIdSet.has(input.rowId)
}

export const isGridRowVisualSelectionActive = (
  input: GridRowSelectionCheckedInput
): boolean => {
  if (input.isGroupRow(input.row)) {
    return false
  }
  return isGridRowSelectionChecked(input)
}

export const shouldRenderGridSelectionCheckbox = (
  input: GridSelectionCheckboxInput
): boolean => {
  if (input.isLoadingRow(input.row)) {
    return false
  }
  if (input.isGroupRow(input.row)) {
    return input.clientGroupingSelectionEnabled && !input.row?.__groupFooter
  }
  return input.isSelectableLeafRow(input.row)
}

export const getGridSelectedRowCount = (
  input: GridSelectedRowCountInput
): number => {
  if (input.rowModelType === 'server') {
    return getGridServerSelectedRowCount(
      input.displayedRowCount,
      input.selectedRowIdSet,
      input.serverSelectAllActive,
      input.serverDeselectedRowIdSet
    )
  }
  return input.selectedRows.length
}

export const buildGridHeaderSelectableRowItems = (
  input: GridHeaderSelectableRowsInput
): GridSelectableRowItem[] => {
  if (input.rowModelType === 'server') {
    return input.selectableVisibleRows
  }

  return buildGridSelectableRowItems(
    input.processedRows,
    input.getRowId,
    input.isSelectableRow
  )
}

export const countGridHeaderSelectedRowItems = (
  input: GridHeaderSelectedRowCountInput
): number => {
  if (input.rowModelType === 'server') {
    return Math.max(0, Number(input.serverSelectedRowCount) || 0)
  }

  return countGridSelectedRowItems(input.selectableHeaderRows, input.selectedRowIdSet)
}

export const pruneGridClientSelectedRowIdSet = (
  input: GridClientSelectedRowPruneInput
): Set<string | number> => {
  if (input.rowModelType === 'server') {
    return input.selectedRowIdSet
  }

  const visibleIds = new Set(
    buildGridSelectableRowItems(input.rows, input.getRowId, input.isSelectableRow)
      .map(item => item.rowId)
  )

  return new Set([...input.selectedRowIdSet].filter(id => visibleIds.has(id)))
}

export const updateGridRowSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  rowId: string | number,
  checked: boolean,
  multiple: boolean
): Set<string | number> => {
  const next = new Set(selectedRowIdSet)
  if (checked) {
    if (multiple) {
      next.add(rowId)
    } else {
      next.clear()
      next.add(rowId)
    }
  } else {
    next.delete(rowId)
  }
  return next
}

export const toggleGridRowSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  rowId: string | number,
  multiple: boolean
): Set<string | number> => {
  if (!multiple) {
    return new Set([rowId])
  }

  const next = new Set(selectedRowIdSet)
  if (next.has(rowId)) {
    next.delete(rowId)
  } else {
    next.add(rowId)
  }
  return next
}

export const updateGridRowClickSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  rowId: string | number,
  rowSelection: boolean | 'single' | 'multiple' | undefined
): Set<string | number> => {
  return toggleGridRowSelectionSet(
    selectedRowIdSet,
    rowId,
    isGridMultipleRowSelectionMode(rowSelection)
  )
}

export const updateGridGroupSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  leafRowIds: Array<string | number>,
  checked: boolean
): Set<string | number> => {
  const next = new Set(selectedRowIdSet)
  leafRowIds.forEach((leafRowId) => {
    if (checked) {
      next.add(leafRowId)
    } else {
      next.delete(leafRowId)
    }
  })
  return next
}

export const updateGridVisibleSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  rows: GridSelectableRowItem[],
  checked: boolean
): Set<string | number> => {
  const next = new Set(selectedRowIdSet)
  rows.forEach((item) => {
    if (checked) {
      next.add(item.rowId)
    } else {
      next.delete(item.rowId)
    }
  })
  return next
}

export const getGridSelectableVisibleRowsInRange = (
  rows: GridSelectableRowItem[],
  startRowIndex: number,
  endRowIndex: number
): GridSelectableRowItem[] => {
  const minRowIndex = Math.min(startRowIndex, endRowIndex)
  const maxRowIndex = Math.max(startRowIndex, endRowIndex)
  return rows.filter(item => item.sourceIndex >= minRowIndex && item.sourceIndex <= maxRowIndex)
}

export const updateGridVisibleRangeSelectionSet = (
  selectedRowIdSet: Set<string | number>,
  rows: GridSelectableRowItem[],
  startRowIndex: number,
  endRowIndex: number,
  preserveExisting: boolean,
  baseSelectedRowIds?: Array<string | number>
): Set<string | number> => {
  const next = preserveExisting
    ? new Set(baseSelectedRowIds || selectedRowIdSet)
    : new Set<string | number>()

  getGridSelectableVisibleRowsInRange(rows, startRowIndex, endRowIndex).forEach((item) => {
    next.add(item.rowId)
  })

  return next
}

export const getGridGroupLeafRowIds = (
  row: any,
  enabled: boolean
): Array<string | number> => {
  if (!enabled || row?.__kind !== 'group') {
    return []
  }
  return Array.isArray(row.__groupLeafRowIds) ? row.__groupLeafRowIds : []
}

export const getGridGroupRowSelectionState = (
  leafRowIds: Array<string | number>,
  selectedRowIdSet: Set<string | number>
): GridGroupRowSelectionState => {
  if (leafRowIds.length === 0) {
    return {
      checked: false,
      indeterminate: false,
      leafRowIds
    }
  }

  const selectedCount = leafRowIds.filter(id => selectedRowIdSet.has(id)).length
  return {
    checked: selectedCount === leafRowIds.length,
    indeterminate: selectedCount > 0 && selectedCount < leafRowIds.length,
    leafRowIds
  }
}

export const isGridServerRowSelected = (
  rowId: string | number,
  selectedRowIdSet: Set<string | number>,
  serverSelectAllActive: boolean,
  serverDeselectedRowIdSet: Set<string | number>
): boolean => {
  if (!serverSelectAllActive) {
    return selectedRowIdSet.has(rowId)
  }
  return !serverDeselectedRowIdSet.has(rowId)
}

export const getGridServerSelectedRowCount = (
  displayedRowCount: number,
  selectedRowIdSet: Set<string | number>,
  serverSelectAllActive: boolean,
  serverDeselectedRowIdSet: Set<string | number>
): number => {
  if (!serverSelectAllActive) {
    return selectedRowIdSet.size
  }
  return Math.max(0, displayedRowCount - serverDeselectedRowIdSet.size)
}

export const getGridHeaderSelectionState = (
  input: GridHeaderSelectionStateInput
): GridHeaderSelectionState => {
  if (!input.hasSelectionColumn) {
    return {
      checked: false,
      indeterminate: false
    }
  }

  const total = input.rowModelType === 'server'
    ? input.displayedRowCount
    : input.selectableRowCount

  if (total <= 0) {
    return {
      checked: false,
      indeterminate: false
    }
  }

  return {
    checked: input.selectedRowCount === total,
    indeterminate: input.selectedRowCount > 0 && input.selectedRowCount < total
  }
}
