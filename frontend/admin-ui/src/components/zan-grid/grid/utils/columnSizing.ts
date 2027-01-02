import type { ColumnDef } from '../types'

export interface GridVisibleColumnInput {
  selectionColumn?: ColumnDef | null
  treeToggleColumn?: ColumnDef | null
  detailToggleColumn?: ColumnDef | null
  rowNumberColumn?: ColumnDef | null
  groupTreeColumn?: ColumnDef | null
  dataColumns: ColumnDef[]
  activeGroupTreeField?: string
}

export interface GridVirtualRenderColumnItem {
  key: string
  column: ColumnDef | null
  width: number
}

export interface GridColumnVirtualRange {
  visibleStartIndex: number
  visibleEndIndex: number
  viewportStartIndex: number
  viewportEndIndex: number
  paddingLeft: number
  paddingRight: number
}

export interface GridAutoColumnWidthInput {
  column: ColumnDef
  rows: any[]
  formatCell: (row: any, column: ColumnDef) => any
  isExcludedRow?: (row: any) => boolean
  sampleSize?: number
  minWidth?: number
  maxWidth?: number
  padding?: number
}

export interface GridColumnWidthUpdateInput {
  columns: ColumnDef[]
  field: string
  width: number
  minWidth?: number
  getColumnWidth: (column: ColumnDef) => number
}

export interface GridGroupTreeColumnInput {
  activeGroupTreeField: string
  sourceColumn?: ColumnDef | null
  pivotMode?: boolean
}

export interface GridRowNumberWidthBaseCountInput {
  rowModelType?: 'client' | 'server'
  serverRowCount?: number
  rows: any[]
  isExcludedRow?: (row: any) => boolean
}

export interface GridRowNumberColumnWidthOptions {
  showDragHandle?: boolean
}

export type GridColumnStyleSection = 'headerMain' | 'headerFilter' | 'cell' | 'footer'
export type GridColumnStyle = Record<string, string | number | undefined>

export interface GridColumnStyleInput {
  column: ColumnDef
  section?: GridColumnStyleSection
  width: number
  pinnedLeftOffsetMap?: Map<string, number>
  pinnedRightOffsetMap?: Map<string, number>
}

export interface GridHeaderGroupCellStyleInput {
  width: number
  pinned?: 'left' | 'right' | null
  firstField?: string
  lastField?: string
  isSpacer?: boolean
  pinnedLeftOffsetMap?: Map<string, number>
  pinnedRightOffsetMap?: Map<string, number>
}

export interface GridRenderColumnStyleInput {
  item: GridVirtualRenderColumnItem
  section?: GridColumnStyleSection
  pinnedLeftOffsetMap?: Map<string, number>
  pinnedRightOffsetMap?: Map<string, number>
}

export const getGridColumnBaseWidth = (
  column: ColumnDef,
  rowNumberWidth = 44
): number => {
  if (column.kind === 'selection' || column.kind === 'treeToggle' || column.kind === 'detailToggle') {
    return 50
  }

  if (column.kind === 'rowNumber') {
    return Math.max(44, Number(column.width || rowNumberWidth))
  }

  return Math.max(80, Number(column.width || 120))
}

export const getGridRowNumberColumnWidth = (
  rowCount: number,
  options: GridRowNumberColumnWidthOptions = {}
): number => {
  const maxRowNumber = Math.max(1, Math.max(0, Math.floor(Number(rowCount) || 0)))
  const digits = String(maxRowNumber).length
  const dragHandleExtraWidth = options.showDragHandle ? 26 : 0
  return Math.max(44, digits * 8 + 28 + dragHandleExtraWidth)
}

export const createGridRowNumberColumn = (
  enabled: boolean,
  width: number
): ColumnDef | null => {
  if (!enabled) {
    return null
  }

  return {
    field: '__row_number__',
    header: '#',
    kind: 'rowNumber',
    width,
    pinned: 'left',
    sortable: false,
    filterable: false,
    editable: false
  }
}

