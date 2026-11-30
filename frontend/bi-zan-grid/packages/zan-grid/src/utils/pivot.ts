import type { AggFunc, ColumnDef, GridPivotChartData, PivotValueColumnDef } from '../types'
import { parseStrictNumber } from './number'

type PivotBuiltinAggFunc = Exclude<AggFunc, 'custom'>

interface PivotAccumulatorEntry {
  count: number
  numericCount: number
  sum: number
  min: number | null
  max: number | null
}

export interface PivotBuildOptions {
  rows: any[]
  rowGroupFields: string[]
  pivotFields: string[]
  valueColumns: PivotValueColumnDef[]
  baseColumns: ColumnDef[]
}

export interface PivotResult {
  rows: any[]
  columns: ColumnDef[]
  pivotColumnPaths: string[][]
}

export interface GridPivotRuntimeInput {
  pivotMode: boolean
  rows: any[]
  rowGroupFields: string[]
  pivotFields: string[]
  baseColumns: ColumnDef[]
}

export interface PivotChartDataInput {
  isPivotMode: boolean
  columns: ColumnDef[]
  rows: any[]
  isExcludedColumn?: (column: ColumnDef) => boolean
  isPivotRow?: (row: any) => boolean
}

export const clonePivotFieldItems = (source: string[] | null | undefined): string[] => {
  if (!Array.isArray(source)) {
    return []
  }
  return source.map(field => String(field))
}

export const arePivotFieldItemsEqual = (
  left: string[] | null | undefined,
  right: string[] | null | undefined
): boolean => {
  const leftFields = Array.isArray(left) ? left : []
  const rightFields = Array.isArray(right) ? right : []
  if (leftFields.length !== rightFields.length) {
    return false
  }
  for (let index = 0; index < leftFields.length; index += 1) {
    if (String(leftFields[index]) !== String(rightFields[index])) {
      return false
    }
  }
  return true
}

interface PivotLeafBucket {
  rowKey: string
  rowPathValues: any[]
  aggregatesByPivotKey: Map<string, Record<string, PivotAccumulatorEntry>>
}

const PIVOT_GROUP_FIELD_PREFIX = '__pivot_group__:'
const PIVOT_VALUE_FIELD_SEPARATOR = '::'
const PIVOT_TOTAL_FIELD = '__pivot_total__'

const toDisplayText = (value: any) => {
  if (value === null || value === undefined || value === '') {
    return '(空)'
  }
  return String(value)
}

const createAccumulatorEntry = (): PivotAccumulatorEntry => ({
  count: 0,
  numericCount: 0,
  sum: 0,
  min: null,
  max: null
})

const updateAccumulatorEntry = (entry: PivotAccumulatorEntry, value: any) => {
  entry.count += 1
  const numeric = parseStrictNumber(value)
  if (numeric === null) {
    return
  }
  entry.numericCount += 1
  entry.sum += numeric
  entry.min = entry.min === null ? numeric : Math.min(entry.min, numeric)
  entry.max = entry.max === null ? numeric : Math.max(entry.max, numeric)
}

const finalizeAccumulatorValue = (entry: PivotAccumulatorEntry | undefined, aggFunc: PivotBuiltinAggFunc): number | null => {
  if (!entry || entry.count <= 0) {
    return null
  }
  if (aggFunc === 'count') {
    return entry.count
  }
  if (entry.numericCount <= 0) {
    return null
  }
  if (aggFunc === 'sum') {
    return entry.sum
  }
  if (aggFunc === 'avg') {
    return Number((entry.sum / entry.numericCount).toFixed(6))
  }
  if (aggFunc === 'min') {
    return entry.min
  }
  if (aggFunc === 'max') {
    return entry.max
  }
  return null
}

const getPivotValueColumnLabel = (column: PivotValueColumnDef) => {
  const header = column.header || column.field
  if (column.aggFunc === 'sum') {
    return `${header} (求和)`
  }
  if (column.aggFunc === 'avg') {
    return `${header} (平均)`
  }
  if (column.aggFunc === 'count') {
    return `${header} (计数)`
  }
  if (column.aggFunc === 'min') {
    return `${header} (最小)`
  }
  if (column.aggFunc === 'max') {
    return `${header} (最大)`
  }
  return header
}

const buildRowKey = (fields: string[], row: any) => {
  return fields.map(field => `${field}:${String(row?.[field])}`).join('>')
}

const buildPivotKey = (fields: string[], row: any) => {
  return fields.map(field => `${field}:${String(row?.[field])}`).join('>')
}

