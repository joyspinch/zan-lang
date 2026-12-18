import type { ColumnDef, SortDirection, SortModelItem } from '../types'

type SortValueType = 'number' | 'date' | 'text' | 'auto'

const textCollator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true
})

const normalizeNumber = (value: any): number | null => {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const parsed = Number(value)
  return Number.isNaN(parsed) ? null : parsed
}

const DATE_LIKE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?/

const normalizeDate = (value: any, strictShape = false): number | null => {
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isNaN(time) ? null : time
  }
  if (typeof value !== 'string') {
    return null
  }
  if (strictShape) {
    const trimmed = value.trim()
    if (trimmed.length < 8 || !DATE_LIKE_RE.test(trimmed)) {
      return null
    }
    const parsed = Date.parse(trimmed)
    return Number.isNaN(parsed) ? null : parsed
  }
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : parsed
}

const normalizeText = (value: any): string => {
  if (value === null || value === undefined) {
    return ''
  }
  return String(value)
}

const normalizeSortValue = (value: any, type: SortValueType): number | string | null => {
  if (type === 'number') {
    return normalizeNumber(value)
  }
  if (type === 'date') {
    return normalizeDate(value)
  }
  if (type === 'text') {
    return normalizeText(value)
  }

  if (typeof value === 'number') {
    return Number.isNaN(value) ? null : value
  }

  const numeric = normalizeNumber(value)
  if (numeric !== null) {
    return numeric
  }

  const date = normalizeDate(value, true)
  if (date !== null) {
    return date
  }

  return normalizeText(value)
}

const compareNormalizedValue = (left: number | string | null, right: number | string | null): number => {
  if (left === right) {
    return 0
  }

  if (left === null) {
    return -1
  }
  if (right === null) {
    return 1
  }

  if (typeof left === 'number' && typeof right === 'number') {
    return left - right
  }

  return textCollator.compare(String(left), String(right))
}

const resolveSortValueType = (column?: ColumnDef): SortValueType => {
  if (!column) {
    return 'auto'
  }
  if (column.type === 'number' || column.type === 'date' || column.type === 'text') {
    return column.type
  }
  return 'auto'
}

export const cloneSortModelItems = (source: SortModelItem[] | null | undefined): SortModelItem[] => {
  if (!Array.isArray(source)) {
    return []
  }

  return source.map((item) => ({
    field: String(item?.field || ''),
    sort: item?.sort === 'desc' ? 'desc' : 'asc'
  }))
}

export const toggleGridSortModelField = (
  sortModel: SortModelItem[] | null | undefined,
  field: string | null | undefined
): SortModelItem[] => {
  const target = String(field || '')
  if (!target) {
    return cloneSortModelItems(sortModel)
  }

  const current = cloneSortModelItems(sortModel).find(item => item.field === target)
  if (!current) {
    return [{ field: target, sort: 'asc' }]
  }
  if (current.sort === 'asc') {
    return [{ field: target, sort: 'desc' }]
  }
  return []
}

export const setGridSortModelField = (
  sortModel: SortModelItem[] | null | undefined,
  field: string | null | undefined,
  direction: SortDirection
): SortModelItem[] => {
  const target = String(field || '')
  if (!target) {
    return cloneSortModelItems(sortModel)
  }

  return [
    ...cloneSortModelItems(sortModel).filter(item => item.field !== target),
    { field: target, sort: direction === 'desc' ? 'desc' : 'asc' }
  ]
}

export const clearGridSortModelField = (
  sortModel: SortModelItem[] | null | undefined,
  field: string | null | undefined
): SortModelItem[] => {
  const target = String(field || '')
  if (!target) {
    return cloneSortModelItems(sortModel)
  }

  return cloneSortModelItems(sortModel).filter(item => item.field !== target)
}

export const multiSortRows = (rows: any[], sortModel: SortModelItem[], columns: ColumnDef[]): any[] => {
  if (!sortModel || sortModel.length === 0) {
    return rows
  }

  const columnMap = new Map(columns.map(column => [column.field, column]))
  const enabledSorts = sortModel
    .map((item) => {
      const column = columnMap.get(item.field)
      if (column?.sortable === false) {
        return null
      }

      return {
        field: item.field,
        direction: item.sort === 'desc' ? -1 : 1,
        valueType: resolveSortValueType(column)
      }
    })
    .filter((item): item is { field: string; direction: -1 | 1; valueType: SortValueType } => !!item)

  if (enabledSorts.length === 0) {
    return rows
  }

  const decorated = rows.map((row, index) => {
    const keys = enabledSorts.map(sort => normalizeSortValue(row?.[sort.field], sort.valueType))
    return {
      row,
      index,
      keys
    }
  })

  decorated.sort((left, right) => {
    for (let index = 0; index < enabledSorts.length; index += 1) {
      const sort = enabledSorts[index]
      const result = compareNormalizedValue(left.keys[index], right.keys[index]) * sort.direction
      if (result !== 0) {
        return result
      }
    }
    return left.index - right.index
  })

  return decorated.map(item => item.row)
}
