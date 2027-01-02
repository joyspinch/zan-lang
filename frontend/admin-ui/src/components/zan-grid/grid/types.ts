import type { Component } from 'vue'

export type SortDirection = 'asc' | 'desc'
export type AggFunc = 'sum' | 'avg' | 'count' | 'min' | 'max' | 'custom'

export interface PivotValueColumnDef {
  field: string
  header?: string
  aggFunc: Exclude<AggFunc, 'custom'>
}

export interface SortModelItem {
  field: string
  sort: SortDirection
}

export type FilterType = 'text' | 'number' | 'date' | 'set'

export interface FilterModelItem {
  field: string
  type: FilterType
  value: any
}

export interface ServerSideGetRowsParams {
  startRow: number
  endRow: number
  sortModel: SortModelItem[]
  filterModel: FilterModelItem[]
  quickFilterText: string
  includeSummary?: boolean
  summaryFields?: Array<{ field: string; aggFunc: AggFunc }>
}

export interface ServerSideGetRowsResult {
  rows: any[]
  totalRows?: number
  summary?: Record<string, string | number | null>
  summaryScope?: 'full' | 'loaded'
}

export interface ServerSideSetFilterValueItem {
  value: string | number | null
  count?: number
}

export interface ServerSideGetSetFilterValuesParams {
  field: string
  filterModel: FilterModelItem[]
  quickFilterText: string
}

export type ServerSideGetSetFilterValuesResult = Array<
  string | number | null | ServerSideSetFilterValueItem
>

export interface ServerSideUpdateRowParams {
  rowId: string | number
  data: Record<string, any>
  row?: any
}

export interface ServerSideRemoveRowParams {
  rowId: string | number
  row?: any
}

export interface ServerSideAddRowParams {
  data: any
  index?: number
}

export interface ServerSideRefreshOptions {
  resetViewport?: boolean
}

export interface ServerSideDatasource {
  getRows: (
    params: ServerSideGetRowsParams
  ) => Promise<ServerSideGetRowsResult> | ServerSideGetRowsResult
  getSetFilterValues?: (
    params: ServerSideGetSetFilterValuesParams
  ) => Promise<ServerSideGetSetFilterValuesResult> | ServerSideGetSetFilterValuesResult
  updateRow?: (
    params: ServerSideUpdateRowParams
  ) => Promise<void> | void
  removeRow?: (
    params: ServerSideRemoveRowParams
  ) => Promise<void> | void
  addRow?: (
    params: ServerSideAddRowParams
  ) => Promise<void> | void
}

export type ConditionalFormatType = 'dataBar' | 'colorScale' | 'iconSet'
export type GridConditionalFormatPreset = ConditionalFormatType | 'clear'
export type ConditionalFormatDataBarMode = 'percentOfTotal' | 'percentOfMax'
export type ConditionalFormatIconSetVariant = 'arrows' | 'trafficLights' | 'signalBars'

export interface ConditionalFormatValueStats {
  min: number
  max: number
  sum: number
  maxAbs: number
  sumAbs: number
}

export interface DataBarConditionalFormat {
  type: 'dataBar'
  mode?: ConditionalFormatDataBarMode
  color?: string
  negativeColor?: string
}

export interface ColorScaleConditionalFormat {
  type: 'colorScale'
  minColor?: string
  midColor?: string
  maxColor?: string
}

export interface IconSetConditionalFormat {
  type: 'iconSet'
  variant?: ConditionalFormatIconSetVariant
  lowThreshold?: number
  highThreshold?: number
}

export type ColumnConditionalFormat =
  | DataBarConditionalFormat
  | ColorScaleConditionalFormat
  | IconSetConditionalFormat

export type ColumnConditionalFormatConfig = ColumnConditionalFormat | ColumnConditionalFormat[]
export type GridSparklineType = 'line' | 'area' | 'bar'

