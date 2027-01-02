import type {
  ColumnDef,
  FilterModelItem,
  GridConditionalFormatPreset,
  ServerSideSetFilterValueItem,
  SortDirection
} from '../types'
import type {
  FilterConditionOperator,
  TextFilterConditionItem,
  TextFilterConditionMode,
  TextFilterConditionRelation
} from '../pipeline/filter'
import { parseStrictNumber } from '../pipeline/number'
import { getGroupingMenuFieldLabel, isGroupTreeField, resolveMenuSourceField } from '../rows/grid-grouping-display'

export type GridHeaderMenuSetFilterSource = 'full' | 'loaded'
export type GridHeaderMenuTab = 'filter' | 'aggregate' | 'actions'
export type GridHeaderMenuFilterSubTab = 'condition' | 'set'
export type GridColumnFilterInputType = 'text' | 'number' | 'date'
export type GridHeaderMenuNumberRangeEdge = 'from' | 'to'

export type GridHeaderMenuAction =
  | 'sortAsc'
  | 'sortDesc'
  | 'clearSort'
  | 'toggleHide'
  | 'pinLeft'
  | 'pinRight'
  | 'unpin'
  | 'autoSize'
  | 'toggleGroup'
  | 'clearGroups'

export type GridHeaderActionMenuAction =
  | 'showFilter'
  | 'sortAsc'
  | 'sortDesc'
  | 'pinLeft'
  | 'pinRight'
  | 'unpin'
  | 'autoSize'
  | 'autoSizeAll'
  | 'conditionalDataBar'
  | 'conditionalColorScale'
  | 'conditionalIconSet'
  | 'conditionalClear'
  | 'toggleGroup'
  | 'clearGroups'
  | 'showColumns'
  | 'resetColumns'

export type GridHeaderColumnPinState = 'left' | 'right' | ''

export type GridHeaderMenuActionIntent =
  | { kind: 'sort'; direction: SortDirection }
  | { kind: 'clearSort' }
  | { kind: 'toggleColumnHidden' }
  | { kind: 'pinColumn'; pinned: GridHeaderColumnPinState }
  | { kind: 'autoSizeColumn' }
  | { kind: 'toggleGroupField'; requiresGrouping: true }
  | { kind: 'clearGroupFields'; requiresGrouping: true }

export type GridHeaderActionMenuActionIntent =
  | { kind: 'showFilterMenu' }
  | { kind: 'sort'; direction: SortDirection }
  | { kind: 'pinColumn'; pinned: GridHeaderColumnPinState }
  | { kind: 'autoSizeColumn' }
  | { kind: 'autoSizeAllColumns' }
  | { kind: 'setConditionalFormat'; preset: GridConditionalFormatPreset }
  | { kind: 'toggleGroupField'; requiresGrouping: true }
  | { kind: 'clearGroupFields'; requiresGrouping: true }
  | { kind: 'showColumnsPanel' }
  | { kind: 'resetColumns' }

export type GridHeaderActionMenuGlobalActionIntent = 'autoSizeAll' | 'showColumns' | 'resetColumns'

export interface GridHeaderActionMenuGlobalActionTargetInput {
  intent: GridHeaderActionMenuActionIntent
  canOpenColumnsPanel: boolean
}

export interface GridHeaderActionMenuConditionalFormatTargetInput {
  intent: GridHeaderActionMenuActionIntent
  field: string | null | undefined
  column: ColumnDef | null | undefined
  isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
}

export interface GridHeaderActionMenuConditionalFormatTarget {
  field: string
  preset: GridConditionalFormatPreset
}

export type GridHeaderActionMenuGlobalActionTarget = GridHeaderActionMenuGlobalActionIntent

export interface GridHeaderMenuColumnTargetInput {
  field: string | null | undefined
  columns: ColumnDef[]
}

export interface GridHeaderMenuOpenTabsInput {
  field: string | null | undefined
  column: ColumnDef
  defaultTab?: GridHeaderMenuTab
}

export interface GridHeaderMenuOpenTabs {
  activeTab: GridHeaderMenuTab
  filterSubTab: GridHeaderMenuFilterSubTab
}

export interface GridHeaderGroupActionLabelInput {
  field: string
  fieldLabel?: string
  rowGroupFields: string[]
}

export interface GridHeaderGroupMenuActionLabelInput {
  field: string | null | undefined
  columns: ColumnDef[]
  rowGroupFields: string[]
}

export interface GridHeaderMenuGroupingIntentInput {
  intent: GridHeaderMenuActionIntent | GridHeaderActionMenuActionIntent
  canShowGroupingItems: boolean
}

export interface GridHeaderActionMenuFilterTargetInput {
  intent: GridHeaderActionMenuActionIntent
  actionField: string
  sourceField: string
  columns: ColumnDef[]
}

export interface GridHeaderActionMenuFilterTarget {
  actionField: string
  sourceField: string
  column: ColumnDef
  filterSubTab: GridHeaderMenuFilterSubTab
}

export interface GridHeaderMenuColumnHiddenToggleInput {
  intent: GridHeaderMenuActionIntent
  field: string
  columns: ColumnDef[]
}

export interface GridHeaderMenuColumnHiddenToggle {
  field: string
  hidden: boolean
}

export interface GridHeaderMenuFieldActionTargetInput {
  intent: GridHeaderMenuActionIntent | GridHeaderActionMenuActionIntent
  field: string
}

export type GridHeaderMenuFieldActionTarget =
  | { kind: 'pinColumn'; field: string; pinned: GridHeaderColumnPinState }
  | { kind: 'autoSizeColumn'; field: string }

export interface GridHeaderMenuSortActionTargetInput {
  intent: GridHeaderMenuActionIntent | GridHeaderActionMenuActionIntent
  field: string
}

export type GridHeaderMenuSortActionTarget =
  | { kind: 'sort'; field: string; direction: SortDirection }
  | { kind: 'clearSort'; field: string }

export interface GridHeaderMenuGroupingActionTargetInput {
  intent: GridHeaderMenuActionIntent | GridHeaderActionMenuActionIntent
  field: string
  canShowGroupingItems: boolean
}

export type GridHeaderMenuGroupingActionTarget =
  | { kind: 'toggleGroupField'; field: string }
  | { kind: 'clearGroupFields' }

export interface GridGroupingUnavailableTextInput {
  treeData?: boolean
  masterDetail?: boolean
  rowModelType?: 'client' | 'server'
}

export interface GridHeaderMenuTextConditionState {
  relation: TextFilterConditionRelation
  conditions: TextFilterConditionItem[]
}

