import { describe, expect, it } from 'vitest'
import {
  buildGridContextMenuItems,
  buildGridContextMenuExtensionContext,
  buildGridContextMenuClearPatches,
  buildGridContextMenuPastePatches,
  buildGridContextMenuPasteTargetMatrices,
  buildGridContextMenuPositionStyle,
  buildGridContextMenuRenderedSubmenus,
  canCutGridContextMenu,
  canExecuteGridContextMenuCopyAction,
  canExecuteGridContextMenuFieldAction,
  canExecuteGridContextMenuGroupRowAction,
  canExecuteGridContextMenuGroupingAction,
  canOpenGridContextMenu,
  canPasteGridContextMenu,
  canWriteGridContextMenuTargetCell,
  clampGridMenuPosition,
  createClosedGridContextMenuState,
  createEmptyGridContextMenuDepthState,
  createOpenGridContextMenuState,
  getGridContextSubmenuPosition,
  getGridContextMenuCopyOptions,
  getGridClearedCellValue,
  getGridHeaderActionMenuPosition,
  getGridMenuBoundsFromElementRect,
  isGridContextMenuGroupTreeTarget,
  resolveGridContextSubmenuEnterState,
  resolveGridContextMenuClearTargetMatrices,
  resolveGridContextMenuCopyActionTarget,
  resolveGridContextMenuCopyContext,
  resolveGridContextMenuCutFallbackTarget,
  resolveGridContextMenuCustomItems,
  resolveGridContextMenuExportAction,
  resolveGridContextMenuFieldActionTarget,
  resolveGridContextMenuGlobalActionIntent,
  resolveGridContextMenuGlobalActionTarget,
  resolveGridContextMenuGroupingActionTarget,
  resolveGridContextMenuGroupRowActionTarget,
  resolveGridContextMenuPasteActionTarget,
  resolveGridContextMenuPasteFallbackTarget,
  resolveGridContextMenuPinnedState,
  resolveGridContextMenuSingleCellSelection,
  resolveGridContextMenuClickDispatch,
  resolveGridContextMenuOpenField,
  resolveGridContextMenuSortDirection,
  resolveGridContextMenuTargetColumn,
  resolveGridContextMenuTargetLocalRow,
  resolveGridContextMenuTargetRenderRow,
  resolveGridContextMenuClickIntent,
  truncateGridContextMenuDepthState,
  updateGridContextMenuPositionState
} from './gridContextMenu'
import type { ColumnDef } from '../types'
import type { GridRangeMatrix } from './cellRange'

const baseInput = {
  isGroupTreeTarget: false,
  canShowGroupingItems: true,
  groupField: '',
  groupLabel: '当前列',
  isGroupRow: false,
  groupRowCollapsed: false,
  rowGroupCount: 0,
  hasCopyRange: true,
  canCut: true,
  canPaste: true,
  contextField: 'status',
  sortableTarget: true,
  canOperateColumn: true,
  isGroupedField: false,
  hasSortOnTarget: false,
  canOpenColumnsPanel: true,
  customItems: []
}