export interface GridSparklineOptions {
  enabled?: boolean
  type?: GridSparklineType
  width?: number
  height?: number
  color?: string
  fillColor?: string
  negativeColor?: string
  strokeWidth?: number
  showLastValue?: boolean
}

export type ColumnKind = 'data' | 'rowNumber' | 'selection' | 'groupTree' | 'treeToggle' | 'detailToggle'

export interface CellSpanParams {
  value: any
  row: any
  column: ColumnDef
  rowId: string | number
  rowIndex: number
  colIndex: number
}

export interface GridCellRange {
  startRowIndex: number
  endRowIndex: number
  startField: string
  endField: string
}

export interface GridFlashCellsParams {
  rowIds?: Array<string | number>
  columns?: string[]
  flashDuration?: number
  fadeDuration?: number
}

export interface ColumnDef {
  field: string
  header?: string
  // Top-down header group path. Example: ['Metrics', 'Financial'].
  headerGroup?: string | string[]
  kind?: ColumnKind
  width?: number
  hide?: boolean
  pinned?: 'left' | 'right'
  sortable?: boolean
  filterable?: boolean
  editable?: boolean
  type?: 'text' | 'number' | 'date'
  aggFunc?: AggFunc
  aggFormula?: string
  formatter?: (value: any, row: any) => string
  cellRenderer?: Component
  cellRendererDeferOnScroll?: boolean
  cellRendererViewportOnly?: boolean
  cellRendererScrollFallback?: (params: CellRendererParams) => string | number | null | undefined
  cellRendererProps?: Record<string, any> | ((params: CellRendererParams) => Record<string, any>)
  cellEditor?: Component
  cellEditorProps?: Record<string, any> | ((params: CellEditorParams) => Record<string, any>)
  valueParser?: (value: any, row: any, column: ColumnDef) => any
  colSpan?: (params: CellSpanParams) => number
  rowSpan?: (params: CellSpanParams) => number
  conditionalFormat?: ColumnConditionalFormatConfig
  sparkline?: boolean | GridSparklineOptions
}

export interface HeaderGroupExportCell {
  label: string
  colSpan: number
}

export interface MasterDetailColumnDef {
  field: string
  header?: string
  width?: number
  formatter?: (value: any, detail: any, parentRow: any) => string
}

export interface CellRendererParams {
  value: any
  formattedValue: any
  row: any
  column: ColumnDef
  rowId: string | number
  rowIndex: number
}

export interface CellEditorParams extends CellRendererParams {
  commit: (value: any) => void
  cancel: () => void
}

export interface GridSelectionSnapshot {
  selectedRowIds: Array<string | number>
}

export type GridToolPanelKey = 'columns' | 'filters' | 'groups' | 'aggregates'
export type GridExportKey = 'csv' | 'excel'
export type GridStatusPanelKey = 'rowCount' | 'selectedRows' | 'page' | 'numericSummary'

export interface GridToolbarConfig {
  enabled?: boolean
  panels?: GridToolPanelKey[]
  exports?: GridExportKey[]
  compact?: boolean
}

export interface GridSideBarConfig {
  enabled?: boolean
  panels?: GridToolPanelKey[]
  defaultPanel?: GridToolPanelKey
}

export interface GridStatusBarConfig {
  enabled?: boolean
  panels?: GridStatusPanelKey[]
}

export interface GridPaginationConfig {
  enabled?: boolean
  pageSize?: number
  pageSizeOptions?: number[]
}

export interface GridRowDragOptions {
  enabled?: boolean
  managed?: boolean
  showHandle?: boolean
}

export type GridAdvancedFilterRelation = 'and' | 'or'
export type GridAdvancedFilterOperator =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEquals'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'blank'
  | 'notBlank'

export interface GridAdvancedFilterCondition {
  field: string
  operator: GridAdvancedFilterOperator
  value?: any
  valueTo?: any
}

export interface GridAdvancedFilterGroup {
  relation: GridAdvancedFilterRelation
  conditions: Array<GridAdvancedFilterCondition | GridAdvancedFilterGroup>
}

