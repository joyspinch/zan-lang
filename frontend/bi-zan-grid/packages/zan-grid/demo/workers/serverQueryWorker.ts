import type { AggFunc, FilterModelItem, SortModelItem } from '../../src/types'
import { matchesFilterItemValue } from '../../src/utils/filter'

interface ServerQueryWorkerRequest {
  token: number
  queryKey: string
  size: number
  startRow: number
  endRow: number
  sortModel: SortModelItem[]
  filterModel: FilterModelItem[]
  quickFilterText: string
  fields: string[]
  includeSummary?: boolean
  summaryFields?: Array<{ field: string; aggFunc: AggFunc }>
}

type ServerQueryWorkerMessage =
  | ({ kind: 'query' } & ServerQueryWorkerRequest)
  | { kind: 'cancel'; uptoToken: number }

interface ServerQueryWorkerResponse {
  token: number
  pageIndices: number[]
  totalRows: number
  summary?: Record<string, string | number | null>
  summaryScope?: 'full' | 'loaded'
  fromCache?: boolean
  timings?: {
    filterMs: number
    sortMs: number
    summaryMs: number
    sliceMs: number
    totalMs: number
  }
  error?: string
}

const countries = ['CN', 'US', 'DE', 'JP', 'UK', 'FR', 'IN']
const statuses = ['启用', '暂停', '禁用']

const textCollator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true
})

let cachedQueryKey = ''
let cachedQueryData: CachedQueryData | null = null
let canceledUptoToken = 0
const QUERY_CACHE_LIMIT = 3
interface CachedQueryData {
  indices: number[]
  summaryByKey: Map<string, Record<string, string | number | null>>
}

const queryCache = new Map<string, CachedQueryData>()
const WORKER_YIELD_EVERY = 20_000
const INTERRUPTIBLE_SORT_THRESHOLD = 120_000

const getCachedQueryData = (queryKey: string): CachedQueryData | null => {
  const existing = queryCache.get(queryKey)
  if (!existing) {
    return null
  }

  queryCache.delete(queryKey)
  queryCache.set(queryKey, existing)
  return existing
}

const setCachedQueryData = (queryKey: string, data: CachedQueryData) => {
  if (queryCache.has(queryKey)) {
    queryCache.delete(queryKey)
  }

  queryCache.set(queryKey, data)

  while (queryCache.size > QUERY_CACHE_LIMIT) {
    const oldestKey = queryCache.keys().next().value
    if (typeof oldestKey !== 'string') {
      break
    }
    queryCache.delete(oldestKey)
  }
}

const buildSummaryKey = (summaryFields: Array<{ field: string; aggFunc: AggFunc }>): string => {
  return summaryFields
    .map(item => `${item.field}:${item.aggFunc}`)
    .sort()
    .join('|')
}

const nowMs = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

const yieldToEventLoop = () => {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
}

const shouldAbort = (token: number, startCanceledUptoToken: number) => {
  return token <= canceledUptoToken || startCanceledUptoToken !== canceledUptoToken
}

const getMetricFieldIndex = (field: string): number => {
  if (!field.startsWith('metric_')) {
    return -1
  }

  const parsed = Number(field.slice('metric_'.length))
  if (!Number.isFinite(parsed) || parsed < 1) {
    return -1
  }

  return parsed - 1
}

const getFieldValue = (index: number, field: string): any => {
  const rowId = index + 1
  if (field === 'id') {
    return rowId
  }
  if (field === 'name') {
    return `用户 ${rowId}`
  }
  if (field === 'country') {
    return countries[index % countries.length]
  }
  if (field === 'createdAt') {
    const day = (index % 28) + 1
    return `2026-01-${String(day).padStart(2, '0')}`
  }
  if (field === 'status') {
    return statuses[index % statuses.length]
  }
  if (field === 'score') {
    return (index % 100) + 1
  }
  if (field === 'total') {
    return ((index % 100) + 1) + 10
  }

  const metricIndex = getMetricFieldIndex(field)
  if (metricIndex >= 0) {
    return rowId * (metricIndex + 3) % 997
  }

  return ''
}