export interface GridHeaderMenuConditionState {
  operator: FilterConditionOperator
  primary: string
  secondary: string
}

export type GridSideBarConditionFilterState = GridHeaderMenuConditionState

export interface GridHeaderMenuSetFilterOption {
  value: string
  count: number
}

export interface GridColumnFilterInputValueInput {
  column: ColumnDef | null | undefined
  sourceField: string
  sourceColumn?: ColumnDef | null
  pendingInputMap?: Record<string, string>
  filterModel: FilterModelItem[]
}

export interface GridColumnFilterInputStateInput {
  column: ColumnDef | null | undefined
  columns: ColumnDef[]
  resolveSourceField: (field: string | null | undefined) => string
  pendingInputMap?: Record<string, string>
  filterModel: FilterModelItem[]
}

export interface GridColumnFilterInputState {
  sourceField: string
  sourceColumn: ColumnDef | null
  type: GridColumnFilterInputType
  placeholder: string
  value: string
  visible: boolean
}

export interface GridSideBarConditionStateInput {
  column: ColumnDef
  draftStateMap?: Record<string, GridSideBarConditionFilterState>
  filterModel: FilterModelItem[]
}

export interface GridSideBarConditionInputState extends GridSideBarConditionFilterState {
  inputType: GridColumnFilterInputType
  primaryPlaceholder: string
  secondaryPlaceholder: string
  conditionColumn: boolean
}

export interface GridHeaderMenuNumberRange {
  min: number
  max: number
}

export interface GridHeaderMenuNumberRangeInputResult {
  from: number
  to: number
}

export interface GridHeaderMenuNumberRangeDraftPatch {
  conditionOperator: FilterConditionOperator
  filterInput: string
  filterInputSecondary: string
}

export interface GridHeaderMenuNumberRangeRowsInput {
  rows: any[]
  field: string
}

export interface GridHeaderMenuSetFilterSelectionInput {
  optionValues: Iterable<string>
  selectedFromModel?: Set<string> | null
  currentSelection?: Set<string> | null
  mode?: 'initial' | 'sourceChange'
}

export interface GridHeaderMenuSetFilterValueSetInput {
  field: string
  filterModel: FilterModelItem[]
}

export interface GridHeaderMenuServerSetFilterLoadingInput {
  column: ColumnDef | null | undefined
  showSetFilter: boolean
  source: GridHeaderMenuSetFilterSource
  loadingField: string
}

export interface GridHeaderMenuSetFilterSourceSelectionInput {
  field: string
  optionValues: Iterable<string>
  filterModel: FilterModelItem[]
  currentSelection?: Set<string> | null
}

export interface GridHeaderMenuSetFilterSourceChangeInput {
  draftSelection?: Set<string> | null
  currentSource: GridHeaderMenuSetFilterSource
  nextSource: GridHeaderMenuSetFilterSource
  column: ColumnDef | null | undefined
  showSetFilter: boolean
  rowModelType?: 'client' | 'server'
  optionValues: Iterable<string>
  filterModel: FilterModelItem[]
  currentSelection?: Set<string> | null
}

export interface GridHeaderMenuSetFilterSourceChangePlan {
  source: GridHeaderMenuSetFilterSource
  field: string
  shouldLoadServerFullOptions: boolean
  selection: Set<string> | null
}

export interface GridHeaderMenuFilterDraftInput {
  column: ColumnDef
  numberCondition?: GridHeaderMenuConditionState
  dateCondition?: GridHeaderMenuConditionState
  textCondition?: GridHeaderMenuTextConditionState
  textInputValue?: string
  numberRange?: GridHeaderMenuNumberRange | null
}

export interface GridHeaderMenuFilterDraftState {
  conditionOperator: FilterConditionOperator
  filterInput: string
  filterInputSecondary: string
  textConditionRelation: TextFilterConditionRelation
  textConditionMode: TextFilterConditionMode
  textConditionInput: string
  filterSubTab?: GridHeaderMenuFilterSubTab
}

export interface GridHeaderMenuFilterApplyPlanInput {
  column: ColumnDef | null | undefined
  filterInput: string
  filterInputSecondary: string
  conditionOperator: FilterConditionOperator
  textConditionRelation: TextFilterConditionRelation
  textConditionMode: TextFilterConditionMode
  textConditionInput: string
}

export type GridHeaderMenuFilterPlan =
  | {
    kind: 'number' | 'date'
    field: string
    value: string
    operator: FilterConditionOperator
    secondary: string
  }
  | {
    kind: 'textConditions'
    field: string
    relation: TextFilterConditionRelation
    conditions: TextFilterConditionItem[]
  }

export interface GridHeaderMenuFilterClearPlanResult {
  draft: GridHeaderMenuFilterDraftState
  plan: GridHeaderMenuFilterPlan
}

export interface GridHeaderMenuPositionState {
  visible: boolean
  field: string
  x: number
  y: number
}

export interface GridHeaderMenuOpenStateInput {
  field: string
  x: number
  y: number
}

export const createClosedGridHeaderMenuState = (): GridHeaderMenuPositionState => ({
  visible: false,
  field: '',
  x: 0,
  y: 0
})

export const createOpenGridHeaderMenuState = (
  input: GridHeaderMenuOpenStateInput
): GridHeaderMenuPositionState => ({
  visible: true,
  field: input.field,
  x: input.x,
  y: input.y
})

export const createClosedGridHeaderActionMenuState = (): GridHeaderMenuPositionState => (
  createClosedGridHeaderMenuState()
)

export const createOpenGridHeaderActionMenuState = (
  input: GridHeaderMenuOpenStateInput
): GridHeaderMenuPositionState => (
  createOpenGridHeaderMenuState(input)
)

export const createClearedGridHeaderMenuFilterDraftState = (): GridHeaderMenuFilterDraftState => ({
  conditionOperator: 'eq',
  filterInput: '',
  filterInputSecondary: '',
  textConditionRelation: 'and',
  textConditionMode: 'fuzzy',
  textConditionInput: ''
})

export const updateGridHeaderMenuPositionState = (
  state: GridHeaderMenuPositionState,
  position: { x: number; y: number }
): GridHeaderMenuPositionState => {
  if (state.x === position.x && state.y === position.y) {
    return state
  }

  return {
    ...state,
    x: position.x,
    y: position.y
  }
}

export const buildGridHeaderMenuPositionStyle = (
  state: GridHeaderMenuPositionState
): Record<string, string> => ({
  left: `${state.x}px`,
  top: `${state.y}px`
})