export type GridAdvancedFilterModel = GridAdvancedFilterGroup | null

export interface GridEditChange {
  rowId: string | number
  field: string
  oldValue: any
  newValue: any
}

export interface GridBatchEditResult {
  committed: boolean
  changeCount: number
  changes: GridEditChange[]
}

export type GridColumnLayout = Pick<ColumnDef, 'field' | 'width' | 'hide' | 'pinned'>

export interface GridState {
  columns: Array<Pick<ColumnDef, 'field' | 'width' | 'hide' | 'pinned' | 'aggFunc' | 'aggFormula' | 'conditionalFormat'>>
  sortModel: SortModelItem[]
  filterModel: FilterModelItem[]
  advancedFilterModel?: GridAdvancedFilterModel
  quickFilterText: string
  rowGroupFields?: string[]
  pivotFields?: string[]
  collapsedGroupKeys?: string[]
  expandedTreeRowIds?: Array<string | number>
  expandedDetailRowIds?: Array<string | number>
  sideBar?: {
    visible: boolean
    activePanel: GridToolPanelKey | null
  }
  batchEditActive?: boolean
  selection: GridSelectionSnapshot
}

export interface CsvExportOptions {
  filename?: string
  includeHiddenColumns?: boolean
  includeColumnGroups?: boolean
}

export interface ExcelExportOptions {
  filename?: string
  includeHiddenColumns?: boolean
  includeColumnGroups?: boolean
  freezeHeader?: boolean
  applyBasicStyles?: boolean
}

export interface GridFindMatch {
  rowId: string | number
  field: string
}

export interface GridSelectedRangeDataColumn {
  field: string
  header?: string
  type?: ColumnDef['type']
}

export interface GridSelectedRangeData {
  columns: GridSelectedRangeDataColumn[]
  rows: any[]
  fieldOrder: string[]
}

export interface GridPivotChartData {
  columns: GridSelectedRangeDataColumn[]
  rows: any[]
}

export interface GridContextMenuContext {
  row: any | null
  rowId: string | number | null
  field: string | null
  column: ColumnDef | null
  selectedRangeData: GridSelectedRangeData | null
}

export interface GridCustomContextMenuItem {
  key: string
  label?: string
  disabled?: boolean
  shortcut?: string
  type?: 'item' | 'separator'
  action?:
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
  children?: GridCustomContextMenuItem[]
}

export type GridRangeChartType = 'bar' | 'line' | 'area' | 'combo'

export interface GridRangeChartOptions {
  enabled?: boolean
  title?: string
  chartTypes?: GridRangeChartType[]
  defaultType?: GridRangeChartType
  layerArea?: string | string[]
  layerOffset?: string | string[]
}

export interface GridRowDataTransaction {
  add?: any[]
  addIndex?: number
  update?: any[]
  remove?: Array<any | string | number>
}

export interface GridRowTransactionResult {
  add: any[]
  update: any[]
  remove: any[]
}