const rowMatchesFilters = (index: number, filterModel: FilterModelItem[]) => {
  if (!Array.isArray(filterModel) || filterModel.length === 0) {
    return true
  }

  for (const filterItem of filterModel) {
    const value = getFieldValue(index, filterItem.field)
    if (!matchesFilterItemValue(value, filterItem)) {
      return false
    }
  }

  return true
}

const rowMatchesQuickFilter = (index: number, quickFilterText: string, fields: string[]) => {
  const query = String(quickFilterText || '').toLowerCase().trim()
  if (!query) {
    return true
  }

  return fields.some((field) => String(getFieldValue(index, field) ?? '').toLowerCase().includes(query))
}

const compareValues = (left: any, right: any) => {
  if (left === right) {
    return 0
  }

  const leftNumber = Number(left)
  const rightNumber = Number(right)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber
  }

  return textCollator.compare(String(left), String(right))
}

const compareBySortModel = (leftIndex: number, rightIndex: number, sortModel: SortModelItem[]) => {
  for (const sortItem of sortModel) {
    const direction = sortItem.sort === 'desc' ? -1 : 1
    const leftValue = getFieldValue(leftIndex, sortItem.field)
    const rightValue = getFieldValue(rightIndex, sortItem.field)
    const result = compareValues(leftValue, rightValue) * direction
    if (result !== 0) {
      return result
    }
  }

  return leftIndex - rightIndex
}

const sortIndicesByModel = async (
  matched: number[],
  sortModel: SortModelItem[],
  token: number,
  startCanceledUptoToken: number
): Promise<boolean> => {
  if (matched.length <= 1 || sortModel.length === 0) {
    return true
  }

  const directionByFieldIndex = sortModel.map(item => (item.sort === 'desc' ? -1 : 1))
  const keyCacheByField = sortModel.map(() => new Map<number, any>())

  const getCachedFieldValue = (fieldIndex: number, rowIndex: number) => {
    const fieldCache = keyCacheByField[fieldIndex]
    if (fieldCache.has(rowIndex)) {
      return fieldCache.get(rowIndex)
    }

    const value = getFieldValue(rowIndex, sortModel[fieldIndex].field)
    fieldCache.set(rowIndex, value)
    return value
  }

  const compareIndices = (leftIndex: number, rightIndex: number) => {
    for (let fieldIndex = 0; fieldIndex < sortModel.length; fieldIndex += 1) {
      const direction = directionByFieldIndex[fieldIndex]
      const leftValue = getCachedFieldValue(fieldIndex, leftIndex)
      const rightValue = getCachedFieldValue(fieldIndex, rightIndex)
      const result = compareValues(leftValue, rightValue) * direction
      if (result !== 0) {
        return result
      }
    }

    return leftIndex - rightIndex
  }

  if (matched.length < INTERRUPTIBLE_SORT_THRESHOLD) {
    matched.sort(compareIndices)
    return !shouldAbort(token, startCanceledUptoToken)
  }

  let source = [...matched]
  let target = new Array<number>(matched.length)
  let mergeCounter = 0

  for (let width = 1; width < source.length; width *= 2) {
    if (shouldAbort(token, startCanceledUptoToken)) {
      return false
    }

    for (let start = 0; start < source.length; start += width * 2) {
      const mid = Math.min(start + width, source.length)
      const end = Math.min(start + width * 2, source.length)

      let left = start
      let right = mid
      let cursor = start

      while (left < mid && right < end) {
        if (compareIndices(source[left], source[right]) <= 0) {
          target[cursor] = source[left]
          left += 1
        } else {
          target[cursor] = source[right]
          right += 1
        }
        cursor += 1
      }

      while (left < mid) {
        target[cursor] = source[left]
        left += 1
        cursor += 1
      }

      while (right < end) {
        target[cursor] = source[right]
        right += 1
        cursor += 1
      }

      mergeCounter += 1
      if (mergeCounter % 64 === 0) {
        await yieldToEventLoop()
        if (shouldAbort(token, startCanceledUptoToken)) {
          return false
        }
      }
    }

    const next = source
    source = target
    target = next
  }

  for (let index = 0; index < matched.length; index += 1) {
    matched[index] = source[index]
    if (index > 0 && index % WORKER_YIELD_EVERY === 0) {
      await yieldToEventLoop()
      if (shouldAbort(token, startCanceledUptoToken)) {
        return false
      }
    }
  }

  return !shouldAbort(token, startCanceledUptoToken)
}