export const updateGridColumnFilterPendingInputMap = (
  pendingInputMap: Record<string, string>,
  field: string,
  value: string
): Record<string, string> => {
  return {
    ...pendingInputMap,
    [field]: value
  }
}

export const clearGridColumnFilterPendingInputMap = (
  pendingInputMap: Record<string, string>,
  field: string
): Record<string, string> => {
  if (!Object.prototype.hasOwnProperty.call(pendingInputMap, field)) {
    return pendingInputMap
  }

  const next = { ...pendingInputMap }
  delete next[field]
  return next
}

export const updateGridSideBarConditionFilterStateMap = (
  draftStateMap: Record<string, GridSideBarConditionFilterState>,
  field: string,
  state: GridSideBarConditionFilterState
): Record<string, GridSideBarConditionFilterState> => {
  return {
    ...draftStateMap,
    [field]: {
      operator: state.operator,
      primary: state.primary,
      secondary: state.secondary
    }
  }
}

export const clearGridSideBarConditionFilterStateMap = (
  draftStateMap: Record<string, GridSideBarConditionFilterState>,
  field: string
): Record<string, GridSideBarConditionFilterState> => {
  if (!Object.prototype.hasOwnProperty.call(draftStateMap, field)) {
    return draftStateMap
  }

  const next = { ...draftStateMap }
  delete next[field]
  return next
}

export const resolveGridSideBarConditionOperatorChangeState = (
  current: GridSideBarConditionFilterState,
  operatorValue: string
): GridSideBarConditionFilterState => {
  const operator = normalizeGridHeaderMenuConditionOperator(operatorValue)
  return {
    operator,
    primary: current.primary,
    secondary: operator === 'between' ? current.secondary : ''
  }
}

export const resolveGridSideBarConditionPrimaryInputState = (
  current: GridSideBarConditionFilterState,
  value: string
): GridSideBarConditionFilterState => {
  return {
    operator: current.operator,
    primary: value,
    secondary: current.secondary
  }
}

export const resolveGridSideBarConditionSecondaryInputState = (
  current: GridSideBarConditionFilterState,
  value: string
): GridSideBarConditionFilterState => {
  return {
    operator: current.operator,
    primary: current.primary,
    secondary: value
  }
}

export const getGridSortIndicator = (
  direction: SortDirection | null | undefined
): string => {
  if (direction === 'asc') {
    return '↑'
  }
  if (direction === 'desc') {
    return '↓'
  }
  return ''
}

export const normalizeGridHeaderMenuConditionOperator = (value: any): FilterConditionOperator => {
  if (value === 'gt' || value === 'lt' || value === 'between') {
    return value
  }
  return 'eq'
}

const normalizeGridHeaderMenuNumberRange = (
  range: GridHeaderMenuNumberRange | null | undefined
): GridHeaderMenuNumberRange | null => {
  const min = Number(range?.min)
  const max = Number(range?.max)
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return null
  }
  return min <= max
    ? { min, max }
    : { min: max, max: min }
}

const clampGridHeaderMenuNumberRangeValue = (
  range: GridHeaderMenuNumberRange,
  value: number
): number => {
  return Math.max(range.min, Math.min(range.max, value))
}

export const getGridHeaderMenuDefaultSetFilterSource = (
  rowModelType: 'client' | 'server' | undefined
): GridHeaderMenuSetFilterSource => {
  return rowModelType === 'server' ? 'loaded' : 'full'
}

export const isGridSpecialColumn = (column: ColumnDef | null | undefined): boolean => {
  return !!column && (
    column.kind === 'rowNumber'
    || column.kind === 'selection'
    || column.kind === 'groupTree'
    || column.kind === 'treeToggle'
    || column.kind === 'detailToggle'
  )
}

export const isGridStructuralColumn = (column: ColumnDef | null | undefined): boolean => {
  return !!column && (
    column.kind === 'rowNumber'
    || column.kind === 'selection'
    || column.kind === 'treeToggle'
    || column.kind === 'detailToggle'
  )
}

export const isGridSortableHeaderColumn = (column: ColumnDef | null | undefined): boolean => {
  return !!column && !isGridStructuralColumn(column) && column.kind !== 'groupTree'
}

export const canOpenGridHeaderMenu = (column: ColumnDef | null | undefined): boolean => {
  return !!column && !isGridStructuralColumn(column)
}

export const canOpenGridHeaderActionMenu = (column: ColumnDef | null | undefined): boolean => {
  return !!column && !isGridStructuralColumn(column)
}

export const resolveGridHeaderMenuSourceColumn = (
  input: GridHeaderMenuColumnTargetInput
): ColumnDef | null => {
  const field = resolveMenuSourceField(input.field)
  if (!field) {
    return null
  }
  return input.columns.find(column => column.field === field) || null
}

export const resolveGridHeaderMenuRenderColumn = (
  input: GridHeaderMenuColumnTargetInput
): ColumnDef | null => {
  const field = String(input.field || '')
  if (!field) {
    return null
  }
  return input.columns.find(column => column.field === field) || null
}

export const isGridHeaderMenuGroupTreeTarget = (
  field: string | null | undefined
): boolean => isGroupTreeField(field)

export const canShowGridHeaderFilter = (
  column: ColumnDef | null | undefined,
  hasFilterSourceColumn: boolean
): boolean => {
  return !!column && !isGridStructuralColumn(column) && hasFilterSourceColumn
}

export const isGridHeaderMenuConditionFilterColumn = (
  column: ColumnDef | null | undefined
): boolean => {
  return !!column && column.filterable !== false && (column.type === 'number' || column.type === 'date')
}

export const isGridSideBarConditionFilterColumn = (
  column: ColumnDef | null | undefined
): boolean => {
  return !!column && (column.type === 'number' || column.type === 'date')
}

export const canShowGridHeaderMenuSetFilter = (
  column: ColumnDef | null | undefined
): boolean => {
  return !!column && column.filterable !== false && column.type !== 'number' && column.type !== 'date'
}

export const canShowGridHeaderMenuSetFilterSourceSwitch = (
  showSetFilter: boolean,
  rowModelType: 'client' | 'server' | undefined
): boolean => {
  return showSetFilter && rowModelType === 'server'
}

export const canShowGridHeaderMenuFilterTab = (
  column: ColumnDef | null | undefined,
  isGroupTreeTarget: boolean
): boolean => {
  return !isGroupTreeTarget && !!column && column.filterable !== false
}

export const canShowGridHeaderMenuFilterSubTabs = (
  showFilterTab: boolean,
  showSetFilter: boolean
): boolean => {
  return showFilterTab && showSetFilter
}

