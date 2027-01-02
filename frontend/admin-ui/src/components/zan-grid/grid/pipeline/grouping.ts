import type { ColumnDef } from '../types'
import {
  appendCustomAggregateValues
} from './grid-aggregation'
import { parseStrictNumber } from './number'

export interface GroupRow {
  __kind: 'group'
  __groupKey: string
  __groupField: string
  __groupValue: any
  __groupDepth: number
  __groupCount: number
  __groupPathFields?: string[]
  __groupPathValues?: any[]
  __groupFooter?: boolean
  __groupAgg?: Record<string, any>
  __groupLeafRowIds?: Array<string | number>
}

export interface GroupingOptions {
  fields: string[]
  collapsedKeys?: Set<string>
  includeFooter?: boolean
  columns?: ColumnDef[]
  evaluateCustomAggregate?: (formula: string, aggregate: Record<string, any>) => number | null
  getRowId?: (row: any, index: number) => string | number
}

export interface GridClientStructureModeInput {
  rowModelType?: 'client' | 'server'
  treeData?: boolean
  masterDetail?: boolean
}

export interface GridClientStructureStateInput extends GridClientStructureModeInput {
  currentRowGroupFields: string[]
  currentPivotFields: string[]
  nextRowGroupFields?: string[] | null | undefined
  nextPivotFields?: string[] | null | undefined
  hasRowGroupFields?: boolean
  hasPivotFields?: boolean
  clonePivotFields: (source: string[] | null | undefined) => string[]
  arePivotFieldsEqual: (left: string[] | null | undefined, right: string[] | null | undefined) => boolean
}

export interface GridClientStructureStateResult {
  rowGroupFields: string[]
  pivotFields: string[]
  changed: boolean
}

interface GroupingSourceRow {
  row: any
  sourceIndex: number
  rowId: string | number
}

export const cloneRowGroupFieldItems = (source: string[] | null | undefined): string[] => {
  if (!Array.isArray(source)) {
    return []
  }
  return source.map(field => String(field))
}

