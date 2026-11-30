import type {
  ColumnDef,
  GridAdvancedFilterCondition,
  GridAdvancedFilterGroup,
  GridAdvancedFilterModel,
  GridAdvancedFilterOperator,
  GridAdvancedFilterRelation
} from '../types'
import { parseStrictNumber } from './number'

const advancedFilterOperators: GridAdvancedFilterOperator[] = [
  'contains',
  'notContains',
  'equals',
  'notEquals',
  'startsWith',
  'endsWith',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'in',
  'blank',
  'notBlank'
]

export const GRID_ADVANCED_FILTER_OPERATOR_LABELS: Record<GridAdvancedFilterOperator, string> = {
  contains: '包含',
  notContains: '不包含',
  equals: '等于',
  notEquals: '不等于',
  startsWith: '开头是',
  endsWith: '结尾是',
  gt: '大于',
  gte: '大于等于',
  lt: '小于',
  lte: '小于等于',
  between: '区间',
  in: '属于',
  blank: '空值',
  notBlank: '非空'
}

export const GRID_ADVANCED_FILTER_OPERATOR_OPTIONS = advancedFilterOperators.map(operator => ({
  value: operator,
  label: GRID_ADVANCED_FILTER_OPERATOR_LABELS[operator]
}))

export interface GridAdvancedFilterDraftState {
  relation: GridAdvancedFilterRelation
  field: string
  operator: GridAdvancedFilterOperator
  value: any
  valueTo: any
}

export interface GridAdvancedFilterDraftStateInput {
  model: GridAdvancedFilterModel
  columns: ColumnDef[]
  isAvailableColumn?: (column: ColumnDef) => boolean
}

const normalizeText = (input: any) => String(input ?? '').toLowerCase()

const isPlainObject = (input: any): input is Record<string, any> => {
  return !!input && typeof input === 'object' && !Array.isArray(input)
}

const cloneAdvancedFilterValue = (value: any): any => {
  if (value === null || value === undefined) {
    return value
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (Array.isArray(value)) {
    return value.map(item => cloneAdvancedFilterValue(item))
  }
  if (typeof value === 'object') {
    return Object.keys(value).reduce<Record<string, any>>((acc, key) => {
      acc[key] = cloneAdvancedFilterValue(value[key])
      return acc
    }, {})
  }
  return String(value)
}

const normalizeOperator = (operator: any): GridAdvancedFilterOperator => {
  return advancedFilterOperators.includes(operator) ? operator : 'contains'
}

const normalizeRelation = (relation: any): GridAdvancedFilterRelation => {
  return relation === 'or' ? 'or' : 'and'
}

export const isAdvancedFilterGroup = (input: any): input is GridAdvancedFilterGroup => {
  return isPlainObject(input) && Array.isArray(input.conditions)
}

export const isAdvancedFilterCondition = (input: any): input is GridAdvancedFilterCondition => {
  return isPlainObject(input) && typeof input.field === 'string' && !Array.isArray(input.conditions)
}

export const cloneAdvancedFilterModel = (model: GridAdvancedFilterModel): GridAdvancedFilterModel => {
  if (!model || !isAdvancedFilterGroup(model)) {
    return null
  }

  const normalizeNode = (node: GridAdvancedFilterCondition | GridAdvancedFilterGroup): GridAdvancedFilterCondition | GridAdvancedFilterGroup | null => {
    if (isAdvancedFilterGroup(node)) {
      const conditions = node.conditions
        .map(item => normalizeNode(item))
        .filter((item): item is GridAdvancedFilterCondition | GridAdvancedFilterGroup => !!item)

      if (conditions.length === 0) {
        return null
      }

      return {
        relation: normalizeRelation(node.relation),
        conditions
      }
    }

    if (!isAdvancedFilterCondition(node)) {
      return null
    }

    const field = String(node.field || '').trim()
    if (!field) {
      return null
    }

    return {
      field,
      operator: normalizeOperator(node.operator),
      value: cloneAdvancedFilterValue(node.value),
      valueTo: cloneAdvancedFilterValue(node.valueTo)
    }
  }

  const normalized = normalizeNode(model)
  return normalized && isAdvancedFilterGroup(normalized) ? normalized : null
}

const DATE_COMPARE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/

const parseComparableDate = (value: any): number | null => {
  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isNaN(time) ? null : time
  }
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  if (trimmed.length < 8 || !DATE_COMPARE_RE.test(trimmed)) {
    return null
  }
  const parsed = Date.parse(trimmed)
  return Number.isNaN(parsed) ? null : parsed
}

const compareOrderedValues = (value: any, expected: any, operator: 'gt' | 'gte' | 'lt' | 'lte'): boolean => {
  const numLeft = parseStrictNumber(value)
  const numRight = parseStrictNumber(expected)
  if (numLeft !== null && numRight !== null) {
    if (operator === 'gt') return numLeft > numRight
    if (operator === 'gte') return numLeft >= numRight
    if (operator === 'lt') return numLeft < numRight
    return numLeft <= numRight
  }
  const dateLeft = parseComparableDate(value)
  const dateRight = parseComparableDate(expected)
  if (dateLeft !== null && dateRight !== null) {
    if (operator === 'gt') return dateLeft > dateRight
    if (operator === 'gte') return dateLeft >= dateRight
    if (operator === 'lt') return dateLeft < dateRight
    return dateLeft <= dateRight
  }
  return false
}