export const canShowGridHeaderMenuAggregateTab = (
  column: ColumnDef | null | undefined,
  isGroupTreeTarget: boolean
): boolean => {
  return !isGroupTreeTarget && !!column && !isGridSpecialColumn(column)
}

export const canShowGridHeaderMenuActionsTab = (
  column: ColumnDef | null | undefined
): boolean => {
  return !!column && !isGridStructuralColumn(column)
}

export const resolveGridHeaderMenuDefaultTab = (
  column: ColumnDef | null | undefined
): GridHeaderMenuTab => {
  if (column && column.filterable !== false) {
    return 'filter'
  }
  return 'actions'
}

export const resolveGridHeaderMenuDefaultFilterSubTab = (
  column: ColumnDef | null | undefined
): GridHeaderMenuFilterSubTab => {
  return column?.type === 'number' || column?.type === 'date' ? 'condition' : 'set'
}

export const resolveGridHeaderMenuOpenTabs = (
  input: GridHeaderMenuOpenTabsInput
): GridHeaderMenuOpenTabs => {
  return {
    activeTab: isGridHeaderMenuGroupTreeTarget(input.field)
      ? 'actions'
      : input.defaultTab || resolveGridHeaderMenuDefaultTab(input.column),
    filterSubTab: resolveGridHeaderMenuDefaultFilterSubTab(input.column)
  }
}

export const getGridHeaderGroupActionLabel = (
  input: GridHeaderGroupActionLabelInput
): string => {
  const field = String(input.field || '')
  if (!field) {
    return '按当前列分组'
  }

  const label = input.fieldLabel || field
  return input.rowGroupFields.includes(field)
    ? `取消按 ${label} 分组`
    : `按 ${label} 分组`
}

export const getGridHeaderGroupMenuActionLabel = (
  input: GridHeaderGroupMenuActionLabelInput
): string => {
  const field = resolveMenuSourceField(input.field)
  return getGridHeaderGroupActionLabel({
    field,
    fieldLabel: field ? getGroupingMenuFieldLabel(input.columns, field) : undefined,
    rowGroupFields: input.rowGroupFields
  })
}

export const getGridGroupingUnavailableText = (
  input: GridGroupingUnavailableTextInput
): string => {
  if (input.treeData) {
    return '树形数据模式下禁用列分组。'
  }
  if (input.masterDetail) {
    return '主从明细模式下禁用列分组。'
  }
  if (input.rowModelType === 'server') {
    return '服务端行模型暂不支持前端分组。'
  }
  return '当前模式不可用。'
}

export const resolveGridHeaderMenuActionIntent = (
  action: GridHeaderMenuAction
): GridHeaderMenuActionIntent => {
  if (action === 'sortAsc') {
    return { kind: 'sort', direction: 'asc' }
  }
  if (action === 'sortDesc') {
    return { kind: 'sort', direction: 'desc' }
  }
  if (action === 'clearSort') {
    return { kind: 'clearSort' }
  }
  if (action === 'toggleHide') {
    return { kind: 'toggleColumnHidden' }
  }
  if (action === 'pinLeft') {
    return { kind: 'pinColumn', pinned: 'left' }
  }
  if (action === 'pinRight') {
    return { kind: 'pinColumn', pinned: 'right' }
  }
  if (action === 'unpin') {
    return { kind: 'pinColumn', pinned: '' }
  }
  if (action === 'autoSize') {
    return { kind: 'autoSizeColumn' }
  }
  if (action === 'toggleGroup') {
    return { kind: 'toggleGroupField', requiresGrouping: true }
  }
  return { kind: 'clearGroupFields', requiresGrouping: true }
}

export const resolveGridHeaderActionMenuActionIntent = (
  action: GridHeaderActionMenuAction
): GridHeaderActionMenuActionIntent => {
  if (action === 'showFilter') {
    return { kind: 'showFilterMenu' }
  }
  if (action === 'sortAsc') {
    return { kind: 'sort', direction: 'asc' }
  }
  if (action === 'sortDesc') {
    return { kind: 'sort', direction: 'desc' }
  }
  if (action === 'pinLeft') {
    return { kind: 'pinColumn', pinned: 'left' }
  }
  if (action === 'pinRight') {
    return { kind: 'pinColumn', pinned: 'right' }
  }
  if (action === 'unpin') {
    return { kind: 'pinColumn', pinned: '' }
  }
  if (action === 'autoSize') {
    return { kind: 'autoSizeColumn' }
  }
  if (action === 'autoSizeAll') {
    return { kind: 'autoSizeAllColumns' }
  }
  if (action === 'conditionalDataBar') {
    return { kind: 'setConditionalFormat', preset: 'dataBar' }
  }
  if (action === 'conditionalColorScale') {
    return { kind: 'setConditionalFormat', preset: 'colorScale' }
  }
  if (action === 'conditionalIconSet') {
    return { kind: 'setConditionalFormat', preset: 'iconSet' }
  }
  if (action === 'conditionalClear') {
    return { kind: 'setConditionalFormat', preset: 'clear' }
  }
  if (action === 'toggleGroup') {
    return { kind: 'toggleGroupField', requiresGrouping: true }
  }
  if (action === 'clearGroups') {
    return { kind: 'clearGroupFields', requiresGrouping: true }
  }
  if (action === 'showColumns') {
    return { kind: 'showColumnsPanel' }
  }
  return { kind: 'resetColumns' }
}

export const canExecuteGridHeaderMenuGroupingIntent = (
  input: GridHeaderMenuGroupingIntentInput
): boolean => {
  if (!input.canShowGroupingItems) {
    return false
  }
  return input.intent.kind === 'toggleGroupField' || input.intent.kind === 'clearGroupFields'
}

export const resolveGridHeaderMenuGroupingActionTarget = (
  input: GridHeaderMenuGroupingActionTargetInput
): GridHeaderMenuGroupingActionTarget | null => {
  if (!canExecuteGridHeaderMenuGroupingIntent({
    intent: input.intent,
    canShowGroupingItems: input.canShowGroupingItems
  })) {
    return null
  }

  if (input.intent.kind === 'clearGroupFields') {
    return { kind: 'clearGroupFields' }
  }

  const field = String(input.field || '')
  if (!field) {
    return null
  }

  return {
    kind: 'toggleGroupField',
    field
  }
}

export const resolveGridHeaderActionMenuGlobalActionIntent = (
  intent: GridHeaderActionMenuActionIntent
): GridHeaderActionMenuGlobalActionIntent | null => {
  if (intent.kind === 'autoSizeAllColumns') {
    return 'autoSizeAll'
  }
  if (intent.kind === 'showColumnsPanel') {
    return 'showColumns'
  }
  if (intent.kind === 'resetColumns') {
    return 'resetColumns'
  }
  return null
}

