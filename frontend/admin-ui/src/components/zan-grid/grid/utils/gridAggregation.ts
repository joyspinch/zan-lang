import type { AggFunc, ColumnDef } from '../types'
import { parseStrictNumber } from './number'

export type GridAggregateOptionValue = ColumnDef['aggFunc'] | ''

export interface GridAggregateFormulaVariableItem {
  field: string
  displayLabel: string
  aggLabel: string
  label: string
}

export interface GridAggregateFormulaSelection {
  start: number
  end: number
}

export type GridAggregateFormulaSelectionState = Record<string, GridAggregateFormulaSelection>

export interface GridAggregateFormulaInsertionResult {
  formula: string
  caret: number
}

export interface GridHeaderAggregateActionTarget {
  field: string
  aggFunc: ColumnDef['aggFunc'] | ''
}

export interface BuildPinnedBottomAggregateValueMapInput {
  columns: ColumnDef[]
  rows: any[]
  rowModelType?: 'client' | 'server'
  serverSummaryValues?: Record<string, string | number | null>
  serverSummaryScope?: 'full' | 'loaded' | ''
  serverRowCount?: number
  loadedRowCount?: number
  hasPartialServerData?: boolean
}

export interface BuildAggregateFormulaPreviewValuesInput {
  columns: ColumnDef[]
  column: ColumnDef | null | undefined
  rows: any[]
  rowModelType?: 'client' | 'server'
}

export interface BuildAggregateFormulaPreviewStateInput {
  columns: ColumnDef[]
  field: string
  rows: any[]
  rowModelType?: 'client' | 'server'
}

export interface GridAggregateFormulaPreviewState {
  status: 'idle' | 'error' | 'ready'
  text: string
}

export interface GridServerPinnedBottomDataStateInput {
  rowModelType?: 'client' | 'server'
  totalRowCount?: number
  loadedRowCount?: number
}

export interface GridActiveSummaryField {
  field: string
  aggFunc: AggFunc
}

type BuiltinAggFunc = Exclude<AggFunc, 'custom'>

interface BuiltinAggregateColumn {
  field: string
  aggFunc: BuiltinAggFunc
}

interface BuiltinAggregateAccumulatorEntry {
  sum: number
  numericCount: number
  min: number | null
  max: number | null
}

export type GridAggregateColumnFilter = (column: ColumnDef) => boolean

const AGG_FORMULA_ALLOWED_PATTERN = /^[\w\s+\-*/().]+$/
const AGG_FORMULA_IDENTIFIER_PATTERN = /\b[A-Za-z_][A-Za-z0-9_]*\b/g

const createBuiltinAggregateAccumulatorEntry = (): BuiltinAggregateAccumulatorEntry => ({
  sum: 0,
  numericCount: 0,
  min: null,
  max: null
})

const getBuiltinAggregateColumns = (columns: ColumnDef[]): BuiltinAggregateColumn[] => {
  return columns
    .filter(column => !!column.aggFunc && column.aggFunc !== 'custom')
    .map(column => ({
      field: column.field,
      aggFunc: column.aggFunc as BuiltinAggFunc
    }))
}