const ensureAccumulatorMap = (
  bucket: PivotLeafBucket,
  pivotKey: string,
  valueColumns: PivotValueColumnDef[]
) => {
  const existing = bucket.aggregatesByPivotKey.get(pivotKey)
  if (existing) {
    return existing
  }
  const next: Record<string, PivotAccumulatorEntry> = {}
  valueColumns.forEach((column) => {
    next[column.field] = createAccumulatorEntry()
  })
  bucket.aggregatesByPivotKey.set(pivotKey, next)
  return next
}

const createPivotField = (path: string[], valueField: string) => {
  return `${path.join(PIVOT_VALUE_FIELD_SEPARATOR)}${PIVOT_VALUE_FIELD_SEPARATOR}${valueField}`
}

const createPivotRowGroupColumn = (field: string, sourceColumn?: ColumnDef): ColumnDef => ({
  field: `${PIVOT_GROUP_FIELD_PREFIX}${field}`,
  header: sourceColumn?.header || field,
  sortable: true,
  filterable: false,
  editable: false,
  type: sourceColumn?.type || 'text',
  pinned: sourceColumn?.pinned
})

const createPivotValueColumn = (
  path: string[],
  valueColumn: PivotValueColumnDef,
  sourceColumn?: ColumnDef
): ColumnDef => {
  const pivotField = createPivotField(path, valueColumn.field)
  const headerGroup = [...path.map(segment => toDisplayText(segment)), getPivotValueColumnLabel(valueColumn)]
  return {
    field: pivotField,
    header: getPivotValueColumnLabel(valueColumn),
    headerGroup,
    sortable: true,
    filterable: false,
    editable: false,
    type: sourceColumn?.type === 'date' ? 'date' : 'number',
    width: sourceColumn?.width
  }
}

const createPivotTotalColumn = (valueColumn: PivotValueColumnDef, sourceColumn?: ColumnDef): ColumnDef => {
  return {
    field: `${PIVOT_TOTAL_FIELD}${PIVOT_VALUE_FIELD_SEPARATOR}${valueColumn.field}`,
    header: getPivotValueColumnLabel(valueColumn),
    headerGroup: ['总计', getPivotValueColumnLabel(valueColumn)],
    sortable: true,
    filterable: false,
    editable: false,
    type: sourceColumn?.type === 'date' ? 'date' : 'number',
    width: sourceColumn?.width
  }
}

export const resolvePivotValueColumns = (columns: ColumnDef[]): PivotValueColumnDef[] => {
  return columns
    .filter((column) => {
      return !!column.field
        && !!column.aggFunc
        && column.aggFunc !== 'custom'
        && column.kind !== 'rowNumber'
        && column.kind !== 'selection'
        && column.kind !== 'groupTree'
    })
    .map((column) => ({
      field: column.field,
      header: column.header,
      aggFunc: column.aggFunc as PivotBuiltinAggFunc
    }))
}

export const createEmptyPivotResult = (): PivotResult => ({
  rows: [],
  columns: [],
  pivotColumnPaths: []
})

export const resolveActivePivotValueColumns = (
  pivotMode: boolean,
  columns: ColumnDef[]
): PivotValueColumnDef[] => {
  return pivotMode ? resolvePivotValueColumns(columns) : []
}

export const buildGridPivotRuntimeResult = (
  input: GridPivotRuntimeInput
): PivotResult => {
  if (!input.pivotMode) {
    return createEmptyPivotResult()
  }

  return buildPivotResult({
    rows: input.rows,
    rowGroupFields: input.rowGroupFields,
    pivotFields: input.pivotFields,
    valueColumns: resolvePivotValueColumns(input.baseColumns),
    baseColumns: input.baseColumns
  })
}

