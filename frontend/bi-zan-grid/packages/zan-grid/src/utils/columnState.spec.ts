import { defineComponent, isProxy, reactive } from 'vue'
import { describe, expect, it } from 'vitest'
import type { ColumnDef } from '../types'
import {
  applyGridColumnStateSnapshot,
  buildGridColumnStateSnapshot,
  cloneColumnsForState,
  prepareGridColumnsForState,
  showAllGridColumns,
  updateGridColumnHidden,
  updateGridColumnPinned
} from './columnState'

describe('cloneColumnsForState', () => {
  it('keeps renderer and editor components out of reactive proxies', () => {
    const CellRenderer = defineComponent({
      name: 'StatusCell',
      setup: () => () => null
    })
    const CellEditor = defineComponent({
      name: 'StatusEditor',
      setup: () => () => null
    })

    const columns: ColumnDef[] = [
      {
        field: 'status',
        header: 'Status',
        cellRenderer: CellRenderer,
        cellEditor: CellEditor
      }
    ]

    const [column] = reactive(cloneColumnsForState(columns))

    expect(isProxy(column.cellRenderer)).toBe(false)
    expect(isProxy(column.cellEditor)).toBe(false)
    expect(column.cellRenderer).toBe(CellRenderer)
    expect(column.cellEditor).toBe(CellEditor)
  })

  it('builds a serializable grid column state snapshot', () => {
    expect(buildGridColumnStateSnapshot([
      {
        field: 'name',
        width: 180,
        hide: true,
        pinned: 'left',
        aggFunc: 'custom',
        aggFormula: 'value/count',
        conditionalFormat: { type: 'dataBar' },
        cellRenderer: () => null
      }
    ])).toEqual([
      {
        field: 'name',
        width: 180,
        hide: true,
        pinned: 'left',
        aggFunc: 'custom',
        aggFormula: 'value/count',
        conditionalFormat: { type: 'dataBar' }
      }
    ])
  })

  it('prepares runtime columns with raw components and sanitized aggregate settings', () => {
    const CellRenderer = defineComponent({
      name: 'RuntimeCell',
      setup: () => () => null
    })
    const [textColumn, numberColumn] = reactive(prepareGridColumnsForState([
      { field: 'status', cellRenderer: CellRenderer, aggFunc: 'sum' },
      { field: 'total', type: 'number', aggFunc: 'custom', aggFormula: undefined }
    ]))

    expect(isProxy(textColumn.cellRenderer)).toBe(false)
    expect(textColumn.cellRenderer).toBe(CellRenderer)
    expect(textColumn.aggFunc).toBeUndefined()
    expect(numberColumn.aggFunc).toBe('custom')
    expect(numberColumn.aggFormula).toBe('')
  })

  it('applies column state order, visibility, pinning, width and aggregate settings', () => {
    const columns: ColumnDef[] = [
      { field: 'name' },
      { field: 'value', type: 'number' },
      { field: 'status' }
    ]

    expect(applyGridColumnStateSnapshot(columns, [
      { field: 'value', width: 120, pinned: 'right', aggFunc: 'sum', conditionalFormat: { type: 'colorScale' } },
      { field: 'name', hide: true, aggFunc: 'custom', aggFormula: 'value/count' }
    ])).toEqual([
      {
        field: 'value',
        type: 'number',
        width: 120,
        hide: undefined,
        pinned: 'right',
        aggFunc: 'sum',
        aggFormula: undefined,
        conditionalFormat: { type: 'colorScale' }
      },
      {
        field: 'name',
        width: undefined,
        hide: true,
        pinned: undefined,
        aggFunc: 'custom',
        aggFormula: 'value/count',
        conditionalFormat: undefined
      },
      { field: 'status' }
    ])
  })

  it('keeps custom aggregate formula only when custom aggregate is allowed', () => {
    expect(applyGridColumnStateSnapshot([
      { field: 'total', type: 'number' }
    ], [
      { field: 'total', aggFunc: 'custom', aggFormula: 'sum/count' }
    ])).toEqual([
      {
        field: 'total',
        type: 'number',
        width: undefined,
        hide: undefined,
        pinned: undefined,
        aggFunc: 'custom',
        aggFormula: 'sum/count',
        conditionalFormat: undefined
      }
    ])
  })

  it('updates column pinning and visibility immutably', () => {
    const columns: ColumnDef[] = [
      { field: 'name', pinned: 'left' },
      { field: 'status', hide: true }
    ]

    expect(updateGridColumnPinned(columns, 'name', 'right')).toEqual([
      { field: 'name', pinned: 'right' },
      { field: 'status', hide: true }
    ])
    expect(updateGridColumnPinned(columns, 'name', '')).toEqual([
      { field: 'name', pinned: undefined },
      { field: 'status', hide: true }
    ])
    expect(updateGridColumnHidden(columns, 'status', false)).toEqual([
      { field: 'name', pinned: 'left' },
      { field: 'status', hide: false }
    ])
    expect(showAllGridColumns(columns)).toEqual([
      { field: 'name', pinned: 'left', hide: false },
      { field: 'status', hide: false }
    ])
    expect(columns).toEqual([
      { field: 'name', pinned: 'left' },
      { field: 'status', hide: true }
    ])
  })
})