export interface GridApi {
  setRows: (rows: any[]) => void
  getRows: () => any[]
  getSelectedRowCount: () => number
  updateRow: (rowId: string | number, data: any) => void
  removeRow: (rowId: string | number) => void
  addRow: (data: any, index?: number) => void
  applyTransaction: (transaction: GridRowDataTransaction) => GridRowTransactionResult
  applyTransactionAsync: (
    transaction: GridRowDataTransaction,
    callback?: (result: GridRowTransactionResult) => void
  ) => void
  flushAsyncTransactions: () => GridRowTransactionResult
  flashCells: (params?: GridFlashCellsParams) => void
  getCellRanges: () => GridCellRange[]
  addCellRange: (range: GridCellRange) => void
  clearRangeSelection: () => void
  refreshServerData: (options?: ServerSideRefreshOptions) => void
  setColumnOrder: (orderedFields: string[]) => void
  setColumnWidth: (field: string, width: number) => void
  getSelectedRows: () => any[]
  setSelectedRows: (rows: any[]) => void
  setSortModel: (model: SortModelItem[]) => void
  setFilterModel: (model: FilterModelItem[]) => void
  setAdvancedFilterModel: (model: GridAdvancedFilterModel) => void
  getAdvancedFilterModel: () => GridAdvancedFilterModel
  undoLastEdit: () => boolean
  redoLastEdit: () => boolean
  startBatchEdit: () => void
  commitBatchEdit: () => GridBatchEditResult
  rollbackBatchEdit: () => GridBatchEditResult
  refreshCells: () => void
  setQuickFilter: (text: string) => void
  setRowGroupFields: (fields: string[]) => void
  setPivotFields: (fields: string[]) => void
  exportCsv: (options?: CsvExportOptions | string) => string
  exportExcel: (options?: ExcelExportOptions | string) => void | Promise<void>
  getState: () => GridState
  applyState: (state: Partial<GridState> | null | undefined) => void
  find: (text: string, direction?: 1 | -1) => GridFindMatch | null
  getSelectedRangeData: () => GridSelectedRangeData | null
  getPivotChartData: () => GridPivotChartData | null
  expandTreeRow: (rowId: string | number) => void
  collapseTreeRow: (rowId: string | number) => void
  toggleTreeRow: (rowId: string | number) => void
  expandDetailRow: (rowId: string | number) => void
  collapseDetailRow: (rowId: string | number) => void
  toggleDetailRow: (rowId: string | number) => void
}

export interface GridProps {
  columns: ColumnDef[]
  columnLayout?: GridColumnLayout[]
  rows: any[]
  pinnedTopRowData?: any[]
  pinnedBottomRowData?: any[]
  asyncTransactionWaitMillis?: number
  enableCellChangeFlash?: boolean
  rowSelection?: 'single' | 'multiple' | boolean
  quickFilterText?: string
  advancedFilterModel?: GridAdvancedFilterModel
  batchEdit?: boolean
  pagination?: GridPaginationConfig
  rowGroupFields?: string[]
  pivotFields?: string[]
  groupIncludeFooter?: boolean
  showRowNumbers?: boolean
  showHeaderFilters?: boolean
  rowNumberOffset?: number
  treeData?: boolean
  treeChildrenField?: string
  treeExpandDefault?: boolean
  masterDetail?: boolean
  detailField?: string
  detailColumns?: MasterDetailColumnDef[]
  detailRowHeight?: number
  height?: string | number
  rowHeight?: number
  deferCellRenderersOnScroll?: boolean
  limitCellRenderersToViewport?: boolean
  getRowId?: (row: any) => string | number
  rowModelType?: 'client' | 'server'
  serverDatasource?: ServerSideDatasource
  serverBlockSize?: number
  serverRowCount?: number
  toolbar?: boolean | GridToolbarConfig
  sideBar?: boolean | GridSideBarConfig
  statusBar?: boolean | GridStatusBarConfig
  rowDrag?: boolean | GridRowDragOptions
  customContextMenuItems?: (context: GridContextMenuContext) => GridCustomContextMenuItem[]
  customContextMenuMode?: 'append' | 'replace'
  onCustomContextMenuItemClick?: (key: string, context: GridContextMenuContext) => void
}

export interface GridEmits {
  columnLayoutChange: [layout: GridColumnLayout[]]
  rowClick: [data: any, event: MouseEvent]
  cellClick: [data: any, column: ColumnDef, event: MouseEvent]
  selectionChange: [selectedRows: any[]]
  rangeSelectionChange: []
  sortChange: [sortModel: SortModelItem[]]
  filterChange: [filterModel: FilterModelItem[]]
  batchEditCommit: [result: GridBatchEditResult]
  batchEditRollback: [result: GridBatchEditResult]
  updateRows: [rows: any[]]
}