const normalizeArrayValue = (value: any): any[] => {
  if (Array.isArray(value)) {
    return value
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map(item => item.trim())
      .filter(item => item !== '')
  }
  return value === null || value === undefined || value === '' ? [] : [value]
}

const compileAdvancedFilterCondition = (condition: GridAdvancedFilterCondition): ((row: any) => boolean) => {
  const field = condition.field
  const operator = normalizeOperator(condition.operator)

  if (operator === 'blank') {
    return (row: any) => {
      const value = row?.[field]
      return value === null || value === undefined || value === ''
    }
  }
  if (operator === 'notBlank') {
    return (row: any) => {
      const value = row?.[field]
      return !(value === null || value === undefined || value === '')
    }
  }
  if (operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') {
    const numTarget = parseStrictNumber(condition.value)
    const dateTarget = numTarget === null ? parseComparableDate(condition.value) : null
    if (numTarget !== null) {
      if (operator === 'gt') return (row: any) => { const v = parseStrictNumber(row?.[field]); return v !== null && v > numTarget }
      if (operator === 'gte') return (row: any) => { const v = parseStrictNumber(row?.[field]); return v !== null && v >= numTarget }
      if (operator === 'lt') return (row: any) => { const v = parseStrictNumber(row?.[field]); return v !== null && v < numTarget }
      return (row: any) => { const v = parseStrictNumber(row?.[field]); return v !== null && v <= numTarget }
    }
    if (dateTarget !== null) {
      if (operator === 'gt') return (row: any) => { const v = parseComparableDate(row?.[field]); return v !== null && v > dateTarget }
      if (operator === 'gte') return (row: any) => { const v = parseComparableDate(row?.[field]); return v !== null && v >= dateTarget }
      if (operator === 'lt') return (row: any) => { const v = parseComparableDate(row?.[field]); return v !== null && v < dateTarget }
      return (row: any) => { const v = parseComparableDate(row?.[field]); return v !== null && v <= dateTarget }
    }
    return () => false
  }
  if (operator === 'between') {
    const numFrom = parseStrictNumber(condition.value)
    const numTo = parseStrictNumber(condition.valueTo)
    if (numFrom !== null || numTo !== null) {
      return (row: any) => {
        const current = parseStrictNumber(row?.[field])
        if (current === null) return false
        if (numFrom !== null && current < numFrom) return false
        if (numTo !== null && current > numTo) return false
        return true
      }
    }
    const dateFrom = parseComparableDate(condition.value)
    const dateTo = parseComparableDate(condition.valueTo)
    if (dateFrom !== null || dateTo !== null) {
      return (row: any) => {
        const current = parseComparableDate(row?.[field])
        if (current === null) return false
        if (dateFrom !== null && current < dateFrom) return false
        if (dateTo !== null && current > dateTo) return false
        return true
      }
    }
    return (row: any) => parseStrictNumber(row?.[field]) !== null
  }
  if (operator === 'in') {
    const candidates = normalizeArrayValue(condition.value).map(item => normalizeText(item))
    if (candidates.length === 0) {
      return () => true
    }
    const candidateSet = new Set(candidates)
    return (row: any) => candidateSet.has(normalizeText(row?.[field]))
  }

  const expected = normalizeText(condition.value)
  if (expected === '') {
    return () => true
  }
  if (operator === 'equals') {
    return (row: any) => normalizeText(row?.[field]) === expected
  }
  if (operator === 'notEquals') {
    return (row: any) => normalizeText(row?.[field]) !== expected
  }
  if (operator === 'startsWith') {
    return (row: any) => normalizeText(row?.[field]).startsWith(expected)
  }
  if (operator === 'endsWith') {
    return (row: any) => normalizeText(row?.[field]).endsWith(expected)
  }
  if (operator === 'notContains') {
    return (row: any) => !normalizeText(row?.[field]).includes(expected)
  }
  return (row: any) => normalizeText(row?.[field]).includes(expected)
}

const compileNormalizedAdvancedFilterNode = (
  node: GridAdvancedFilterCondition | GridAdvancedFilterGroup
): ((row: any) => boolean) => {
  if (isAdvancedFilterGroup(node)) {
    if (node.conditions.length === 0) {
      return () => true
    }
    const compiledChildren = node.conditions.map(item => compileNormalizedAdvancedFilterNode(item))
    if (node.relation === 'or') {
      return (row: any) => {
        for (let i = 0; i < compiledChildren.length; i += 1) {
          if (compiledChildren[i](row)) return true
        }
        return false
      }
    }
    return (row: any) => {
      for (let i = 0; i < compiledChildren.length; i += 1) {
        if (!compiledChildren[i](row)) return false
      }
      return true
    }
  }
  return compileAdvancedFilterCondition(node)
}