export const buildBuiltinAggregateValueMap = (
  columns: ColumnDef[],
  rows: any[]
): Record<string, number | null> => {
  const builtinColumns = getBuiltinAggregateColumns(columns)
  if (builtinColumns.length === 0) {
    return {}
  }

  const numericColumns = builtinColumns.filter(column => column.aggFunc !== 'count')
  const numericAccumulatorMap = new Map<string, BuiltinAggregateAccumulatorEntry>()
  numericColumns.forEach((column) => {
    numericAccumulatorMap.set(column.field, createBuiltinAggregateAccumulatorEntry())
  })

  const sourceRows = Array.isArray(rows) ? rows : []
  let rowCount = 0
  sourceRows.forEach((row) => {
    rowCount += 1
    numericColumns.forEach((column) => {
      const value = parseStrictNumber(row?.[column.field])
      if (value === null) {
        return
      }

      const entry = numericAccumulatorMap.get(column.field)
      if (!entry) {
        return
      }

      entry.sum += value
      entry.numericCount += 1
      entry.min = entry.min === null ? value : Math.min(entry.min, value)
      entry.max = entry.max === null ? value : Math.max(entry.max, value)
    })
  })

  const result: Record<string, number | null> = {}
  builtinColumns.forEach((column) => {
    if (column.aggFunc === 'count') {
      result[column.field] = rowCount
      return
    }

    const entry = numericAccumulatorMap.get(column.field)
    if (!entry || entry.numericCount <= 0) {
      result[column.field] = null
      return
    }

    if (column.aggFunc === 'sum') {
      result[column.field] = Number(entry.sum.toFixed(2))
      return
    }
    if (column.aggFunc === 'avg') {
      result[column.field] = Number((entry.sum / entry.numericCount).toFixed(2))
      return
    }
    if (column.aggFunc === 'min') {
      result[column.field] = entry.min
      return
    }
    if (column.aggFunc === 'max') {
      result[column.field] = entry.max
    }
  })

  return result
}

export const appendCustomAggregateValues = (
  columns: ColumnDef[],
  aggregate: Record<string, string | number | null>,
  evaluateCustomAggregate: ((formula: string, values: Record<string, any>) => number | null) | undefined = evaluateCustomAggregateFormula
): Record<string, string | number | null> => {
  const nextAggregate = { ...aggregate }
  const unresolved = new Map(
    columns
      .filter(column => column.aggFunc === 'custom')
      .map(column => [column.field, column] as const)
  )

  while (unresolved.size > 0) {
    let resolvedInPass = false

    Array.from(unresolved.entries()).forEach(([field, column]) => {
      if (!column.aggFormula || !evaluateCustomAggregate) {
        nextAggregate[field] = null
        unresolved.delete(field)
        resolvedInPass = true
        return
      }

      const value = evaluateCustomAggregate(column.aggFormula, nextAggregate)
      if (value === null) {
        return
      }

      nextAggregate[field] = value
      unresolved.delete(field)
      resolvedInPass = true
    })

    if (!resolvedInPass) {
      break
    }
  }

  unresolved.forEach((_, field) => {
    nextAggregate[field] = null
  })

  return nextAggregate
}

export const GRID_AGGREGATE_FORMULA_QUICK_INSERT_ITEMS = [
  { key: 'lparen', token: '(' },
  { key: 'rparen', token: ')' },
  { key: 'plus', token: '+' },
  { key: 'minus', token: '-' },
  { key: 'multiply', token: '*' },
  { key: 'divide', token: '/' }
] as const

export const isNumericAggregateColumn = (column: ColumnDef | null | undefined): boolean => {
  return !!column && column.type === 'number'
}

export const getAllowedAggFuncs = (
  column: ColumnDef | null | undefined
): GridAggregateOptionValue[] => {
  if (isNumericAggregateColumn(column)) {
    return ['', 'sum', 'avg', 'min', 'max', 'count', 'custom']
  }
  return ['', 'count', 'custom']
}

export const getAggregateOptionLabel = (value: GridAggregateOptionValue): string => {
  if (value === 'sum') {
    return '求和'
  }
  if (value === 'avg') {
    return '平均'
  }
  if (value === 'min') {
    return '最小'
  }
  if (value === 'max') {
    return '最大'
  }
  if (value === 'count') {
    return '计数'
  }
  if (value === 'custom') {
    return '自定义'
  }
  return '无'
}

export const getColumnAggregateOptions = (column: ColumnDef | null | undefined) => {
  return getAllowedAggFuncs(column).map(value => ({
    value,
    label: getAggregateOptionLabel(value)
  }))
}