export const resolveGridHeaderActionMenuGlobalActionTarget = (
  input: GridHeaderActionMenuGlobalActionTargetInput
): GridHeaderActionMenuGlobalActionTarget | null => {
  const intent = resolveGridHeaderActionMenuGlobalActionIntent(input.intent)
  if (intent === 'showColumns' && !input.canOpenColumnsPanel) {
    return null
  }
  return intent
}

export const canUseGridHeaderActionMenuConditionalFormat = (
  column: ColumnDef | null | undefined,
  isSpecialColumn: (column: ColumnDef | null | undefined) => boolean = () => false
): column is ColumnDef => {
  return !!column
    && column.type === 'number'
    && !isSpecialColumn(column)
    && column.kind !== 'groupTree'
}

export const resolveGridHeaderActionMenuConditionalFormatTarget = (
  input: GridHeaderActionMenuConditionalFormatTargetInput
): GridHeaderActionMenuConditionalFormatTarget | null => {
  if (input.intent.kind !== 'setConditionalFormat') {
    return null
  }
  if (!canUseGridHeaderActionMenuConditionalFormat(input.column, input.isSpecialColumn)) {
    return null
  }

  const field = String(input.field || input.column.field || '')
  if (!field) {
    return null
  }

  return {
    field,
    preset: input.intent.preset
  }
}

export const resolveGridHeaderActionMenuFilterTarget = (
  input: GridHeaderActionMenuFilterTargetInput
): GridHeaderActionMenuFilterTarget | null => {
  if (input.intent.kind !== 'showFilterMenu') {
    return null
  }

  const actionField = String(input.actionField || '')
  const sourceField = String(input.sourceField || '')
  if (!actionField || !sourceField) {
    return null
  }

  const column = input.columns.find(item => item.field === sourceField)
  if (!column || column.filterable === false) {
    return null
  }

  return {
    actionField,
    sourceField,
    column,
    filterSubTab: resolveGridHeaderMenuDefaultFilterSubTab(column)
  }
}

export const resolveGridHeaderMenuColumnHiddenToggle = (
  input: GridHeaderMenuColumnHiddenToggleInput
): GridHeaderMenuColumnHiddenToggle | null => {
  if (input.intent.kind !== 'toggleColumnHidden') {
    return null
  }

  const field = String(input.field || '')
  if (!field) {
    return null
  }

  const column = input.columns.find(item => item.field === field)
  if (!column) {
    return null
  }

  return {
    field,
    hidden: !column.hide
  }
}

export const resolveGridHeaderMenuSortActionTarget = (
  input: GridHeaderMenuSortActionTargetInput
): GridHeaderMenuSortActionTarget | null => {
  const field = String(input.field || '')
  if (!field) {
    return null
  }

  if (input.intent.kind === 'sort') {
    return {
      kind: 'sort',
      field,
      direction: input.intent.direction
    }
  }

  if (input.intent.kind === 'clearSort') {
    return {
      kind: 'clearSort',
      field
    }
  }

  return null
}

export const resolveGridHeaderMenuFieldActionTarget = (
  input: GridHeaderMenuFieldActionTargetInput
): GridHeaderMenuFieldActionTarget | null => {
  const field = String(input.field || '')
  if (!field) {
    return null
  }

  if (input.intent.kind === 'pinColumn') {
    return {
      kind: 'pinColumn',
      field,
      pinned: input.intent.pinned
    }
  }

  if (input.intent.kind === 'autoSizeColumn') {
    return {
      kind: 'autoSizeColumn',
      field
    }
  }

  return null
}

export const createEmptyGridHeaderMenuTextCondition = (): TextFilterConditionItem => ({
  mode: 'fuzzy',
  value: ''
})

export const normalizeGridHeaderMenuTextConditionInput = (
  value: string | null | undefined
): string => String(value ?? '')

export const normalizeGridHeaderMenuTextConditionModeInput = (
  mode: string | null | undefined
): TextFilterConditionMode => mode === 'exact' ? 'exact' : 'fuzzy'

export const splitGridHeaderMenuTextConditionInput = (value: string): string[] => {
  return String(value ?? '')
    .split(/\r?\n/)
    .map(item => item.trim())
    .filter(item => item !== '')
}

export const joinGridHeaderMenuTextConditionValues = (
  conditions: TextFilterConditionItem[]
): string => {
  return conditions
    .map(condition => String(condition?.value ?? '').trim())
    .filter(value => value !== '')
    .join('\n')
}

export const resolveGridHeaderMenuTextConditionMode = (
  conditions: TextFilterConditionItem[]
): TextFilterConditionMode => {
  const firstNonEmptyCondition = conditions.find((condition) => String(condition?.value ?? '').trim() !== '')
  return firstNonEmptyCondition?.mode === 'exact' ? 'exact' : 'fuzzy'
}

export const resolveGridHeaderMenuTextConditionState = (
  value: any
): GridHeaderMenuTextConditionState => {
  if (typeof value === 'string') {
    return {
      relation: 'and',
      conditions: [{ mode: 'fuzzy', value }]
    }
  }

  if (value && typeof value === 'object' && Array.isArray(value.conditions)) {
    const relation = value.relation === 'or' ? 'or' : 'and'
    const conditions = value.conditions
      .map((condition: any) => ({
        mode: condition?.mode === 'exact' ? 'exact' : 'fuzzy',
        value: String(condition?.value ?? '')
      }))
      .filter((condition: TextFilterConditionItem) => condition.value.trim() !== '')

    return {
      relation,
      conditions: conditions.length > 0 ? conditions : [createEmptyGridHeaderMenuTextCondition()]
    }
  }

  return {
    relation: 'and',
    conditions: [createEmptyGridHeaderMenuTextCondition()]
  }
}

export const getGridHeaderMenuTextConditionPlaceholder = (
  basePlaceholder: string
): string => {
  return `${basePlaceholder || '筛选'}，一行一个值`
}

export const getGridColumnFilterInputType = (
  column: ColumnDef | null | undefined
): GridColumnFilterInputType => {
  if (column?.type === 'number') {
    return 'number'
  }
  if (column?.type === 'date') {
    return 'date'
  }
  return 'text'
}

export const getGridColumnFilterPlaceholder = (
  column: ColumnDef | null | undefined
): string => {
  if (column?.type === 'number') {
    return '筛选数值'
  }
  if (column?.type === 'date') {
    return '筛选日期'
  }
  return '筛选'
}

