import { describe, expect, it } from 'vitest'
import type { ColumnDef } from '../types'
import {
  canExecuteGridHeaderMenuGroupingIntent,
  canOpenGridHeaderActionMenu,
  canOpenGridHeaderMenu,
  canShowGridHeaderFilter,
  canShowGridHeaderMenuActionsTab,
  canShowGridHeaderMenuAggregateTab,
  canShowGridHeaderMenuFilterSubTabs,
  canShowGridHeaderMenuFilterTab,
  canShowGridHeaderMenuSetFilter,
  canShowGridHeaderMenuSetFilterSourceSwitch,
  buildGridHeaderMenuPositionStyle,
  buildGridHeaderMenuSetFilterOptionsFromItems,
  buildGridHeaderMenuSetFilterOptionsFromRows,
  clearGridColumnFilterPendingInputMap,
  clearGridSideBarConditionFilterStateMap,
  createClearedGridHeaderMenuFilterDraftState,
  createClosedGridHeaderActionMenuState,
  createClosedGridHeaderMenuState,
  createGridHeaderMenuSetFilterSelectionFromOptions,
  createOpenGridHeaderActionMenuState,
  createOpenGridHeaderMenuState,
  createEmptyGridHeaderMenuTextCondition,
  filterGridHeaderMenuSetFilterOptions,
  formatGridHeaderMenuSetFilterOptionLabel,
  getGridColumnFilterInputType,
  getGridColumnFilterInputValue,
  getGridColumnFilterPlaceholder,
  getGridGroupingUnavailableText,
  getGridHeaderGroupActionLabel,
  getGridHeaderGroupMenuActionLabel,
  getGridHeaderMenuConditionInputPlaceholder,
  getGridHeaderMenuNumberRangeEdgeValue,
  getGridHeaderMenuNumberRangeFromRows,
  getGridHeaderMenuNumberRangeStep,
  getGridHeaderMenuNumberRangeText,
  getGridHeaderMenuTextConditionPlaceholder,
  getGridHeaderMenuSetFilterOptionValues,
  getGridHeaderMenuSetFilterValueSet,
  getGridSideBarConditionInputPlaceholder,
  getGridSortIndicator,
  getGridTextFilterInputValue,
  invertGridHeaderMenuSetFilterVisibleValues,
  isGridHeaderMenuSetFilterAllChecked,
  isGridHeaderMenuServerSetFilterLoading,
  getGridHeaderMenuDefaultSetFilterSource,
  isGridHeaderMenuConditionFilterColumn,
  isGridHeaderMenuGroupTreeTarget,
  isGridSortableHeaderColumn,
  isGridSpecialColumn,
  isGridStructuralColumn,
  normalizeGridHeaderMenuSetFilterValueItem,
  normalizeGridHeaderMenuConditionOperator,
  normalizeGridHeaderMenuTextConditionInput,
  normalizeGridHeaderMenuTextConditionModeInput,
  resolveGridHeaderActionMenuConditionalFormatTarget,
  resolveGridHeaderActionMenuFilterTarget,
  resolveGridHeaderActionMenuGlobalActionIntent,
  resolveGridHeaderActionMenuGlobalActionTarget,
  resolveGridHeaderActionMenuActionIntent,
  resolveGridHeaderMenuActionIntent,
  resolveGridHeaderMenuColumnHiddenToggle,
  resolveGridHeaderMenuDefaultFilterSubTab,
  resolveGridHeaderMenuDefaultTab,
  resolveGridHeaderMenuDateConditionState,
  resolveGridHeaderMenuFieldActionTarget,
  resolveGridHeaderMenuFilterApplyPlan,
  resolveGridHeaderMenuFilterClearPlan,
  resolveGridHeaderMenuFilterDraftState,
  resolveGridHeaderMenuGroupingActionTarget,
  resolveGridHeaderMenuRenderColumn,
  resolveGridHeaderMenuSourceColumn,
  resolveGridHeaderMenuNumberConditionState,
  resolveGridHeaderMenuOpenTabs,
  resolveGridHeaderMenuNumberRangeDraftPatch,
  resolveGridHeaderMenuNumberRangeInput,
  resolveGridHeaderMenuSortActionTarget,
  resolveGridHeaderMenuSetFilterSelection,
  resolveGridHeaderMenuSetFilterSourceChangePlan,
  resolveGridHeaderMenuSetFilterSourceSelection,
  resolveGridColumnFilterInputState,
  resolveGridSideBarConditionOperatorChangeState,
  resolveGridSideBarConditionFilterState,
  resolveGridSideBarConditionPrimaryInputState,
  resolveGridSideBarConditionSecondaryInputState,
  resolveGridHeaderMenuTextConditionMode,
  resolveGridHeaderMenuTextConditionState,
  joinGridHeaderMenuTextConditionValues,
  splitGridHeaderMenuTextConditionInput,
  toggleGridHeaderMenuSetFilterValue,
  toggleGridHeaderMenuSetFilterVisibleValues,
  updateGridColumnFilterPendingInputMap,
  updateGridHeaderMenuPositionState,
  updateGridSideBarConditionFilterStateMap
} from './gridHeaderMenu'

const textColumn: ColumnDef = {
  field: 'name',
  header: '名称'
}

const numberColumn: ColumnDef = {
  field: 'amount',
  header: '金额',
  type: 'number'
}