export const createGridTreeToggleColumn = (
  enabled: boolean
): ColumnDef | null => {
  if (!enabled) {
    return null
  }

  return {
    field: '__tree_toggle__',
    header: '',
    kind: 'treeToggle',
    width: 52,
    pinned: 'left',
    sortable: false,
    filterable: false,
    editable: false
  }
}

export const createGridDetailToggleColumn = (
  enabled: boolean
): ColumnDef | null => {
  if (!enabled) {
    return null
  }

  return {
    field: '__detail_toggle__',
    header: '',
    kind: 'detailToggle',
    width: 52,
    pinned: 'left',
    sortable: false,
    filterable: false,
    editable: false
  }
}

export const createGridSelectionColumn = (
  rowSelection: 'single' | 'multiple' | boolean | undefined
): ColumnDef | null => {
  if (rowSelection !== 'multiple' && rowSelection !== true) {
    return null
  }

  return {
    field: '__selection__',
    header: '',
    kind: 'selection',
    width: 50,
    pinned: 'left',
    sortable: false,
    filterable: false,
    editable: false
  }
}

export const createGridGroupTreeColumn = (
  input: GridGroupTreeColumnInput
): ColumnDef | null => {
  if (input.pivotMode || !input.activeGroupTreeField || !input.sourceColumn) {
    return null
  }

  const sourceColumn = input.sourceColumn
  return {
    ...sourceColumn,
    field: `__group_tree__:${input.activeGroupTreeField}`,
    header: sourceColumn.header || sourceColumn.field,
    kind: 'groupTree',
    pinned: 'left',
    sortable: false,
    filterable: sourceColumn.filterable,
    editable: false,
    cellRenderer: undefined,
    cellEditor: undefined,
    formatter: undefined
  }
}

export const getGridRowNumberWidthBaseCount = (
  input: GridRowNumberWidthBaseCountInput
): number => {
  if (input.rowModelType === 'server') {
    return Math.max(0, Math.floor(Number(input.serverRowCount) || 0))
  }

  if (!input.isExcludedRow) return input.rows.length
  let count = 0
  for (const row of input.rows) {
    if (!input.isExcludedRow(row)) count++
  }
  return count
}

export const getGridVisibleDataColumns = (
  pivotMode: boolean,
  pivotColumns: ColumnDef[],
  columns: ColumnDef[]
): ColumnDef[] => {
  return (pivotMode ? pivotColumns : columns).filter(column => !column.hide)
}

export const getGridBaseTotalTableWidth = (
  columns: ColumnDef[],
  getColumnWidth: (column: ColumnDef) => number
): number => {
  return columns.reduce((acc, column) => acc + getColumnWidth(column), 0)
}

export const normalizeGridColumnWidth = (
  width: number,
  minWidth = 60
): number => {
  const resolvedWidth = Number.isFinite(width) ? width : minWidth
  const resolvedMinWidth = Number.isFinite(minWidth) ? minWidth : 60
  return Math.max(resolvedMinWidth, Math.round(resolvedWidth))
}

export const updateGridColumnWidth = (
  input: GridColumnWidthUpdateInput
): ColumnDef[] => {
  const index = input.columns.findIndex(column => column.field === input.field)
  if (index < 0) {
    return input.columns
  }

  const targetColumn = input.columns[index]
  const nextWidth = normalizeGridColumnWidth(input.width, input.minWidth)
  if (input.getColumnWidth(targetColumn) === nextWidth) {
    return input.columns
  }

  const nextColumns = [...input.columns]
  nextColumns[index] = {
    ...targetColumn,
    width: nextWidth
  }
  return nextColumns
}

export const updateGridAutoColumnWidths = (
  columns: ColumnDef[],
  measure: (column: ColumnDef) => number,
  field?: string
): ColumnDef[] => {
  let next: ColumnDef[] | undefined
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i]
    if (field !== undefined && column.field !== field) continue
    const width = measure(column)
    if (width !== column.width) {
      next ??= columns.slice()
      next[i] = { ...column, width }
    }
    if (field !== undefined) break
  }
  return next ?? columns
}