export const buildPivotResult = (options: PivotBuildOptions): PivotResult => {
  const rowGroupFields = Array.isArray(options.rowGroupFields) ? options.rowGroupFields.filter(Boolean) : []
  const pivotFields = Array.isArray(options.pivotFields) ? options.pivotFields.filter(Boolean) : []
  const valueColumns = Array.isArray(options.valueColumns) ? options.valueColumns.filter(item => item?.field && item?.aggFunc) : []

  if (pivotFields.length === 0 || valueColumns.length === 0) {
    return {
      rows: [],
      columns: [],
      pivotColumnPaths: []
    }
  }

  const rowBuckets = new Map<string, PivotLeafBucket>()
  const pivotKeyMeta = new Map<string, any[]>()

  options.rows.forEach((row) => {
    const rowKey = buildRowKey(rowGroupFields, row)
    const rowPathValues = rowGroupFields.map(field => row?.[field] ?? null)
    const bucket = rowBuckets.get(rowKey) || {
      rowKey,
      rowPathValues,
      aggregatesByPivotKey: new Map<string, Record<string, PivotAccumulatorEntry>>()
    }
    rowBuckets.set(rowKey, bucket)

    const pivotKey = buildPivotKey(pivotFields, row)
    if (!pivotKeyMeta.has(pivotKey)) {
      pivotKeyMeta.set(pivotKey, pivotFields.map(field => row?.[field] ?? null))
    }

    const aggregateMap = ensureAccumulatorMap(bucket, pivotKey, valueColumns)
    valueColumns.forEach((valueColumn) => {
      updateAccumulatorEntry(aggregateMap[valueColumn.field], row?.[valueColumn.field])
    })
  })

  const pivotColumnPaths = [...pivotKeyMeta.entries()]
    .map(([, pathValues]) => pathValues.map(value => toDisplayText(value)))
    .sort((left, right) => left.join('\u0000').localeCompare(right.join('\u0000'), undefined, { numeric: true, sensitivity: 'base' }))

  const baseColumnMap = new Map(options.baseColumns.map(column => [column.field, column]))
  const resultColumns: ColumnDef[] = []

  rowGroupFields.forEach((field) => {
    resultColumns.push(createPivotRowGroupColumn(field, baseColumnMap.get(field)))
  })

  pivotColumnPaths.forEach((path) => {
    valueColumns.forEach((valueColumn) => {
      resultColumns.push(createPivotValueColumn(path, valueColumn, baseColumnMap.get(valueColumn.field)))
    })
  })

  valueColumns.forEach((valueColumn) => {
    resultColumns.push(createPivotTotalColumn(valueColumn, baseColumnMap.get(valueColumn.field)))
  })

  const rows = [...rowBuckets.values()].map((bucket) => {
    const nextRow: Record<string, any> = {
      __kind: 'pivot',
      __pivotRowKey: bucket.rowKey,
      __pivotRowPathValues: [...bucket.rowPathValues]
    }

    rowGroupFields.forEach((field, index) => {
      nextRow[`${PIVOT_GROUP_FIELD_PREFIX}${field}`] = bucket.rowPathValues[index] ?? null
    })

    const totalAccumulatorMap: Record<string, PivotAccumulatorEntry> = {}
    valueColumns.forEach((valueColumn) => {
      totalAccumulatorMap[valueColumn.field] = createAccumulatorEntry()
    })

    bucket.aggregatesByPivotKey.forEach((fieldMap, pivotKey) => {
      const pivotValues = pivotKeyMeta.get(pivotKey) || []
      const path = pivotValues.map(value => toDisplayText(value))
      valueColumns.forEach((valueColumn) => {
        const entry = fieldMap[valueColumn.field]
        nextRow[createPivotField(path, valueColumn.field)] = finalizeAccumulatorValue(entry, valueColumn.aggFunc)
        totalAccumulatorMap[valueColumn.field].count += entry.count
        totalAccumulatorMap[valueColumn.field].numericCount += entry.numericCount
        totalAccumulatorMap[valueColumn.field].sum += entry.sum
        if (entry.min !== null) {
          totalAccumulatorMap[valueColumn.field].min = totalAccumulatorMap[valueColumn.field].min === null
            ? entry.min
            : Math.min(totalAccumulatorMap[valueColumn.field].min as number, entry.min)
        }
        if (entry.max !== null) {
          totalAccumulatorMap[valueColumn.field].max = totalAccumulatorMap[valueColumn.field].max === null
            ? entry.max
            : Math.max(totalAccumulatorMap[valueColumn.field].max as number, entry.max)
        }
      })
    })

    valueColumns.forEach((valueColumn) => {
      nextRow[`${PIVOT_TOTAL_FIELD}${PIVOT_VALUE_FIELD_SEPARATOR}${valueColumn.field}`] = finalizeAccumulatorValue(
        totalAccumulatorMap[valueColumn.field],
        valueColumn.aggFunc
      )
    })

    return nextRow
  })

  return {
    rows,
    columns: resultColumns,
    pivotColumnPaths
  }
}

export const buildPivotChartData = (input: PivotChartDataInput): GridPivotChartData | null => {
  if (!input.isPivotMode || input.columns.length === 0 || input.rows.length === 0) {
    return null
  }

  const columns = input.columns.filter((column) => {
    return !column.hide && !input.isExcludedColumn?.(column)
  })
  if (columns.length === 0 || !columns.some(column => column.field.startsWith(PIVOT_GROUP_FIELD_PREFIX))) {
    return null
  }

  const isPivotRow = input.isPivotRow || ((row: any) => row?.__kind === 'pivot')
  return {
    columns: columns.map(column => ({
      field: column.field,
      header: column.header,
      type: column.type
    })),
    rows: input.rows.filter(row => isPivotRow(row))
  }
}