export const normalizeAggFuncForColumn = (
  column: ColumnDef | null | undefined,
  aggFunc: ColumnDef['aggFunc'] | '' | null | undefined
): ColumnDef['aggFunc'] | undefined => {
  if (!aggFunc) {
    return undefined
  }

  return getAllowedAggFuncs(column).includes(aggFunc)
    ? aggFunc as ColumnDef['aggFunc']
    : undefined
}

export const resolveGridHeaderAggregateActionTarget = (
  field: string | null | undefined,
  aggFunc: string | null | undefined
): GridHeaderAggregateActionTarget | null => {
  const normalizedField = String(field || '')
  if (!normalizedField) {
    return null
  }

  return {
    field: normalizedField,
    aggFunc: (aggFunc || '') as ColumnDef['aggFunc'] | ''
  }
}

export const sanitizeColumnsAggFunc = (columns: ColumnDef[]): ColumnDef[] => {
  return columns.map(column => ({
    ...column,
    aggFunc: normalizeAggFuncForColumn(column, column.aggFunc),
    aggFormula: column.aggFunc === 'custom' ? String(column.aggFormula || '') : column.aggFormula
  }))
}

export const updateGridColumnAggFunc = (
  columns: ColumnDef[],
  field: string,
  aggFunc: ColumnDef['aggFunc'] | '' | null | undefined
): ColumnDef[] => {
  if (!field) {
    return columns
  }

  return columns.map((column) => {
    if (column.field !== field) {
      return column
    }

    return {
      ...column,
      aggFunc: normalizeAggFuncForColumn(column, aggFunc),
      aggFormula: aggFunc === 'custom' ? String(column.aggFormula || '') : column.aggFormula
    }
  })
}

export const updateGridColumnAggFormula = (
  columns: ColumnDef[],
  field: string,
  formula: string
): ColumnDef[] => {
  if (!field) {
    return columns
  }

  return columns.map((column) => {
    if (column.field !== field) {
      return column
    }

    return {
      ...column,
      aggFormula: formula
    }
  })
}

export const clearGridColumnAggregates = (columns: ColumnDef[]): ColumnDef[] => {
  return columns.map(column => ({
    ...column,
    aggFunc: undefined,
    aggFormula: undefined
  }))
}

export const setGridAggregateFormulaSelectionState = (
  state: GridAggregateFormulaSelectionState,
  field: string,
  selection: GridAggregateFormulaSelection
): GridAggregateFormulaSelectionState => {
  if (!field) {
    return state
  }

  return {
    ...state,
    [field]: {
      start: selection.start,
      end: selection.end
    }
  }
}

export const clearGridAggregateFormulaSelectionState = (
  state: GridAggregateFormulaSelectionState,
  field: string
): GridAggregateFormulaSelectionState => {
  if (!field) {
    return state
  }

  const nextState = { ...state }
  delete nextState[field]
  return nextState
}

export const getAggregateFormulaSourceColumns = (
  columns: ColumnDef[],
  column: ColumnDef | null | undefined
): ColumnDef[] => {
  if (!column) {
    return []
  }

  return columns.filter((item) => {
    return item.field !== column.field && !!item.aggFunc
  })
}

export const buildAggregateFormulaVariableItems = (
  columns: ColumnDef[],
  column: ColumnDef | null | undefined,
  getColumnLabel: (column: ColumnDef) => string = item => item.header || item.field
): GridAggregateFormulaVariableItem[] => {
  return getAggregateFormulaSourceColumns(columns, column).map((item) => {
    const displayLabel = getColumnLabel(item)
    const aggLabel = getAggregateOptionLabel(item.aggFunc || '')
    return {
      field: item.field,
      displayLabel,
      aggLabel,
      label: `${displayLabel} | ${item.field}`
    }
  })
}

