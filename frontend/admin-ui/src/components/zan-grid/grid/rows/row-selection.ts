export interface GridGroupRowSelectionState {
  checked: boolean
  indeterminate: boolean
  leafRowIds: Array<string | number>
}

export interface GridHeaderSelectionStateInput {
  hasSelectionColumn: boolean
  displayedRowCount: number
  selectedRowCount: number
}

export interface GridHeaderSelectionState {
  checked: boolean
  indeterminate: boolean
}

type RowId = string | number

export interface GridSelectionIndex {
  ids: Array<RowId | undefined>
  count: number
  readonly positions: ReadonlyMap<RowId, number>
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

// Index the filtered, sorted result once, independent of the mounted virtual window.
export const buildGridSelectionIndex = (
  rows: any[],
  getRowId: (row: any, index: number) => RowId,
  isSelectableRow: (row: any) => boolean
): GridSelectionIndex => {
  const ids = new Array<RowId | undefined>(rows.length)
  let count = 0
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!isSelectableRow(row)) continue
    ids[i] = getRowId(row, i)
    count++
  }
  // A range or select-all needs only the ordered IDs. Build the reverse map on demand.
  let positions: Map<RowId, number> | undefined
  return {
    ids, count,
    get positions() {
      if (!positions) {
        positions = new Map()
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i]
          if (id !== undefined) positions.set(id, i)
        }
      }
      return positions
    }
  }
}

export const getGridSelectedRows = (
  index: GridSelectionIndex,
  selected: Set<RowId>,
  rows: any[]
): any[] => {
  if (!selected.size) return []
  const { ids, count } = index
  // Sort only sparse hits. A linear pass is cheaper for bulk selection and preserves duplicate IDs.
  const positions = selected.size * 8 < count ? index.positions : undefined
  if (positions?.size === count) {
    const hits: number[] = []
    for (const id of selected) {
      const position = positions.get(id)
      if (position !== undefined) hits.push(position)
    }
    return hits.sort((a, b) => a - b).map(i => rows[i])
  }
  const result = new Array(Math.min(selected.size, count))
  let written = 0
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    if (id !== undefined && selected.has(id)) result[written++] = rows[i]
  }
  result.length = written
  return result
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

export const pruneGridClientSelectedRowIdSet = (
  selected: Set<RowId>, positions: ReadonlyMap<RowId, number>
): Set<RowId> => {
  let next: Set<RowId> | undefined
  for (const id of selected) {
    if (positions.has(id)) continue
    next ??= new Set(selected)
    next.delete(id)
  }
  return next ?? selected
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

export const getGridPageRangeSelection = (
  ids: GridSelectionIndex['ids'],
  range?: { pageOffset: number; pageLength: number; anchor: number; target: number },
  base?: RowId[]
): Set<RowId> => {
  const next = new Set(base)
  const first = range ? range.pageOffset + Math.max(0, Math.min(range.anchor, range.target)) : 0
  const last = range
    ? range.pageOffset + Math.min(range.pageLength - 1, Math.max(range.anchor, range.target))
    : ids.length - 1
  for (let i = first; i <= last; i++) {
    const id = ids[i]
    if (id !== undefined) next.add(id)
  }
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
  const total = input.displayedRowCount
  if (!input.hasSelectionColumn || total <= 0) {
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