describe('grid context menu', () => {
  const column: ColumnDef = { field: 'status', header: '状态' }
  const rowItem = { row: { id: 1, status: 'A' }, rowId: 1, sourceIndex: 0 }
  const rangeMatrix: GridRangeMatrix = {
    columns: [column],
    rows: [rowItem.row],
    entries: [rowItem]
  }

  it('creates closed context menu and empty depth states without shared references', () => {
    const menuState = createClosedGridContextMenuState()
    const depthState = createEmptyGridContextMenuDepthState()

    expect(menuState).toEqual({
      visible: false,
      x: 0,
      y: 0,
      rowId: null,
      field: null,
      selectedRangeData: null
    })
    expect(depthState).toEqual({
      openPath: [],
      submenus: []
    })
    expect(createClosedGridContextMenuState()).not.toBe(menuState)
    expect(createEmptyGridContextMenuDepthState().openPath).not.toBe(depthState.openPath)
    expect(createEmptyGridContextMenuDepthState().submenus).not.toBe(depthState.submenus)
  })

  it('creates open context menu state from resolved target data', () => {
    const selectedRangeData = {
      columns: [column],
      rows: [rowItem.row],
      fieldOrder: ['status']
    }

    expect(createOpenGridContextMenuState({
      x: 120,
      y: 80,
      rowId: 1,
      field: 'status',
      selectedRangeData
    })).toEqual({
      visible: true,
      x: 120,
      y: 80,
      rowId: 1,
      field: 'status',
      selectedRangeData
    })
    expect(createOpenGridContextMenuState({
      x: 4,
      y: 8,
      rowId: null,
      field: null
    })).toMatchObject({
      visible: true,
      rowId: null,
      field: null,
      selectedRangeData: null
    })
  })

  it('updates context menu coordinates immutably only when changed', () => {
    const state = createOpenGridContextMenuState({
      x: 120,
      y: 80,
      rowId: 1,
      field: 'status'
    })

    expect(updateGridContextMenuPositionState(state, { x: 120, y: 80 })).toBe(state)
    expect(updateGridContextMenuPositionState(state, { x: 124, y: 88 })).toEqual({
      visible: true,
      x: 124,
      y: 88,
      rowId: 1,
      field: 'status',
      selectedRangeData: null
    })
  })

  it('allows context menu only for real rows and group synthetic rows', () => {
    expect(canOpenGridContextMenu({
      syntheticRow: false,
      groupRow: false,
      loadingRow: false
    })).toBe(true)
    expect(canOpenGridContextMenu({
      syntheticRow: true,
      groupRow: true,
      loadingRow: false
    })).toBe(true)
    expect(canOpenGridContextMenu({
      syntheticRow: true,
      groupRow: false,
      loadingRow: false
    })).toBe(false)
    expect(canOpenGridContextMenu({
      syntheticRow: false,
      groupRow: false,
      loadingRow: true
    })).toBe(false)
  })

  it('resolves context menu target field for row and group targets', () => {
    expect(resolveGridContextMenuOpenField({
      field: null,
      groupRow: false,
      groupTreeField: 'group'
    })).toBeNull()
    expect(resolveGridContextMenuOpenField({
      field: 'status',
      groupRow: false,
      groupTreeField: 'group'
    })).toBe('status')
    expect(resolveGridContextMenuOpenField({
      field: null,
      groupRow: true,
      groupTreeField: 'group'
    })).toBe('group')
    expect(resolveGridContextMenuOpenField({
      field: 'status',
      groupRow: true,
      groupTreeField: ''
    })).toBe('status')
  })

  it('detects group tree context menu targets from column kind or field marker', () => {
    expect(isGridContextMenuGroupTreeTarget({
      column: { field: '__group_tree__:country', kind: 'groupTree' },
      groupTreeField: false
    })).toBe(true)
    expect(isGridContextMenuGroupTreeTarget({
      column,
      groupTreeField: true
    })).toBe(true)
    expect(isGridContextMenuGroupTreeTarget({
      column,
      groupTreeField: false
    })).toBe(false)
    expect(isGridContextMenuGroupTreeTarget({
      column: null,
      groupTreeField: false
    })).toBe(false)
  })

  it('builds context menu position styles and rendered submenu state', () => {
    const state = createOpenGridContextMenuState({
      x: 120,
      y: 80,
      rowId: 1,
      field: 'status'
    })
    const child = { key: 'copy', label: '复制', action: 'copy' as const }

    expect(buildGridContextMenuPositionStyle(state)).toEqual({
      left: '120px',
      top: '80px'
    })
    expect(buildGridContextMenuRenderedSubmenus([
      { key: 'edit', depth: 1, parentKey: 'edit', items: [child], x: 150, y: 90 }
    ])).toEqual([
      {
        key: 'edit',
        depth: 1,
        items: [child],
        style: {
          left: '150px',
          top: '90px'
        }
      }
    ])
  })

  it('builds default cell menu without sort, column, cut, and paste entries', () => {
    const items = buildGridContextMenuItems(baseInput)

    expect(items[0]).toMatchObject({
      key: 'copy',
      disabled: false
    })
    expect(items.some(item => item.key === 'cut')).toBe(false)
    expect(items.some(item => item.key === 'paste')).toBe(false)
    expect(items.some(item => item.key === 'sort')).toBe(false)
    expect(items.some(item => item.key === 'column')).toBe(false)
    expect(items.map(item => item.key)).toEqual([
      'copy',
      'copy-with-headers',
      'copy-with-group-headers',
      'sep-export',
      'export'
    ])
  })

  it('keeps copy disabled state and no longer builds hidden sort or column menus', () => {
    const items = buildGridContextMenuItems({
      ...baseInput,
      hasCopyRange: false,
      canCut: false,
      canPaste: false,
      contextField: '',
      sortableTarget: false,
      canOperateColumn: false,
      canOpenColumnsPanel: false
    })
    expect(items.find(item => item.key === 'copy')).toMatchObject({ disabled: true })
    expect(items.some(item => item.key === 'paste')).toBe(false)
    expect(items.some(item => item.key === 'sort')).toBe(false)
    expect(items.some(item => item.key === 'column')).toBe(false)
  })

  it('builds group tree menu only when grouping is available', () => {
    expect(buildGridContextMenuItems({
      ...baseInput,
      isGroupTreeTarget: true,
      canShowGroupingItems: false
    })).toEqual([])

    const items = buildGridContextMenuItems({
      ...baseInput,
      isGroupTreeTarget: true,
      groupField: 'country',
      groupLabel: '国家',
      isGroupRow: true,
      groupRowCollapsed: true,
      rowGroupCount: 1
    })

    expect(items).toEqual([
      { key: 'toggle-group-row', label: '展开当前分组', action: 'toggleGroupRow' },
      { key: 'sep-group', type: 'separator' },
      { key: 'remove-group-field', label: '取消按 国家 分组', action: 'removeGroupField', disabled: false },
      { key: 'clear-group-fields', label: '清空分组', action: 'clearGroupFields', disabled: false }
    ])
  })

  it('renders custom menu entries before built-in entries in append mode', () => {
    const items = buildGridContextMenuItems({
      ...baseInput,
      customItems: [
        { key: 'inspect', label: '检查' },
        { key: 'disabled', label: '禁用项', disabled: true }
      ]
    })

    expect(items.slice(0, 3)).toEqual([
      { key: 'custom_inspect', label: '检查', shortcut: undefined, action: 'custom', disabled: false, customKey: 'inspect', children: undefined, type: 'item' },
      { key: 'custom_disabled', label: '禁用项', shortcut: undefined, action: 'custom', disabled: true, customKey: 'disabled', children: undefined, type: 'item' },
      { key: 'sep-custom', type: 'separator' }
    ])
  })

  it('supports nested custom menu trees and custom separators in append mode', () => {
    const items = buildGridContextMenuItems({
      ...baseInput,
      customItems: [
        {
          key: 'tools',
          label: '工具',
          children: [
            { key: 'inspect', label: '检查', shortcut: 'Ctrl+I' },
            { key: 'sep-1', type: 'separator' },
            { key: 'trace', label: '追踪' }
          ]
        }
      ]
    })

    expect(items.slice(0, 2)).toEqual([
      {
        key: 'custom_tools',
        label: '工具',
        shortcut: undefined,
        action: undefined,
        disabled: false,
        customKey: 'tools',
        children: [
          { key: 'custom_inspect', label: '检查', shortcut: 'Ctrl+I', action: 'custom', disabled: false, customKey: 'inspect', children: undefined, type: 'item' },
          { key: 'custom_sep_sep-1', type: 'separator' },
          { key: 'custom_trace', label: '追踪', shortcut: undefined, action: 'custom', disabled: false, customKey: 'trace', children: undefined, type: 'item' }
        ],
        type: 'item'
      },
      { key: 'sep-custom', type: 'separator' }
    ])
  })

  it('replaces built-in menu when custom replace mode is enabled', () => {
    const items = buildGridContextMenuItems({
      ...baseInput,
      customMode: 'replace',
      customItems: [
        { key: 'inspect', label: '检查' },
        { key: 'sep-1', type: 'separator' },
        { key: 'trace', label: '追踪', disabled: true }
      ]
    })

    expect(items).toEqual([
      { key: 'custom_inspect', label: '检查', shortcut: undefined, action: 'custom', disabled: false, customKey: 'inspect', children: undefined, type: 'item' },
      { key: 'custom_sep_sep-1', type: 'separator' },
      { key: 'custom_trace', label: '追踪', shortcut: undefined, action: 'custom', disabled: true, customKey: 'trace', children: undefined, type: 'item' }
    ])
  })

  it('allows custom menu items to dispatch built-in actions in replace mode', () => {
    const items = buildGridContextMenuItems({
      ...baseInput,
      customMode: 'replace',
      customItems: [
        { key: 'copy', label: '复制', action: 'copy' },
        { key: 'export-csv', label: '导出 CSV', action: 'exportCsv' }
      ]
    })

    expect(items).toEqual([
      { key: 'custom_copy', label: '复制', shortcut: undefined, action: 'copy', disabled: false, customKey: 'copy', children: undefined, type: 'item' },
      { key: 'custom_export-csv', label: '导出 CSV', shortcut: undefined, action: 'exportCsv', disabled: false, customKey: 'export-csv', children: undefined, type: 'item' }
    ])
  })

  it('clamps fixed menu position inside viewport', () => {
    expect(clampGridMenuPosition(
      { x: 390, y: 295 },
      { width: 400, height: 300 },
      { width: 120, height: 80 }
    )).toEqual({
      x: 272,
      y: 212
    })

    expect(clampGridMenuPosition(
      { x: -20, y: -10 },
      { width: 400, height: 300 },
      { width: 120, height: 80 }
    )).toEqual({
      x: 8,
      y: 8
    })
  })

  it('normalizes measured menu bounds with minimum dimensions', () => {
    expect(getGridMenuBoundsFromElementRect({ width: 80, height: 20 })).toEqual({
      width: 192,
      height: 38
    })
    expect(getGridMenuBoundsFromElementRect({ width: 240.2, height: 99.1 })).toEqual({
      width: 241,
      height: 100
    })
  })

  it('places header action menu from anchor or fallback', () => {
    expect(getGridHeaderActionMenuPosition(
      { right: 250, bottom: 30 },
      { x: 0, y: 0 },
      { width: 500, height: 300 }
    )).toEqual({
      x: 58,
      y: 34
    })

    expect(getGridHeaderActionMenuPosition(
      null,
      { x: 490, y: 290 },
      { width: 500, height: 300 }
    )).toEqual({
      x: 300,
      y: 254
    })
  })

  it('places submenu on the side with available space', () => {
    expect(getGridContextSubmenuPosition(
      { left: 100, right: 180, top: 40 },
      3,
      { width: 500, height: 300 }
    )).toEqual({
      x: 184,
      y: 36
    })

    expect(getGridContextSubmenuPosition(
      { left: 300, right: 380, top: 40 },
      3,
      { width: 500, height: 300 }
    )).toEqual({
      x: 104,
      y: 36
    })
  })

  it('resolves copy options from copy actions', () => {
    expect(getGridContextMenuCopyOptions('copy')).toEqual({
      includeHeaders: false,
      includeGroupHeaders: false
    })
    expect(getGridContextMenuCopyOptions('copyWithHeaders')).toEqual({
      includeHeaders: true,
      includeGroupHeaders: false
    })
    expect(getGridContextMenuCopyOptions('copyWithGroupHeaders')).toEqual({
      includeHeaders: true,
      includeGroupHeaders: true
    })
    expect(getGridContextMenuCopyOptions('exportCsv')).toBeNull()
    expect(canExecuteGridContextMenuCopyAction({
      action: 'copy',
      hasCopyContext: true
    })).toBe(true)
    expect(canExecuteGridContextMenuCopyAction({
      action: 'copyWithHeaders',
      hasCopyContext: false
    })).toBe(false)
    expect(canExecuteGridContextMenuCopyAction({
      action: 'exportCsv',
      hasCopyContext: true
    })).toBe(false)
    expect(resolveGridContextMenuCopyActionTarget({
      action: 'copyWithHeaders',
      hasCopyContext: true
    })).toEqual({
      includeHeaders: true,
      includeGroupHeaders: false
    })
    expect(resolveGridContextMenuCopyActionTarget({
      action: 'copy',
      hasCopyContext: false
    })).toBeNull()
    expect(resolveGridContextMenuCopyActionTarget({
      action: 'exportCsv',
      hasCopyContext: true
    })).toBeNull()
  })

  it('resolves paste action targets without reading clipboard or mutating rows', () => {
    expect(resolveGridContextMenuPasteActionTarget({
      action: 'paste',
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: column
    })).toEqual({
      rowId: rowItem.rowId,
      field: 'status'
    })
    expect(resolveGridContextMenuPasteActionTarget({
      action: 'paste',
      target: null,
      targetColumn: column
    })).toBeNull()
    expect(resolveGridContextMenuPasteActionTarget({
      action: 'paste',
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: { ...column, editable: false }
    })).toBeNull()
    expect(resolveGridContextMenuPasteActionTarget({
      action: 'copy',
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: column
    })).toBeNull()
  })

  it('resolves cut fallback targets without writing clipboard or mutating rows', () => {
    expect(resolveGridContextMenuCutFallbackTarget({
      action: 'cut',
      copied: false,
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: column
    })).toEqual({
      rowId: rowItem.rowId,
      field: 'status',
      value: 'A'
    })
    expect(resolveGridContextMenuCutFallbackTarget({
      action: 'cut',
      copied: true,
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: column
    })).toBeNull()
    expect(resolveGridContextMenuCutFallbackTarget({
      action: 'cut',
      copied: false,
      target: null,
      targetColumn: column
    })).toBeNull()
    expect(resolveGridContextMenuCutFallbackTarget({
      action: 'cut',
      copied: false,
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: { ...column, editable: false }
    })).toBeNull()
    expect(resolveGridContextMenuCutFallbackTarget({
      action: 'paste',
      copied: false,
      target: { row: rowItem.row, rowId: rowItem.rowId, index: 0 },
      targetColumn: column
    })).toBeNull()
  })

  it('resolves field action parameters before mutating grid state', () => {
    expect(resolveGridContextMenuSortDirection({
      action: 'sortAsc',
      contextField: 'status'
    })).toBe('asc')
    expect(resolveGridContextMenuSortDirection({
      action: 'sortDesc',
      contextField: 'status'
    })).toBe('desc')
    expect(resolveGridContextMenuSortDirection({
      action: 'sortAsc',
      contextField: ''
    })).toBeNull()
    expect(resolveGridContextMenuSortDirection({
      action: 'pinLeft',
      contextField: 'status'
    })).toBeNull()

    expect(resolveGridContextMenuPinnedState({
      action: 'pinLeft',
      contextField: 'status'
    })).toBe('left')
    expect(resolveGridContextMenuPinnedState({
      action: 'pinRight',
      contextField: 'status'
    })).toBe('right')
    expect(resolveGridContextMenuPinnedState({
      action: 'unpin',
      contextField: 'status'
    })).toBe('')
    expect(resolveGridContextMenuPinnedState({
      action: 'pinLeft',
      contextField: ''
    })).toBeNull()
    expect(resolveGridContextMenuPinnedState({
      action: 'sortAsc',
      contextField: 'status'
    })).toBeNull()

    expect(canExecuteGridContextMenuFieldAction({
      action: 'clearSort',
      contextField: 'status'
    })).toBe(true)
    expect(canExecuteGridContextMenuFieldAction({
      action: 'autoSize',
      contextField: 'status'
    })).toBe(true)
    expect(canExecuteGridContextMenuFieldAction({
      action: 'toggleGroupField',
      contextField: 'status'
    })).toBe(true)
    expect(canExecuteGridContextMenuFieldAction({
      action: 'autoSizeAll',
      contextField: 'status'
    })).toBe(false)
    expect(canExecuteGridContextMenuFieldAction({
      action: 'clearSort',
      contextField: ''
    })).toBe(false)

    expect(resolveGridContextMenuExportAction('exportCsv')).toBe('csv')
    expect(resolveGridContextMenuExportAction('exportExcel')).toBe('excel')
    expect(resolveGridContextMenuExportAction('copy')).toBeNull()

    expect(resolveGridContextMenuGlobalActionIntent('autoSizeAll')).toBe('autoSizeAll')
    expect(resolveGridContextMenuGlobalActionIntent('showColumns')).toBe('showColumns')
    expect(resolveGridContextMenuGlobalActionIntent('resetColumns')).toBe('resetColumns')
    expect(resolveGridContextMenuGlobalActionIntent('autoSize')).toBeNull()
    expect(resolveGridContextMenuGlobalActionTarget({
      action: 'showColumns',
      canOpenColumnsPanel: true
    })).toBe('showColumns')
    expect(resolveGridContextMenuGlobalActionTarget({
      action: 'showColumns',
      canOpenColumnsPanel: false
    })).toBeNull()
    expect(resolveGridContextMenuGlobalActionTarget({
      action: 'autoSizeAll',
      canOpenColumnsPanel: false
    })).toBe('autoSizeAll')
    expect(resolveGridContextMenuGlobalActionTarget({
      action: 'resetColumns',
      canOpenColumnsPanel: false
    })).toBe('resetColumns')
    expect(resolveGridContextMenuGlobalActionTarget({
      action: 'autoSize',
      canOpenColumnsPanel: true
    })).toBeNull()

    expect(canExecuteGridContextMenuGroupingAction({
      action: 'removeGroupField',
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridContextMenuGroupingAction({
      action: 'clearGroupFields',
      canShowGroupingItems: true
    })).toBe(true)
    expect(canExecuteGridContextMenuGroupingAction({
      action: 'removeGroupField',
      canShowGroupingItems: false
    })).toBe(false)
    expect(canExecuteGridContextMenuGroupingAction({
      action: 'toggleGroupField',
      canShowGroupingItems: true
    })).toBe(false)

    expect(canExecuteGridContextMenuGroupRowAction({
      action: 'toggleGroupRow',
      isGroupRow: true
    })).toBe(true)
    expect(canExecuteGridContextMenuGroupRowAction({
      action: 'toggleGroupRow',
      isGroupRow: false
    })).toBe(false)
    expect(canExecuteGridContextMenuGroupRowAction({
      action: 'clearGroupFields',
      isGroupRow: true
    })).toBe(false)
  })

  it('resolves context menu grouping action targets without executing side effects', () => {
    expect(resolveGridContextMenuGroupingActionTarget({
      action: 'removeGroupField',
      groupField: 'country',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'removeGroupField',
      field: 'country'
    })
    expect(resolveGridContextMenuGroupingActionTarget({
      action: 'clearGroupFields',
      groupField: 'country',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'clearGroupFields'
    })
    expect(resolveGridContextMenuGroupingActionTarget({
      action: 'removeGroupField',
      groupField: '',
      canShowGroupingItems: true
    })).toBeNull()
    expect(resolveGridContextMenuGroupingActionTarget({
      action: 'removeGroupField',
      groupField: 'country',
      canShowGroupingItems: false
    })).toBeNull()
    expect(resolveGridContextMenuGroupingActionTarget({
      action: 'toggleGroupField',
      groupField: 'country',
      canShowGroupingItems: true
    })).toBeNull()
  })

  it('resolves context menu group row action targets without executing side effects', () => {
    expect(resolveGridContextMenuGroupRowActionTarget({
      action: 'toggleGroupRow',
      rowItem,
      isGroupRow: true
    })).toEqual({
      kind: 'toggleGroupRow',
      row: rowItem.row
    })
    expect(resolveGridContextMenuGroupRowActionTarget({
      action: 'toggleGroupRow',
      rowItem,
      isGroupRow: false
    })).toBeNull()
    expect(resolveGridContextMenuGroupRowActionTarget({
      action: 'clearGroupFields',
      rowItem,
      isGroupRow: true
    })).toBeNull()
    expect(resolveGridContextMenuGroupRowActionTarget({
      action: 'toggleGroupRow',
      rowItem: null,
      isGroupRow: true
    })).toBeNull()
  })

  it('resolves context menu field action targets without executing side effects', () => {
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'sortAsc',
      contextField: 'status',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'sort',
      field: 'status',
      direction: 'asc'
    })
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'clearSort',
      contextField: 'status',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'clearSort',
      field: 'status'
    })
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'pinRight',
      contextField: 'status',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'pinColumn',
      field: 'status',
      pinned: 'right'
    })
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'autoSize',
      contextField: 'status',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'autoSizeColumn',
      field: 'status'
    })
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'toggleGroupField',
      contextField: 'status',
      canShowGroupingItems: true
    })).toEqual({
      kind: 'toggleGroupField',
      field: 'status'
    })
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'toggleGroupField',
      contextField: 'status',
      canShowGroupingItems: false
    })).toBeNull()
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'autoSizeAll',
      contextField: 'status',
      canShowGroupingItems: true
    })).toBeNull()
    expect(resolveGridContextMenuFieldActionTarget({
      action: 'sortAsc',
      contextField: '',
      canShowGroupingItems: true
    })).toBeNull()
  })

  it('truncates and appends submenu depth state immutably', () => {
    const child = { key: 'child', label: '子项', action: 'copy' as const }
    const parent = { key: 'parent', label: '父级', children: [child] }
    const state = {
      openPath: ['root', 'old'],
      submenus: [
        { key: 'root', depth: 1, parentKey: 'root', items: [parent], x: 10, y: 10 },
        { key: 'old', depth: 2, parentKey: 'old', items: [child], x: 20, y: 20 }
      ]
    }

    expect(truncateGridContextMenuDepthState(state, 1)).toEqual({
      openPath: ['root'],
      submenus: [
        { key: 'root', depth: 1, parentKey: 'root', items: [parent], x: 10, y: 10 }
      ]
    })
    expect(resolveGridContextSubmenuEnterState({
      ...state,
      item: parent,
      depth: 1,
      position: { x: 30, y: 40 }
    })).toEqual({
      openPath: ['root', 'parent'],
      submenus: [
        { key: 'root', depth: 1, parentKey: 'root', items: [parent], x: 10, y: 10 },
        { key: 'parent', depth: 2, parentKey: 'parent', items: [child], x: 30, y: 40 }
      ]
    })
    expect(resolveGridContextSubmenuEnterState({
      ...state,
      item: { ...parent, disabled: true },
      depth: 1,
      position: { x: 30, y: 40 }
    })).toEqual(truncateGridContextMenuDepthState(state, 1))
    expect(state.openPath).toEqual(['root', 'old'])
  })

  it('resolves current target column, render row, and local row', () => {
    const columns = [column, { field: 'amount', type: 'number' } as ColumnDef]
    const renderRows = [
      rowItem,
      { row: { id: 2, status: 'B' }, rowId: 2, sourceIndex: 1 }
    ]
    const localRows = [
      { id: 1, status: 'A' },
      { id: 2, status: 'B' }
    ]

    expect(resolveGridContextMenuTargetColumn('status', columns)).toBe(column)
    expect(resolveGridContextMenuTargetColumn('', columns)).toBeNull()
    expect(resolveGridContextMenuTargetColumn('missing', columns)).toBeNull()
    expect(resolveGridContextMenuTargetRenderRow(2, renderRows)).toEqual(renderRows[1])
    expect(resolveGridContextMenuTargetRenderRow(null, renderRows)).toBeNull()
    expect(resolveGridContextMenuTargetRenderRow(3, renderRows)).toBeNull()
    expect(resolveGridContextMenuTargetLocalRow(2, localRows, row => row.id)).toEqual({
      row: localRows[1],
      index: 1,
      rowId: 2
    })
    expect(resolveGridContextMenuTargetLocalRow('2', localRows, row => row.id)).toBeNull()
    expect(resolveGridContextMenuTargetLocalRow(null, localRows, row => row.id)).toBeNull()
  })

  it('resolves copy context by range, active cell, then context target', () => {
    expect(resolveGridContextMenuCopyContext({
      selectedRanges: [rangeMatrix],
      activeCellContext: null,
      targetRowItem: null,
      targetColumn: null
    })).toEqual([rangeMatrix])

    expect(resolveGridContextMenuCopyContext({
      selectedRanges: [],
      activeCellContext: rangeMatrix,
      targetRowItem: rowItem,
      targetColumn: column
    })).toEqual([rangeMatrix])

    expect(resolveGridContextMenuCopyContext({
      selectedRanges: [],
      activeCellContext: null,
      targetRowItem: rowItem,
      targetColumn: column
    })).toEqual([rangeMatrix])

    expect(resolveGridContextMenuCopyContext({
      selectedRanges: [],
      activeCellContext: null,
      targetRowItem: rowItem,
      targetColumn: column,
      isExcludedRow: row => row.id === 1
    })).toBeNull()

    expect(resolveGridContextMenuCopyContext({
      selectedRanges: [],
      activeCellContext: null,
      targetRowItem: rowItem,
      targetColumn: { field: '__row', kind: 'rowNumber' },
      isExcludedColumn: col => col.kind === 'rowNumber'
    })).toBeNull()
  })

  it('resolves active cell as a one-cell range matrix', () => {
    const columns = [column, { field: '__row', kind: 'rowNumber' } as ColumnDef]
    const rows = [rowItem, { row: { id: 2, status: 'B' }, rowId: 2, sourceIndex: 1 }]

    expect(resolveGridContextMenuSingleCellSelection({
      activeCell: { rowId: 1, field: 'status' },
      renderRows: rows,
      renderColumns: columns
    })).toEqual(rangeMatrix)

    expect(resolveGridContextMenuSingleCellSelection({
      activeCell: { rowId: 1, field: '__row' },
      renderRows: rows,
      renderColumns: columns,
      isExcludedColumn: col => col.kind === 'rowNumber'
    })).toBeNull()

    expect(resolveGridContextMenuSingleCellSelection({
      activeCell: { rowId: 2, field: 'status' },
      renderRows: rows,
      renderColumns: columns,
      isExcludedRow: row => row.id === 2
    })).toBeNull()

    expect(resolveGridContextMenuSingleCellSelection({
      activeCell: null,
      renderRows: rows,
      renderColumns: columns
    })).toBeNull()
  })

  it('resolves paste and cut availability from current menu target state', () => {
    expect(canPasteGridContextMenu({
      targetColumn: column,
      hasActiveCell: false,
      selectedRangeCount: 0
    })).toBe(true)
    expect(canPasteGridContextMenu({
      targetColumn: { field: 'readonly', editable: false },
      hasActiveCell: true,
      selectedRangeCount: 1
    })).toBe(false)
    expect(canPasteGridContextMenu({
      targetColumn: { field: 'group', kind: 'groupTree' },
      hasActiveCell: true,
      selectedRangeCount: 1
    })).toBe(false)
    expect(canPasteGridContextMenu({
      targetColumn: null,
      hasActiveCell: false,
      selectedRangeCount: 1
    })).toBe(true)

    expect(canCutGridContextMenu({
      isGroupTreeTarget: true,
      selectedRanges: [rangeMatrix],
      hasTargetRow: true,
      targetColumn: column
    })).toBe(false)
    expect(canCutGridContextMenu({
      isGroupTreeTarget: false,
      selectedRanges: [{ ...rangeMatrix, columns: [{ field: 'readonly', editable: false }] }],
      hasTargetRow: true,
      targetColumn: column
    })).toBe(false)
    expect(canCutGridContextMenu({
      isGroupTreeTarget: false,
      selectedRanges: [rangeMatrix],
      hasTargetRow: false,
      targetColumn: null
    })).toBe(true)
    expect(canCutGridContextMenu({
      isGroupTreeTarget: false,
      selectedRanges: [],
      activeCellContext: rangeMatrix,
      hasTargetRow: false,
      targetColumn: null
    })).toBe(true)
    expect(canCutGridContextMenu({
      isGroupTreeTarget: false,
      selectedRanges: [],
      hasTargetRow: true,
      targetColumn: column
    })).toBe(true)

    expect(canWriteGridContextMenuTargetCell({
      hasTargetRow: true,
      targetColumn: column
    })).toBe(true)
    expect(canWriteGridContextMenuTargetCell({
      hasTargetRow: false,
      targetColumn: column
    })).toBe(false)
    expect(canWriteGridContextMenuTargetCell({
      hasTargetRow: true,
      targetColumn: null
    })).toBe(false)
    expect(canWriteGridContextMenuTargetCell({
      hasTargetRow: true,
      targetColumn: { field: 'readonly', editable: false }
    })).toBe(false)
  })

  it('builds extension context with selected range fallback', () => {
    const fallbackRangeData = {
      columns: [{ field: 'status', header: '状态' }],
      rows: [rowItem.row],
      fieldOrder: ['status']
    }

    expect(buildGridContextMenuExtensionContext({
      rowItem,
      rowId: 1,
      field: 'status',
      column,
      fallbackSelectedRangeData: fallbackRangeData
    })).toEqual({
      row: rowItem.row,
      rowId: 1,
      field: 'status',
      column,
      selectedRangeData: fallbackRangeData
    })

    expect(buildGridContextMenuExtensionContext({
      rowId: null,
      field: null
    })).toEqual({
      row: null,
      rowId: null,
      field: null,
      column: null,
      selectedRangeData: null
    })
  })

  it('resolves custom context menu items only from function callbacks', () => {
    const context = buildGridContextMenuExtensionContext({
      rowItem,
      rowId: 1,
      field: 'status',
      column
    })
    const customItems = [{ key: 'inspect', label: '检查' }]

    expect(resolveGridContextMenuCustomItems({
      customItems: () => customItems,
      context
    })).toBe(customItems)
    expect(resolveGridContextMenuCustomItems({
      customItems: customItems as unknown,
      context
    })).toEqual([])
    expect(resolveGridContextMenuCustomItems({
      context
    })).toEqual([])
  })

  it('resolves cleared cell values through typed parser only when needed', () => {
    const parseCalls: Array<{ row: any; column: ColumnDef; value: any }> = []
    const parseValue = (row: any, col: ColumnDef, value: any) => {
      parseCalls.push({ row, column: col, value })
      return col.type === 'number' ? 0 : null
    }

    expect(getGridClearedCellValue({
      row: rowItem.row,
      column: { field: 'amount', type: 'number' },
      parseValue
    })).toBe(0)
    expect(getGridClearedCellValue({
      row: rowItem.row,
      column,
      parseValue
    })).toBe('')
    expect(parseCalls).toHaveLength(1)
    expect(parseCalls[0]).toMatchObject({
      row: rowItem.row,
      column: { field: 'amount', type: 'number' },
      value: ''
    })
  })

  it('resolves paste fallback target from explicit row or active selection', () => {
    const rows = [rowItem]
    const columns = [column, { field: '__row', kind: 'rowNumber' } as ColumnDef]

    expect(resolveGridContextMenuPasteFallbackTarget({
      fallbackRowId: 1,
      fallbackField: 'status',
      renderRows: rows,
      renderColumns: columns,
      isExcludedColumn: col => col.kind === 'rowNumber'
    })).toEqual({ rowItem, column })

    expect(resolveGridContextMenuPasteFallbackTarget({
      fallbackRowId: 1,
      fallbackField: '__row',
      renderRows: rows,
      renderColumns: columns,
      isExcludedColumn: col => col.kind === 'rowNumber'
    })).toBeNull()

    expect(resolveGridContextMenuPasteFallbackTarget({
      fallbackRowId: 1,
      fallbackField: 'status',
      renderRows: rows,
      renderColumns: columns,
      isExcludedRow: row => row.id === 1
    })).toBeNull()

    expect(resolveGridContextMenuPasteFallbackTarget({
      renderRows: rows,
      renderColumns: columns,
      activeCellContext: rangeMatrix
    })).toEqual({ rowItem, column })
  })

  it('builds paste target matrices from selection or fallback cell', () => {
    const fallbackTarget = { rowItem, column }

    expect(buildGridContextMenuPasteTargetMatrices({
      selectedMatrices: [rangeMatrix],
      fallbackTarget
    })).toEqual([rangeMatrix])
    expect(buildGridContextMenuPasteTargetMatrices({
      selectedMatrices: [],
      fallbackTarget
    })).toEqual([{
      rows: [rowItem.row],
      columns: [column],
      entries: [rowItem]
    }])
    expect(buildGridContextMenuPasteTargetMatrices({
      selectedMatrices: [],
      fallbackTarget: null
    })).toEqual([])
  })

  it('builds paste patches by repeating clipboard matrix over target ranges', () => {
    const amountColumn: ColumnDef = { field: 'amount', type: 'number' }
    const rows = [
      { id: 1, status: 'A', amount: 1 },
      { id: 2, status: 'B', amount: 2 },
      { id: 3, status: 'C', amount: 3 }
    ]
    const targetMatrix: GridRangeMatrix = {
      columns: [column, amountColumn],
      rows,
      entries: rows.map((row, index) => ({
        row,
        rowId: row.id,
        sourceIndex: index
      }))
    }
    const parseCalls: Array<{ row: any; column: ColumnDef; value: any }> = []
    const patches = buildGridContextMenuPastePatches({
      matrix: [['X', '10'], ['Y']],
      targetMatrices: [targetMatrix],
      parseValue: (row, col, value) => {
        parseCalls.push({ row, column: col, value })
        return col.type === 'number' ? Number(value || 0) : String(value)
      }
    })

    expect(patches).toEqual([
      { rowId: 1, column, value: 'X' },
      { rowId: 1, column: amountColumn, value: 10 },
      { rowId: 2, column, value: 'Y' },
      { rowId: 2, column: amountColumn, value: Number.NaN },
      { rowId: 3, column, value: 'X' },
      { rowId: 3, column: amountColumn, value: 10 }
    ])
    expect(parseCalls.map(call => [call.row.id, call.column.field, call.value])).toEqual([
      [1, 'status', 'X'],
      [1, 'amount', '10'],
      [2, 'status', 'Y'],
      [2, 'amount', 'Y'],
      [3, 'status', 'X'],
      [3, 'amount', '10']
    ])
    expect(buildGridContextMenuPastePatches({
      matrix: [],
      targetMatrices: [targetMatrix],
      parseValue: () => ''
    })).toEqual([])
  })

  it('builds clear patches for every selected range cell', () => {
    const amountColumn: ColumnDef = { field: 'amount', type: 'number' }
    const rows = [
      { id: 1, status: 'A', amount: 1 },
      { id: 2, status: 'B', amount: 2 }
    ]
    const matrix: GridRangeMatrix = {
      columns: [column, amountColumn],
      rows,
      entries: rows.map((row, index) => ({
        row,
        rowId: row.id,
        sourceIndex: index
      }))
    }

    expect(buildGridContextMenuClearPatches({
      matrices: [matrix],
      getClearedValue: (row, col) => col.type === 'number' ? 0 : `${row.id}:${col.field}:clear`
    })).toEqual([
      { rowId: 1, column, value: '1:status:clear' },
      { rowId: 1, column: amountColumn, value: 0 },
      { rowId: 2, column, value: '2:status:clear' },
      { rowId: 2, column: amountColumn, value: 0 }
    ])

    expect(buildGridContextMenuClearPatches({
      matrices: [],
      getClearedValue: () => ''
    })).toEqual([])
  })

  it('resolves clear target matrices from explicit override, selection, or active cell', () => {
    const secondaryRange: GridRangeMatrix = {
      columns: [{ field: 'amount', type: 'number' }],
      rows: [{ id: 2, amount: 12 }],
      entries: [{ row: { id: 2, amount: 12 }, rowId: 2, sourceIndex: 1 }]
    }

    expect(resolveGridContextMenuClearTargetMatrices({
      selectionOverride: [secondaryRange],
      selectedMatrices: [rangeMatrix],
      singleCellSelection: rangeMatrix
    })).toEqual([secondaryRange])
    expect(resolveGridContextMenuClearTargetMatrices({
      selectionOverride: secondaryRange,
      selectedMatrices: [rangeMatrix]
    })).toEqual([secondaryRange])
    expect(resolveGridContextMenuClearTargetMatrices({
      selectedMatrices: [rangeMatrix],
      singleCellSelection: secondaryRange
    })).toEqual([rangeMatrix])
    expect(resolveGridContextMenuClearTargetMatrices({
      selectedMatrices: [],
      singleCellSelection: secondaryRange
    })).toEqual([secondaryRange])
    expect(resolveGridContextMenuClearTargetMatrices({
      selectedMatrices: [],
      singleCellSelection: null
    })).toEqual([])
  })

  it('resolves menu click intent before event side effects', () => {
    expect(resolveGridContextMenuClickIntent({ key: 'disabled', disabled: true })).toEqual({ kind: 'ignore' })
    expect(resolveGridContextMenuClickIntent({
      key: 'submenu',
      children: [{ key: 'child', action: 'copy' }]
    })).toEqual({ kind: 'submenu' })
    expect(resolveGridContextMenuClickIntent({
      key: 'custom_a',
      action: 'custom',
      customKey: 'a'
    })).toEqual({ kind: 'custom', key: 'a' })
    expect(resolveGridContextMenuClickIntent({
      key: 'copy',
      action: 'copy'
    })).toEqual({ kind: 'action', action: 'copy' })
    expect(resolveGridContextMenuClickIntent({ key: 'separator', type: 'separator' })).toEqual({ kind: 'ignore' })

    expect(resolveGridContextMenuClickDispatch({ kind: 'ignore' })).toEqual({ kind: 'ignore' })
    expect(resolveGridContextMenuClickDispatch({ kind: 'submenu' })).toEqual({ kind: 'ignore' })
    expect(resolveGridContextMenuClickDispatch({ kind: 'custom', key: 'a' })).toEqual({ kind: 'custom', key: 'a' })
    expect(resolveGridContextMenuClickDispatch({ kind: 'action', action: 'copy' })).toEqual({
      kind: 'action',
      action: 'copy'
    })
  })
})