export const insertAggregateFormulaToken = (
  formula: string,
  token: string,
  selection?: GridAggregateFormulaSelection | null
): GridAggregateFormulaInsertionResult | null => {
  if (!token) {
    return null
  }

  const current = String(formula || '')
  const fallbackCaret = current.length
  const start = Math.max(0, Math.min(selection?.start ?? fallbackCaret, current.length))
  const end = Math.max(start, Math.min(selection?.end ?? fallbackCaret, current.length))
  const before = current.slice(0, start)
  const after = current.slice(end)
  const needsLeadingSpace = before.length > 0 && !/[\s(*/+\-]$/.test(before)
  const needsTrailingSpace = after.length > 0 && !/^[\s)*/+\-]/.test(after)
  const inserted = `${needsLeadingSpace ? ' ' : ''}${token}${needsTrailingSpace ? ' ' : ''}`
  const nextFormula = `${before}${inserted}${after}`

  return {
    formula: nextFormula,
    caret: before.length + inserted.length
  }
}

export const validateAggregateFormula = (
  formula: string,
  allowedFields: Set<string>
): string => {
  const text = String(formula || '').trim()
  if (!text) {
    return '请输入公式'
  }
  if (text.length > 160) {
    return '公式过长'
  }
  if (!AGG_FORMULA_ALLOWED_PATTERN.test(text)) {
    return '包含非法字符'
  }

  const identifiers = text.match(AGG_FORMULA_IDENTIFIER_PATTERN) || []
  const invalid = identifiers.find(field => !allowedFields.has(field))
  if (invalid) {
    return `未知字段 ${invalid}`
  }

  const tokensWithoutFields = text.replace(AGG_FORMULA_IDENTIFIER_PATTERN, '1')
  if (!/[0-9)]\s*[+\-*/]\s*[(0-9]/.test(tokensWithoutFields) && !/^[\s(]*[0-9.]+[\s)]*$/.test(tokensWithoutFields)) {
    return '公式不完整'
  }

  return ''
}

const evaluateSafeArithmeticExpression = (expression: string): number | null => {
  type Token = { type: 'number'; value: number } | { type: 'op'; value: string }
  const tokens: Token[] = []
  let index = 0

  while (index < expression.length) {
    const ch = expression[index]
    if (/\s/.test(ch)) {
      index += 1
      continue
    }
    if (/[0-9.]/.test(ch)) {
      const start = index
      let dotCount = 0
      while (index < expression.length && /[0-9.]/.test(expression[index])) {
        if (expression[index] === '.') {
          dotCount += 1
          if (dotCount > 1) return null
        }
        index += 1
      }
      if (index < expression.length && (expression[index] === 'e' || expression[index] === 'E')) {
        index += 1
        if (expression[index] === '+' || expression[index] === '-') index += 1
        const expStart = index
        while (index < expression.length && /[0-9]/.test(expression[index])) {
          index += 1
        }
        if (index === expStart) return null
      }
      const num = Number(expression.slice(start, index))
      if (!Number.isFinite(num)) return null
      tokens.push({ type: 'number', value: num })
      continue
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch })
      index += 1
      continue
    }
    return null
  }

  let cursor = 0
  const peek = () => tokens[cursor]
  const consume = () => tokens[cursor++]

  const parseExpression = (): number => {
    let left = parseTerm()
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value
      const right = parseTerm()
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  const parseTerm = (): number => {
    let left = parseUnary()
    while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = consume()!.value
      const right = parseUnary()
      left = op === '*' ? left * right : left / right
    }
    return left
  }

  const parseUnary = (): number => {
    if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value
      const val = parseUnary()
      return op === '-' ? -val : val
    }
    return parsePrimary()
  }

  const parsePrimary = (): number => {
    const token = peek()
    if (!token) throw new Error('Unexpected end of expression')
    if (token.type === 'number') {
      consume()
      return token.value
    }
    if (token.type === 'op' && token.value === '(') {
      consume()
      const val = parseExpression()
      const close = consume()
      if (!close || close.type !== 'op' || close.value !== ')') {
        throw new Error('Unclosed parenthesis')
      }
      return val
    }
    throw new Error('Unexpected token')
  }

  try {
    const result = parseExpression()
    if (cursor !== tokens.length) return null
    return Number.isFinite(result) ? result : null
  } catch {
    return null
  }
}