export const getGridTextFilterInputValue = (
  value: any
): string => {
  if (typeof value === 'string') {
    return value
  }

  if (value && typeof value === 'object' && Array.isArray(value.conditions)) {
    const first = value.conditions.find((condition: any) => String(condition?.value ?? '').trim() !== '')
    return String(first?.value ?? '')
  }

  return ''
}

export const getGridColumnFilterInputValue = (
  input: GridColumnFilterInputValueInput
): string => {
  const sourceField = String(input.sourceField || '')
  if (!sourceField) {
    return ''
  }

  if (input.pendingInputMap && Object.prototype.hasOwnProperty.call(input.pendingInputMap, sourceField)) {
    return input.pendingInputMap[sourceField]
  }

  const sourceColumn = input.sourceColumn || input.column
  const sourceType = sourceColumn?.type

  if (sourceType === 'number') {
    const item = input.filterModel.find(filter => filter.field === sourceField && filter.type === 'number')
    return resolveGridHeaderMenuNumberConditionState(item?.value).primary
  }

  if (sourceType === 'date') {
    const item = input.filterModel.find(filter => filter.field === sourceField && filter.type === 'date')
    return resolveGridHeaderMenuDateConditionState(item?.value).primary
  }

  const item = input.filterModel.find(filter => filter.field === sourceField && filter.type === 'text')
  return getGridTextFilterInputValue(item?.value)
}

export const resolveGridColumnFilterInputState = (
  input: GridColumnFilterInputStateInput
): GridColumnFilterInputState => {
  const sourceField = input.resolveSourceField(input.column?.field)
  const sourceColumn = sourceField
    ? input.columns.find(column => column.field === sourceField) || null
    : null
  const resolvedColumn = sourceColumn || input.column || null
  const visible = canShowGridHeaderFilter(input.column, !!sourceColumn)

  return {
    sourceField,
    sourceColumn,
    type: getGridColumnFilterInputType(resolvedColumn),
    placeholder: getGridColumnFilterPlaceholder(resolvedColumn),
    value: getGridColumnFilterInputValue({
      column: input.column,
      sourceField,
      sourceColumn: resolvedColumn,
      pendingInputMap: input.pendingInputMap,
      filterModel: input.filterModel
    }),
    visible
  }
}

export const resolveGridSideBarConditionFilterState = (
  input: GridSideBarConditionStateInput
): GridSideBarConditionInputState => {
  const draftState = input.draftStateMap?.[input.column.field]
  const columnType = input.column.type
  const resolvedState = draftState || (() => {
    if (columnType === 'number') {
      const item = input.filterModel.find(filter => filter.field === input.column.field && filter.type === 'number')
      return resolveGridHeaderMenuNumberConditionState(item?.value)
    }
    if (columnType === 'date') {
      const item = input.filterModel.find(filter => filter.field === input.column.field && filter.type === 'date')
      return resolveGridHeaderMenuDateConditionState(item?.value)
    }
    return { operator: 'eq' as FilterConditionOperator, primary: '', secondary: '' }
  })()

  return {
    operator: resolvedState.operator,
    primary: resolvedState.primary,
    secondary: resolvedState.secondary,
    inputType: getGridColumnFilterInputType(input.column),
    primaryPlaceholder: getGridSideBarConditionInputPlaceholder(columnType, resolvedState.operator, false),
    secondaryPlaceholder: getGridSideBarConditionInputPlaceholder(columnType, resolvedState.operator, true),
    conditionColumn: isGridSideBarConditionFilterColumn(input.column)
  }
}

export const resolveGridHeaderMenuFilterDraftState = (
  input: GridHeaderMenuFilterDraftInput
): GridHeaderMenuFilterDraftState => {
  const columnType = input.column.type

  if (columnType === 'number') {
    const condition = input.numberCondition || { operator: 'eq', primary: '', secondary: '' }
    const range = normalizeGridHeaderMenuNumberRange(input.numberRange)
    const conditionOperator = condition.operator === 'eq' && range ? 'between' : condition.operator
    return {
      conditionOperator,
      filterInput: condition.primary || (range ? String(range.min) : ''),
      filterInputSecondary: condition.secondary || (range && conditionOperator === 'between' ? String(range.max) : ''),
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: '',
      filterSubTab: 'condition'
    }
  }

  if (columnType === 'date') {
    const condition = input.dateCondition || { operator: 'eq', primary: '', secondary: '' }
    return {
      conditionOperator: condition.operator,
      filterInput: condition.primary,
      filterInputSecondary: condition.secondary,
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: '',
      filterSubTab: 'condition'
    }
  }

  const textCondition = input.textCondition || {
    relation: 'and' as TextFilterConditionRelation,
    conditions: [createEmptyGridHeaderMenuTextCondition()]
  }
  return {
    conditionOperator: 'eq',
    filterInput: String(input.textInputValue ?? ''),
    filterInputSecondary: '',
    textConditionRelation: textCondition.relation,
    textConditionMode: resolveGridHeaderMenuTextConditionMode(textCondition.conditions),
    textConditionInput: joinGridHeaderMenuTextConditionValues(textCondition.conditions)
  }
}

export const resolveGridHeaderMenuFilterApplyPlan = (
  input: GridHeaderMenuFilterApplyPlanInput
): GridHeaderMenuFilterPlan | null => {
  const field = String(input.column?.field || '')
  if (!field) {
    return null
  }

  if (input.column?.type === 'number' || input.column?.type === 'date') {
    return {
      kind: input.column.type,
      field,
      value: input.filterInput,
      operator: input.conditionOperator,
      secondary: input.filterInputSecondary
    }
  }

  return {
    kind: 'textConditions',
    field,
    relation: input.textConditionRelation,
    conditions: splitGridHeaderMenuTextConditionInput(input.textConditionInput).map(value => ({
      mode: input.textConditionMode,
      value
    }))
  }
}

export const resolveGridHeaderMenuFilterClearPlan = (
  column: ColumnDef | null | undefined
): GridHeaderMenuFilterClearPlanResult | null => {
  const draft = createClearedGridHeaderMenuFilterDraftState()
  const plan = resolveGridHeaderMenuFilterApplyPlan({
    column,
    filterInput: draft.filterInput,
    filterInputSecondary: draft.filterInputSecondary,
    conditionOperator: draft.conditionOperator,
    textConditionRelation: draft.textConditionRelation,
    textConditionMode: draft.textConditionMode,
    textConditionInput: draft.textConditionInput
  })
  return plan ? { draft, plan } : null
}

