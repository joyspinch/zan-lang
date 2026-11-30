import type {
  ColumnConditionalFormat,
  ColumnConditionalFormatConfig,
  ColumnDef,
  ConditionalFormatValueStats,
  GridConditionalFormatPreset
} from '../types'
import { parseStrictNumber } from './number'

export interface GridConditionalFormatColumnStatsEntry extends ConditionalFormatValueStats {
  count: number
}

export interface GridConditionalFormatSelectionState {
  rowSelected?: boolean
  rangeSelected?: boolean
  activeCell?: boolean
}

export interface GridConditionalFormatRowsInput {
  rowModelType?: 'client' | 'server'
  serverRows: any[]
  processedRows: any[]
  isExcludedRow?: (row: any) => boolean
}

export const normalizeGridConditionalFormats = (
  format: ColumnConditionalFormatConfig | undefined
): ColumnConditionalFormat[] => {
  if (!format) {
    return []
  }

  return Array.isArray(format)
    ? format.filter((item): item is ColumnConditionalFormat => !!item)
    : [format]
}

export const canUseGridConditionalFormatColumn = (
  column: ColumnDef | null | undefined,
  isSpecialColumn: (column: ColumnDef | null | undefined) => boolean = () => false
): column is ColumnDef => {
  return !!column
    && column.type === 'number'
    && !isSpecialColumn(column)
    && column.kind !== 'groupTree'
}

export const isGridConditionalFormatColumn = (
  column: ColumnDef | null | undefined,
  isSpecialColumn: (column: ColumnDef | null | undefined) => boolean = () => false
): column is ColumnDef => {
  return canUseGridConditionalFormatColumn(column, isSpecialColumn)
    && normalizeGridConditionalFormats(column.conditionalFormat).length > 0
}

export const buildGridConditionalFormatPreset = (
  preset: GridConditionalFormatPreset
): ColumnConditionalFormatConfig | undefined => {
  if (preset === 'dataBar') {
    return {
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#2563eb',
      negativeColor: '#dc2626'
    }
  }
  if (preset === 'colorScale') {
    return {
      type: 'colorScale',
      minColor: '#fee2e2',
      midColor: '#fef3c7',
      maxColor: '#dcfce7'
    }
  }
  if (preset === 'iconSet') {
    return {
      type: 'iconSet',
      variant: 'arrows',
      lowThreshold: 0.34,
      highThreshold: 0.67
    }
  }
  return undefined
}

export const updateGridColumnConditionalFormat = (
  columns: ColumnDef[],
  field: string,
  preset: GridConditionalFormatPreset,
  isSpecialColumn: (column: ColumnDef | null | undefined) => boolean = () => false
): ColumnDef[] => {
  return columns.map((column) => {
    if (column.field !== field || !canUseGridConditionalFormatColumn(column, isSpecialColumn)) {
      return column
    }

    return {
      ...column,
      conditionalFormat: buildGridConditionalFormatPreset(preset)
    }
  })
}

export const getGridConditionalFormatNumericValue = (
  row: any,
  column: ColumnDef | null | undefined,
  options: {
    isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
    isExcludedRow?: (row: any) => boolean
  } = {}
): number | null => {
  if (
    !isGridConditionalFormatColumn(column, options.isSpecialColumn)
    || options.isExcludedRow?.(row)
  ) {
    return null
  }

  return parseStrictNumber(row?.[column.field])
}

export const getGridConditionalFormatRows = (
  input: GridConditionalFormatRowsInput
): any[] => {
  if (input.rowModelType === 'server') {
    return input.serverRows
  }

  const isExcludedRow = input.isExcludedRow || (() => false)
  return input.processedRows.filter(row => !isExcludedRow(row))
}

export const buildGridConditionalFormatColumnStats = (
  rows: any[],
  columns: ColumnDef[],
  options: {
    isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
  } = {}
): Record<string, GridConditionalFormatColumnStatsEntry> => {
  const statsByField: Record<string, GridConditionalFormatColumnStatsEntry> = {}

  columns.forEach((column) => {
    if (!isGridConditionalFormatColumn(column, options.isSpecialColumn)) {
      return
    }

    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    let sum = 0
    let maxAbs = 0
    let sumAbs = 0
    let count = 0

    rows.forEach((row) => {
      const numericValue = parseStrictNumber(row?.[column.field])
      if (numericValue === null) {
        return
      }

      min = Math.min(min, numericValue)
      max = Math.max(max, numericValue)
      sum += numericValue
      maxAbs = Math.max(maxAbs, Math.abs(numericValue))
      sumAbs += Math.abs(numericValue)
      count += 1
    })

    if (count === 0) {
      return
    }

    statsByField[column.field] = {
      min,
      max,
      sum,
      maxAbs,
      sumAbs,
      count
    }
  })

  return statsByField
}

export const shouldRenderGridConditionalFormatCell = (
  row: any,
  column: ColumnDef | null | undefined,
  statsByField: Record<string, GridConditionalFormatColumnStatsEntry>,
  options: {
    allowCellRendererFallback?: boolean
    isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
    isExcludedRow?: (row: any) => boolean
  } = {}
): boolean => {
  if (!column || (column.cellRenderer && !options.allowCellRendererFallback)) {
    return false
  }

  if (getGridConditionalFormatNumericValue(row, column, options) === null) {
    return false
  }

  const stats = statsByField[column.field]
  return !!stats && stats.count > 0
}

export const resolveGridConditionalFormats = (
  row: any,
  column: ColumnDef | null | undefined,
  statsByField: Record<string, GridConditionalFormatColumnStatsEntry>,
  options: {
    allowCellRendererFallback?: boolean
    isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
    isExcludedRow?: (row: any) => boolean
  } = {}
): ColumnConditionalFormat[] => {
  if (!shouldRenderGridConditionalFormatCell(row, column, statsByField, options)) {
    return []
  }

  return normalizeGridConditionalFormats(column?.conditionalFormat)
}

export const getGridConditionalFormatStats = (
  row: any,
  column: ColumnDef | null | undefined,
  statsByField: Record<string, GridConditionalFormatColumnStatsEntry>,
  options: {
    isSpecialColumn?: (column: ColumnDef | null | undefined) => boolean
    isExcludedRow?: (row: any) => boolean
  } = {}
): ConditionalFormatValueStats | null => {
  if (getGridConditionalFormatNumericValue(row, column, options) === null || !column) {
    return null
  }

  const stats = statsByField[column.field]
  if (!stats || stats.count <= 0) {
    return null
  }

  return {
    min: stats.min,
    max: stats.max,
    sum: stats.sum,
    maxAbs: stats.maxAbs,
    sumAbs: stats.sumAbs
  }
}

export const shouldSuppressGridConditionalFormatBackground = (
  row: any,
  column: ColumnDef | null | undefined,
  state: GridConditionalFormatSelectionState
): boolean => {
  if (!column || !row) {
    return false
  }

  return !!(state.rowSelected || state.rangeSelected || state.activeCell)
}
