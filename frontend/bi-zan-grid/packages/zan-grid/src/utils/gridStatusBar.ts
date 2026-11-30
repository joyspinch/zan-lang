import type { ColumnDef } from '../types'
import { parseStrictNumber } from './number'

export interface GridStatusRangeMatrix {
  columns: ColumnDef[]
  rows: any[]
  entries: Array<unknown>
}

export interface GridStatusNumericSummary {
  label: string
  field: string
  count: number
  sum: number | string
  avg: number | string
  min: number | string
  max: number | string
}

export interface GridSortStatusInput {
  rowModelType: 'client' | 'server'
  running: boolean
  fallback: boolean
}

export interface GridServerAggregationHintInput {
  rowModelType: 'client' | 'server'
  showPinnedBottomTotals: boolean
  hasServerSummaryValues: boolean
  serverSummaryScope: 'full' | 'loaded'
  loadedRowCount: number
  totalRowCount: number
}

export interface BuildGridStatusNumericSummariesInput {
  rowModelType: 'client' | 'server'
  selectedMatrices: GridStatusRangeMatrix[]
  visibleColumns: ColumnDef[]
  processedRows: any[]
  displayedRowCount: number
  maxScanRows: number
  isExcludedRow?: (row: any) => boolean
  maxSummaryItems?: number
}

export const countGridStatusSelectableRows = (
  rows: Iterable<any>,
  isSelectableRow: (row: any) => boolean
): number => {
  let count = 0
  for (const row of rows) {
    if (isSelectableRow(row)) {
      count += 1
    }
  }
  return count
}

export const countGridStatusSelectableRowsInBlocks = (
  rowBlocks: Iterable<Iterable<any>>,
  isSelectableRow: (row: any) => boolean
): number => {
  let count = 0
  for (const rows of rowBlocks) {
    count += countGridStatusSelectableRows(rows, isSelectableRow)
  }
  return count
}

export const getGridStatusTotalRows = (
  rowModelType: 'client' | 'server',
  localRowCount: number,
  serverRowCount: number
): number => {
  if (rowModelType === 'server') {
    return Math.max(0, serverRowCount)
  }
  return Math.max(0, localRowCount)
}

export const getGridStatusDisplayedRows = (
  rowModelType: 'client' | 'server',
  processedRows: Iterable<any>,
  serverRowCount: number,
  isSelectableRow: (row: any) => boolean
): number => {
  if (rowModelType === 'server') {
    return Math.max(0, serverRowCount)
  }
  return countGridStatusSelectableRows(processedRows, isSelectableRow)
}

export const getGridStatusLoadedRows = (
  rowModelType: 'client' | 'server',
  processedRows: Iterable<any>,
  serverRowBlocks: Iterable<Iterable<any>>,
  isSelectableRow: (row: any) => boolean
): number => {
  if (rowModelType !== 'server') {
    return countGridStatusSelectableRows(processedRows, isSelectableRow)
  }
  return countGridStatusSelectableRowsInBlocks(serverRowBlocks, isSelectableRow)
}

export const getGridStatusPageRows = (
  rowModelType: 'client' | 'server',
  pagedRows: Iterable<any>,
  serverRowCount: number,
  isSelectableRow: (row: any) => boolean
): number => {
  if (rowModelType === 'server') {
    return Math.max(0, serverRowCount)
  }
  return countGridStatusSelectableRows(pagedRows, isSelectableRow)
}

export const getGridSortStatusText = (input: GridSortStatusInput) => {
  if (input.rowModelType === 'server') {
    return ''
  }
  if (input.running) {
    return '排序中...'
  }
  if (input.fallback) {
    return '排序回退：主线程'
  }
  return ''
}

export const getGridServerAggregationHint = (input: GridServerAggregationHintInput) => {
  if (!input.showPinnedBottomTotals || input.rowModelType !== 'server') {
    return ''
  }

  const total = Math.max(0, input.totalRowCount)
  if (input.hasServerSummaryValues && input.serverSummaryScope === 'full') {
    return `页脚聚合使用服务端全量汇总（${total} 行）`
  }

  const loaded = Math.max(0, input.loadedRowCount)
  if (total <= 0 || loaded >= total) {
    return ''
  }

  return `页脚聚合使用已加载分块 ${loaded}/${total}`
}

export const getGridStatusSummaryScanRows = (displayedRowCount: number, maxScanRows: number) => {
  return Math.min(Math.max(0, displayedRowCount), Math.max(0, maxScanRows))
}

export const isGridStatusSummaryApproximate = (displayedRowCount: number, maxScanRows: number) => {
  return Math.max(0, displayedRowCount) > Math.max(0, maxScanRows)
}

export const getGridSelectedRangeStatus = (matrices: GridStatusRangeMatrix[]) => {
  if (matrices.length === 0) {
    return ''
  }

  const cellCount = matrices.reduce((total, matrix) => {
    return total + matrix.entries.length * matrix.columns.length
  }, 0)
  return `${matrices.length} 区 / ${cellCount} 单元格`
}

const getNumericColumnsFromMatrices = (matrices: GridStatusRangeMatrix[]) => {
  return [
    ...new Map(
      matrices
        .flatMap(matrix => matrix.columns)
        .filter(column => column.type === 'number')
        .map(column => [column.field, column])
    ).values()
  ]
}

const getNumericRowsForStatus = (input: BuildGridStatusNumericSummariesInput) => {
  if (input.selectedMatrices.length > 0) {
    return input.selectedMatrices.flatMap(matrix => matrix.rows)
  }

  const isExcludedRow = input.isExcludedRow || (() => false)
  const baseRows = input.processedRows.filter(row => !isExcludedRow(row))
  return isGridStatusSummaryApproximate(input.displayedRowCount, input.maxScanRows)
    ? baseRows.slice(0, Math.max(0, input.maxScanRows))
    : baseRows
}

export const buildGridStatusNumericSummaries = (
  input: BuildGridStatusNumericSummariesInput
): GridStatusNumericSummary[] => {
  if (input.rowModelType === 'server' && input.selectedMatrices.length === 0) {
    return []
  }

  const numericColumns = input.selectedMatrices.length > 0
    ? getNumericColumnsFromMatrices(input.selectedMatrices)
    : input.visibleColumns.filter(column => column.type === 'number')
  const rows = getNumericRowsForStatus(input)
  const maxSummaryItems = input.maxSummaryItems ?? 3

  return numericColumns
    .map((column) => {
      let count = 0
      let sum = 0
      let min = Infinity
      let max = -Infinity

      for (let i = 0; i < rows.length; i += 1) {
        const numericValue = parseStrictNumber(rows[i]?.[column.field])
        if (numericValue === null) {
          continue
        }
        count += 1
        sum += numericValue
        if (numericValue < min) {
          min = numericValue
        }
        if (numericValue > max) {
          max = numericValue
        }
      }

      if (count === 0) {
        return {
          label: column.header || column.field,
          field: column.field,
          count: 0,
          sum: 0,
          avg: 0,
          min: 0,
          max: 0
        }
      }

      const fmt = (val: number): number | string => {
        const rounded = Number(val.toFixed(2))
        if (typeof column.formatter === 'function') {
          return String(column.formatter(rounded, {}) ?? rounded)
        }
        return rounded
      }

      return {
        label: column.header || column.field,
        field: column.field,
        count,
        sum: fmt(sum),
        avg: fmt(sum / count),
        min: fmt(min),
        max: fmt(max)
      }
    })
    .slice(0, maxSummaryItems)
}