export const evaluateCustomAggregateFormula = (
  formula: string,
  values: Record<string, any>
): number | null => {
  const allowedFields = new Set(Object.keys(values))
  const error = validateAggregateFormula(formula, allowedFields)
  if (error) {
    return null
  }

  const expression = String(formula).replace(AGG_FORMULA_IDENTIFIER_PATTERN, (field) => {
    const value = parseStrictNumber(values[field])
    return value !== null ? `(${String(value)})` : '0'
  })

  const numeric = evaluateSafeArithmeticExpression(expression)
  return numeric !== null ? Number(numeric.toFixed(6)) : null
}

export const getAggregateFormulaError = (
  columns: ColumnDef[],
  column: ColumnDef
): string => {
  if (column.aggFunc !== 'custom') {
    return ''
  }

  const allowedFields = new Set(
    getAggregateFormulaSourceColumns(columns, column).map(item => item.field)
  )
  return validateAggregateFormula(column.aggFormula || '', allowedFields)
}

export const buildAggregateFormulaPreviewValues = (
  input: BuildAggregateFormulaPreviewValuesInput
): Record<string, string | number> => {
  if (!input.column || input.rowModelType === 'server') {
    return {}
  }

  const sourceColumns = getAggregateFormulaSourceColumns(input.columns, input.column)
  const builtinValues = buildBuiltinAggregateValueMap(sourceColumns, input.rows)
  const aggregateValues = appendCustomAggregateValues(sourceColumns, builtinValues)
  const allowedFields = new Set(sourceColumns.map(item => item.field))
  return Object.fromEntries(
    Object.entries(aggregateValues).filter(([field, value]) => allowedFields.has(field) && value !== null)
  ) as Record<string, string | number>
}

export const buildAggregateFormulaPreviewState = (
  input: BuildAggregateFormulaPreviewStateInput
): GridAggregateFormulaPreviewState => {
  const column = input.columns.find(item => item.field === input.field)
  if (!column || column.aggFunc !== 'custom') {
    return {
      status: 'idle',
      text: '等待配置公式'
    }
  }

  const error = getAggregateFormulaError(input.columns, column)
  if (error) {
    return {
      status: 'error',
      text: error
    }
  }

  const values = buildAggregateFormulaPreviewValues({
    columns: input.columns,
    column,
    rows: input.rows,
    rowModelType: input.rowModelType
  })
  const preview = evaluateCustomAggregateFormula(column.aggFormula || '', values)
  if (preview === null) {
    return {
      status: 'error',
      text: '当前公式无法计算'
    }
  }

  return {
    status: 'ready',
    text: `结果：${preview}`
  }
}

export const canShowPinnedBottomTotals = (
  columns: ColumnDef[],
  isExcludedColumn: GridAggregateColumnFilter = () => false
): boolean => {
  return columns.some(column => !isExcludedColumn(column) && !!column.aggFunc)
}

export const buildActiveSummaryFields = (
  columns: ColumnDef[],
  isExcludedColumn: GridAggregateColumnFilter = () => false
): GridActiveSummaryField[] => {
  return columns
    .filter(column => !isExcludedColumn(column) && !!column.aggFunc && column.aggFunc !== 'custom')
    .map(column => ({
      field: column.field,
      aggFunc: column.aggFunc as AggFunc
    }))
}

export const hasPartialGridServerPinnedBottomData = (
  input: GridServerPinnedBottomDataStateInput
): boolean => {
  if (input.rowModelType !== 'server') {
    return false
  }

  const total = Math.max(0, Number(input.totalRowCount) || 0)
  const loaded = Math.max(0, Number(input.loadedRowCount) || 0)
  return total > 0 && loaded < total
}

export const hasGridServerSummaryValues = (
  summary: Record<string, string | number | null> | null | undefined
): boolean => {
  return Object.keys(summary || {}).length > 0
}

