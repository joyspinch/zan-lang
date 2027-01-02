import type { ColumnDef, GridContextMenuContext, GridCustomContextMenuItem, GridSelectedRangeData, SortDirection } from '../types'
import type { GridRangeMatrix } from '../cells/cell-range'

export const GRID_CONTEXT_MENU_WIDTH = 192
export const GRID_CONTEXT_MENU_ITEM_HEIGHT = 30
export const GRID_CONTEXT_MENU_VERTICAL_PADDING = 8
export const GRID_CONTEXT_MENU_VIEWPORT_GAP = 8
export const GRID_MENU_TRIGGER_GAP = 4

export type GridContextMenuAction =
  | 'cut'
  | 'copy'
  | 'copyWithHeaders'
  | 'copyWithGroupHeaders'
  | 'paste'
  | 'sortAsc'
  | 'sortDesc'
  | 'clearSort'
  | 'pinLeft'
  | 'pinRight'
  | 'unpin'
  | 'autoSize'
  | 'autoSizeAll'
  | 'toggleGroupField'
  | 'showColumns'
  | 'resetColumns'
  | 'toggleGroupRow'
  | 'removeGroupField'
  | 'clearGroupFields'
  | 'exportCsv'
  | 'exportExcel'
  | 'custom'

export interface GridContextMenuItem {
  key: string
  label?: string
  shortcut?: string
  action?: GridContextMenuAction
  disabled?: boolean
  children?: GridContextMenuItem[]
  type?: 'item' | 'separator'
  customKey?: string
}

export interface BuildGridContextMenuItemsInput {
  isGroupTreeTarget: boolean
  canShowGroupingItems: boolean
  groupField: string
  groupLabel: string
  isGroupRow: boolean
  groupRowCollapsed: boolean
  rowGroupCount: number
  hasCopyRange: boolean
  canCut: boolean
  canPaste: boolean
  contextField: string
  sortableTarget: boolean
  canOperateColumn: boolean
  isGroupedField: boolean
  hasSortOnTarget: boolean
  canOpenColumnsPanel: boolean
  customItems?: GridCustomContextMenuItem[]
  customMode?: 'append' | 'replace'
}

export interface GridContextMenuOpenEligibilityInput {
  syntheticRow: boolean
  groupRow: boolean
  loadingRow: boolean
}

export interface GridContextMenuOpenFieldInput {
  field?: string | null
  groupRow: boolean
  groupTreeField?: string | null
}

export interface GridContextMenuGroupTreeTargetInput {
  column?: ColumnDef | null
  groupTreeField: boolean
}

export interface GridContextMenuViewport {
  width: number
  height: number
}

export interface GridMenuPosition {
  x: number
  y: number
}

export interface GridContextMenuSubmenuState {
  key: string
  depth: number
  parentKey: string
  items: GridContextMenuItem[]
  x: number
  y: number
}

export interface GridContextMenuDepthState {
  openPath: string[]
  submenus: GridContextMenuSubmenuState[]
}

export interface GridContextMenuRuntimeState {
  visible: boolean
  x: number
  y: number
  rowId: string | number | null
  field: string | null
  selectedRangeData: GridSelectedRangeData | null
}

export interface GridContextMenuOpenStateInput {
  x: number
  y: number
  rowId: string | number | null
  field: string | null
  selectedRangeData?: GridSelectedRangeData | null
}

export interface GridContextSubmenuEnterInput extends GridContextMenuDepthState {
  item: GridContextMenuItem
  depth: number
  position?: GridMenuPosition | null
}

export interface GridMenuBounds {
  width?: number
  height?: number
}

export interface GridMenuAnchorRect {
  left: number
  right: number
  top: number
  bottom: number
  width?: number
  height?: number
}

export interface GridContextMenuCopyOptions {
  includeHeaders: boolean
  includeGroupHeaders: boolean
}

export interface GridContextMenuRenderRowItem {
  row: any
  rowId: string | number
  sourceIndex: number
}

export interface GridContextMenuLocalRowTarget<T = any> {
  row: T
  index: number
  rowId: string | number
}

export type GridContextMenuClickIntent =
  | { kind: 'ignore' }
  | { kind: 'submenu' }
  | { kind: 'custom'; key: string }
  | { kind: 'action'; action: GridContextMenuAction }

export type GridContextMenuClickDispatch =
  | { kind: 'ignore' }
  | { kind: 'custom'; key: string }
  | { kind: 'action'; action: GridContextMenuAction }

