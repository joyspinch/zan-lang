import type { FilterModelItem } from '../types'
import { parseStrictNumber } from './number'

export type FilterConditionOperator = 'eq' | 'gt' | 'lt' | 'between'
export type TextFilterConditionMode = 'exact' | 'fuzzy'
export type TextFilterConditionRelation = 'and' | 'or'

export interface TextFilterConditionItem {
  mode: TextFilterConditionMode
  value: string
}

export interface ClearedGridFilterRuntimeState {
  columnFilterInputMap: Record<string, string>
  sideBarConditionFilterStateMap: Record<string, never>
  filterModel: FilterModelItem[]
  advancedFilterModel: null
}

const normalizeText = (input: any) => String(input ?? '').toLowerCase()

const normalizeDateKey = (input: any): string | null => {
  if (input === null || input === undefined || input === '') {
    return null
  }

  const text = String(input)
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)

  const date = new Date(input)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const removeFiltersForFieldTypes = (
  model: FilterModelItem[],
  field: string,
  types: FilterModelItem['type'][]
) => {
  return model.filter(item => !(item.field === field && types.includes(item.type)))
}

export const cloneFilterValue = (value: any): any => {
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
    return value.map(item => cloneFilterValue(item))
  }

  if (typeof value === 'object') {
    return Object.keys(value).reduce<Record<string, any>>((acc, key) => {
      acc[key] = cloneFilterValue(value[key])
      return acc
    }, {})
  }

  return String(value)
}

export const cloneFilterModelItems = (source: FilterModelItem[] | null | undefined): FilterModelItem[] => {
  if (!Array.isArray(source)) {
    return []
  }

  return source.map((item) => ({
    field: String(item?.field || ''),
    type: item?.type === 'number' || item?.type === 'date' || item?.type === 'set' ? item.type : 'text',
    value: cloneFilterValue(item?.value)
  }))
}

export const removeFilterModelItemsByField = (
  source: FilterModelItem[],
  field: string
): FilterModelItem[] => {
  return source.filter(item => item.field !== field)
}

export const createClearedGridFilterRuntimeState = (): ClearedGridFilterRuntimeState => {
  return {
    columnFilterInputMap: {},
    sideBarConditionFilterStateMap: {},
    filterModel: [],
    advancedFilterModel: null
  }
}

export const buildNumberFilterConditionValue = (
  value: string,
  operator: FilterConditionOperator,
  secondaryValue?: string
): any => {
  const primaryNumber = parseStrictNumber(value)
  if (primaryNumber === null) {
    return null
  }

  if (operator === 'between') {
    const secondaryNumber = parseStrictNumber(secondaryValue)
    if (secondaryNumber === null) {
      return null
    }
    return primaryNumber <= secondaryNumber
      ? { operator: 'between', from: primaryNumber, to: secondaryNumber }
      : { operator: 'between', from: secondaryNumber, to: primaryNumber }
  }

  return {
    operator,
    value: primaryNumber
  }
}

export const buildDateFilterConditionValue = (
  value: string,
  operator: FilterConditionOperator,
  secondaryValue?: string
): any => {
  const primaryKey = normalizeDateKey(value.trim())
  if (!primaryKey) {
    return null
  }

  if (operator === 'between') {
    const secondaryKey = normalizeDateKey((secondaryValue || '').trim())
    if (!secondaryKey) {
      return null
    }
    return primaryKey <= secondaryKey
      ? { operator: 'between', from: primaryKey, to: secondaryKey }
      : { operator: 'between', from: secondaryKey, to: primaryKey }
  }

  return {
    operator,
    value: primaryKey
  }
}

export const updateTextFilterModel = (
  model: FilterModelItem[],
  field: string,
  value: string
): FilterModelItem[] => {
  const next = removeFiltersForFieldTypes(model, field, ['text', 'set'])
  if (value.trim()) {
    next.push({ field, type: 'text', value })
  }
  return next
}

