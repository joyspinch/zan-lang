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

export interface GridColumnLayoutInput {
  visibleColumns: ColumnDef[]
  bodyClientWidth: number
  virtualScrollLeft: number
  columnVirtualEnabled: boolean
  horizontalBufferPx: number
  getRenderColumnWidth: (column: ColumnDef) => number
}

export interface GridColumnLayout {
  pinnedLeftColumns: ColumnDef[]
  centerColumns: ColumnDef[]
  pinnedRightColumns: ColumnDef[]
  renderColumns: ColumnDef[]
  centerPrefixWidths: number[]
  leftPinnedTotalWidth: number
  rightPinnedTotalWidth: number
  centerViewportWidth: number
  virtualRange: GridColumnVirtualRange
  centerViewportColumnFieldSet: Set<string>
  virtualRenderColumns: GridVirtualRenderColumnItem[]
  estimatedTotalTableWidth: number
  pinnedLeftOffsetMap: Map<string, number>
  pinnedRightOffsetMap: Map<string, number>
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
  getColumnWidth: (column: ColumnDef) => number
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

  return input.rows.filter(row => !(input.isExcludedRow?.(row))).length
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

export const canUseGridColumnVirtualization = (
  centerColumnCount: number,
  resizing: boolean,
  threshold = 120
): boolean => {
  return centerColumnCount > threshold && !resizing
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

export const updateGridAutoColumnWidth = (
  columns: ColumnDef[],
  field: string,
  measureColumnWidth: (field: string) => number
): ColumnDef[] => {
  return columns.map((column) => {
    if (column.field !== field) {
      return column
    }
    return {
      ...column,
      width: measureColumnWidth(field)
    }
  })
}

export const updateAllGridAutoColumnWidths = (
  columns: ColumnDef[],
  measureColumnWidth: (field: string) => number
): ColumnDef[] => {
  return columns.map(column => ({
    ...column,
    width: measureColumnWidth(column.field)
  }))
}

export const getGridAutoFillColumnField = (
  centerColumns: ColumnDef[]
): string => {
  const dataColumns = centerColumns.filter(column => !(
    column.kind === 'rowNumber'
    || column.kind === 'selection'
    || column.kind === 'treeToggle'
    || column.kind === 'detailToggle'
  ))
  const candidates = dataColumns.length > 0 ? dataColumns : centerColumns
  const targetColumn = candidates[candidates.length - 1]
  return targetColumn?.field || ''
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
  const samples: string[] = [String(column.header || column.field || '')]
  const sampleRows = rows
    .filter(row => !(isExcludedRow?.(row)))
    .slice(0, resolvedSampleSize)

  sampleRows.forEach((row) => {
    const formatted = formatCell(row, column)
    if (formatted === null || formatted === undefined) {
      return
    }
    samples.push(String(formatted))
  })

  const measured = samples.reduce((max, sample) => {
    return Math.max(max, estimateGridTextPixelWidth(sample))
  }, 0)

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

  if (column.pinned === 'left') {
    style.position = 'sticky'
    style.left = `${pinnedLeftOffsetMap.get(column.field) || 0}px`
    style.zIndex = section === 'cell' ? 20 : (section === 'footer' ? 72 : 94)
    if (section === 'cell') {
      style.backgroundColor = column.kind === 'rowNumber'
        ? 'var(--zan-grid-header-bg, #fafafa)'
        : 'var(--zan-grid-cell-bg, #ffffff)'
    } else {
      style.background = section === 'footer'
        ? 'var(--zan-grid-footer-bg, #f8fafc)'
        : 'var(--zan-grid-header-bg, #fafafa)'
    }
    style.boxShadow = '1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
  } else if (column.pinned === 'right') {
    style.position = 'sticky'
    style.right = `${pinnedRightOffsetMap.get(column.field) || 0}px`
    style.zIndex = section === 'cell' ? 20 : (section === 'footer' ? 72 : 94)
    if (section === 'cell') {
      style.backgroundColor = column.kind === 'rowNumber'
        ? 'var(--zan-grid-header-bg, #fafafa)'
        : 'var(--zan-grid-cell-bg, #ffffff)'
    } else {
      style.background = section === 'footer'
        ? 'var(--zan-grid-footer-bg, #f8fafc)'
        : 'var(--zan-grid-header-bg, #fafafa)'
    }
    style.boxShadow = '-1px 0 0 var(--zan-grid-header-divider, #e5e7eb)'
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
    getColumnWidth,
    pinnedLeftOffsetMap,
    pinnedRightOffsetMap
  } = input
  if (!item.column) {
    return buildGridSpacerColumnStyle(item.width, section)
  }

  return buildGridColumnStyle({
    column: item.column,
    section,
    width: getColumnWidth(item.column),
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

export const buildGridColumnPrefixWidths = (
  columns: ColumnDef[],
  getRenderColumnWidth: (column: ColumnDef) => number
): number[] => {
  const prefix: number[] = [0]
  columns.forEach((column, index) => {
    prefix[index + 1] = prefix[index] + getRenderColumnWidth(column)
  })
  return prefix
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
  if (!enabled) {
    return {
      visibleStartIndex: 0,
      visibleEndIndex: centerColumnCount,
      viewportStartIndex: 0,
      viewportEndIndex: centerColumnCount,
      paddingLeft: 0,
      paddingRight: 0
    }
  }

  if (centerColumnCount === 0) {
    return {
      visibleStartIndex: 0,
      visibleEndIndex: 0,
      viewportStartIndex: 0,
      viewportEndIndex: 0,
      paddingLeft: 0,
      paddingRight: 0
    }
  }

  const visibleStartTarget = Math.max(0, virtualScrollLeft - horizontalBufferPx)
  const visibleStartFirstHidden = getGridColumnPrefixUpperBound(centerPrefixWidths, visibleStartTarget)
  const visibleStartIndex = Math.max(0, Math.min(centerColumnCount, visibleStartFirstHidden - 1))

  const visibleEndTarget = Math.max(0, virtualScrollLeft + centerViewportWidth + horizontalBufferPx)
  const visibleEndFirstHidden = getGridColumnPrefixUpperBound(centerPrefixWidths, visibleEndTarget)
  const visibleEndIndex = Math.max(visibleStartIndex + 1, Math.min(centerColumnCount, visibleEndFirstHidden))

  const viewportStartTarget = Math.max(0, virtualScrollLeft)
  const viewportStartFirstHidden = getGridColumnPrefixUpperBound(centerPrefixWidths, viewportStartTarget)
  const viewportStartIndex = Math.max(0, Math.min(centerColumnCount, viewportStartFirstHidden - 1))

  const viewportEndTarget = Math.max(0, virtualScrollLeft + centerViewportWidth)
  const viewportEndFirstHidden = getGridColumnPrefixUpperBound(centerPrefixWidths, viewportEndTarget)
  const viewportEndIndex = Math.max(viewportStartIndex + 1, Math.min(centerColumnCount, viewportEndFirstHidden))

  const total = centerPrefixWidths[centerPrefixWidths.length - 1] || 0
  const paddingLeft = centerPrefixWidths[visibleStartIndex] || 0
  const paddingRight = Math.max(0, total - (centerPrefixWidths[visibleEndIndex] || 0))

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

export const buildGridVirtualRenderColumns = (
  pinnedLeftColumns: ColumnDef[],
  centerVisibleColumns: ColumnDef[],
  pinnedRightColumns: ColumnDef[],
  paddingLeft: number,
  paddingRight: number,
  getRenderColumnWidth: (column: ColumnDef) => number
): GridVirtualRenderColumnItem[] => {
  const items: GridVirtualRenderColumnItem[] = []

  pinnedLeftColumns.forEach((column) => {
    items.push({ key: getGridVirtualColumnKey(column), column, width: getRenderColumnWidth(column) })
  })

  if (paddingLeft > 0) {
    items.push({ key: '__center_left_spacer__', column: null, width: paddingLeft })
  }

  centerVisibleColumns.forEach((column) => {
    items.push({ key: getGridVirtualColumnKey(column), column, width: getRenderColumnWidth(column) })
  })

  if (paddingRight > 0) {
    items.push({ key: '__center_right_spacer__', column: null, width: paddingRight })
  }

  pinnedRightColumns.forEach((column) => {
    items.push({ key: getGridVirtualColumnKey(column), column, width: getRenderColumnWidth(column) })
  })

  return items
}

export const buildGridColumnOffsetMap = (
  columns: ColumnDef[],
  getRenderColumnWidth: (column: ColumnDef) => number,
  direction: 'left' | 'right'
): Map<string, number> => {
  const offsets = new Map<string, number>()
  let offset = 0

  if (direction === 'right') {
    for (let index = columns.length - 1; index >= 0; index -= 1) {
      const column = columns[index]
      offsets.set(column.field, offset)
      offset += getRenderColumnWidth(column)
    }
    return offsets
  }

  columns.forEach((column) => {
    offsets.set(column.field, offset)
    offset += getRenderColumnWidth(column)
  })
  return offsets
}

export const buildGridColumnLayout = (input: GridColumnLayoutInput): GridColumnLayout => {
  const {
    pinnedLeftColumns,
    centerColumns,
    pinnedRightColumns,
    renderColumns
  } = partitionGridColumns(input.visibleColumns)

  const centerPrefixWidths = buildGridColumnPrefixWidths(centerColumns, input.getRenderColumnWidth)
  const leftPinnedTotalWidth = pinnedLeftColumns.reduce((total, column) => {
    return total + input.getRenderColumnWidth(column)
  }, 0)
  const rightPinnedTotalWidth = pinnedRightColumns.reduce((total, column) => {
    return total + input.getRenderColumnWidth(column)
  }, 0)
  const centerViewportWidth = Math.max(1, input.bodyClientWidth - leftPinnedTotalWidth - rightPinnedTotalWidth)
  const virtualRange = getGridColumnVirtualRange(
    centerColumns.length,
    centerPrefixWidths,
    input.virtualScrollLeft,
    centerViewportWidth,
    input.horizontalBufferPx,
    input.columnVirtualEnabled
  )
  const centerVisibleColumns = input.columnVirtualEnabled
    ? centerColumns.slice(virtualRange.visibleStartIndex, virtualRange.visibleEndIndex)
    : centerColumns

  return {
    pinnedLeftColumns,
    centerColumns,
    pinnedRightColumns,
    renderColumns,
    centerPrefixWidths,
    leftPinnedTotalWidth,
    rightPinnedTotalWidth,
    centerViewportWidth,
    virtualRange,
    centerViewportColumnFieldSet: new Set(
      centerColumns
        .slice(virtualRange.viewportStartIndex, virtualRange.viewportEndIndex)
        .map(column => column.field)
    ),
    virtualRenderColumns: buildGridVirtualRenderColumns(
      pinnedLeftColumns,
      centerVisibleColumns,
      pinnedRightColumns,
      virtualRange.paddingLeft,
      virtualRange.paddingRight,
      input.getRenderColumnWidth
    ),
    estimatedTotalTableWidth: renderColumns.reduce((total, column) => {
      return total + input.getRenderColumnWidth(column)
    }, 0),
    pinnedLeftOffsetMap: buildGridColumnOffsetMap(pinnedLeftColumns, input.getRenderColumnWidth, 'left'),
    pinnedRightOffsetMap: buildGridColumnOffsetMap(pinnedRightColumns, input.getRenderColumnWidth, 'right')
  }
}