export const getGridAutoFillColumnField = (centerColumns: ColumnDef[]): string => {
  for (let i = centerColumns.length - 1; i >= 0; i--) {
    const { kind, field } = centerColumns[i]
    if (kind !== 'rowNumber' && kind !== 'selection' && kind !== 'treeToggle' && kind !== 'detailToggle') return field
  }
  return centerColumns[centerColumns.length - 1]?.field ?? ''
}

export const getGridAutoFillColumnExtraWidth = (
  autoFillColumnField: string,
  bodyClientWidth: number,
  baseTotalTableWidth: number
): number => {
  if (!autoFillColumnField || bodyClientWidth <= 0) {
    return 0
  }
  return Math.max(0, bodyClientWidth - baseTotalTableWidth)
}

export const getGridRenderColumnWidth = (
  column: ColumnDef,
  baseWidth: number,
  autoFillColumnField: string,
  autoFillColumnExtraWidth: number
): number => {
  return column.field === autoFillColumnField
    ? baseWidth + autoFillColumnExtraWidth
    : baseWidth
}

export const estimateGridTextPixelWidth = (text: string): number => {
  let width = 0
  for (const char of text) {
    width += /[^\u0000-\u00ff]/.test(char) ? 14 : 8
  }
  return width
}

export const measureGridAutoColumnWidth = (input: GridAutoColumnWidthInput): number => {
  const {
    column,
    rows,
    formatCell,
    isExcludedRow,
    sampleSize = 40,
    minWidth = 100,
    maxWidth = 360,
    padding = 52
  } = input
  const resolvedMinWidth = Number.isFinite(minWidth) ? minWidth : 100
  const resolvedMaxWidth = Number.isFinite(maxWidth) ? maxWidth : 360
  const lowerBound = Math.min(resolvedMinWidth, resolvedMaxWidth)
  const upperBound = Math.max(resolvedMinWidth, resolvedMaxWidth)
  const resolvedSampleSize = Math.max(0, Math.floor(Number.isFinite(sampleSize) ? sampleSize : 40))
  const resolvedPadding = Number.isFinite(padding) ? padding : 52
  let measured = estimateGridTextPixelWidth(String(column.header || column.field || ''))
  let sampled = 0
  for (let index = 0; index < rows.length && sampled < resolvedSampleSize; index += 1) {
    const row = rows[index]
    if (isExcludedRow?.(row)) continue
    sampled += 1
    const formatted = formatCell(row, column)
    if (formatted != null) {
      measured = Math.max(measured, estimateGridTextPixelWidth(String(formatted)))
    }
  }

  return Math.max(lowerBound, Math.min(upperBound, measured + resolvedPadding))
}