export const updateTextConditionFilterModel = (
  model: FilterModelItem[],
  field: string,
  relation: TextFilterConditionRelation,
  conditions: TextFilterConditionItem[]
): FilterModelItem[] => {
  const next = removeFiltersForFieldTypes(model, field, ['text', 'set'])
  const normalizedConditions = conditions
    .map(item => ({
      mode: item.mode === 'exact' ? 'exact' : 'fuzzy',
      value: String(item.value ?? '').trim()
    }))
    .filter(item => item.value !== '')

  if (normalizedConditions.length === 1 && normalizedConditions[0].mode === 'fuzzy') {
    next.push({ field, type: 'text', value: normalizedConditions[0].value })
  } else if (normalizedConditions.length > 0) {
    next.push({
      field,
      type: 'text',
      value: {
        relation: relation === 'or' ? 'or' : 'and',
        conditions: normalizedConditions
      }
    })
  }

  return next
}

export const updateNumberFilterModel = (
  model: FilterModelItem[],
  field: string,
  value: string,
  operator: FilterConditionOperator = 'eq',
  secondaryValue = ''
): FilterModelItem[] => {
  const trimmed = value.trim()
  const next = removeFiltersForFieldTypes(model, field, ['number', 'set'])
  if (trimmed) {
    const numberFilterValue = buildNumberFilterConditionValue(trimmed, operator, secondaryValue)
    if (numberFilterValue) {
      next.push({ field, type: 'number', value: numberFilterValue })
    }
  }
  return next
}

export const updateDateFilterModel = (
  model: FilterModelItem[],
  field: string,
  value: string,
  operator: FilterConditionOperator = 'eq',
  secondaryValue = ''
): FilterModelItem[] => {
  const trimmed = value.trim()
  const next = removeFiltersForFieldTypes(model, field, ['date', 'set'])
  if (trimmed) {
    const dateFilterValue = buildDateFilterConditionValue(trimmed, operator, secondaryValue)
    if (dateFilterValue) {
      next.push({ field, type: 'date', value: dateFilterValue })
    }
  }
  return next
}

export const updateSetFilterModel = (
  model: FilterModelItem[],
  field: string,
  values: string[]
): FilterModelItem[] => {
  const normalizedValues = values.map(value => String(value ?? ''))
  const next = removeFiltersForFieldTypes(model, field, ['set', 'text'])
  if (normalizedValues.length > 0) {
    next.push({
      field,
      type: 'set',
      value: [...new Set(normalizedValues)]
    })
  }
  return next
}

// Normalize the comparison operands once, including legacy { min, max } and { eq } queries.
const compileOrderedFilter = <T extends string | number>(
  query: any, parse: (value: any) => T | null, scalarType: 'string' | 'number'
): ((value: any) => boolean) => {
  if (typeof query === scalarType) {
    const expected = parse(query)
    return value => expected !== null && parse(value) === expected
  }
  if (typeof query !== 'object') return value => parse(value) !== null
  const operator = query.operator === 'eq' || query.operator === 'gt' || query.operator === 'lt' || query.operator === 'between'
    ? query.operator : query.eq !== undefined ? 'eq' : 'between'
  if (operator === 'between') {
    const from = parse(scalarType === 'string' ? query.from || query.min || null : query.from ?? query.min)
    const to = parse(scalarType === 'string' ? query.to || query.max || null : query.to ?? query.max)
    return value => {
      const current = parse(value)
      return current !== null && (from === null || current >= from) && (to === null || current <= to)
    }
  }
  const expected = parse(query.value ?? query[operator])
  if (expected === null) return () => false
  return value => {
    const current = parse(value)
    if (current === null) return false
    return operator === 'gt' ? current > expected : operator === 'lt' ? current < expected : current === expected
  }
}