export const buildPinnedBottomAggregateValueMap = (
  input: BuildPinnedBottomAggregateValueMapInput
): Record<string, string | number> => {
  const result: Record<string, string | number> = {}
  const summary = input.serverSummaryValues || {}
  const hasSummary = Object.keys(summary).length > 0
  const rows = Array.isArray(input.rows) ? input.rows : []
  const totalRowCount = Math.max(0, Number(input.serverRowCount) || 0)
  const loadedRowCount = Math.max(0, Number(input.loadedRowCount) || rows.length)
  const hasPartialServerData = !!input.hasPartialServerData
  const builtinAggregateMap = buildBuiltinAggregateValueMap(input.columns, rows)
  const formatAggregateValue = (value: number): string | number => {
    return hasPartialServerData ? `~${value}` : value
  }

  input.columns.forEach((column, index) => {
    if (!column.aggFunc) {
      if (index === 0) {
        if (hasSummary && input.serverSummaryScope === 'full') {
          result[column.field] = '总计（服务端）'
        } else {
          result[column.field] = hasPartialServerData
            ? `总计（已加载 ${loadedRowCount}/${totalRowCount}）`
            : '总计'
        }
      }
      return
    }

    if (column.aggFunc === 'count') {
      const summaryValue = hasSummary ? summary[column.field] : undefined
      if (summaryValue !== undefined && summaryValue !== null) {
        result[column.field] = summaryValue
        return
      }

      result[column.field] = input.rowModelType === 'server'
        ? totalRowCount
        : builtinAggregateMap[column.field] ?? rows.length
      return
    }

    if (column.aggFunc === 'custom') {
      return
    }

    if (hasSummary && summary[column.field] !== undefined && summary[column.field] !== null) {
      result[column.field] = summary[column.field] as string | number
      return
    }

    const builtinValue = builtinAggregateMap[column.field]
    if (builtinValue === undefined || builtinValue === null) {
      result[column.field] = ''
      return
    }

    result[column.field] = typeof builtinValue === 'number'
      ? formatAggregateValue(builtinValue)
      : builtinValue
  })

  const aggregateWithCustomValues = appendCustomAggregateValues(input.columns, result)
  input.columns.forEach((column) => {
    if (column.aggFunc === 'custom') {
      result[column.field] = aggregateWithCustomValues[column.field] ?? ''
    }
  })

  return result
}

export const getPinnedBottomAggregateCellValue = (
  column: ColumnDef,
  valueMap: Record<string, string | number>
): string | number => {
  if (column.kind === 'rowNumber' || column.kind === 'selection' || column.kind === 'groupTree') {
    return ''
  }
  return valueMap[column.field] ?? ''
}

export const getPinnedBottomAggregateDisplayText = (
  column: ColumnDef,
  valueMap: Record<string, string | number>
): string => {
  const value = getPinnedBottomAggregateCellValue(column, valueMap)
  if (value === '' || value === null || value === undefined) {
    return ''
  }

  if (!column.aggFunc) {
    return String(value)
  }

  if (column.aggFunc !== 'count' && typeof column.formatter === 'function') {
    const rawText = String(value)
    const approx = rawText.startsWith('~')
    const numericPart = approx ? Number(rawText.slice(1)) : Number(value)
    if (Number.isFinite(numericPart)) {
      const formatted = String(column.formatter(numericPart, {}) ?? numericPart)
      return approx ? `~${formatted}` : formatted
    }
  }

  return String(value)
}

export const getPinnedBottomAggregateTooltipText = (
  column: ColumnDef,
  valueMap: Record<string, string | number>
): string => {
  const value = getPinnedBottomAggregateCellValue(column, valueMap)
  if (value === '' || value === null || value === undefined) {
    return ''
  }

  if (!column.aggFunc) {
    return String(value)
  }

  if (column.aggFunc === 'custom') {
    const formula = String(column.aggFormula || '').trim()
    return formula
      ? `计算方式: 自定义 (${formula})`
      : '计算方式: 自定义'
  }

  return `计算方式: ${getAggregateOptionLabel(column.aggFunc)}`
}