export const buildGridColumnStyle = (input: GridColumnStyleInput): GridColumnStyle => {
  const {
    column,
    section = 'cell',
    width,
    pinnedLeftOffsetMap = new Map(),
    pinnedRightOffsetMap = new Map()
  } = input
  const style: GridColumnStyle = {
    width: `${width}px`,
    minWidth: `${width}px`,
    maxWidth: `${width}px`
  }

  if (column.pinned === 'left' || column.pinned === 'right') {
    const left = column.pinned === 'left'
    const offsets = left ? pinnedLeftOffsetMap : pinnedRightOffsetMap
    style.position = 'sticky'
    style[column.pinned] = `${offsets.get(column.field) || 0}px`
    style.zIndex = section === 'cell' ? 20 : (section === 'footer' ? 72 : 94)
    // Keep cell colors and selection outlines in CSS, even for cached sticky columns.
    const divider = `${left ? 1 : -1}px 0 0 var(--zan-grid-header-divider, #e5e7eb)`
    style[section === 'cell' ? '--zan-grid-pinned-divider' : 'boxShadow'] = divider
  }

  if (section === 'headerMain') {
    style.position = column.pinned ? 'sticky' : 'relative'
    style.top = '0px'
    style.zIndex = Math.max(Number(style.zIndex || 0), column.pinned ? 94 : 86)
    style.background = 'var(--zan-grid-header-bg, #fafafa)'
    style.borderBottom = '1px solid var(--zan-grid-header-divider, #e5e7eb)'
  } else if (section === 'headerFilter') {
    style.position = column.pinned ? 'sticky' : 'relative'
    style.top = '0px'
    style.zIndex = Math.max(Number(style.zIndex || 0), column.pinned ? 90 : 82)
    style.background = 'var(--zan-grid-header-bg, #fafafa)'
    style.borderBottom = '1px solid var(--zan-grid-header-divider, #e5e7eb)'
  } else if (section === 'footer') {
    style.position = 'sticky'
    style.bottom = '0px'
    style.zIndex = Math.max(Number(style.zIndex || 0), column.pinned ? 72 : 64)
    style.background = 'var(--zan-grid-footer-bg, #f8fafc)'
    style.borderTop = '1px solid var(--zan-grid-footer-divider, #d1d5db)'
    style.fontWeight = 600
  }

  return style
}

export const buildGridHeaderGroupCellStyle = (input: GridHeaderGroupCellStyleInput): GridColumnStyle => {
  const {
    width,
    pinned,
    firstField,
    lastField,
    isSpacer,
    pinnedLeftOffsetMap = new Map(),
    pinnedRightOffsetMap = new Map()
  } = input
  const style: GridColumnStyle = {
    width: `${width}px`,
    minWidth: `${width}px`,
    maxWidth: `${width}px`,
    position: 'relative',
    zIndex: pinned ? 88 : 78,
    background: 'var(--zan-grid-header-bg, #fafafa)',
    borderBottom: '1px solid var(--zan-grid-header-divider, #e5e7eb)'
  }

  if (pinned === 'left' && firstField) {
    style.position = 'sticky'
    style.left = `${pinnedLeftOffsetMap.get(firstField) || 0}px`
    style.boxShadow = '1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
  } else if (pinned === 'right' && lastField) {
    style.position = 'sticky'
    style.right = `${pinnedRightOffsetMap.get(lastField) || 0}px`
    style.boxShadow = '-1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
  }

  if (isSpacer) {
    style.pointerEvents = 'none'
  }

  return style
}

export const buildGridSpacerColumnStyle = (
  width: number,
  section: GridColumnStyleSection = 'cell'
): GridColumnStyle => {
  if (section === 'headerMain') {
    return {
      width: `${width}px`,
      minWidth: `${width}px`,
      maxWidth: `${width}px`,
      position: 'relative',
      top: '0px',
      zIndex: 44,
      background: 'var(--zan-grid-header-bg, #fafafa)',
      borderBottom: '1px solid var(--zan-grid-header-divider, #e5e7eb)'
    }
  }
  if (section === 'headerFilter') {
    return {
      width: `${width}px`,
      minWidth: `${width}px`,
      maxWidth: `${width}px`,
      position: 'relative',
      top: '0px',
      zIndex: 42,
      background: 'var(--zan-grid-header-bg, #fafafa)',
      borderBottom: '1px solid var(--zan-grid-header-divider, #e5e7eb)'
    }
  }
  if (section === 'footer') {
    return {
      width: `${width}px`,
      minWidth: `${width}px`,
      maxWidth: `${width}px`,
      position: 'sticky',
      bottom: '0px',
      zIndex: 62,
      background: 'var(--zan-grid-footer-bg, #f8fafc)',
      borderTop: '1px solid var(--zan-grid-footer-divider, #d1d5db)'
    }
  }
  return {
    width: `${width}px`,
    minWidth: `${width}px`,
    maxWidth: `${width}px`
  }
}