export const resolveGridHeaderMenuNumberConditionState = (
  value: any
): GridHeaderMenuConditionState => {
  if (value === undefined) {
    return { operator: 'eq', primary: '', secondary: '' }
  }

  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? { operator: 'eq', primary: String(value), secondary: '' }
      : { operator: 'eq', primary: '', secondary: '' }
  }

  if (!value || typeof value !== 'object') {
    return { operator: 'eq', primary: '', secondary: '' }
  }

  const operator = normalizeGridHeaderMenuConditionOperator(value.operator)
  if (operator === 'between') {
    const fromRaw = value.from ?? value.min
    const toRaw = value.to ?? value.max
    const fromValue = Number(fromRaw)
    const toValue = Number(toRaw)
    return {
      operator,
      primary: Number.isFinite(fromValue) ? String(fromValue) : '',
      secondary: Number.isFinite(toValue) ? String(toValue) : ''
    }
  }

  const rawValue = operator === 'eq'
    ? (value.value ?? value.eq)
    : value.value
  const numeric = Number(rawValue)
  return {
    operator,
    primary: Number.isFinite(numeric) ? String(numeric) : '',
    secondary: ''
  }
}

export const resolveGridHeaderMenuDateConditionState = (
  value: any
): GridHeaderMenuConditionState => {
  if (value === undefined) {
    return { operator: 'eq', primary: '', secondary: '' }
  }

  if (typeof value === 'string') {
    return { operator: 'eq', primary: value, secondary: '' }
  }

  if (!value || typeof value !== 'object') {
    return { operator: 'eq', primary: '', secondary: '' }
  }

  const operator = normalizeGridHeaderMenuConditionOperator(value.operator)
  if (operator === 'between') {
    return {
      operator,
      primary: String(value.from ?? ''),
      secondary: String(value.to ?? '')
    }
  }

  const rawValue = operator === 'eq'
    ? (value.value ?? value.eq)
    : value.value

  return {
    operator,
    primary: String(rawValue ?? ''),
    secondary: ''
  }
}

export const getGridHeaderMenuConditionInputPlaceholder = (
  columnType: ColumnDef['type'] | undefined,
  operator: FilterConditionOperator,
  secondary = false
): string => {
  if (secondary) {
    return columnType === 'number' ? '结束数值' : '结束日期'
  }

  if (operator === 'between') {
    return columnType === 'number' ? '起始数值' : '起始日期'
  }

  return columnType === 'number' ? '数值' : '日期'
}

export const getGridSideBarConditionInputPlaceholder = (
  columnType: ColumnDef['type'] | undefined,
  operator: FilterConditionOperator,
  secondary = false
): string => {
  return getGridHeaderMenuConditionInputPlaceholder(columnType, operator, secondary)
}

export const getGridHeaderMenuNumberRangeText = (
  range: GridHeaderMenuNumberRange | null | undefined
): string => {
  const normalizedRange = normalizeGridHeaderMenuNumberRange(range)
  if (!normalizedRange) {
    return '无可用数值'
  }
  return `${normalizedRange.min} - ${normalizedRange.max}`
}

export const getGridHeaderMenuNumberRangeFromRows = (
  input: GridHeaderMenuNumberRangeRowsInput
): GridHeaderMenuNumberRange | null => {
  const field = String(input.field || '')
  if (!field) {
    return null
  }

  let min = Infinity
  let max = -Infinity
  for (const row of input.rows) {
    const value = parseStrictNumber(row?.[field])
    if (value === null) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  return min === Infinity ? null : { min, max }
}

export const getGridHeaderMenuNumberRangeStep = (
  range: GridHeaderMenuNumberRange | null | undefined
): number => {
  const normalizedRange = normalizeGridHeaderMenuNumberRange(range)
  if (!normalizedRange) {
    return 1
  }

  const distance = Math.abs(normalizedRange.max - normalizedRange.min)
  if (distance > 0 && distance < 1) {
    return 0.01
  }
  return 1
}

export const getGridHeaderMenuNumberRangeEdgeValue = (
  range: GridHeaderMenuNumberRange | null | undefined,
  value: string,
  fallbackEdge: GridHeaderMenuNumberRangeEdge
): number => {
  const normalizedRange = normalizeGridHeaderMenuNumberRange(range)
  if (!normalizedRange) {
    return 0
  }

  const numeric = Number(value)
  if (Number.isFinite(numeric)) {
    return clampGridHeaderMenuNumberRangeValue(normalizedRange, numeric)
  }

  return fallbackEdge === 'from' ? normalizedRange.min : normalizedRange.max
}

export const resolveGridHeaderMenuNumberRangeInput = (
  range: GridHeaderMenuNumberRange | null | undefined,
  edge: GridHeaderMenuNumberRangeEdge,
  value: string,
  currentFrom: number,
  currentTo: number
): GridHeaderMenuNumberRangeInputResult | null => {
  const normalizedRange = normalizeGridHeaderMenuNumberRange(range)
  if (!normalizedRange) {
    return null
  }

  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return null
  }

  let from = edge === 'from' ? numeric : currentFrom
  let to = edge === 'to' ? numeric : currentTo
  from = clampGridHeaderMenuNumberRangeValue(normalizedRange, from)
  to = clampGridHeaderMenuNumberRangeValue(normalizedRange, to)
  if (from > to) {
    const swapped = from
    from = to
    to = swapped
  }

  return { from, to }
}

export const resolveGridHeaderMenuNumberRangeDraftPatch = (
  range: GridHeaderMenuNumberRange | null | undefined,
  edge: GridHeaderMenuNumberRangeEdge,
  value: string,
  currentFrom: number,
  currentTo: number
): GridHeaderMenuNumberRangeDraftPatch | null => {
  const next = resolveGridHeaderMenuNumberRangeInput(range, edge, value, currentFrom, currentTo)
  if (!next) {
    return null
  }

  return {
    conditionOperator: 'between',
    filterInput: String(next.from),
    filterInputSecondary: String(next.to)
  }
}

export const normalizeGridHeaderMenuSetFilterValueItem = (
  item: any
): GridHeaderMenuSetFilterOption | null => {
  if (typeof item === 'string' || typeof item === 'number' || item === null) {
    return {
      value: String(item ?? ''),
      count: 0
    }
  }

  if (!item || typeof item !== 'object') {
    return null
  }

  const normalized = item as ServerSideSetFilterValueItem
  const rawValue = normalized.value
  if (!(typeof rawValue === 'string' || typeof rawValue === 'number' || rawValue === null)) {
    return null
  }

  const parsedCount = Number(normalized.count)
  return {
    value: String(rawValue ?? ''),
    count: Number.isFinite(parsedCount) && parsedCount >= 0 ? parsedCount : 0
  }
}