const getRowFilterValue = (row: any, field: string) => {
  if (!row || !field) {
    return undefined
  }

  if (Object.prototype.hasOwnProperty.call(row, field)) {
    return row[field]
  }

  if (row.__kind !== 'group') {
    return row?.[field]
  }

  const pathFields = Array.isArray(row.__groupPathFields) ? row.__groupPathFields : []
  const pathValues = Array.isArray(row.__groupPathValues) ? row.__groupPathValues : []
  const pathIndex = pathFields.lastIndexOf(field)
  if (pathIndex >= 0) {
    return pathValues[pathIndex]
  }

  if (row.__groupField === field) {
    return row.__groupValue
  }

  return row?.[field]
}

export const compileFilterItemPredicate = (item: FilterModelItem): ((value: any) => boolean) => {
  const query = item.value
  if (query === null || query === undefined || query === '') return () => true
  if (item.type === 'number') return compileOrderedFilter(query, parseStrictNumber, 'number')
  if (item.type === 'date') return query ? compileOrderedFilter(query, normalizeDateKey, 'string') : () => true
  if (item.type === 'set') {
    if (!Array.isArray(item.value) || item.value.length === 0) {
      return () => true
    }
    const selectedSet = new Set(item.value.map(entry => String(entry ?? '')))
    return (value: any) => selectedSet.has(String(value ?? ''))
  }
  if (item.type === 'text') {
    if (query && typeof query === 'object' && Array.isArray(query.conditions)) {
      const conditions = query.conditions
        .map((c: any) => ({
          mode: c?.mode === 'exact' ? 'exact' : 'fuzzy',
          needle: normalizeText(String(c?.value ?? '').trim())
        }))
        .filter((c: { mode: string; needle: string }) => c.needle !== '')
      if (conditions.length === 0) return () => true
      const isOr = query.relation === 'or'
      return (value: any) => {
        const src = normalizeText(value)
        return isOr
          ? conditions.some((c: { mode: string; needle: string }) => c.mode === 'exact' ? src === c.needle : src.includes(c.needle))
          : conditions.every((c: { mode: string; needle: string }) => c.mode === 'exact' ? src === c.needle : src.includes(c.needle))
      }
    }
    const needle = normalizeText(query)
    return value => normalizeText(value).includes(needle)
  }
  return () => true
}

export const matchesFilterItemValue = (value: any, item: FilterModelItem): boolean => {
  return compileFilterItemPredicate(item)(value)
}

export const compileFilterModel = (
  filterModel: FilterModelItem[] | null | undefined,
  getValue = getRowFilterValue
): ((row: any) => boolean) | null => {
  if (!filterModel || filterModel.length === 0) {
    return null
  }

  const compiled = filterModel.map((item) => ({
    field: item.field,
    matches: compileFilterItemPredicate(item)
  }))

  return (row: any) => {
    for (let i = 0; i < compiled.length; i += 1) {
      const entry = compiled[i]
      if (!entry.matches(getValue(row, entry.field))) {
        return false
      }
    }
    return true
  }
}

export const applyFilters = (rows: any[], filterModel: FilterModelItem[]): any[] => {
  const predicate = compileFilterModel(filterModel)
  if (!predicate) {
    return rows
  }
  return rows.filter(predicate)
}

export const compileQuickFilter = (
  fields: string[], quickFilterText: string,
  getValue = (row: any, field: string) => row?.[field]
): ((row: any) => boolean) | null => {
  const text = normalizeText(quickFilterText).trim()
  if (!text) {
    return null
  }
  return (row: any) => {
    for (let i = 0; i < fields.length; i += 1) {
      if (normalizeText(getValue(row, fields[i])).includes(text)) {
        return true
      }
    }
    return false
  }
}

export const applyQuickFilter = (rows: any[], fields: string[], quickFilterText: string): any[] => {
  const predicate = compileQuickFilter(fields, quickFilterText)
  if (!predicate) {
    return rows
  }
  return rows.filter(predicate)
}
