import { markRaw } from 'vue'
import type { ColumnDef, GridState } from '../types'
import { normalizeAggFuncForColumn, sanitizeColumnsAggFunc } from './gridAggregation'
import { reorderColumnsByFields } from './columnOrder'

const sanitizeColumnComponent = <T>(component: T): T => {
  if (!component || (typeof component !== 'object' && typeof component !== 'function')) {
    return component
  }

  return markRaw(component)
}

const cloneColumn = (column: ColumnDef): ColumnDef => ({
  ...column,
  cellRenderer: sanitizeColumnComponent(column.cellRenderer),
  cellEditor: sanitizeColumnComponent(column.cellEditor)
})

export const cloneColumnsForState = (source: ColumnDef[]): ColumnDef[] => source.map(cloneColumn)

export const prepareGridColumnsForState = (source: ColumnDef[]): ColumnDef[] => {
  return sanitizeColumnsAggFunc(cloneColumnsForState(source))
}

export const buildGridColumnStateSnapshot = (
  columns: ColumnDef[]
): GridState['columns'] => {
  return columns.map(col => ({
    field: col.field,
    width: col.width,
    hide: col.hide,
    pinned: col.pinned,
    aggFunc: col.aggFunc,
    aggFormula: col.aggFormula,
    conditionalFormat: col.conditionalFormat
  }))
}

export const applyGridColumnStateSnapshot = (
  columns: ColumnDef[],
  stateColumns: GridState['columns'] | null | undefined
): ColumnDef[] => {
  if (!Array.isArray(stateColumns)) {
    return columns
  }

  const incomingMap = new Map(stateColumns.map(item => [item.field, item]))
  const reorderedColumns = reorderColumnsByFields(columns, stateColumns.map(item => item.field))
  return reorderedColumns.map((column) => {
    const incoming = incomingMap.get(column.field)
    if (!incoming) {
      return column
    }
    return {
      ...column,
      width: incoming.width,
      hide: incoming.hide,
      pinned: incoming.pinned,
      aggFunc: normalizeAggFuncForColumn(column, incoming.aggFunc),
      aggFormula: incoming.aggFunc === 'custom' ? String(incoming.aggFormula || '') : undefined,
      conditionalFormat: incoming.conditionalFormat
    }
  })
}

export const updateGridColumnPinned = (
  columns: ColumnDef[],
  field: string,
  pinned: string | null | undefined
): ColumnDef[] => {
  const normalizedPinned = pinned === 'left' || pinned === 'right' ? pinned : undefined
  return columns.map((column) => {
    if (column.field !== field) {
      return column
    }
    return {
      ...column,
      pinned: normalizedPinned
    }
  })
}

export const updateGridColumnHidden = (
  columns: ColumnDef[],
  field: string,
  hidden: boolean
): ColumnDef[] => {
  return columns.map((column) => {
    if (column.field !== field) {
      return column
    }
    return {
      ...column,
      hide: hidden
    }
  })
}

export const showAllGridColumns = (columns: ColumnDef[]): ColumnDef[] => {
  return columns.map(column => ({
    ...column,
    hide: false
  }))
}