const computeSummaryForIndices = async (
  indices: number[],
  summaryFields: Array<{ field: string; aggFunc: AggFunc }>,
  token: number,
  startCanceledUptoToken: number
): Promise<Record<string, string | number | null> | null> => {
  interface SummaryFieldState {
    field: string
    needsNumeric: boolean
    valueCount: number
    valueSum: number
    valueMin: number
    valueMax: number
  }

  const summary: Record<string, string | number | null> = {}
  const totalRows = indices.length

  const stateByField = new Map<string, SummaryFieldState>()
  summaryFields.forEach((item) => {
    if (!item || typeof item.field !== 'string' || typeof item.aggFunc !== 'string') {
      return
    }

    const existing = stateByField.get(item.field)
    if (existing) {
      if (item.aggFunc !== 'count') {
        existing.needsNumeric = true
      }
      return
    }

    stateByField.set(item.field, {
      field: item.field,
      needsNumeric: item.aggFunc !== 'count',
      valueCount: 0,
      valueSum: 0,
      valueMin: Number.POSITIVE_INFINITY,
      valueMax: Number.NEGATIVE_INFINITY
    })
  })

  const numericStates = [...stateByField.values()].filter(state => state.needsNumeric)

  if (numericStates.length > 0) {
    for (let index = 0; index < indices.length; index += 1) {
      if (shouldAbort(token, startCanceledUptoToken)) {
        return null
      }

      const rowIndex = indices[index]
      numericStates.forEach((state) => {
        const value = Number(getFieldValue(rowIndex, state.field))
        if (!Number.isFinite(value)) {
          return
        }

        state.valueCount += 1
        state.valueSum += value
        if (value < state.valueMin) {
          state.valueMin = value
        }
        if (value > state.valueMax) {
          state.valueMax = value
        }
      })

      if (index > 0 && index % WORKER_YIELD_EVERY === 0) {
        await yieldToEventLoop()
      }
    }
  }

  summaryFields.forEach((item) => {
    if (!item || typeof item.field !== 'string' || typeof item.aggFunc !== 'string') {
      return
    }

    if (item.aggFunc === 'count') {
      summary[item.field] = totalRows
      return
    }

    const state = stateByField.get(item.field)
    if (!state || state.valueCount === 0) {
      summary[item.field] = null
      return
    }

    if (item.aggFunc === 'sum') {
      summary[item.field] = Number(state.valueSum.toFixed(2))
      return
    }
    if (item.aggFunc === 'avg') {
      summary[item.field] = Number((state.valueSum / state.valueCount).toFixed(2))
      return
    }
    if (item.aggFunc === 'min') {
      summary[item.field] = state.valueMin
      return
    }
    if (item.aggFunc === 'max') {
      summary[item.field] = state.valueMax
      return
    }

    summary[item.field] = null
  })

  return summary
}