export const compileAdvancedFilterModel = (model: GridAdvancedFilterModel): ((row: any) => boolean) | null => {
  const normalized = cloneAdvancedFilterModel(model)
  if (!normalized) {
    return null
  }
  return compileNormalizedAdvancedFilterNode(normalized)
}

export const removeGridAdvancedFilterConditionAt = (
  model: GridAdvancedFilterModel,
  index: number
): GridAdvancedFilterModel => {
  const normalized = cloneAdvancedFilterModel(model)
  if (!normalized || index < 0 || index >= normalized.conditions.length) {
    return normalized
  }
  const nextConditions = normalized.conditions.filter((_, itemIndex) => itemIndex !== index)
  if (nextConditions.length === 0) {
    return null
  }
  return {
    relation: normalized.relation,
    conditions: nextConditions
  }
}

export const matchesAdvancedFilterCondition = (value: any, condition: GridAdvancedFilterCondition): boolean => {
  const operator = normalizeOperator(condition.operator)
  if (operator === 'blank') {
    return value === null || value === undefined || value === ''
  }
  if (operator === 'notBlank') {
    return !(value === null || value === undefined || value === '')
  }

  if (operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') {
    return compareOrderedValues(value, condition.value, operator)
  }

  if (operator === 'between') {
    const current = parseStrictNumber(value)
    const from = parseStrictNumber(condition.value)
    const to = parseStrictNumber(condition.valueTo)
    if (current !== null && (from !== null || to !== null)) {
      if (from !== null && current < from) return false
      if (to !== null && current > to) return false
      return true
    }
    const dateCurrent = parseComparableDate(value)
    const dateFrom = parseComparableDate(condition.value)
    const dateTo = parseComparableDate(condition.valueTo)
    if (dateCurrent !== null && (dateFrom !== null || dateTo !== null)) {
      if (dateFrom !== null && dateCurrent < dateFrom) return false
      if (dateTo !== null && dateCurrent > dateTo) return false
      return true
    }
    return false
  }

  if (operator === 'in') {
    const candidates = normalizeArrayValue(condition.value).map(item => normalizeText(item))
    return candidates.length === 0 || candidates.includes(normalizeText(value))
  }

  const source = normalizeText(value)
  const expected = normalizeText(condition.value)
  if (expected === '') {
    return true
  }

  if (operator === 'equals') {
    return source === expected
  }
  if (operator === 'notEquals') {
    return source !== expected
  }
  if (operator === 'startsWith') {
    return source.startsWith(expected)
  }
  if (operator === 'endsWith') {
    return source.endsWith(expected)
  }
  if (operator === 'notContains') {
    return !source.includes(expected)
  }
  return source.includes(expected)
}

export const matchesAdvancedFilterModel = (row: any, model: GridAdvancedFilterModel): boolean => {
  const compiled = compileAdvancedFilterModel(model)
  if (!compiled) {
    return true
  }
  return compiled(row)
}

export const applyAdvancedFilter = (rows: any[], model: GridAdvancedFilterModel): any[] => {
  const compiled = compileAdvancedFilterModel(model)
  if (!compiled) {
    return rows
  }
  return rows.filter(compiled)
}

export const getGridAdvancedFilterActiveSummary = (
  model: GridAdvancedFilterModel
): string => {
  const normalized = cloneAdvancedFilterModel(model)
  if (!normalized || normalized.conditions.length === 0) {
    return '未启用高级筛选'
  }
  return `${normalized.relation.toUpperCase()} / ${normalized.conditions.length} 条条件`
}

export const createGridAdvancedFilterDraftState = (
  input: GridAdvancedFilterDraftStateInput
): GridAdvancedFilterDraftState => {
  const normalized = cloneAdvancedFilterModel(input.model)
  const firstColumn = getGridAdvancedFilterAvailableColumns(input.columns, input.isAvailableColumn)[0]
  return {
    relation: normalized?.relation || 'and',
    field: firstColumn?.field || '',
    operator: 'contains',
    value: '',
    valueTo: ''
  }
}

export const getGridAdvancedFilterAvailableColumns = (
  columns: ColumnDef[],
  isAvailableColumn?: (column: ColumnDef) => boolean
): ColumnDef[] => {
  return columns.filter(column => isAvailableColumn ? isAvailableColumn(column) : true)
}

export const buildGridAdvancedFilterConditionFromDraft = (
  draft: GridAdvancedFilterDraftState
): GridAdvancedFilterCondition | null => {
  const field = String(draft.field || '').trim()
  if (!field) {
    return null
  }
  const operator = normalizeOperator(draft.operator)
  return {
    field,
    operator,
    value: draft.value,
    valueTo: operator === 'between' ? draft.valueTo : undefined
  }
}

export const appendGridAdvancedFilterDraftCondition = (
  model: GridAdvancedFilterModel,
  draft: GridAdvancedFilterDraftState
): GridAdvancedFilterModel => {
  const condition = buildGridAdvancedFilterConditionFromDraft(draft)
  if (!condition) {
    return model
  }

  const normalized = cloneAdvancedFilterModel(model)
  return cloneAdvancedFilterModel({
    relation: normalizeRelation(draft.relation),
    conditions: [
      ...(normalized?.conditions || []),
      condition
    ]
  })
}
