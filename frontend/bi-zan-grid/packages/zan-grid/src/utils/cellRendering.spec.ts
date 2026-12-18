import { describe, expect, it } from 'vitest'
import {
  canStartGridCellEdit,
  canStartGridCellEditorFromClick,
  getGridCellDisplayContent,
  getGridEditorInputValue,
  isGridCellRendererInViewport,
  isGridEditingCellMatch,
  parseGridEditorValue,
  resolveGridCellClickStructuralAction,
  shouldClearGridCellRangeOnCellClick,
  shouldRenderGridCellRenderer,
  shouldRenderGridCellRendererForRow,
  shouldRenderGridSparklineCell,
  shouldSuppressGridCellClickAfterRangeDrag
} from './cellRendering'
import type { ColumnDef } from '../types'

const renderer = {} as any

describe('cell rendering helpers', () => {
  it('resolves structural cell click actions', () => {
    expect(resolveGridCellClickStructuralAction({ field: '__select', kind: 'selection' }, false)).toBe('ignore')
    expect(resolveGridCellClickStructuralAction({ field: '__tree', kind: 'treeToggle' }, false)).toBe('toggleTree')
    expect(resolveGridCellClickStructuralAction({ field: '__detail', kind: 'detailToggle' }, false)).toBe('toggleDetail')
    expect(resolveGridCellClickStructuralAction({ field: '__group', kind: 'groupTree' }, true)).toBe('toggleGroup')
    expect(resolveGridCellClickStructuralAction({ field: '__group', kind: 'groupTree' }, false)).toBeNull()
    expect(resolveGridCellClickStructuralAction({ field: 'name' }, false)).toBeNull()
  })

  it('resolves cell click range and editor decisions', () => {
    expect(shouldSuppressGridCellClickAfterRangeDrag({
      suppressNextClick: true,
      hasCellRangeSelection: true,
      inSelectedRange: true
    })).toBe(true)
    expect(shouldSuppressGridCellClickAfterRangeDrag({
      suppressNextClick: true,
      hasCellRangeSelection: false,
      inSelectedRange: true
    })).toBe(false)
    expect(shouldClearGridCellRangeOnCellClick({
      hasCellRangeSelection: true,
      inSelectedRange: false
    })).toBe(true)
    expect(shouldClearGridCellRangeOnCellClick({
      hasCellRangeSelection: true,
      inSelectedRange: true
    })).toBe(false)
    expect(canStartGridCellEditorFromClick({
      editable: true,
      hasCellEditor: true,
      cellRangeDragActive: false
    })).toBe(true)
    expect(canStartGridCellEditorFromClick({
      editable: false,
      hasCellEditor: true,
      cellRangeDragActive: false
    })).toBe(false)
    expect(canStartGridCellEditorFromClick({
      editable: true,
      hasCellEditor: false,
      cellRangeDragActive: false
    })).toBe(false)
    expect(canStartGridCellEditorFromClick({
      editable: true,
      hasCellEditor: true,
      cellRangeDragActive: true
    })).toBe(false)
    expect(canStartGridCellEditorFromClick({
      editable: true,
      hasCellEditor: true,
      cellRangeDragActive: false,
      ctrlKey: true
    })).toBe(false)
  })

  it('checks direct cell edit start eligibility', () => {
    expect(canStartGridCellEdit({ rowId: 'loading_0' })).toBe(false)
    expect(canStartGridCellEdit({ rowId: 1 })).toBe(true)
    expect(canStartGridCellEdit({ rowId: 1, row: { id: 1 }, syntheticRow: false, loadingRow: false })).toBe(true)
    expect(canStartGridCellEdit({ rowId: 1, row: { __kind: 'group' }, syntheticRow: true, loadingRow: false })).toBe(false)
    expect(canStartGridCellEdit({ rowId: 1, row: { __loadingRow: true }, syntheticRow: false, loadingRow: true })).toBe(false)
  })

  it('matches the active editing cell by row id and field', () => {
    expect(isGridEditingCellMatch({ rowId: 1, field: 'name' }, 1, 'name')).toBe(true)
    expect(isGridEditingCellMatch({ rowId: 1, field: 'name' }, 1, 'amount')).toBe(false)
    expect(isGridEditingCellMatch({ rowId: 1, field: 'name' }, '1', 'name')).toBe(false)
    expect(isGridEditingCellMatch(null, 1, 'name')).toBe(false)
  })

  it('parses editor values by parser and column type', () => {
    const parserColumn: ColumnDef = {
      field: 'amount',
      valueParser: value => `parsed:${value}`
    }

    expect(parseGridEditorValue({}, parserColumn, '1')).toBe('parsed:1')
    expect(parseGridEditorValue({}, { field: 'amount', type: 'number' }, '')).toBeNull()
    expect(parseGridEditorValue({}, { field: 'amount', type: 'number' }, '12.5')).toBe(12.5)
    expect(parseGridEditorValue({}, { field: 'amount', type: 'number' }, 'bad')).toBe('bad')
    expect(parseGridEditorValue({}, { field: 'date', type: 'date' }, '')).toBeNull()
    expect(parseGridEditorValue({}, { field: 'name' }, 'A')).toBe('A')
  })

  it('formats editor input values as strings', () => {
    expect(getGridEditorInputValue({ name: null }, { field: 'name' })).toBe('')
    expect(getGridEditorInputValue({ name: undefined }, { field: 'name' })).toBe('')
    expect(getGridEditorInputValue({ name: 123 }, { field: 'name' })).toBe('123')
  })

  it('checks renderer viewport constraints', () => {
    const column: ColumnDef = { field: 'name', cellRenderer: renderer }
    const centerSet = new Set(['name'])

    expect(isGridCellRendererInViewport(5, column, {
      limitCellRenderersToViewport: false,
      virtualEnabled: true,
      viewportRowStartIndex: 10,
      viewportRowEndIndex: 20
    })).toBe(true)
    expect(isGridCellRendererInViewport(5, column, {
      virtualEnabled: true,
      viewportRowStartIndex: 10,
      viewportRowEndIndex: 20
    })).toBe(false)
    expect(isGridCellRendererInViewport(12, column, {
      virtualEnabled: true,
      viewportRowStartIndex: 10,
      viewportRowEndIndex: 20,
      columnVirtualEnabled: true,
      centerViewportColumnFieldSet: centerSet
    })).toBe(true)
    expect(isGridCellRendererInViewport(12, { ...column, field: 'other' }, {
      virtualEnabled: true,
      viewportRowStartIndex: 10,
      viewportRowEndIndex: 20,
      columnVirtualEnabled: true,
      centerViewportColumnFieldSet: centerSet
    })).toBe(false)
    expect(isGridCellRendererInViewport(12, { ...column, pinned: 'left' }, {
      virtualEnabled: true,
      viewportRowStartIndex: 10,
      viewportRowEndIndex: 20,
      columnVirtualEnabled: true,
      centerViewportColumnFieldSet: new Set()
    })).toBe(true)
  })

  it('checks renderer scroll deferral and row eligibility', () => {
    const column: ColumnDef = { field: 'name', cellRenderer: renderer }
    const state = {
      virtualEnabled: false,
      cellRendererScrollActive: true
    }

    expect(shouldRenderGridCellRenderer(0, { field: 'name' }, state)).toBe(false)
    expect(shouldRenderGridCellRenderer(0, column, state)).toBe(false)
    expect(shouldRenderGridCellRenderer(0, { ...column, cellRendererDeferOnScroll: false }, state)).toBe(true)
    expect(shouldRenderGridCellRenderer(0, column, { ...state, deferCellRenderersOnScroll: false })).toBe(true)
    expect(shouldRenderGridCellRendererForRow(0, column, { ...state, cellRendererScrollActive: false })).toBe(true)
    expect(shouldRenderGridCellRendererForRow(0, column, { ...state, cellRendererScrollActive: false, isSyntheticRow: true })).toBe(false)
    expect(shouldRenderGridCellRendererForRow(0, { ...column, kind: 'selection' }, { ...state, cellRendererScrollActive: false })).toBe(false)
  })

  it('checks sparkline renderer eligibility', () => {
    expect(shouldRenderGridSparklineCell({ field: 'trend', sparkline: true }, {})).toBe(true)
    expect(shouldRenderGridSparklineCell({ field: 'trend', sparkline: { enabled: false } }, {})).toBe(false)
    expect(shouldRenderGridSparklineCell({ field: 'trend', sparkline: true, cellRenderer: renderer }, {})).toBe(false)
    expect(shouldRenderGridSparklineCell({ field: 'trend', sparkline: true }, { isSpecialColumn: true })).toBe(false)
    expect(shouldRenderGridSparklineCell({ field: 'trend', sparkline: true }, { isLoadingRow: true })).toBe(false)
  })

  it('resolves plain cell display content and renderer fallback', () => {
    const row = { name: 'Alice' }
    const base = {
      row,
      rowId: 1,
      rowIndex: 2,
      isExcludedRow: (item: any) => !!item.synthetic,
      shouldRenderCellRenderer: () => true,
      getCellRendererFallbackContent: () => 'fallback',
      formatCell: (item: any, column: ColumnDef) => item[column.field]
    }

    expect(getGridCellDisplayContent({ ...base, column: { field: '__row_number__', kind: 'rowNumber' } })).toBe(3)
    expect(getGridCellDisplayContent({
      ...base,
      pageIndexOffset: 40,
      column: { field: '__row_number__', kind: 'rowNumber' }
    })).toBe(43)
    expect(getGridCellDisplayContent({
      ...base,
      row: { synthetic: true },
      column: { field: '__row_number__', kind: 'rowNumber' }
    })).toBe('')
    expect(getGridCellDisplayContent({ ...base, column: { field: '__selection__', kind: 'selection' } })).toBe('')
    expect(getGridCellDisplayContent({ ...base, column: { field: '__tree__', kind: 'treeToggle' } })).toBe('')
    expect(getGridCellDisplayContent({
      ...base,
      shouldRenderCellRenderer: () => false,
      column: { field: 'name', cellRenderer: renderer }
    })).toBe('fallback')
    expect(getGridCellDisplayContent({ ...base, column: { field: 'name' } })).toBe('Alice')
  })
})