const handleQuery = async (
  query: ServerQueryWorkerRequest,
  token: number,
  startCanceledUptoToken: number
) => {
  const queryStartedAt = nowMs()
  const size = Math.max(0, Number(query?.size || 0))
  const startRow = Math.max(0, Math.floor(Number(query?.startRow || 0)))
  const endRow = Math.max(startRow, Math.floor(Number(query?.endRow || startRow)))
  const sortModel = Array.isArray(query?.sortModel) ? query.sortModel : []
  const filterModel = Array.isArray(query?.filterModel) ? query.filterModel : []
  const quickFilterText = String(query?.quickFilterText || '')
  const fields = Array.isArray(query?.fields) ? query.fields : []
  const includeSummary = query?.includeSummary === true
  const summaryFields = Array.isArray(query?.summaryFields)
    ? query.summaryFields.filter(item => item && typeof item.field === 'string' && typeof item.aggFunc === 'string')
    : []
  const queryKey = String(query?.queryKey || '')
  let filterMs = 0
  let sortMs = 0
  let summaryMs = 0
  let sliceMs = 0

  let fromCache = false
  if (cachedQueryKey !== queryKey) {
    cachedQueryKey = queryKey
    cachedQueryData = getCachedQueryData(queryKey)
    fromCache = !!cachedQueryData
  }

  if (!cachedQueryData) {
    const filterStartedAt = nowMs()
    const matched: number[] = []
    for (let index = 0; index < size; index += 1) {
      if (shouldAbort(token, startCanceledUptoToken)) {
        return
      }
      if (!rowMatchesFilters(index, filterModel)) {
        continue
      }
      if (!rowMatchesQuickFilter(index, quickFilterText, fields)) {
        continue
      }
      matched.push(index)

      if (index > 0 && index % WORKER_YIELD_EVERY === 0) {
        await yieldToEventLoop()
      }
    }
    filterMs = Math.max(0, nowMs() - filterStartedAt)

    if (sortModel.length > 0) {
      if (shouldAbort(token, startCanceledUptoToken)) {
        return
      }
      const sortStartedAt = nowMs()
      const sortCompleted = await sortIndicesByModel(matched, sortModel, token, startCanceledUptoToken)
      if (!sortCompleted) {
        return
      }
      sortMs = Math.max(0, nowMs() - sortStartedAt)
    }

    if (shouldAbort(token, startCanceledUptoToken)) {
      return
    }

    cachedQueryData = {
      indices: matched,
      summaryByKey: new Map()
    }
    setCachedQueryData(queryKey, cachedQueryData)
  }

  if (shouldAbort(token, startCanceledUptoToken)) {
    return
  }

  const sliceStartedAt = nowMs()
  const pageIndices = cachedQueryData.indices.slice(startRow, endRow)
  sliceMs = Math.max(0, nowMs() - sliceStartedAt)
  let summary: Record<string, string | number | null> | undefined

  if (includeSummary && summaryFields.length > 0) {
    const summaryStartedAt = nowMs()
    const summaryKey = buildSummaryKey(summaryFields)
    const cachedSummary = cachedQueryData.summaryByKey.get(summaryKey)
    if (cachedSummary) {
      summary = cachedSummary
    } else {
      const computedSummary = await computeSummaryForIndices(
        cachedQueryData.indices,
        summaryFields,
        token,
        startCanceledUptoToken
      )
      if (computedSummary === null) {
        return
      }
      summary = computedSummary
      cachedQueryData.summaryByKey.set(summaryKey, summary)
    }
    summaryMs = Math.max(0, nowMs() - summaryStartedAt)
  }

  const totalMs = Math.max(0, nowMs() - queryStartedAt)

  const response: ServerQueryWorkerResponse = {
    token,
    pageIndices,
    totalRows: cachedQueryData.indices.length,
    summary,
    summaryScope: summary ? 'full' : undefined,
    fromCache,
    timings: {
      filterMs,
      sortMs,
      summaryMs,
      sliceMs,
      totalMs
    }
  }
  self.postMessage(response)
}

self.onmessage = (event: MessageEvent<ServerQueryWorkerMessage>) => {
  const payload = event.data
  if (!payload) {
    return
  }

  if (payload.kind === 'cancel') {
    const next = Math.floor(Number(payload.uptoToken || 0))
    canceledUptoToken = Math.max(canceledUptoToken, next)
    return
  }

  const query = payload
  const token = Number(query?.token)

  if (!Number.isFinite(token)) {
    return
  }

  const startCanceledUptoToken = canceledUptoToken
  void handleQuery(query, token, startCanceledUptoToken).catch((error) => {
    const response: ServerQueryWorkerResponse = {
      token,
      pageIndices: [],
      totalRows: 0,
      error: error instanceof Error ? error.message : 'Worker 查询失败'
    }
    self.postMessage(response)
  })
}