export const formatGridHeaderMenuSetFilterOptionLabel = (
  value: string
): string => {
  return value === '' ? '(空值)' : value
}

const optionCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const sortedOptions = (counts: Map<string, number>): GridHeaderMenuSetFilterOption[] =>
  Array.from(counts, ([value, count]) => ({ value, count }))
    .sort((left, right) => optionCollator.compare(left.value, right.value))

export const buildGridHeaderMenuSetFilterOptionsFromRows = (
  rows: any[],
  field: string
): GridHeaderMenuSetFilterOption[] => {
  if (!field) {
    return []
  }

  const counts = new Map<string, number>()
  rows.forEach((row) => {
    const value = String(row?.[field] ?? '')
    counts.set(value, (counts.get(value) || 0) + 1)
  })

  return sortedOptions(counts)
}

export const getGridHeaderMenuSetFilterOptionValues = (
  options: GridHeaderMenuSetFilterOption[]
): string[] => {
  return options.map(option => option.value)
}

export const createGridHeaderMenuSetFilterSelectionFromOptions = (
  options: GridHeaderMenuSetFilterOption[]
): Set<string> => {
  return new Set(getGridHeaderMenuSetFilterOptionValues(options))
}

export const getGridHeaderMenuSetFilterValueSet = (
  input: GridHeaderMenuSetFilterValueSetInput
): Set<string> | null => {
  const field = String(input.field || '')
  if (!field) {
    return null
  }

  const item = input.filterModel.find(filter => filter.field === field && filter.type === 'set')
  if (!item || !Array.isArray(item.value)) {
    return null
  }

  return new Set(
    item.value.map(value => String(value ?? ''))
  )
}

export const isGridHeaderMenuServerSetFilterLoading = (
  input: GridHeaderMenuServerSetFilterLoadingInput
): boolean => {
  return !!input.column
    && input.showSetFilter
    && input.source === 'full'
    && input.loadingField === input.column.field
}

export const filterGridHeaderMenuSetFilterOptions = (
  options: GridHeaderMenuSetFilterOption[],
  query: string
): GridHeaderMenuSetFilterOption[] => {
  const normalizedQuery = String(query ?? '').trim().toLowerCase()
  if (!normalizedQuery) {
    return options
  }
  return options.filter(option => option.value.toLowerCase().includes(normalizedQuery))
}

export const isGridHeaderMenuSetFilterAllChecked = (
  visibleOptions: GridHeaderMenuSetFilterOption[],
  selectedValues: Set<string>
): boolean => {
  if (visibleOptions.length === 0) {
    return false
  }

  return visibleOptions.every(option => selectedValues.has(option.value))
}

export const toggleGridHeaderMenuSetFilterValue = (
  selectedValues: Set<string>,
  value: string,
  checked: boolean
): Set<string> => {
  const next = new Set(selectedValues)
  if (checked) {
    next.add(value)
  } else {
    next.delete(value)
  }
  return next
}

export const toggleGridHeaderMenuSetFilterVisibleValues = (
  selectedValues: Set<string>,
  visibleOptions: GridHeaderMenuSetFilterOption[],
  checked: boolean
): Set<string> => {
  if (!checked) {
    const visibleValues = new Set(visibleOptions.map(option => option.value))
    return new Set(
      [...selectedValues].filter(value => !visibleValues.has(value))
    )
  }

  const next = new Set(selectedValues)
  visibleOptions.forEach((option) => {
    next.add(option.value)
  })
  return next
}

export const invertGridHeaderMenuSetFilterVisibleValues = (
  selectedValues: Set<string>,
  visibleOptions: GridHeaderMenuSetFilterOption[]
): Set<string> => {
  const next = new Set(selectedValues)
  visibleOptions.forEach((option) => {
    if (next.has(option.value)) {
      next.delete(option.value)
    } else {
      next.add(option.value)
    }
  })
  return next
}

export const resolveGridHeaderMenuSetFilterSelection = (
  input: GridHeaderMenuSetFilterSelectionInput
): Set<string> => {
  const optionSet = new Set(input.optionValues)

  if (input.selectedFromModel) {
    return new Set(
      [...input.selectedFromModel].filter(value => optionSet.has(value))
    )
  }

  if (input.mode !== 'sourceChange') {
    return optionSet
  }

  if (!input.currentSelection || input.currentSelection.size === 0) {
    return optionSet
  }

  return new Set(
    [...input.currentSelection].filter(value => optionSet.has(value))
  )
}

export const resolveGridHeaderMenuSetFilterSourceSelection = (
  input: GridHeaderMenuSetFilterSourceSelectionInput
): Set<string> => {
  return resolveGridHeaderMenuSetFilterSelection({
    optionValues: input.optionValues,
    selectedFromModel: getGridHeaderMenuSetFilterValueSet({
      field: input.field,
      filterModel: input.filterModel
    }),
    currentSelection: input.currentSelection,
    mode: 'sourceChange'
  })
}

export const resolveGridHeaderMenuSetFilterSourceChangePlan = (
  input: GridHeaderMenuSetFilterSourceChangeInput
): GridHeaderMenuSetFilterSourceChangePlan | null => {
  if (input.currentSource === input.nextSource) {
    return null
  }

  const field = String(input.column?.field || '')
  if (!field || !input.showSetFilter) {
    return {
      source: input.nextSource,
      field: '',
      shouldLoadServerFullOptions: false,
      selection: null
    }
  }

  return {
    source: input.nextSource,
    field,
    shouldLoadServerFullOptions: input.rowModelType === 'server' && input.nextSource === 'full',
    selection: input.draftSelection
      ? resolveGridHeaderMenuSetFilterSelection({ optionValues: input.optionValues, selectedFromModel: input.draftSelection })
      : resolveGridHeaderMenuSetFilterSourceSelection({
        field,
        optionValues: input.optionValues,
        filterModel: input.filterModel,
        currentSelection: input.currentSelection
      })
  }
}

export const buildGridHeaderMenuSetFilterOptionsFromItems = (
  items: any[]
): GridHeaderMenuSetFilterOption[] => {
  const merged = new Map<string, number>()

  items.forEach((item) => {
    const normalized = normalizeGridHeaderMenuSetFilterValueItem(item)
    if (!normalized) {
      return
    }
    merged.set(normalized.value, (merged.get(normalized.value) || 0) + normalized.count)
  })

  return sortedOptions(merged)
}