export interface GridContextMenuCopyContextInput {
  selectedRanges: GridRangeMatrix[]
  activeCellContext?: GridRangeMatrix | null
  targetRowItem?: {
    row: any
    rowId: string | number
    sourceIndex: number
  } | null
  targetColumn?: ColumnDef | null
  isExcludedRow?: (row: any) => boolean
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export interface GridContextMenuSingleCellSelectionInput {
  activeCell?: {
    rowId: string | number
    field: string
  } | null
  renderRows: Array<{
    row: any
    rowId: string | number
    sourceIndex: number
  }>
  renderColumns: ColumnDef[]
  isExcludedRow?: (row: any) => boolean
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export interface GridContextMenuPasteAvailabilityInput {
  targetColumn?: ColumnDef | null
  hasActiveCell: boolean
  selectedRangeCount: number
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export interface GridContextMenuTargetCellWriteInput {
  hasTargetRow: boolean
  targetColumn?: ColumnDef | null
}

export interface GridContextMenuPasteActionTargetInput {
  action: GridContextMenuAction
  target?: GridContextMenuLocalRowTarget | null
  targetColumn?: ColumnDef | null
}

export interface GridContextMenuPasteActionTarget {
  rowId: string | number
  field: string
}

export interface GridContextMenuCutFallbackTargetInput {
  action: GridContextMenuAction
  copied: boolean
  target?: GridContextMenuLocalRowTarget | null
  targetColumn?: ColumnDef | null
}

export interface GridContextMenuCutFallbackTarget {
  rowId: string | number
  field: string
  value: string
}

export interface GridContextMenuCopyActionInput {
  action: GridContextMenuAction
  hasCopyContext: boolean
}

export type GridContextMenuCopyActionTargetInput = GridContextMenuCopyActionInput

export type GridContextMenuCopyActionTarget = GridContextMenuCopyOptions

export interface GridContextMenuCustomItemsInput {
  customItems?: ((context: GridContextMenuContext) => GridCustomContextMenuItem[]) | unknown
  context: GridContextMenuContext
}

export interface GridContextMenuFieldActionInput {
  action: GridContextMenuAction
  contextField: string
}

export interface GridContextMenuFieldActionTargetInput extends GridContextMenuFieldActionInput {
  canShowGroupingItems: boolean
}

export type GridContextMenuFieldActionTarget =
  | { kind: 'sort'; field: string; direction: SortDirection }
  | { kind: 'clearSort'; field: string }
  | { kind: 'pinColumn'; field: string; pinned: 'left' | 'right' | '' }
  | { kind: 'autoSizeColumn'; field: string }
  | { kind: 'toggleGroupField'; field: string }

export interface GridContextMenuGroupingActionInput {
  action: GridContextMenuAction
  canShowGroupingItems: boolean
}

export interface GridContextMenuGroupingActionTargetInput extends GridContextMenuGroupingActionInput {
  groupField?: string | null
}

export type GridContextMenuGroupingActionTarget =
  | { kind: 'removeGroupField'; field: string }
  | { kind: 'clearGroupFields' }

export interface GridContextMenuGroupRowActionInput {
  action: GridContextMenuAction
  isGroupRow: boolean
}

export interface GridContextMenuGroupRowActionTargetInput {
  action: GridContextMenuAction
  rowItem?: GridContextMenuRenderRowItem | null
  isGroupRow: boolean
}

export interface GridContextMenuGroupRowActionTarget {
  kind: 'toggleGroupRow'
  row: any
}

export type GridContextMenuExportKind = 'csv' | 'excel'
export type GridContextMenuGlobalActionIntent = 'autoSizeAll' | 'showColumns' | 'resetColumns'

export interface GridContextMenuGlobalActionTargetInput {
  action: GridContextMenuAction
  canOpenColumnsPanel: boolean
}

export type GridContextMenuGlobalActionTarget = GridContextMenuGlobalActionIntent

export interface GridContextMenuCutAvailabilityInput {
  isGroupTreeTarget: boolean
  selectedRanges: GridRangeMatrix[]
  activeCellContext?: GridRangeMatrix | null
  targetColumn?: ColumnDef | null
  hasTargetRow: boolean
}

export interface GridContextMenuExtensionContextInput {
  rowItem?: {
    row: any
  } | null
  rowId: string | number | null
  field: string | null
  column?: ColumnDef | null
  selectedRangeData?: GridSelectedRangeData | null
  fallbackSelectedRangeData?: GridSelectedRangeData | null
}

export interface GridContextMenuPasteFallbackTargetInput {
  fallbackRowId?: string | number | null
  fallbackField?: string | null
  activeField?: string | null
  renderRows: Array<{
    row: any
    rowId: string | number
    sourceIndex: number
  }>
  renderColumns: ColumnDef[]
  activeCellContext?: GridRangeMatrix | null
  isExcludedRow?: (row: any) => boolean
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export interface GridContextMenuPasteFallbackTarget {
  rowItem: {
    row: any
    rowId: string | number
    sourceIndex: number
  }
  column: ColumnDef
}

export interface GridClearedCellValueInput {
  row: any
  column: ColumnDef
  parseValue: (row: any, column: ColumnDef, value: any) => any
}

export interface GridContextMenuCellPatch {
  rowId: string | number
  column: ColumnDef
  value: any
}

export interface GridContextMenuPastePatchInput {
  matrix: string[][]
  targetMatrices: GridRangeMatrix[]
  parseValue: (row: any, column: ColumnDef, value: any) => any
}

export interface GridContextMenuPasteTargetMatricesInput {
  selectedMatrices: GridRangeMatrix[]
  fallbackTarget?: GridContextMenuPasteFallbackTarget | null
}

export interface GridContextMenuClearPatchInput {
  matrices: GridRangeMatrix[]
  getClearedValue: (row: any, column: ColumnDef) => any
}

export interface GridContextMenuClearTargetMatricesInput {
  selectionOverride?: GridRangeMatrix | GridRangeMatrix[] | null
  selectedMatrices: GridRangeMatrix[]
  singleCellSelection?: GridRangeMatrix | null
}

export interface GridContextMenuRenderedSubmenu {
  key: string
  depth: number
  items: GridContextMenuItem[]
  style: Record<string, string>
}

export const createClosedGridContextMenuState = (): GridContextMenuRuntimeState => ({
  visible: false,
  x: 0,
  y: 0,
  rowId: null,
  field: null,
  selectedRangeData: null
})

export const createOpenGridContextMenuState = (
  input: GridContextMenuOpenStateInput
): GridContextMenuRuntimeState => ({
  visible: true,
  x: input.x,
  y: input.y,
  rowId: input.rowId,
  field: input.field,
  selectedRangeData: input.selectedRangeData || null
})

export const canOpenGridContextMenu = (
  input: GridContextMenuOpenEligibilityInput
): boolean => {
  return !input.loadingRow && (!input.syntheticRow || input.groupRow)
}

export const resolveGridContextMenuOpenField = (
  input: GridContextMenuOpenFieldInput
): string | null => {
  if (input.groupRow) {
    return input.groupTreeField || input.field || null
  }
  return input.field || null
}

export const isGridContextMenuGroupTreeTarget = (
  input: GridContextMenuGroupTreeTargetInput
): boolean => {
  return input.column?.kind === 'groupTree' || input.groupTreeField
}

export const createEmptyGridContextMenuDepthState = (): GridContextMenuDepthState => ({
  openPath: [],
  submenus: []
})

export const updateGridContextMenuPositionState = (
  state: GridContextMenuRuntimeState,
  position: GridMenuPosition
): GridContextMenuRuntimeState => {
  if (state.x === position.x && state.y === position.y) {
    return state
  }

  return {
    ...state,
    x: position.x,
    y: position.y
  }
}

export const buildGridContextMenuPositionStyle = (
  state: GridContextMenuRuntimeState
): Record<string, string> => ({
  left: `${state.x}px`,
  top: `${state.y}px`
})

export const buildGridContextMenuRenderedSubmenus = (
  submenus: GridContextMenuSubmenuState[]
): GridContextMenuRenderedSubmenu[] => {
  return submenus.map((submenu) => ({
    key: submenu.key,
    depth: submenu.depth,
    items: submenu.items,
    style: {
      left: `${submenu.x}px`,
      top: `${submenu.y}px`
    }
  }))
}

const buildGroupTreeContextMenuItems = (input: BuildGridContextMenuItemsInput): GridContextMenuItem[] => {
  if (!input.canShowGroupingItems) {
    return []
  }

  const items: GridContextMenuItem[] = []
  if (input.isGroupRow) {
    items.push({
      key: 'toggle-group-row',
      label: input.groupRowCollapsed ? '展开当前分组' : '收起当前分组',
      action: 'toggleGroupRow'
    })
    items.push({ key: 'sep-group', type: 'separator' })
  }

  items.push(
    {
      key: 'remove-group-field',
      label: `取消按 ${input.groupLabel} 分组`,
      action: 'removeGroupField',
      disabled: !input.groupField
    },
    {
      key: 'clear-group-fields',
      label: '清空分组',
      action: 'clearGroupFields',
      disabled: input.rowGroupCount === 0
    }
  )

  return items
}

const appendCustomContextMenuItems = (
  items: GridContextMenuItem[],
  customItems: GridCustomContextMenuItem[] | undefined
) => {
  if (!customItems || customItems.length === 0) {
    return items
  }

  const normalizedCustomItems = normalizeGridCustomContextMenuItems(customItems)
  if (normalizedCustomItems.length === 0) {
    return items
  }

  return items.length > 0
    ? [...normalizedCustomItems, { key: 'sep-custom', type: 'separator' as const }, ...items]
    : normalizedCustomItems
}

const normalizeGridCustomContextMenuItems = (
  items: GridCustomContextMenuItem[] | undefined
): GridContextMenuItem[] => {
  if (!Array.isArray(items) || items.length === 0) {
    return []
  }

  return items.reduce<GridContextMenuItem[]>((result, item) => {
    const key = String(item?.key || '').trim()
    if (!key) {
      return result
    }

    if (item.type === 'separator') {
      result.push({
        key: `custom_sep_${key}`,
        type: 'separator' as const
      })
      return result
    }

    const children = normalizeGridCustomContextMenuItems(item.children)
    result.push({
      key: `custom_${key}`,
      label: item.label || key,
      shortcut: item.shortcut,
      action: children.length > 0 ? undefined : (item.action || 'custom'),
      disabled: !!item.disabled,
      customKey: key,
      children: children.length > 0 ? children : undefined,
      type: 'item'
    })
    return result
  }, [])
}

export const truncateGridContextMenuDepthState = (
  state: GridContextMenuDepthState,
  depth: number
): GridContextMenuDepthState => {
  const safeDepth = Math.max(0, Math.floor(Number.isFinite(depth) ? depth : 0))
  return {
    openPath: state.openPath.slice(0, safeDepth),
    submenus: state.submenus.slice(0, safeDepth)
  }
}

export const resolveGridContextSubmenuEnterState = (
  input: GridContextSubmenuEnterInput
): GridContextMenuDepthState => {
  const baseState = truncateGridContextMenuDepthState(input, input.depth)
  if (!input.item.children || input.item.children.length === 0 || input.item.disabled || !input.position) {
    return baseState
  }

  return {
    openPath: [...baseState.openPath, input.item.key],
    submenus: [
      ...baseState.submenus,
      {
        key: input.item.key,
        depth: input.depth + 1,
        parentKey: input.item.key,
        items: input.item.children,
        x: input.position.x,
        y: input.position.y
      }
    ]
  }
}

export const buildGridContextMenuItems = (input: BuildGridContextMenuItemsInput): GridContextMenuItem[] => {
  const normalizedCustomItems = normalizeGridCustomContextMenuItems(input.customItems)
  if (input.customMode === 'replace' && normalizedCustomItems.length > 0) {
    return normalizedCustomItems
  }

  if (input.isGroupTreeTarget) {
    return appendCustomContextMenuItems(buildGroupTreeContextMenuItems(input), input.customItems)
  }

  return appendCustomContextMenuItems([
    { key: 'copy', label: '复制', shortcut: 'Ctrl+C', action: 'copy', disabled: !input.hasCopyRange },
    { key: 'copy-with-headers', label: '复制并包含表头', action: 'copyWithHeaders', disabled: !input.hasCopyRange },
    { key: 'copy-with-group-headers', label: '复制并包含分组表头', action: 'copyWithGroupHeaders', disabled: !input.hasCopyRange },
    { key: 'sep-export', type: 'separator' },
    {
      key: 'export',
      label: '导出',
      children: [
        { key: 'export-csv', label: '导出 CSV', action: 'exportCsv' },
        { key: 'export-excel', label: '导出 Excel', action: 'exportExcel' }
      ]
    }
  ], input.customItems)
}

export const resolveGridContextMenuTargetColumn = (
  field: string | null | undefined,
  renderColumns: ColumnDef[]
): ColumnDef | null => {
  if (!field) {
    return null
  }
  return renderColumns.find(column => column.field === field) || null
}

export const resolveGridContextMenuTargetRenderRow = (
  rowId: string | number | null | undefined,
  renderRows: GridContextMenuRenderRowItem[]
): GridContextMenuRenderRowItem | null => {
  if (rowId === null || rowId === undefined) {
    return null
  }
  return renderRows.find(item => item.rowId === rowId) || null
}

export const resolveGridContextMenuTargetLocalRow = <T>(
  rowId: string | number | null | undefined,
  rows: T[],
  resolveRowId: (row: T, index: number) => string | number
): GridContextMenuLocalRowTarget<T> | null => {
  if (rowId === null || rowId === undefined) {
    return null
  }

  const index = rows.findIndex((row, rowIndex) => resolveRowId(row, rowIndex) === rowId)
  if (index < 0) {
    return null
  }

  return {
    row: rows[index],
    index,
    rowId
  }
}

export const resolveGridContextMenuSingleCellSelection = (
  input: GridContextMenuSingleCellSelectionInput
): GridRangeMatrix | null => {
  const activeCell = input.activeCell
  if (!activeCell) {
    return null
  }

  const rowItem = input.renderRows.find(item => item.rowId === activeCell.rowId) || null
  const column = input.renderColumns.find(item => item.field === activeCell.field) || null
  if (!rowItem || !column || input.isExcludedColumn?.(column) || input.isExcludedRow?.(rowItem.row)) {
    return null
  }

  return {
    columns: [column],
    rows: [rowItem.row],
    entries: [{
      row: rowItem.row,
      rowId: rowItem.rowId,
      sourceIndex: rowItem.sourceIndex
    }]
  }
}

export const resolveGridContextMenuCopyContext = (
  input: GridContextMenuCopyContextInput
): GridRangeMatrix[] | null => {
  if (input.selectedRanges.length > 0) {
    return input.selectedRanges
  }

  if (input.activeCellContext) {
    return [input.activeCellContext]
  }

  const rowItem = input.targetRowItem
  const column = input.targetColumn
  if (!rowItem || !column) {
    return null
  }
  if (input.isExcludedRow?.(rowItem.row)) {
    return null
  }
  if (input.isExcludedColumn?.(column)) {
    return null
  }

  return [{
    columns: [column],
    rows: [rowItem.row],
    entries: [{
      row: rowItem.row,
      rowId: rowItem.rowId,
      sourceIndex: rowItem.sourceIndex
    }]
  }]
}

export const canPasteGridContextMenu = (
  input: GridContextMenuPasteAvailabilityInput
): boolean => {
  const targetColumn = input.targetColumn
  if (targetColumn) {
    return targetColumn.editable !== false && !input.isExcludedColumn?.(targetColumn) && targetColumn.kind !== 'groupTree'
  }
  return input.hasActiveCell || input.selectedRangeCount > 0
}

export const canWriteGridContextMenuTargetCell = (
  input: GridContextMenuTargetCellWriteInput
): boolean => {
  return input.hasTargetRow && !!input.targetColumn && input.targetColumn.editable !== false
}

export const resolveGridContextMenuPasteActionTarget = (
  input: GridContextMenuPasteActionTargetInput
): GridContextMenuPasteActionTarget | null => {
  if (input.action !== 'paste') {
    return null
  }

  const target = input.target
  const targetColumn = input.targetColumn
  if (!target || !targetColumn || !canWriteGridContextMenuTargetCell({
    hasTargetRow: !!target,
    targetColumn
  })) {
    return null
  }

  return {
    rowId: target.rowId,
    field: targetColumn.field
  }
}

export const resolveGridContextMenuCutFallbackTarget = (
  input: GridContextMenuCutFallbackTargetInput
): GridContextMenuCutFallbackTarget | null => {
  if (input.action !== 'cut' || input.copied) {
    return null
  }

  const target = input.target
  const targetColumn = input.targetColumn
  if (!target || !targetColumn || !canWriteGridContextMenuTargetCell({
    hasTargetRow: !!target,
    targetColumn
  })) {
    return null
  }

  return {
    rowId: target.rowId,
    field: targetColumn.field,
    value: String(target.row?.[targetColumn.field] ?? '')
  }
}

export const canExecuteGridContextMenuCopyAction = (
  input: GridContextMenuCopyActionInput
): boolean => {
  return !!getGridContextMenuCopyOptions(input.action) && input.hasCopyContext
}

export const resolveGridContextMenuCopyActionTarget = (
  input: GridContextMenuCopyActionTargetInput
): GridContextMenuCopyActionTarget | null => {
  if (!canExecuteGridContextMenuCopyAction(input)) {
    return null
  }

  return getGridContextMenuCopyOptions(input.action)
}

export const resolveGridContextMenuSortDirection = (
  input: GridContextMenuFieldActionInput
): SortDirection | null => {
  if (!input.contextField) {
    return null
  }
  if (input.action === 'sortAsc') {
    return 'asc'
  }
  if (input.action === 'sortDesc') {
    return 'desc'
  }
  return null
}

export const resolveGridContextMenuPinnedState = (
  input: GridContextMenuFieldActionInput
): 'left' | 'right' | '' | null => {
  if (!input.contextField) {
    return null
  }
  if (input.action === 'pinLeft') {
    return 'left'
  }
  if (input.action === 'pinRight') {
    return 'right'
  }
  if (input.action === 'unpin') {
    return ''
  }
  return null
}

export const canExecuteGridContextMenuFieldAction = (
  input: GridContextMenuFieldActionInput
): boolean => {
  if (!input.contextField) {
    return false
  }
  return input.action === 'clearSort' ||
    input.action === 'autoSize' ||
    input.action === 'toggleGroupField'
}

export const resolveGridContextMenuFieldActionTarget = (
  input: GridContextMenuFieldActionTargetInput
): GridContextMenuFieldActionTarget | null => {
  const field = String(input.contextField || '')
  if (!field) {
    return null
  }

  const sortDirection = resolveGridContextMenuSortDirection({
    action: input.action,
    contextField: field
  })
  if (sortDirection) {
    return {
      kind: 'sort',
      field,
      direction: sortDirection
    }
  }

  const pinned = resolveGridContextMenuPinnedState({
    action: input.action,
    contextField: field
  })
  if (pinned !== null) {
    return {
      kind: 'pinColumn',
      field,
      pinned
    }
  }

  if (!canExecuteGridContextMenuFieldAction({
    action: input.action,
    contextField: field
  })) {
    return null
  }

  if (input.action === 'clearSort') {
    return {
      kind: 'clearSort',
      field
    }
  }

  if (input.action === 'autoSize') {
    return {
      kind: 'autoSizeColumn',
      field
    }
  }

  if (input.action === 'toggleGroupField' && input.canShowGroupingItems) {
    return {
      kind: 'toggleGroupField',
      field
    }
  }

  return null
}

export const resolveGridContextMenuExportAction = (
  action: GridContextMenuAction
): GridContextMenuExportKind | null => {
  if (action === 'exportCsv') {
    return 'csv'
  }
  if (action === 'exportExcel') {
    return 'excel'
  }
  return null
}

export const resolveGridContextMenuGlobalActionIntent = (
  action: GridContextMenuAction
): GridContextMenuGlobalActionIntent | null => {
  if (action === 'autoSizeAll') {
    return 'autoSizeAll'
  }
  if (action === 'showColumns') {
    return 'showColumns'
  }
  if (action === 'resetColumns') {
    return 'resetColumns'
  }
  return null
}

export const resolveGridContextMenuGlobalActionTarget = (
  input: GridContextMenuGlobalActionTargetInput
): GridContextMenuGlobalActionTarget | null => {
  const intent = resolveGridContextMenuGlobalActionIntent(input.action)
  if (intent === 'showColumns' && !input.canOpenColumnsPanel) {
    return null
  }
  return intent
}

export const canExecuteGridContextMenuGroupingAction = (
  input: GridContextMenuGroupingActionInput
): boolean => {
  if (!input.canShowGroupingItems) {
    return false
  }
  return input.action === 'removeGroupField' || input.action === 'clearGroupFields'
}

export const resolveGridContextMenuGroupingActionTarget = (
  input: GridContextMenuGroupingActionTargetInput
): GridContextMenuGroupingActionTarget | null => {
  if (!canExecuteGridContextMenuGroupingAction({
    action: input.action,
    canShowGroupingItems: input.canShowGroupingItems
  })) {
    return null
  }

  if (input.action === 'clearGroupFields') {
    return { kind: 'clearGroupFields' }
  }

  const field = String(input.groupField || '')
  if (!field) {
    return null
  }

  return {
    kind: 'removeGroupField',
    field
  }
}

export const canExecuteGridContextMenuGroupRowAction = (
  input: GridContextMenuGroupRowActionInput
): boolean => {
  return input.action === 'toggleGroupRow' && input.isGroupRow
}

export const resolveGridContextMenuGroupRowActionTarget = (
  input: GridContextMenuGroupRowActionTargetInput
): GridContextMenuGroupRowActionTarget | null => {
  if (!input.rowItem || !canExecuteGridContextMenuGroupRowAction({
    action: input.action,
    isGroupRow: input.isGroupRow
  })) {
    return null
  }

  return {
    kind: 'toggleGroupRow',
    row: input.rowItem.row
  }
}

export const canCutGridContextMenu = (
  input: GridContextMenuCutAvailabilityInput
): boolean => {
  if (input.isGroupTreeTarget) {
    return false
  }

  if (input.selectedRanges.length > 0) {
    return input.selectedRanges.some(matrix => matrix.columns.some(column => column.editable !== false))
  }

  if (input.activeCellContext) {
    return input.activeCellContext.columns.some(column => column.editable !== false)
  }

  return !!input.targetColumn && input.targetColumn.editable !== false && input.hasTargetRow
}

export const buildGridContextMenuExtensionContext = (
  input: GridContextMenuExtensionContextInput
): GridContextMenuContext => {
  return {
    row: input.rowItem?.row ?? null,
    rowId: input.rowId,
    field: input.field,
    column: input.column || null,
    selectedRangeData: input.selectedRangeData ?? input.fallbackSelectedRangeData ?? null
  }
}

export const resolveGridContextMenuCustomItems = (
  input: GridContextMenuCustomItemsInput
): GridCustomContextMenuItem[] => {
  if (typeof input.customItems !== 'function') {
    return []
  }
  return input.customItems(input.context)
}

export const getGridClearedCellValue = (
  input: GridClearedCellValueInput
): any => {
  if (input.column.type === 'number' || input.column.type === 'date') {
    return input.parseValue(input.row, input.column, '')
  }
  return ''
}

export const resolveGridContextMenuPasteFallbackTarget = (
  input: GridContextMenuPasteFallbackTargetInput
): GridContextMenuPasteFallbackTarget | null => {
  if (input.fallbackRowId !== null && input.fallbackRowId !== undefined) {
    const rowItem = input.renderRows.find(item => item.rowId === input.fallbackRowId) || null
    const field = input.fallbackField || input.activeField || ''
    const column = input.renderColumns.find(item => item.field === field && !input.isExcludedColumn?.(item)) || null
    if (!rowItem || !column || input.isExcludedRow?.(rowItem.row)) {
      return null
    }
    return { rowItem, column }
  }

  const activeSelection = input.activeCellContext
  if (!activeSelection || activeSelection.entries.length === 0 || activeSelection.columns.length === 0) {
    return null
  }

  return {
    rowItem: activeSelection.entries[0],
    column: activeSelection.columns[0]
  }
}

export const buildGridContextMenuPasteTargetMatrices = (
  input: GridContextMenuPasteTargetMatricesInput
): GridRangeMatrix[] => {
  if (input.selectedMatrices.length > 0) {
    return [...input.selectedMatrices]
  }

  const fallbackTarget = input.fallbackTarget
  if (!fallbackTarget) {
    return []
  }

  return [{
    rows: [fallbackTarget.rowItem.row],
    columns: [fallbackTarget.column],
    entries: [fallbackTarget.rowItem]
  }]
}

export const buildGridContextMenuPastePatches = (
  input: GridContextMenuPastePatchInput
): GridContextMenuCellPatch[] => {
  if (input.matrix.length === 0 || input.targetMatrices.length === 0) {
    return []
  }

  const patches: GridContextMenuCellPatch[] = []
  input.targetMatrices.forEach((target) => {
    target.entries.forEach((entry, rowOffset) => {
      target.columns.forEach((column, columnOffset) => {
        const sourceRow = input.matrix[rowOffset % input.matrix.length] || []
        const rawValue = sourceRow[columnOffset % Math.max(1, sourceRow.length)] ?? ''
        patches.push({
          rowId: entry.rowId,
          column,
          value: input.parseValue(entry.row, column, rawValue)
        })
      })
    })
  })
  return patches
}

export const buildGridContextMenuClearPatches = (
  input: GridContextMenuClearPatchInput
): GridContextMenuCellPatch[] => {
  const patches: GridContextMenuCellPatch[] = []
  input.matrices.forEach((matrix) => {
    matrix.entries.forEach((entry) => {
      matrix.columns.forEach((column) => {
        patches.push({
          rowId: entry.rowId,
          column,
          value: input.getClearedValue(entry.row, column)
        })
      })
    })
  })
  return patches
}

export const resolveGridContextMenuClearTargetMatrices = (
  input: GridContextMenuClearTargetMatricesInput
): GridRangeMatrix[] => {
  if (Array.isArray(input.selectionOverride)) {
    return [...input.selectionOverride]
  }

  if (input.selectionOverride) {
    return [input.selectionOverride]
  }

  if (input.selectedMatrices.length > 0) {
    return [...input.selectedMatrices]
  }

  return input.singleCellSelection ? [input.singleCellSelection] : []
}

export const clampGridMenuPosition = (
  position: GridMenuPosition,
  viewport: GridContextMenuViewport,
  bounds: GridMenuBounds = {},
  gap = GRID_CONTEXT_MENU_VIEWPORT_GAP
): GridMenuPosition => {
  const width = Math.max(0, bounds.width ?? GRID_CONTEXT_MENU_WIDTH)
  const height = Math.max(0, bounds.height ?? GRID_CONTEXT_MENU_ITEM_HEIGHT + GRID_CONTEXT_MENU_VERTICAL_PADDING)
  const maxX = Math.max(gap, viewport.width - width - gap)
  const maxY = Math.max(gap, viewport.height - height - gap)

  return {
    x: Math.max(gap, Math.min(position.x, maxX)),
    y: Math.max(gap, Math.min(position.y, maxY))
  }
}

export const getGridMenuBoundsFromElementRect = (
  rect: Pick<GridMenuAnchorRect, 'width' | 'height'>,
  minWidth = GRID_CONTEXT_MENU_WIDTH,
  minHeight = GRID_CONTEXT_MENU_ITEM_HEIGHT + GRID_CONTEXT_MENU_VERTICAL_PADDING
): Required<GridMenuBounds> => {
  return {
    width: Math.max(minWidth, Math.ceil(rect.width ?? 0)),
    height: Math.max(minHeight, Math.ceil(rect.height ?? 0))
  }
}

export const getGridHeaderActionMenuPosition = (
  anchor: Pick<GridMenuAnchorRect, 'right' | 'bottom'> | null,
  fallback: GridMenuPosition,
  viewport: GridContextMenuViewport
): GridMenuPosition => {
  if (!anchor) {
    return clampGridMenuPosition(fallback, viewport)
  }

  return clampGridMenuPosition({
    x: anchor.right - GRID_CONTEXT_MENU_WIDTH,
    y: anchor.bottom + GRID_MENU_TRIGGER_GAP
  }, viewport)
}

export const getGridContextSubmenuPosition = (
  anchor: Pick<GridMenuAnchorRect, 'left' | 'right' | 'top'>,
  itemCount: number,
  viewport: GridContextMenuViewport
): GridMenuPosition => {
  const width = GRID_CONTEXT_MENU_WIDTH
  const height = Math.max(
    GRID_CONTEXT_MENU_ITEM_HEIGHT,
    itemCount * GRID_CONTEXT_MENU_ITEM_HEIGHT + GRID_CONTEXT_MENU_VERTICAL_PADDING
  )
  const rightX = anchor.right + GRID_MENU_TRIGGER_GAP
  const leftX = anchor.left - width - GRID_MENU_TRIGGER_GAP
  const fitsRight = rightX + width + GRID_CONTEXT_MENU_VIEWPORT_GAP <= viewport.width
  const baseX = fitsRight ? rightX : leftX
  const baseY = anchor.top - GRID_MENU_TRIGGER_GAP

  return clampGridMenuPosition({ x: baseX, y: baseY }, viewport, { width, height })
}

export const getGridContextMenuCopyOptions = (
  action: GridContextMenuAction
): GridContextMenuCopyOptions | null => {
  if (action !== 'copy' && action !== 'copyWithHeaders' && action !== 'copyWithGroupHeaders') {
    return null
  }

  return {
    includeHeaders: action !== 'copy',
    includeGroupHeaders: action === 'copyWithGroupHeaders'
  }
}

export const resolveGridContextMenuClickIntent = (
  item: GridContextMenuItem
): GridContextMenuClickIntent => {
  if (item.disabled) {
    return { kind: 'ignore' }
  }

  if (item.children && item.children.length > 0) {
    return { kind: 'submenu' }
  }

  if (item.action === 'custom' && item.customKey) {
    return {
      kind: 'custom',
      key: item.customKey
    }
  }

  if (!item.action) {
    return { kind: 'ignore' }
  }

  return {
    kind: 'action',
    action: item.action
  }
}

export const resolveGridContextMenuClickDispatch = (
  intent: GridContextMenuClickIntent
): GridContextMenuClickDispatch => {
  if (intent.kind === 'ignore' || intent.kind === 'submenu') {
    return { kind: 'ignore' }
  }
  if (intent.kind === 'custom') {
    return { kind: 'custom', key: intent.key }
  }
  return { kind: 'action', action: intent.action }
}