describe('grid header menu', () => {
  it('scans large numeric columns without treating missing values as zero', () => {
    const rows = Array(200000).fill({ amount: 15 })
    rows.push(...[null, '', '  ', true, false, '12', 37].map(amount => ({ amount })))
    expect(getGridHeaderMenuNumberRangeFromRows({ rows, field: 'amount' })).toEqual({ min: 12, max: 37 })
  })

  it('counts duplicate options and sorts numbered labels naturally', () => {
    const rows = ['客户 10', '客户 2', '客户 2'].map(name => ({ name }))
    expect(buildGridHeaderMenuSetFilterOptionsFromRows(rows, 'name')).toEqual([
      { value: '客户 2', count: 2 }, { value: '客户 10', count: 1 }
    ])
  })

  it('creates closed header menu states without shared references', () => {
    const headerMenu = createClosedGridHeaderMenuState()
    const headerActionMenu = createClosedGridHeaderActionMenuState()

    expect(headerMenu).toEqual({
      visible: false,
      field: '',
      x: 0,
      y: 0
    })
    expect(headerActionMenu).toEqual(headerMenu)
    expect(createClosedGridHeaderMenuState()).not.toBe(headerMenu)
    expect(createClosedGridHeaderActionMenuState()).not.toBe(headerActionMenu)
  })

  it('creates open header menu states from resolved positions', () => {
    const input = { field: 'name', x: 20, y: 40 }

    expect(createOpenGridHeaderMenuState(input)).toEqual({
      visible: true,
      field: 'name',
      x: 20,
      y: 40
    })
    expect(createOpenGridHeaderActionMenuState(input)).toEqual({
      visible: true,
      field: 'name',
      x: 20,
      y: 40
    })
    expect(createOpenGridHeaderActionMenuState(input)).not.toBe(createOpenGridHeaderMenuState(input))
  })

  it('updates header menu coordinates immutably only when changed', () => {
    const state = createOpenGridHeaderMenuState({ field: 'name', x: 20, y: 40 })

    expect(updateGridHeaderMenuPositionState(state, { x: 20, y: 40 })).toBe(state)
    expect(updateGridHeaderMenuPositionState(state, { x: 24, y: 48 })).toEqual({
      visible: true,
      field: 'name',
      x: 24,
      y: 48
    })
  })

  it('builds header menu position styles', () => {
    expect(buildGridHeaderMenuPositionStyle(createOpenGridHeaderMenuState({
      field: 'name',
      x: 20,
      y: 40
    }))).toEqual({
      left: '20px',
      top: '40px'
    })
  })

  it('creates cleared header menu filter draft state', () => {
    expect(createClearedGridHeaderMenuFilterDraftState()).toEqual({
      conditionOperator: 'eq',
      filterInput: '',
      filterInputSecondary: '',
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: ''
    })
    expect(createClearedGridHeaderMenuFilterDraftState()).not.toBe(createClearedGridHeaderMenuFilterDraftState())
  })

  it('normalizes condition operators and default server set filter source', () => {
    expect(normalizeGridHeaderMenuConditionOperator('gt')).toBe('gt')
    expect(normalizeGridHeaderMenuConditionOperator('between')).toBe('between')
    expect(normalizeGridHeaderMenuConditionOperator('invalid')).toBe('eq')
    expect(getGridHeaderMenuDefaultSetFilterSource('server')).toBe('loaded')
    expect(getGridHeaderMenuDefaultSetFilterSource('client')).toBe('full')
    expect(getGridHeaderMenuDefaultSetFilterSource(undefined)).toBe('full')
  })

  it('updates filter draft maps immutably', () => {
    const pending = { name: 'old' }
    const nextPending = updateGridColumnFilterPendingInputMap(pending, 'amount', '12')
    expect(nextPending).toEqual({ name: 'old', amount: '12' })
    expect(pending).toEqual({ name: 'old' })
    expect(clearGridColumnFilterPendingInputMap(nextPending, 'amount')).toEqual({ name: 'old' })
    expect(clearGridColumnFilterPendingInputMap(pending, 'missing')).toBe(pending)

    const sidebar = {
      amount: { operator: 'gt' as const, primary: '10', secondary: '' }
    }
    const nextSidebar = updateGridSideBarConditionFilterStateMap(sidebar, 'createdAt', {
      operator: 'lt',
      primary: '2026-01-01',
      secondary: ''
    })
    expect(nextSidebar).toEqual({
      amount: { operator: 'gt', primary: '10', secondary: '' },
      createdAt: { operator: 'lt', primary: '2026-01-01', secondary: '' }
    })
    expect(sidebar).toEqual({ amount: { operator: 'gt', primary: '10', secondary: '' } })
    expect(clearGridSideBarConditionFilterStateMap(nextSidebar, 'createdAt')).toEqual(sidebar)
    expect(clearGridSideBarConditionFilterStateMap(sidebar, 'missing')).toBe(sidebar)
  })

  it('resolves sidebar condition draft changes', () => {
    const current = { operator: 'between' as const, primary: '10', secondary: '20' }

    expect(resolveGridSideBarConditionOperatorChangeState(current, 'gt')).toEqual({
      operator: 'gt',
      primary: '10',
      secondary: ''
    })
    expect(resolveGridSideBarConditionOperatorChangeState(current, 'between')).toEqual(current)
    expect(resolveGridSideBarConditionPrimaryInputState(current, '12')).toEqual({
      operator: 'between',
      primary: '12',
      secondary: '20'
    })
    expect(resolveGridSideBarConditionSecondaryInputState(current, '24')).toEqual({
      operator: 'between',
      primary: '10',
      secondary: '24'
    })
  })

  it('classifies structural and special columns without hiding group tree actions', () => {
    const rowNumberColumn: ColumnDef = { field: '__rowNumber', kind: 'rowNumber' }
    const groupTreeColumn: ColumnDef = { field: '__group', kind: 'groupTree' }

    expect(isGridSpecialColumn(rowNumberColumn)).toBe(true)
    expect(isGridStructuralColumn(rowNumberColumn)).toBe(true)
    expect(isGridSpecialColumn(groupTreeColumn)).toBe(true)
    expect(isGridStructuralColumn(groupTreeColumn)).toBe(false)
    expect(canOpenGridHeaderMenu(groupTreeColumn)).toBe(true)
    expect(canOpenGridHeaderActionMenu(groupTreeColumn)).toBe(true)
    expect(isGridSortableHeaderColumn(groupTreeColumn)).toBe(false)
    expect(isGridSortableHeaderColumn(textColumn)).toBe(true)
  })

  it('resolves header menu target columns from source and render fields', () => {
    const groupTreeColumn: ColumnDef = { field: '__group_tree__:amount', kind: 'groupTree' }
    const columns = [textColumn, numberColumn, groupTreeColumn]

    expect(resolveGridHeaderMenuSourceColumn({
      field: '__group_tree__:amount',
      columns
    })).toBe(numberColumn)
    expect(resolveGridHeaderMenuSourceColumn({
      field: 'name',
      columns
    })).toBe(textColumn)
    expect(resolveGridHeaderMenuSourceColumn({
      field: '',
      columns
    })).toBeNull()
    expect(resolveGridHeaderMenuSourceColumn({
      field: '__group_tree__:missing',
      columns
    })).toBeNull()
    expect(resolveGridHeaderMenuRenderColumn({
      field: '__group_tree__:amount',
      columns
    })).toBe(groupTreeColumn)
    expect(resolveGridHeaderMenuRenderColumn({
      field: '',
      columns
    })).toBeNull()
    expect(isGridHeaderMenuGroupTreeTarget('__group_tree__:amount')).toBe(true)
    expect(isGridHeaderMenuGroupTreeTarget('amount')).toBe(false)
  })

  it('resolves header filter visibility and default tabs', () => {
    expect(canShowGridHeaderFilter(textColumn, true)).toBe(true)
    expect(canShowGridHeaderFilter(textColumn, false)).toBe(false)
    expect(isGridHeaderMenuConditionFilterColumn(numberColumn)).toBe(true)
    expect(isGridHeaderMenuConditionFilterColumn(textColumn)).toBe(false)
    expect(canShowGridHeaderMenuSetFilter(textColumn)).toBe(true)
    expect(canShowGridHeaderMenuSetFilter(numberColumn)).toBe(false)
    expect(canShowGridHeaderMenuSetFilterSourceSwitch(true, 'server')).toBe(true)
    expect(canShowGridHeaderMenuSetFilterSourceSwitch(true, 'client')).toBe(false)
    expect(resolveGridHeaderMenuDefaultTab(textColumn)).toBe('filter')
    expect(resolveGridHeaderMenuDefaultTab({ ...textColumn, filterable: false })).toBe('actions')
    expect(resolveGridHeaderMenuDefaultFilterSubTab(textColumn)).toBe('set')
    expect(resolveGridHeaderMenuDefaultFilterSubTab(numberColumn)).toBe('condition')
    expect(resolveGridHeaderMenuOpenTabs({
      field: 'name',
      column: textColumn
    })).toEqual({
      activeTab: 'filter',
      filterSubTab: 'set'
    })
    expect(resolveGridHeaderMenuOpenTabs({
      field: 'name',
      column: textColumn,
      defaultTab: 'aggregate'
    })).toEqual({
      activeTab: 'aggregate',
      filterSubTab: 'set'
    })
    expect(resolveGridHeaderMenuOpenTabs({
      field: '__group_tree__:amount',
      column: numberColumn,
      defaultTab: 'filter'
    })).toEqual({
      activeTab: 'actions',
      filterSubTab: 'condition'
    })
  })

  it('resolves header menu tab visibility from column state', () => {
    expect(canShowGridHeaderMenuFilterTab(textColumn, false)).toBe(true)
    expect(canShowGridHeaderMenuFilterTab(textColumn, true)).toBe(false)
    expect(canShowGridHeaderMenuFilterSubTabs(true, true)).toBe(true)
    expect(canShowGridHeaderMenuFilterSubTabs(true, false)).toBe(false)
    expect(canShowGridHeaderMenuAggregateTab(textColumn, false)).toBe(true)
    expect(canShowGridHeaderMenuAggregateTab({ field: '__select', kind: 'selection' }, false)).toBe(false)
    expect(canShowGridHeaderMenuActionsTab(textColumn)).toBe(true)
    expect(canShowGridHeaderMenuActionsTab({ field: '__toggle', kind: 'treeToggle' })).toBe(false)
  })

  it('builds grouping action labels and disabled reasons', () => {
    expect(getGridHeaderGroupActionLabel({
      field: '',
      rowGroupFields: []
    })).toBe('按当前列分组')
    expect(getGridHeaderGroupActionLabel({
      field: 'country',
      fieldLabel: '国家',
      rowGroupFields: []
    })).toBe('按 国家 分组')
    expect(getGridHeaderGroupActionLabel({
      field: 'country',
      fieldLabel: '国家',
      rowGroupFields: ['country']
    })).toBe('取消按 国家 分组')
    expect(getGridHeaderGroupMenuActionLabel({
      field: '__group_tree__:amount',
      columns: [textColumn, numberColumn],
      rowGroupFields: []
    })).toBe('按 金额 分组')
    expect(getGridHeaderGroupMenuActionLabel({
      field: 'amount',
      columns: [textColumn, numberColumn],
      rowGroupFields: ['amount']
    })).toBe('取消按 金额 分组')
    expect(getGridHeaderGroupMenuActionLabel({
      field: '',
      columns: [textColumn, numberColumn],
      rowGroupFields: []
    })).toBe('按当前列分组')

    expect(getGridGroupingUnavailableText({ treeData: true, rowModelType: 'client' })).toBe('树形数据模式下禁用列分组。')
    expect(getGridGroupingUnavailableText({ masterDetail: true, rowModelType: 'client' })).toBe('主从明细模式下禁用列分组。')
    expect(getGridGroupingUnavailableText({ rowModelType: 'server' })).toBe('服务端行模型暂不支持前端分组。')
    expect(getGridGroupingUnavailableText({ rowModelType: 'client' })).toBe('当前模式不可用。')
  })

  it('maps header menu actions to executable intents', () => {
    expect(resolveGridHeaderMenuActionIntent('sortAsc')).toEqual({ kind: 'sort', direction: 'asc' })
    expect(resolveGridHeaderMenuActionIntent('sortDesc')).toEqual({ kind: 'sort', direction: 'desc' })
    expect(resolveGridHeaderMenuActionIntent('clearSort')).toEqual({ kind: 'clearSort' })
    expect(resolveGridHeaderMenuActionIntent('toggleHide')).toEqual({ kind: 'toggleColumnHidden' })
    expect(resolveGridHeaderMenuActionIntent('pinLeft')).toEqual({ kind: 'pinColumn', pinned: 'left' })
    expect(resolveGridHeaderMenuActionIntent('pinRight')).toEqual({ kind: 'pinColumn', pinned: 'right' })
    expect(resolveGridHeaderMenuActionIntent('unpin')).toEqual({ kind: 'pinColumn', pinned: '' })
    expect(resolveGridHeaderMenuActionIntent('autoSize')).toEqual({ kind: 'autoSizeColumn' })
    expect(resolveGridHeaderMenuActionIntent('toggleGroup')).toEqual({ kind: 'toggleGroupField', requiresGrouping: true })
    expect(resolveGridHeaderMenuActionIntent('clearGroups')).toEqual({ kind: 'clearGroupFields', requiresGrouping: true })
  })

  it('maps header action menu actions to executable intents', () => {
    expect(resolveGridHeaderActionMenuActionIntent('showFilter')).toEqual({ kind: 'showFilterMenu' })
    expect(resolveGridHeaderActionMenuActionIntent('sortAsc')).toEqual({ kind: 'sort', direction: 'asc' })
    expect(resolveGridHeaderActionMenuActionIntent('sortDesc')).toEqual({ kind: 'sort', direction: 'desc' })
    expect(resolveGridHeaderActionMenuActionIntent('pinLeft')).toEqual({ kind: 'pinColumn', pinned: 'left' })
    expect(resolveGridHeaderActionMenuActionIntent('pinRight')).toEqual({ kind: 'pinColumn', pinned: 'right' })
    expect(resolveGridHeaderActionMenuActionIntent('unpin')).toEqual({ kind: 'pinColumn', pinned: '' })
    expect(resolveGridHeaderActionMenuActionIntent('autoSize')).toEqual({ kind: 'autoSizeColumn' })
    expect(resolveGridHeaderActionMenuActionIntent('autoSizeAll')).toEqual({ kind: 'autoSizeAllColumns' })
    expect(resolveGridHeaderActionMenuActionIntent('conditionalDataBar')).toEqual({ kind: 'setConditionalFormat', preset: 'dataBar' })
    expect(resolveGridHeaderActionMenuActionIntent('conditionalColorScale')).toEqual({ kind: 'setConditionalFormat', preset: 'colorScale' })
    expect(resolveGridHeaderActionMenuActionIntent('conditionalIconSet')).toEqual({ kind: 'setConditionalFormat', preset: 'iconSet' })
    expect(resolveGridHeaderActionMenuActionIntent('conditionalClear')).toEqual({ kind: 'setConditionalFormat', preset: 'clear' })
    expect(resolveGridHeaderActionMenuActionIntent('toggleGroup')).toEqual({ kind: 'toggleGroupField', requiresGrouping: true })
    expect(resolveGridHeaderActionMenuActionIntent('clearGroups')).toEqual({ kind: 'clearGroupFields', requiresGrouping: true })
    expect(resolveGridHeaderActionMenuActionIntent('showColumns')).toEqual({ kind: 'showColumnsPanel' })
    expect(resolveGridHeaderActionMenuActionIntent('resetColumns')).toEqual({ kind: 'resetColumns' })
  })

  it('allows only grouping intents when grouping menu items are available', () => {
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderMenuActionIntent('toggleGroup'),
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderMenuActionIntent('clearGroups'),
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderActionMenuActionIntent('toggleGroup'),
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderActionMenuActionIntent('clearGroups'),
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      canShowGroupingItems: true
    })).toBe(false)
    expect(canExecuteGridHeaderMenuGroupingIntent({
      intent: resolveGridHeaderMenuActionIntent('toggleGroup'),
      canShowGroupingItems: false
    })).toBe(false)
  })

  it('resolves header menu grouping action targets without executing side effects', () => {
    expect(resolveGridHeaderMenuGroupingActionTarget({
      intent: resolveGridHeaderMenuActionIntent('toggleGroup'),
      field: 'country',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'toggleGroupField',
      field: 'country'
    })
    expect(resolveGridHeaderMenuGroupingActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('clearGroups'),
      field: 'country',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'clearGroupFields'
    })
    expect(resolveGridHeaderMenuGroupingActionTarget({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      field: 'country',
      canShowGroupingItems: true
    })).toBeNull()
    expect(resolveGridHeaderMenuGroupingActionTarget({
      intent: resolveGridHeaderMenuActionIntent('toggleGroup'),
      field: 'country',
      canShowGroupingItems: false
    })).toBeNull()
    expect(resolveGridHeaderMenuGroupingActionTarget({
      intent: resolveGridHeaderMenuActionIntent('toggleGroup'),
      field: '',
      canShowGroupingItems: true
    })).toBeNull()
  })

  it('maps header action menu global intents without executing side effects', () => {
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('autoSizeAll')
    )).toBe('autoSizeAll')
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('showColumns')
    )).toBe('showColumns')
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('resetColumns')
    )).toBe('resetColumns')
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('autoSize')
    )).toBeNull()
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('showFilter')
    )).toBeNull()
    expect(resolveGridHeaderActionMenuGlobalActionIntent(
      resolveGridHeaderActionMenuActionIntent('conditionalDataBar')
    )).toBeNull()
    expect(resolveGridHeaderActionMenuGlobalActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('showColumns'),
      canOpenColumnsPanel: true
    })).toBe('showColumns')
    expect(resolveGridHeaderActionMenuGlobalActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('showColumns'),
      canOpenColumnsPanel: false
    })).toBeNull()
    expect(resolveGridHeaderActionMenuGlobalActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('autoSizeAll'),
      canOpenColumnsPanel: false
    })).toBe('autoSizeAll')
    expect(resolveGridHeaderActionMenuGlobalActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('resetColumns'),
      canOpenColumnsPanel: false
    })).toBe('resetColumns')
    expect(resolveGridHeaderActionMenuGlobalActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('autoSize'),
      canOpenColumnsPanel: true
    })).toBeNull()
  })

  it('resolves header action menu conditional format targets only for numeric data columns', () => {
    expect(resolveGridHeaderActionMenuConditionalFormatTarget({
      intent: resolveGridHeaderActionMenuActionIntent('conditionalDataBar'),
      field: 'score',
      column: { field: 'score', type: 'number' }
    })).toEqual({
      field: 'score',
      preset: 'dataBar'
    })
    expect(resolveGridHeaderActionMenuConditionalFormatTarget({
      intent: resolveGridHeaderActionMenuActionIntent('conditionalClear'),
      field: '',
      column: { field: 'total', type: 'number' }
    })).toEqual({
      field: 'total',
      preset: 'clear'
    })
    expect(resolveGridHeaderActionMenuConditionalFormatTarget({
      intent: resolveGridHeaderActionMenuActionIntent('conditionalDataBar'),
      field: 'name',
      column: { field: 'name', type: 'text' }
    })).toBeNull()
    expect(resolveGridHeaderActionMenuConditionalFormatTarget({
      intent: resolveGridHeaderActionMenuActionIntent('sortAsc'),
      field: 'score',
      column: { field: 'score', type: 'number' }
    })).toBeNull()
  })

  it('resolves header action menu filter targets without opening menus', () => {
    const intent = resolveGridHeaderActionMenuActionIntent('showFilter')

    expect(resolveGridHeaderActionMenuFilterTarget({
      intent,
      actionField: '__group_tree__:amount',
      sourceField: 'amount',
      columns: [textColumn, numberColumn]
    })).toMatchObject({
      actionField: '__group_tree__:amount',
      sourceField: 'amount',
      column: numberColumn,
      filterSubTab: 'condition'
    })
    expect(resolveGridHeaderActionMenuFilterTarget({
      intent,
      actionField: 'name',
      sourceField: 'name',
      columns: [textColumn, numberColumn]
    })).toMatchObject({
      actionField: 'name',
      sourceField: 'name',
      column: textColumn,
      filterSubTab: 'set'
    })
    expect(resolveGridHeaderActionMenuFilterTarget({
      intent,
      actionField: 'name',
      sourceField: 'name',
      columns: [{ ...textColumn, filterable: false }]
    })).toBeNull()
    expect(resolveGridHeaderActionMenuFilterTarget({
      intent,
      actionField: 'missing',
      sourceField: 'missing',
      columns: [textColumn]
    })).toBeNull()
    expect(resolveGridHeaderActionMenuFilterTarget({
      intent: resolveGridHeaderActionMenuActionIntent('sortAsc'),
      actionField: 'name',
      sourceField: 'name',
      columns: [textColumn]
    })).toBeNull()
  })

  it('resolves header menu hidden column toggles without mutating columns', () => {
    const columns = [
      textColumn,
      { ...numberColumn, hide: true }
    ]

    expect(resolveGridHeaderMenuColumnHiddenToggle({
      intent: resolveGridHeaderMenuActionIntent('toggleHide'),
      field: 'name',
      columns
    })).toEqual({
      field: 'name',
      hidden: true
    })
    expect(resolveGridHeaderMenuColumnHiddenToggle({
      intent: resolveGridHeaderMenuActionIntent('toggleHide'),
      field: 'amount',
      columns
    })).toEqual({
      field: 'amount',
      hidden: false
    })
    expect(resolveGridHeaderMenuColumnHiddenToggle({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      field: 'name',
      columns
    })).toBeNull()
    expect(resolveGridHeaderMenuColumnHiddenToggle({
      intent: resolveGridHeaderMenuActionIntent('toggleHide'),
      field: 'missing',
      columns
    })).toBeNull()
    expect(columns).toEqual([
      textColumn,
      { ...numberColumn, hide: true }
    ])
  })

  it('resolves header menu sort action targets without executing side effects', () => {
    expect(resolveGridHeaderMenuSortActionTarget({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      field: 'name'
    })).toEqual({
      kind: 'sort',
      field: 'name',
      direction: 'asc'
    })
    expect(resolveGridHeaderMenuSortActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('sortDesc'),
      field: 'amount'
    })).toEqual({
      kind: 'sort',
      field: 'amount',
      direction: 'desc'
    })
    expect(resolveGridHeaderMenuSortActionTarget({
      intent: resolveGridHeaderMenuActionIntent('clearSort'),
      field: 'name'
    })).toEqual({
      kind: 'clearSort',
      field: 'name'
    })
    expect(resolveGridHeaderMenuSortActionTarget({
      intent: resolveGridHeaderMenuActionIntent('pinLeft'),
      field: 'name'
    })).toBeNull()
    expect(resolveGridHeaderMenuSortActionTarget({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      field: ''
    })).toBeNull()
  })

  it('resolves header menu field action targets without executing side effects', () => {
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderMenuActionIntent('pinLeft'),
      field: 'name'
    })).toEqual({
      kind: 'pinColumn',
      field: 'name',
      pinned: 'left'
    })
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('unpin'),
      field: 'amount'
    })).toEqual({
      kind: 'pinColumn',
      field: 'amount',
      pinned: ''
    })
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderMenuActionIntent('autoSize'),
      field: 'name'
    })).toEqual({
      kind: 'autoSizeColumn',
      field: 'name'
    })
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderActionMenuActionIntent('autoSize'),
      field: 'amount'
    })).toEqual({
      kind: 'autoSizeColumn',
      field: 'amount'
    })
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderMenuActionIntent('sortAsc'),
      field: 'name'
    })).toBeNull()
    expect(resolveGridHeaderMenuFieldActionTarget({
      intent: resolveGridHeaderMenuActionIntent('pinLeft'),
      field: ''
    })).toBeNull()
  })

  it('normalizes text condition editor state', () => {
    expect(createEmptyGridHeaderMenuTextCondition()).toEqual({ mode: 'fuzzy', value: '' })
    expect(normalizeGridHeaderMenuTextConditionInput(null)).toBe('')
    expect(normalizeGridHeaderMenuTextConditionInput(' A ')).toBe(' A ')
    expect(normalizeGridHeaderMenuTextConditionModeInput('exact')).toBe('exact')
    expect(normalizeGridHeaderMenuTextConditionModeInput('bad')).toBe('fuzzy')
    expect(splitGridHeaderMenuTextConditionInput(' a \n\n b \r\n c ')).toEqual(['a', 'b', 'c'])
    expect(joinGridHeaderMenuTextConditionValues([
      { mode: 'fuzzy', value: ' alpha ' },
      { mode: 'exact', value: '' },
      { mode: 'exact', value: 'beta' }
    ])).toBe('alpha\nbeta')
    expect(resolveGridHeaderMenuTextConditionMode([
      { mode: 'fuzzy', value: '' },
      { mode: 'exact', value: 'A' }
    ])).toBe('exact')
    expect(resolveGridHeaderMenuTextConditionMode([])).toBe('fuzzy')
  })

  it('resolves text filter model values for the header menu', () => {
    expect(resolveGridHeaderMenuTextConditionState(undefined)).toEqual({
      relation: 'and',
      conditions: [{ mode: 'fuzzy', value: '' }]
    })
    expect(resolveGridHeaderMenuTextConditionState('abc')).toEqual({
      relation: 'and',
      conditions: [{ mode: 'fuzzy', value: 'abc' }]
    })
    expect(resolveGridHeaderMenuTextConditionState({
      relation: 'or',
      conditions: [
        { mode: 'exact', value: 'A' },
        { mode: 'bad', value: 'B' },
        { mode: 'exact', value: '  ' }
      ]
    })).toEqual({
      relation: 'or',
      conditions: [
        { mode: 'exact', value: 'A' },
        { mode: 'fuzzy', value: 'B' }
      ]
    })
    expect(getGridHeaderMenuTextConditionPlaceholder('状态')).toBe('状态，一行一个值')
    expect(getGridHeaderMenuTextConditionPlaceholder('')).toBe('筛选，一行一个值')
  })

  it('resolves number filter values for the header menu', () => {
    expect(resolveGridHeaderMenuNumberConditionState(undefined)).toEqual({ operator: 'eq', primary: '', secondary: '' })
    expect(resolveGridHeaderMenuNumberConditionState(12)).toEqual({ operator: 'eq', primary: '12', secondary: '' })
    expect(resolveGridHeaderMenuNumberConditionState(Number.NaN)).toEqual({ operator: 'eq', primary: '', secondary: '' })
    expect(resolveGridHeaderMenuNumberConditionState({ operator: 'between', min: '3', max: 9 })).toEqual({
      operator: 'between',
      primary: '3',
      secondary: '9'
    })
    expect(resolveGridHeaderMenuNumberConditionState({ operator: 'gt', value: '4' })).toEqual({
      operator: 'gt',
      primary: '4',
      secondary: ''
    })
    expect(resolveGridHeaderMenuNumberConditionState({ operator: 'invalid', eq: '8' })).toEqual({
      operator: 'eq',
      primary: '8',
      secondary: ''
    })
    expect(resolveGridHeaderMenuNumberConditionState({ operator: 'lt', value: 'bad' })).toEqual({
      operator: 'lt',
      primary: '',
      secondary: ''
    })
  })

  it('resolves date filter values and placeholders for the header menu', () => {
    expect(resolveGridHeaderMenuDateConditionState(undefined)).toEqual({ operator: 'eq', primary: '', secondary: '' })
    expect(resolveGridHeaderMenuDateConditionState('2026-01-01')).toEqual({
      operator: 'eq',
      primary: '2026-01-01',
      secondary: ''
    })
    expect(resolveGridHeaderMenuDateConditionState({ operator: 'between', from: '2026-01-01', to: '2026-01-31' })).toEqual({
      operator: 'between',
      primary: '2026-01-01',
      secondary: '2026-01-31'
    })
    expect(resolveGridHeaderMenuDateConditionState({ operator: 'lt', value: '2026-02-01' })).toEqual({
      operator: 'lt',
      primary: '2026-02-01',
      secondary: ''
    })
    expect(getGridHeaderMenuConditionInputPlaceholder('number', 'eq')).toBe('数值')
    expect(getGridHeaderMenuConditionInputPlaceholder('number', 'between')).toBe('起始数值')
    expect(getGridHeaderMenuConditionInputPlaceholder('number', 'between', true)).toBe('结束数值')
    expect(getGridHeaderMenuConditionInputPlaceholder('date', 'eq')).toBe('日期')
    expect(getGridHeaderMenuConditionInputPlaceholder('date', 'between')).toBe('起始日期')
    expect(getGridHeaderMenuConditionInputPlaceholder('date', 'between', true)).toBe('结束日期')
    expect(getGridSideBarConditionInputPlaceholder('number', 'between')).toBe('起始数值')
    expect(getGridSideBarConditionInputPlaceholder('date', 'between', true)).toBe('结束日期')
  })

  it('resolves sort indicators', () => {
    expect(getGridSortIndicator('asc')).toBe('↑')
    expect(getGridSortIndicator('desc')).toBe('↓')
    expect(getGridSortIndicator(null)).toBe('')
  })

  it('resolves compact column filter input display values', () => {
    const filters = [
      { field: 'name', type: 'text' as const, value: { conditions: [{ value: '' }, { value: 'Alpha' }] } },
      { field: 'amount', type: 'number' as const, value: { operator: 'between', min: 3, max: 9 } },
      { field: 'createdAt', type: 'date' as const, value: { operator: 'lt', value: '2026-02-01' } }
    ]

    expect(getGridColumnFilterInputType(numberColumn)).toBe('number')
    expect(getGridColumnFilterInputType({ field: 'createdAt', type: 'date' })).toBe('date')
    expect(getGridColumnFilterInputType(textColumn)).toBe('text')
    expect(getGridColumnFilterPlaceholder(numberColumn)).toBe('筛选数值')
    expect(getGridColumnFilterPlaceholder({ field: 'createdAt', type: 'date' })).toBe('筛选日期')
    expect(getGridColumnFilterPlaceholder(textColumn)).toBe('筛选')
    expect(getGridTextFilterInputValue({ conditions: [{ value: ' ' }, { value: 'Beta' }] })).toBe('Beta')
    expect(getGridColumnFilterInputValue({
      column: textColumn,
      sourceField: 'name',
      filterModel: filters
    })).toBe('Alpha')
    expect(getGridColumnFilterInputValue({
      column: numberColumn,
      sourceField: 'amount',
      pendingInputMap: { amount: 'pending' },
      filterModel: filters
    })).toBe('pending')
    expect(getGridColumnFilterInputValue({
      column: numberColumn,
      sourceField: 'amount',
      filterModel: filters
    })).toBe('3')
    expect(getGridColumnFilterInputValue({
      column: { field: 'createdAt', type: 'date' },
      sourceField: 'createdAt',
      filterModel: filters
    })).toBe('2026-02-01')
    expect(getGridColumnFilterInputValue({
      column: textColumn,
      sourceField: '',
      filterModel: filters
    })).toBe('')
  })

  it('resolves compact column filter input state through source fields', () => {
    const filters = [
      { field: 'amount', type: 'number' as const, value: { operator: 'gt', value: 8 } }
    ]
    const state = resolveGridColumnFilterInputState({
      column: { field: '__group_tree__:amount', kind: 'groupTree' },
      columns: [textColumn, numberColumn],
      resolveSourceField: field => String(field || '').replace('__group_tree__:', ''),
      filterModel: filters
    })

    expect(state).toMatchObject({
      sourceField: 'amount',
      sourceColumn: numberColumn,
      type: 'number',
      placeholder: '筛选数值',
      value: '8',
      visible: true
    })

    const missingState = resolveGridColumnFilterInputState({
      column: { field: '__group_tree__:missing', kind: 'groupTree' },
      columns: [textColumn],
      resolveSourceField: field => String(field || '').replace('__group_tree__:', ''),
      filterModel: filters
    })
    expect(missingState.visible).toBe(false)
    expect(missingState.sourceColumn).toBeNull()
  })

  it('resolves sidebar condition filter state from drafts and filter model', () => {
    const filters = [
      { field: 'amount', type: 'number' as const, value: { operator: 'between', min: 3, max: 9 } },
      { field: 'createdAt', type: 'date' as const, value: { operator: 'lt', value: '2026-02-01' } }
    ]

    expect(resolveGridSideBarConditionFilterState({
      column: numberColumn,
      filterModel: filters
    })).toMatchObject({
      operator: 'between',
      primary: '3',
      secondary: '9',
      inputType: 'number',
      primaryPlaceholder: '起始数值',
      secondaryPlaceholder: '结束数值',
      conditionColumn: true
    })

    expect(resolveGridSideBarConditionFilterState({
      column: { field: 'createdAt', type: 'date' },
      filterModel: filters
    })).toMatchObject({
      operator: 'lt',
      primary: '2026-02-01',
      secondary: '',
      inputType: 'date',
      primaryPlaceholder: '日期',
      conditionColumn: true
    })

    expect(resolveGridSideBarConditionFilterState({
      column: numberColumn,
      draftStateMap: {
        amount: { operator: 'gt', primary: '10', secondary: 'ignored' }
      },
      filterModel: filters
    })).toMatchObject({
      operator: 'gt',
      primary: '10',
      secondary: 'ignored',
      primaryPlaceholder: '数值'
    })

    expect(resolveGridSideBarConditionFilterState({
      column: textColumn,
      filterModel: filters
    })).toMatchObject({
      operator: 'eq',
      primary: '',
      secondary: '',
      inputType: 'text',
      conditionColumn: false
    })
  })

  it('resolves header menu filter draft state by column type', () => {
    expect(resolveGridHeaderMenuFilterDraftState({
      column: numberColumn,
      numberCondition: { operator: 'eq', primary: '', secondary: '' },
      numberRange: { min: 2, max: 8 }
    })).toEqual({
      conditionOperator: 'between',
      filterInput: '2',
      filterInputSecondary: '8',
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: '',
      filterSubTab: 'condition'
    })
    expect(resolveGridHeaderMenuFilterDraftState({
      column: { field: 'createdAt', type: 'date' },
      dateCondition: { operator: 'lt', primary: '2026-03-01', secondary: '' }
    })).toEqual({
      conditionOperator: 'lt',
      filterInput: '2026-03-01',
      filterInputSecondary: '',
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: '',
      filterSubTab: 'condition'
    })
    expect(resolveGridHeaderMenuFilterDraftState({
      column: textColumn,
      textCondition: {
        relation: 'or',
        conditions: [
          { mode: 'exact', value: 'A' },
          { mode: 'fuzzy', value: 'B' }
        ]
      },
      textInputValue: 'A'
    })).toEqual({
      conditionOperator: 'eq',
      filterInput: 'A',
      filterInputSecondary: '',
      textConditionRelation: 'or',
      textConditionMode: 'exact',
      textConditionInput: 'A\nB'
    })
    expect(resolveGridHeaderMenuFilterApplyPlan({
      column: numberColumn,
      filterInput: '10',
      filterInputSecondary: '20',
      conditionOperator: 'between',
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: ''
    })).toEqual({
      kind: 'number',
      field: 'amount',
      value: '10',
      operator: 'between',
      secondary: '20'
    })
    expect(resolveGridHeaderMenuFilterApplyPlan({
      column: textColumn,
      filterInput: '',
      filterInputSecondary: '',
      conditionOperator: 'eq',
      textConditionRelation: 'or',
      textConditionMode: 'exact',
      textConditionInput: 'A\n\nB'
    })).toEqual({
      kind: 'textConditions',
      field: 'name',
      relation: 'or',
      conditions: [
        { mode: 'exact', value: 'A' },
        { mode: 'exact', value: 'B' }
      ]
    })
    expect(resolveGridHeaderMenuFilterApplyPlan({
      column: null,
      filterInput: '',
      filterInputSecondary: '',
      conditionOperator: 'eq',
      textConditionRelation: 'and',
      textConditionMode: 'fuzzy',
      textConditionInput: ''
    })).toBeNull()
    expect(resolveGridHeaderMenuFilterClearPlan({ field: 'createdAt', type: 'date' })).toEqual({
      draft: createClearedGridHeaderMenuFilterDraftState(),
      plan: {
        kind: 'date',
        field: 'createdAt',
        value: '',
        operator: 'eq',
        secondary: ''
      }
    })
  })

  it('resolves number range text, step and clamped slider input', () => {
    expect(getGridHeaderMenuNumberRangeText(null)).toBe('无可用数值')
    expect(getGridHeaderMenuNumberRangeText({ min: 10, max: 1 })).toBe('1 - 10')
    expect(getGridHeaderMenuNumberRangeFromRows({
      rows: [{ amount: 3 }, { amount: '8' }, { amount: 'bad' }],
      field: 'amount'
    })).toEqual({ min: 3, max: 8 })
    expect(getGridHeaderMenuNumberRangeFromRows({
      rows: [{ amount: 'bad' }],
      field: 'amount'
    })).toBeNull()
    expect(getGridHeaderMenuNumberRangeStep({ min: 0.2, max: 0.8 })).toBe(0.01)
    expect(getGridHeaderMenuNumberRangeStep({ min: 1, max: 10 })).toBe(1)
    expect(getGridHeaderMenuNumberRangeEdgeValue({ min: 1, max: 10 }, '12', 'from')).toBe(10)
    expect(getGridHeaderMenuNumberRangeEdgeValue({ min: 1, max: 10 }, 'bad', 'to')).toBe(10)
    expect(resolveGridHeaderMenuNumberRangeInput({ min: 1, max: 10 }, 'from', '9', 2, 4)).toEqual({ from: 4, to: 9 })
    expect(resolveGridHeaderMenuNumberRangeInput({ min: 1, max: 10 }, 'to', '-5', 4, 8)).toEqual({ from: 1, to: 4 })
    expect(resolveGridHeaderMenuNumberRangeInput({ min: 1, max: 10 }, 'to', 'bad', 4, 8)).toBeNull()
    expect(resolveGridHeaderMenuNumberRangeInput(null, 'to', '5', 4, 8)).toBeNull()
    expect(resolveGridHeaderMenuNumberRangeDraftPatch({ min: 1, max: 10 }, 'from', '9', 2, 4)).toEqual({
      conditionOperator: 'between',
      filterInput: '4',
      filterInputSecondary: '9'
    })
    expect(resolveGridHeaderMenuNumberRangeDraftPatch(null, 'from', '9', 2, 4)).toBeNull()
  })

  it('normalizes set filter option values from server-compatible inputs', () => {
    expect(normalizeGridHeaderMenuSetFilterValueItem('A')).toEqual({ value: 'A', count: 0 })
    expect(normalizeGridHeaderMenuSetFilterValueItem(12)).toEqual({ value: '12', count: 0 })
    expect(normalizeGridHeaderMenuSetFilterValueItem(null)).toEqual({ value: '', count: 0 })
    expect(normalizeGridHeaderMenuSetFilterValueItem({ value: 'A', count: 2 })).toEqual({ value: 'A', count: 2 })
    expect(normalizeGridHeaderMenuSetFilterValueItem({ value: 'A', count: -1 })).toEqual({ value: 'A', count: 0 })
    expect(normalizeGridHeaderMenuSetFilterValueItem({ value: {}, count: 1 })).toBeNull()
    expect(normalizeGridHeaderMenuSetFilterValueItem(undefined)).toBeNull()

    expect(buildGridHeaderMenuSetFilterOptionsFromItems([
      { value: 'B', count: 1 },
      { value: 'A', count: 2 },
      { value: 'A', count: 3 },
      null,
      10
    ])).toEqual([
      { value: '', count: 0 },
      { value: '10', count: 0 },
      { value: 'A', count: 5 },
      { value: 'B', count: 1 }
    ])
  })

  it('builds and toggles set filter visible options', () => {
    const options = buildGridHeaderMenuSetFilterOptionsFromRows([
      { status: 'B' },
      { status: 'A' },
      { status: 'A' },
      { status: null },
      { status: 10 }
    ], 'status')

    expect(options).toEqual([
      { value: '', count: 1 },
      { value: '10', count: 1 },
      { value: 'A', count: 2 },
      { value: 'B', count: 1 }
    ])
    expect(formatGridHeaderMenuSetFilterOptionLabel('')).toBe('(空值)')
    expect(formatGridHeaderMenuSetFilterOptionLabel('A')).toBe('A')
    expect(filterGridHeaderMenuSetFilterOptions(options, ' a ')).toEqual([{ value: 'A', count: 2 }])
    expect(filterGridHeaderMenuSetFilterOptions(options, '')).toBe(options)
    expect(getGridHeaderMenuSetFilterOptionValues(options)).toEqual(['', '10', 'A', 'B'])
    expect([...createGridHeaderMenuSetFilterSelectionFromOptions(options)]).toEqual(['', '10', 'A', 'B'])
    const selectedValueSet = getGridHeaderMenuSetFilterValueSet({
      field: 'status',
      filterModel: [{ field: 'status', type: 'set', value: ['A', null, 10] }]
    })
    expect([...(selectedValueSet || [])]).toEqual(['A', '', '10'])
    expect(getGridHeaderMenuSetFilterValueSet({
      field: 'status',
      filterModel: [{ field: 'status', type: 'text', value: 'A' }]
    })).toBeNull()
    expect(getGridHeaderMenuSetFilterValueSet({
      field: '',
      filterModel: [{ field: 'status', type: 'set', value: ['A'] }]
    })).toBeNull()

    const visible = options.filter(option => option.value === 'A' || option.value === 'B')
    expect(isGridHeaderMenuSetFilterAllChecked(visible, new Set(['A', 'B']))).toBe(true)
    expect(isGridHeaderMenuSetFilterAllChecked(visible, new Set(['A']))).toBe(false)
    expect(isGridHeaderMenuSetFilterAllChecked([], new Set(['A']))).toBe(false)
    expect(isGridHeaderMenuServerSetFilterLoading({
      column: textColumn,
      showSetFilter: true,
      source: 'full',
      loadingField: 'name'
    })).toBe(true)
    expect(isGridHeaderMenuServerSetFilterLoading({
      column: textColumn,
      showSetFilter: true,
      source: 'loaded',
      loadingField: 'name'
    })).toBe(false)
    expect(isGridHeaderMenuServerSetFilterLoading({
      column: textColumn,
      showSetFilter: false,
      source: 'full',
      loadingField: 'name'
    })).toBe(false)
    expect(isGridHeaderMenuServerSetFilterLoading({
      column: numberColumn,
      showSetFilter: true,
      source: 'full',
      loadingField: 'name'
    })).toBe(false)
    expect([...toggleGridHeaderMenuSetFilterVisibleValues(new Set(['A', 'C']), visible, false)]).toEqual(['C'])
    expect([...toggleGridHeaderMenuSetFilterVisibleValues(new Set(['C']), visible, true)].sort()).toEqual(['A', 'B', 'C'])
    expect([...toggleGridHeaderMenuSetFilterValue(new Set(['A']), 'B', true)].sort()).toEqual(['A', 'B'])
    expect([...toggleGridHeaderMenuSetFilterValue(new Set(['A', 'B']), 'B', false)]).toEqual(['A'])
    expect([...invertGridHeaderMenuSetFilterVisibleValues(new Set(['A', 'C']), visible)].sort()).toEqual(['B', 'C'])
    expect([...resolveGridHeaderMenuSetFilterSelection({
      optionValues: ['A', 'B'],
      selectedFromModel: new Set(['A', 'C'])
    })]).toEqual(['A'])
    expect([...resolveGridHeaderMenuSetFilterSelection({
      optionValues: ['A', 'B']
    })].sort()).toEqual(['A', 'B'])
    expect([...resolveGridHeaderMenuSetFilterSelection({
      optionValues: ['A', 'B'],
      currentSelection: new Set(['B', 'C']),
      mode: 'sourceChange'
    })]).toEqual(['B'])
    expect([...resolveGridHeaderMenuSetFilterSelection({
      optionValues: ['A', 'B'],
      currentSelection: new Set(),
      mode: 'sourceChange'
    })].sort()).toEqual(['A', 'B'])
    expect([...resolveGridHeaderMenuSetFilterSourceSelection({
      field: 'status',
      optionValues: ['A', 'B'],
      filterModel: [{ field: 'status', type: 'set', value: ['B', 'C'] }],
      currentSelection: new Set(['A'])
    })]).toEqual(['B'])
    expect([...resolveGridHeaderMenuSetFilterSourceSelection({
      field: 'status',
      optionValues: ['A', 'B'],
      filterModel: [],
      currentSelection: new Set(['B', 'C'])
    })]).toEqual(['B'])
    expect([...resolveGridHeaderMenuSetFilterSourceSelection({
      field: 'status',
      optionValues: ['A', 'B'],
      filterModel: [],
      currentSelection: new Set()
    })].sort()).toEqual(['A', 'B'])
    expect(resolveGridHeaderMenuSetFilterSourceChangePlan({
      currentSource: 'loaded',
      nextSource: 'loaded',
      column: textColumn,
      showSetFilter: true,
      rowModelType: 'server',
      optionValues: ['A'],
      filterModel: [],
      currentSelection: new Set()
    })).toBeNull()
    expect(resolveGridHeaderMenuSetFilterSourceChangePlan({
      currentSource: 'loaded',
      nextSource: 'full',
      column: textColumn,
      showSetFilter: true,
      rowModelType: 'server',
      optionValues: ['A', 'B'],
      filterModel: [],
      currentSelection: new Set(['B'])
    })).toEqual({
      source: 'full',
      field: 'name',
      shouldLoadServerFullOptions: true,
      selection: new Set(['B'])
    })
    expect(resolveGridHeaderMenuSetFilterSourceChangePlan({
      currentSource: 'loaded',
      nextSource: 'full',
      column: textColumn,
      showSetFilter: false,
      rowModelType: 'server',
      optionValues: ['A'],
      filterModel: [],
      currentSelection: new Set(['A'])
    })).toEqual({
      source: 'full',
      field: '',
      shouldLoadServerFullOptions: false,
      selection: null
    })
  })
})