export const areRowGroupFieldItemsEqual = (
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

export const toggleGridRowGroupField = (
  fields: string[] | null | undefined,
  field: string | null | undefined
): string[] => {
  const current = cloneRowGroupFieldItems(fields)
  const target = String(field || '')
  if (!target) {
    return current
  }

  return current.includes(target)
    ? current.filter(item => item !== target)
    : [...current, target]
}

export const removeGridRowGroupField = (
  fields: string[] | null | undefined,
  field: string | null | undefined
): string[] => {
  const current = cloneRowGroupFieldItems(fields)
  const target = String(field || '')
  if (!target) {
    return current
  }
  return current.filter(item => item !== target)
}

export const clearGridRowGroupFields = (): string[] => []

export const moveGridRowGroupField = (
  fields: string[] | null | undefined,
  field: string | null | undefined,
  offset: -1 | 1
): string[] => {
  const current = cloneRowGroupFieldItems(fields)
  const target = String(field || '')
  const currentIndex = current.indexOf(target)
  const nextIndex = currentIndex + offset
  if (!target || currentIndex < 0 || nextIndex < 0 || nextIndex >= current.length) {
    return current
  }

  const next = [...current]
  const [item] = next.splice(currentIndex, 1)
  next.splice(nextIndex, 0, item)
  return next
}

export const moveGridRowGroupFieldBefore = (
  fields: string[] | null | undefined,
  sourceField: string | null | undefined,
  targetField: string | null | undefined
): string[] => {
  const current = cloneRowGroupFieldItems(fields)
  const source = String(sourceField || '')
  const target = String(targetField || '')
  if (!source || !target || source === target) {
    return current
  }

  const sourceIndex = current.indexOf(source)
  const targetIndex = current.indexOf(target)
  if (sourceIndex < 0 || targetIndex < 0) {
    return current
  }

  const next = [...current]
  const [item] = next.splice(sourceIndex, 1)
  next.splice(targetIndex, 0, item)
  return next
}

export const canUseGridClientStructureColumns = (
  input: GridClientStructureModeInput
): boolean => {
  return input.rowModelType === 'client' && !input.treeData && !input.masterDetail
}

export const resolveGridClientStructureState = (
  input: GridClientStructureStateInput
): GridClientStructureStateResult => {
  const canUseStructureColumns = canUseGridClientStructureColumns(input)
  const hasRowGroupFields = input.hasRowGroupFields ?? Object.prototype.hasOwnProperty.call(input, 'nextRowGroupFields')
  const hasPivotFields = input.hasPivotFields ?? Object.prototype.hasOwnProperty.call(input, 'nextPivotFields')
  const requestedRowGroupFields = hasRowGroupFields
    ? cloneRowGroupFieldItems(input.nextRowGroupFields)
    : cloneRowGroupFieldItems(input.currentRowGroupFields)
  const requestedPivotFields = hasPivotFields
    ? input.clonePivotFields(input.nextPivotFields)
    : input.clonePivotFields(input.currentPivotFields)
  const rowGroupFields = canUseStructureColumns ? requestedRowGroupFields : []
  const pivotFields = canUseStructureColumns ? requestedPivotFields : []

  return {
    rowGroupFields,
    pivotFields,
    changed: !areRowGroupFieldItemsEqual(input.currentRowGroupFields, rowGroupFields)
      || !input.arePivotFieldsEqual(input.currentPivotFields, pivotFields)
  }
}

export const isGridGroupRowCollapsed = (
  row: any,
  collapsedKeys: Set<string>
): boolean => {
  return collapsedKeys.has(String(row?.__groupKey || ''))
}

export const toggleGridCollapsedGroupKeySet = (
  collapsedKeys: Set<string>,
  row: any
): Set<string> => {
  const key = String(row?.__groupKey || '')
  if (!key) {
    return new Set(collapsedKeys)
  }

  const next = new Set(collapsedKeys)
  if (next.has(key)) {
    next.delete(key)
  } else {
    next.add(key)
  }
  return next
}

const buildGroupKey = (segments: Array<{ field: string; value: any }>) => {
  return segments.map(segment => `${segment.field}:${String(segment.value)}`).join('>')
}

const resolveGroupingRowId = (
  row: any,
  sourceIndex: number,
  getRowId?: (row: any, index: number) => string | number
): string | number => {
  if (getRowId) {
    const resolvedRowId = getRowId(row, sourceIndex)
    if (resolvedRowId !== null && resolvedRowId !== undefined) {
      return resolvedRowId
    }
  }

  if (row && (typeof row.id === 'string' || typeof row.id === 'number')) {
    return row.id
  }

  return sourceIndex
}

interface GroupNumericStat {
  sum: number
  numericCount: number
  min: number
  max: number
}

interface GroupAccumulator {
  rowCount: number
  stats: GroupNumericStat[]
  leafRowIds: Array<string | number>
}

interface PreparedGroupingAggContext {
  columns: ColumnDef[]
  builtinColumns: ColumnDef[]
  numericColumns: ColumnDef[]
  evaluateCustomAggregate?: (formula: string, aggregate: Record<string, any>) => number | null
}

const createGroupAccumulator = (numericColumnCount: number): GroupAccumulator => {
  const stats: GroupNumericStat[] = new Array(numericColumnCount)
  for (let i = 0; i < numericColumnCount; i += 1) {
    stats[i] = { sum: 0, numericCount: 0, min: Infinity, max: -Infinity }
  }
  return {
    rowCount: 0,
    stats,
    leafRowIds: []
  }
}

const accumulateLeafRows = (
  sourceRows: GroupingSourceRow[],
  aggCtx: PreparedGroupingAggContext
): GroupAccumulator => {
  const numericCols = aggCtx.numericColumns
  const numColCount = numericCols.length
  const acc = createGroupAccumulator(numColCount)
  acc.rowCount = sourceRows.length

  for (let r = 0; r < sourceRows.length; r += 1) {
    const item = sourceRows[r]
    const row = item.row
    if (row?.__kind !== 'detail') {
      acc.leafRowIds.push(item.rowId)
    }
    for (let c = 0; c < numColCount; c += 1) {
      const val = parseStrictNumber(row?.[numericCols[c].field])
      if (val === null) {
        continue
      }
      const stat = acc.stats[c]
      stat.sum += val
      stat.numericCount += 1
      if (val < stat.min) stat.min = val
      if (val > stat.max) stat.max = val
    }
  }

  return acc
}

const mergeGroupAccumulator = (target: GroupAccumulator, child: GroupAccumulator) => {
  target.rowCount += child.rowCount
  for (let i = 0; i < child.leafRowIds.length; i += 1) {
    target.leafRowIds.push(child.leafRowIds[i])
  }
  for (let c = 0; c < target.stats.length; c += 1) {
    const t = target.stats[c]
    const s = child.stats[c]
    if (s.numericCount > 0) {
      t.sum += s.sum
      t.numericCount += s.numericCount
      if (s.min < t.min) t.min = s.min
      if (s.max > t.max) t.max = s.max
    }
  }
}

const finalizeGroupAccumulator = (
  acc: GroupAccumulator,
  aggCtx: PreparedGroupingAggContext
): Record<string, any> => {
  if (aggCtx.builtinColumns.length === 0 && aggCtx.columns.length === 0) {
    return {}
  }

  const builtinAggregate: Record<string, number | null> = {}
  let numIndex = 0
  for (let i = 0; i < aggCtx.builtinColumns.length; i += 1) {
    const col = aggCtx.builtinColumns[i]
    if (col.aggFunc === 'count') {
      builtinAggregate[col.field] = acc.rowCount
      continue
    }
    const stat = acc.stats[numIndex]
    numIndex += 1
    if (!stat || stat.numericCount <= 0) {
      builtinAggregate[col.field] = null
      continue
    }
    if (col.aggFunc === 'sum') {
      builtinAggregate[col.field] = Number(stat.sum.toFixed(2))
    } else if (col.aggFunc === 'avg') {
      builtinAggregate[col.field] = Number((stat.sum / stat.numericCount).toFixed(2))
    } else if (col.aggFunc === 'min') {
      builtinAggregate[col.field] = stat.min
    } else if (col.aggFunc === 'max') {
      builtinAggregate[col.field] = stat.max
    }
  }

  return appendCustomAggregateValues(aggCtx.columns, builtinAggregate, aggCtx.evaluateCustomAggregate)
}

const appendGroupedRows = (
  result: any[],
  sourceRows: GroupingSourceRow[],
  options: GroupingOptions,
  aggCtx: PreparedGroupingAggContext,
  depth: number,
  path: Array<{ field: string; value: any }>,
  emitOutput: boolean
): GroupAccumulator => {
  if (!Array.isArray(sourceRows) || sourceRows.length === 0) {
    return createGroupAccumulator(aggCtx.numericColumns.length)
  }

  if (depth >= options.fields.length) {
    if (emitOutput) {
      for (let i = 0; i < sourceRows.length; i += 1) {
        result.push(sourceRows[i].row)
      }
    }
    return accumulateLeafRows(sourceRows, aggCtx)
  }

  const field = options.fields[depth]
  const groups = new Map<any, GroupingSourceRow[]>()

  for (let i = 0; i < sourceRows.length; i += 1) {
    const item = sourceRows[i]
    const key = item.row?.[field]
    let list = groups.get(key)
    if (!list) {
      list = []
      groups.set(key, list)
    }
    list.push(item)
  }

  const totalAcc = createGroupAccumulator(aggCtx.numericColumns.length)

  for (const [value, groupRows] of groups.entries()) {
    const groupSegments = [...path, { field, value }]
    const groupKey = buildGroupKey(groupSegments)
    const isCollapsed = !!options.collapsedKeys?.has(groupKey)

    const groupRow: GroupRow = {
      __kind: 'group',
      __groupKey: groupKey,
      __groupField: field,
      __groupValue: value,
      __groupDepth: depth,
      __groupCount: groupRows.length,
      __groupPathFields: groupSegments.map(segment => segment.field),
      __groupPathValues: groupSegments.map(segment => segment.value),
      __groupAgg: {},
      __groupLeafRowIds: []
    }

    if (emitOutput) {
      result.push(groupRow)
    }

    const childAcc = appendGroupedRows(
      result,
      groupRows,
      options,
      aggCtx,
      depth + 1,
      groupSegments,
      emitOutput && !isCollapsed
    )

    groupRow.__groupAgg = finalizeGroupAccumulator(childAcc, aggCtx)
    groupRow.__groupLeafRowIds = childAcc.leafRowIds
    mergeGroupAccumulator(totalAcc, childAcc)

    if (emitOutput && !isCollapsed && options.includeFooter) {
      const footerRow: GroupRow = {
        ...groupRow,
        __groupFooter: true
      }
      result.push(footerRow)
    }
  }

  return totalAcc
}

export const buildGroupedRows = (rows: any[], options: GroupingOptions): any[] => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return []
  }

  if (!options.fields || options.fields.length === 0) {
    return rows
  }

  const columns = options.columns || []
  const builtinColumns = columns.filter(
    col => col.aggFunc === 'sum' || col.aggFunc === 'avg' || col.aggFunc === 'min' || col.aggFunc === 'max' || col.aggFunc === 'count'
  )
  const numericColumns = builtinColumns.filter(col => col.aggFunc !== 'count')
  const aggCtx: PreparedGroupingAggContext = {
    columns,
    builtinColumns,
    numericColumns,
    evaluateCustomAggregate: options.evaluateCustomAggregate
  }

  const sourceRows: GroupingSourceRow[] = new Array(rows.length)
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    sourceRows[i] = {
      row,
      sourceIndex: i,
      rowId: resolveGroupingRowId(row, i, options.getRowId)
    }
  }
  const result: any[] = []
  appendGroupedRows(result, sourceRows, options, aggCtx, 0, [], true)
  return result
}