export const buildGridRenderColumnStyle = (input: GridRenderColumnStyleInput): GridColumnStyle => {
  const {
    item,
    section = 'cell',
    pinnedLeftOffsetMap,
    pinnedRightOffsetMap
  } = input
  if (!item.column) {
    return buildGridSpacerColumnStyle(item.width, section)
  }

  return buildGridColumnStyle({
    column: item.column,
    section,
    width: item.width,
    pinnedLeftOffsetMap,
    pinnedRightOffsetMap
  })
}

export const buildGridVisibleColumns = (input: GridVisibleColumnInput): ColumnDef[] => {
  const columns: ColumnDef[] = []
  if (input.rowNumberColumn) {
    columns.push(input.rowNumberColumn)
  }
  if (input.selectionColumn) {
    columns.push(input.selectionColumn)
  }
  if (input.treeToggleColumn) {
    columns.push(input.treeToggleColumn)
  }
  if (input.detailToggleColumn) {
    columns.push(input.detailToggleColumn)
  }
  if (input.groupTreeColumn) {
    columns.push(input.groupTreeColumn)
  }
  columns.push(
    ...input.dataColumns.filter(column => column.field !== input.activeGroupTreeField)
  )
  return columns
}

export const partitionGridColumns = (columns: ColumnDef[]) => {
  const pinnedLeftColumns = columns.filter(column => column.pinned === 'left')
  const centerColumns = columns.filter(column => !column.pinned)
  const pinnedRightColumns = columns.filter(column => column.pinned === 'right')
  return {
    pinnedLeftColumns,
    centerColumns,
    pinnedRightColumns,
    renderColumns: [...pinnedLeftColumns, ...centerColumns, ...pinnedRightColumns]
  }
}

export const getGridColumnPrefixUpperBound = (prefix: number[], target: number): number => {
  let low = 0
  let high = prefix.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (prefix[mid] <= target) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

export const getGridColumnVirtualRange = (
  centerColumnCount: number,
  centerPrefixWidths: number[],
  virtualScrollLeft: number,
  centerViewportWidth: number,
  horizontalBufferPx: number,
  enabled: boolean
): GridColumnVirtualRange => {
  if (!enabled || !centerColumnCount) {
    return {
      visibleStartIndex: 0, visibleEndIndex: centerColumnCount,
      viewportStartIndex: 0, viewportEndIndex: centerColumnCount,
      paddingLeft: 0, paddingRight: 0
    }
  }

  // A saved scroll offset may exceed the new extent after columns are hidden or resized.
  const total = centerPrefixWidths[centerColumnCount]
  const left = Math.max(0, Math.min(virtualScrollLeft, total - centerViewportWidth))
  const right = left + centerViewportWidth
  const start = (x: number) => Math.max(0, getGridColumnPrefixUpperBound(centerPrefixWidths, x) - 1)
  const end = (x: number) => {
    const i = getGridColumnPrefixUpperBound(centerPrefixWidths, x)
    return Math.min(centerColumnCount, centerPrefixWidths[i - 1] === x ? i - 1 : i)
  }
  const visibleStartIndex = start(left - horizontalBufferPx)
  const visibleEndIndex = end(right + horizontalBufferPx)
  const viewportStartIndex = start(left)
  const viewportEndIndex = end(right)
  const paddingLeft = centerPrefixWidths[visibleStartIndex]
  const paddingRight = total - centerPrefixWidths[visibleEndIndex]

  return {
    visibleStartIndex,
    visibleEndIndex,
    viewportStartIndex,
    viewportEndIndex,
    paddingLeft,
    paddingRight
  }
}

const getGridVirtualColumnKey = (column: ColumnDef): string => {
  return column.kind === 'groupTree' ? `__group_tree__:${column.field}` : column.field
}

// Widths and pinned offsets change with the layout, never with the scroll position.
export const buildGridColumnLayout = (
  partition: ReturnType<typeof partitionGridColumns>,
  bodyWidth: number,
  getWidth: (column: ColumnDef) => number
) => {
  const { pinnedLeftColumns, centerColumns, pinnedRightColumns } = partition
  const measure = (column: ColumnDef) => ({ key: getGridVirtualColumnKey(column), column, width: getWidth(column) })
  const left = pinnedLeftColumns.map(measure)
  const center = centerColumns.map(measure)
  const right = pinnedRightColumns.map(measure)
  const pinnedLeftOffsetMap = new Map<string, number>()
  const pinnedRightOffsetMap = new Map<string, number>()
  const centerPrefixWidths = [0]
  let pinnedWidth = 0
  for (const item of left) {
    pinnedLeftOffsetMap.set(item.column.field, pinnedWidth)
    pinnedWidth += item.width
  }
  let rightWidth = 0
  for (let i = right.length - 1; i >= 0; i--) {
    pinnedRightOffsetMap.set(right[i].column.field, rightWidth)
    rightWidth += right[i].width
  }
  pinnedWidth += rightWidth
  for (let i = 0; i < center.length; i++) {
    centerPrefixWidths.push(centerPrefixWidths[i] + center[i].width)
  }
  const estimatedTotalTableWidth = Math.max(bodyWidth, pinnedWidth + centerPrefixWidths[center.length])
  const centerViewportWidth = Math.max(1, bodyWidth - pinnedWidth)
  return { left, center, right, centerPrefixWidths, centerViewportWidth, estimatedTotalTableWidth,
    pinnedLeftOffsetMap, pinnedRightOffsetMap }
}

type ColumnLayout = ReturnType<typeof buildGridColumnLayout>

export interface GridColumnWindow {
  layout: ColumnLayout
  range: GridColumnVirtualRange
  virtualRenderColumns: GridVirtualRenderColumnItem[]
  centerViewportColumnFieldSet: Set<string>
}

export const buildGridColumnWindow = (
  layout: ColumnLayout, scrollLeft: number, buffer: number, enabled: boolean, previous?: GridColumnWindow
): GridColumnWindow => {
  const { left, center, right, centerPrefixWidths, centerViewportWidth } = layout
  const range = getGridColumnVirtualRange(center.length, centerPrefixWidths, scrollLeft, centerViewportWidth, buffer, enabled)
  const old = previous?.layout === layout ? previous : undefined
  const sameColumns = old && old.range.visibleStartIndex === range.visibleStartIndex && old.range.visibleEndIndex === range.visibleEndIndex
  const sameViewport = old && old.range.viewportStartIndex === range.viewportStartIndex && old.range.viewportEndIndex === range.viewportEndIndex
  if (sameColumns && sameViewport) return old

  let items: GridVirtualRenderColumnItem[]
  if (sameColumns) {
    items = old.virtualRenderColumns
  } else {
    items = [...left]
    if (range.paddingLeft) items.push({ key: '__center_left_spacer__', column: null, width: range.paddingLeft })
    for (let i = range.visibleStartIndex; i < range.visibleEndIndex; i++) items.push(center[i])
    if (range.paddingRight) items.push({ key: '__center_right_spacer__', column: null, width: range.paddingRight })
    items.push(...right)
  }
  const fields = sameViewport ? old.centerViewportColumnFieldSet : new Set<string>()
  if (!sameViewport) {
    for (let i = range.viewportStartIndex; i < range.viewportEndIndex; i++) fields.add(center[i].column.field)
  }
  return { layout, range, virtualRenderColumns: items, centerViewportColumnFieldSet: fields }
}

// The scroll origin is the first unpinned column. Fixed columns are always visible.
export const getGridColumnScrollLeft = (layout: ColumnLayout, renderIndex: number, scrollLeft: number) => {
  const index = renderIndex - layout.left.length
  if (index < 0 || index >= layout.center.length) return scrollLeft
  const start = layout.centerPrefixWidths[index]
  const end = layout.centerPrefixWidths[index + 1]
  if (start < scrollLeft || end - start > layout.centerViewportWidth) return start
  return Math.max(scrollLeft, end - layout.centerViewportWidth)
}
