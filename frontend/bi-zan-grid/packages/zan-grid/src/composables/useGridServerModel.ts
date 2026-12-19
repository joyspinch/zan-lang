import { computed, onScopeDispose, ref, shallowRef, type Ref } from 'vue'
import { cloneFilterModelItems } from '../utils/filter'
import { clearFormulaField } from '../utils/formula'
import { isGridLoadingRowData, isGridSyntheticRowData } from '../utils/rowKind'
import { cloneSortModelItems } from '../utils/sort'
import type { GridActiveSummaryField } from '../utils/gridAggregation'
import type {
  FilterModelItem,
  ServerSideDatasource,
  ServerSideRefreshOptions,
  SortModelItem
} from '../types'

export interface LoadedServerRowEntry {
  row: any
  rowId: string | number
  sourceIndex: number
}

export interface UseGridServerModelOptions {
  getRowModelType: () => 'client' | 'server' | undefined
  getServerDatasource: () => ServerSideDatasource | undefined
  getServerBlockSize: () => number | undefined
  getServerRowCountProp: () => number | undefined
  sortModel: Ref<SortModelItem[]>
  filterModel: Ref<FilterModelItem[]>
  quickFilterText: Ref<string>
  quickFilterAppliedText: Ref<string>
  getActiveSummaryFields: () => GridActiveSummaryField[]
  resolveRowId: (row: any, fallbackIndex: number) => string | number
  evaluateRows: (rows: any[]) => any[]
  resetViewport: () => void
  onResetCacheMeta: () => void
  onInvalidateServerSummaryMeta: () => void
  maxCachedBlocks?: number
}

export const useGridServerModel = (options: UseGridServerModelOptions) => {
  const maxCachedBlocks = options.maxCachedBlocks ?? 40
  const serverBlockCache = shallowRef<Map<number, any[]>>(new Map())
  const serverBlockLoading = ref<Set<number>>(new Set())
  const serverRowCount = ref(0)
  const serverEditedCellMap = ref<Map<string, Record<string, any>>>(new Map())
  let serverRequestVersion = 0
  const serverSummaryValues = ref<Record<string, string | number | null>>({})
  const serverSummaryScope = ref<'full' | 'loaded'>('loaded')
  let pendingServerMutationCount = 0
  let serverMutationRefreshScheduled = false
  let queuedServerMutationRefreshOptions: ServerSideRefreshOptions | null = null
  let disposed = false

  const serverBlockSize = computed(() => Math.max(50, Number(options.getServerBlockSize() || 500)))

  const bumpServerRequestVersion = () => {
    serverRequestVersion += 1
    return serverRequestVersion
  }

  const getLoadedServerRowEntries = (): LoadedServerRowEntry[] => {
    const entries: LoadedServerRowEntry[] = []

    const orderedBlocks = [...serverBlockCache.value.entries()]
      .sort((left, right) => left[0] - right[0])

    orderedBlocks.forEach(([blockIndex, blockRows]) => {
      blockRows.forEach((row, rowIndex) => {
        if (!row || isGridSyntheticRowData(row) || isGridLoadingRowData(row)) {
          return
        }

        const sourceIndex = blockIndex * serverBlockSize.value + rowIndex
        entries.push({
          row,
          rowId: options.resolveRowId(row, sourceIndex),
          sourceIndex
        })
      })
    })

    return entries
  }

  const getLoadedServerRows = (): any[] => {
    return getLoadedServerRowEntries().map(item => item.row)
  }

  const hasActiveServerQueryConstraints = () => {
    // Sorting does not change total row count in server mode; only filters/quick-filter do.
    if (options.filterModel.value.length > 0) {
      return true
    }

    return String(options.quickFilterAppliedText.value || options.quickFilterText.value || '').trim().length > 0
  }

  const clearServerBlockCache = () => {
    serverBlockCache.value = new Map()
    serverBlockLoading.value = new Set()
    serverSummaryValues.value = {}
    serverSummaryScope.value = 'loaded'
    options.onResetCacheMeta()
    if (hasActiveServerQueryConstraints()) {
      serverRowCount.value = 0
      return
    }

    serverRowCount.value = Number(options.getServerRowCountProp() || 0)
  }

  const mergeServerBlock = (blockIndex: number, rows: any[]) => {
    const next = new Map(serverBlockCache.value)
    if (next.has(blockIndex)) {
      next.delete(blockIndex)
    }
    next.set(blockIndex, rows)
    while (next.size > maxCachedBlocks) {
      const oldestKey = next.keys().next().value
      if (oldestKey === undefined) {
        break
      }
      next.delete(oldestKey)
    }
    serverBlockCache.value = next
  }

  const areAllServerRowsLoaded = () => {
    const loadedCount = getLoadedServerRowEntries().length
    return serverBlockLoading.value.size === 0 && loadedCount === Math.max(0, serverRowCount.value)
  }

  const replaceLoadedServerRows = (rows: any[]) => {
    const nextCache = new Map<number, any[]>()

    rows.forEach((row, index) => {
      const blockIndex = Math.floor(index / serverBlockSize.value)
      const blockRows = nextCache.get(blockIndex)
      if (blockRows) {
        blockRows.push(row)
        return
      }

      nextCache.set(blockIndex, [row])
    })

    serverBlockCache.value = nextCache
    serverBlockLoading.value = new Set()
    serverSummaryValues.value = {}
    serverSummaryScope.value = 'loaded'
    options.onResetCacheMeta()
    serverRowCount.value = rows.length
  }

  const applyServerEditedValuesToRow = (row: any, rowId: string | number) => {
    const patch = serverEditedCellMap.value.get(String(rowId))
    if (!patch || typeof row !== 'object' || row === null) {
      return row
    }

    return {
      ...row,
      ...patch
    }
  }

  const setServerEditedRowValues = (rowId: string | number, data: Record<string, any>) => {
    if (!data || typeof data !== 'object') {
      return
    }

    const key = String(rowId)
    const previous = serverEditedCellMap.value.get(key) || {}
    const next = new Map(serverEditedCellMap.value)
    next.set(key, {
      ...previous,
      ...data
    })
    serverEditedCellMap.value = next
  }

  const deleteServerEditedRowValues = (rowId: string | number) => {
    const key = String(rowId)
    if (!serverEditedCellMap.value.has(key)) {
      return
    }

    const next = new Map(serverEditedCellMap.value)
    next.delete(key)
    serverEditedCellMap.value = next
  }

  const setServerBlockLoading = (blockIndex: number, loading: boolean) => {
    const next = new Set(serverBlockLoading.value)
    if (loading) {
      next.add(blockIndex)
    } else {
      next.delete(blockIndex)
    }
    serverBlockLoading.value = next
  }

  const loadServerBlock = async (blockIndex: number) => {
    if (disposed) {
      return
    }
    const datasource = options.getServerDatasource()
    if (options.getRowModelType() !== 'server' || !datasource) {
      return
    }
    if (serverBlockCache.value.has(blockIndex) || serverBlockLoading.value.has(blockIndex)) {
      return
    }

    setServerBlockLoading(blockIndex, true)
    const version = serverRequestVersion
    const startRow = blockIndex * serverBlockSize.value
    const endRow = startRow + serverBlockSize.value
    const activeSummaryFields = options.getActiveSummaryFields()

    try {
      const result = await datasource.getRows({
        startRow,
        endRow,
        sortModel: cloneSortModelItems(options.sortModel.value),
        filterModel: cloneFilterModelItems(options.filterModel.value),
        quickFilterText: options.quickFilterAppliedText.value,
        includeSummary: activeSummaryFields.length > 0 && blockIndex === 0,
        summaryFields: activeSummaryFields
      })

      if (disposed || version !== serverRequestVersion) {
        return
      }

      const rows = Array.isArray(result?.rows) ? result.rows : []
      const patchedRows = options.evaluateRows(rows.map((row, rowIndex) => {
        const fallbackIndex = startRow + rowIndex
        const rowId = options.resolveRowId(row, fallbackIndex)
        return applyServerEditedValuesToRow(row, rowId)
      }))
      mergeServerBlock(blockIndex, patchedRows)

      if (result?.summary && typeof result.summary === 'object') {
        const normalized = Object.keys(result.summary).reduce<Record<string, string | number | null>>((acc, field) => {
          const value = (result.summary as Record<string, unknown>)[field]
          if (typeof value === 'number' || typeof value === 'string' || value === null) {
            acc[field] = value
          }
          return acc
        }, {})

        serverSummaryValues.value = normalized
        serverSummaryScope.value = result.summaryScope === 'full' ? 'full' : 'loaded'
      }

      const configuredTotal = Number(options.getServerRowCountProp() || 0)
      const returnedTotal = Number(result?.totalRows)
      if (!hasActiveServerQueryConstraints() && Number.isFinite(configuredTotal) && configuredTotal >= 0) {
        serverRowCount.value = configuredTotal
      } else if (Number.isFinite(returnedTotal) && returnedTotal >= 0) {
        serverRowCount.value = returnedTotal
      } else if (rows.length < serverBlockSize.value) {
        serverRowCount.value = startRow + rows.length
      } else if (serverRowCount.value < endRow + serverBlockSize.value) {
        serverRowCount.value = endRow + serverBlockSize.value
      }
    } catch {
      if (disposed || version !== serverRequestVersion) {
        return
      }
    } finally {
      if (disposed) {
        return
      }
      setServerBlockLoading(blockIndex, false)
    }
  }

  const refreshServerData = (refreshOptions?: ServerSideRefreshOptions) => {
    if (disposed || options.getRowModelType() !== 'server') {
      return
    }

    queuedServerMutationRefreshOptions = null
    serverRequestVersion += 1
    clearServerBlockCache()

    if (refreshOptions?.resetViewport !== false) {
      options.resetViewport()
    }

    void loadServerBlock(0)
  }

  const mergeServerRefreshOptions = (
    current: ServerSideRefreshOptions | null,
    next?: ServerSideRefreshOptions
  ): ServerSideRefreshOptions => {
    return {
      resetViewport: (current?.resetViewport === true) || (next?.resetViewport === true)
    }
  }

  const scheduleQueuedServerMutationRefresh = () => {
    if (serverMutationRefreshScheduled) {
      return
    }

    serverMutationRefreshScheduled = true
    void Promise.resolve().then(() => {
      serverMutationRefreshScheduled = false

      if (disposed || pendingServerMutationCount > 0 || !queuedServerMutationRefreshOptions) {
        return
      }

      const refreshOptions = queuedServerMutationRefreshOptions
      queuedServerMutationRefreshOptions = null
      refreshServerData(refreshOptions)
    })
  }

  const requestServerRefreshAfterMutation = (refreshOptions?: ServerSideRefreshOptions) => {
    if (disposed) {
      return
    }
    queuedServerMutationRefreshOptions = mergeServerRefreshOptions(queuedServerMutationRefreshOptions, refreshOptions)

    if (pendingServerMutationCount > 0) {
      return
    }

    scheduleQueuedServerMutationRefresh()
  }

  const queueServerRefreshAfterMutation = (
    result: Promise<unknown> | unknown,
    refreshOptions?: ServerSideRefreshOptions
  ) => {
    if (disposed) {
      return
    }
    const mergedOptions = mergeServerRefreshOptions(null, refreshOptions)

    if (result && typeof (result as Promise<unknown>).then === 'function') {
      pendingServerMutationCount += 1
      void Promise.resolve(result)
        .catch(() => undefined)
        .finally(() => {
          if (disposed) {
            return
          }
          pendingServerMutationCount = Math.max(0, pendingServerMutationCount - 1)
          requestServerRefreshAfterMutation(mergedOptions)
        })
      return
    }

    requestServerRefreshAfterMutation(mergedOptions)
  }

  const getServerRowAt = (index: number, allowFetch = true) => {
    const blockIndex = Math.floor(index / serverBlockSize.value)
    const rowIndexInBlock = index % serverBlockSize.value
    const blockRows = serverBlockCache.value.get(blockIndex)
    if (!blockRows) {
      if (allowFetch) {
        void loadServerBlock(blockIndex)
      }
      return null
    }

    const row = blockRows[rowIndexInBlock]
    if (row === undefined) {
      return null
    }
    return row
  }

  const findServerCachedRowById = (rowId: string | number) => {
    for (const [blockIndex, blockRows] of serverBlockCache.value.entries()) {
      for (let rowIndexInBlock = 0; rowIndexInBlock < blockRows.length; rowIndexInBlock += 1) {
        const row = blockRows[rowIndexInBlock]
        const fallbackIndex = blockIndex * serverBlockSize.value + rowIndexInBlock
        if (options.resolveRowId(row, fallbackIndex) === rowId) {
          return {
            blockIndex,
            rowIndexInBlock,
            blockRows,
            row
          }
        }
      }
    }

    return null
  }

  const patchServerCachedRow = (
    rowId: string | number,
    data: Record<string, any>,
    patchOptions?: { persistEditedValues?: boolean }
  ) => {
    const located = findServerCachedRowById(rowId)
    if (!located) {
      return null
    }

    const mergedRow = {
      ...located.row,
      ...data
    }
    Object.keys(data).forEach((field) => {
      clearFormulaField(mergedRow, field)
    })

    const [evaluatedRow] = options.evaluateRows([mergedRow])

    if (patchOptions?.persistEditedValues !== false) {
      setServerEditedRowValues(rowId, data)
    }

    const nextBlockRows = [...located.blockRows]
    nextBlockRows[located.rowIndexInBlock] = evaluatedRow
    const nextCache = new Map(serverBlockCache.value)
    nextCache.set(located.blockIndex, nextBlockRows)
    serverBlockCache.value = nextCache
    serverSummaryValues.value = {}
    serverSummaryScope.value = 'loaded'
    options.onInvalidateServerSummaryMeta()

    return {
      previousRow: located.row,
      nextRow: evaluatedRow
    }
  }

  onScopeDispose(() => {
    disposed = true
    serverRequestVersion += 1
    pendingServerMutationCount = 0
    serverMutationRefreshScheduled = false
    queuedServerMutationRefreshOptions = null
    serverBlockLoading.value = new Set()
  })

  return {
    serverBlockCache,
    serverBlockLoading,
    serverRowCount,
    serverEditedCellMap,
    serverSummaryValues,
    serverSummaryScope,
    serverBlockSize,
    bumpServerRequestVersion,
    getLoadedServerRowEntries,
    getLoadedServerRows,
    hasActiveServerQueryConstraints,
    clearServerBlockCache,
    refreshServerData,
    mergeServerBlock,
    areAllServerRowsLoaded,
    replaceLoadedServerRows,
    applyServerEditedValuesToRow,
    setServerEditedRowValues,
    deleteServerEditedRowValues,
    requestServerRefreshAfterMutation,
    queueServerRefreshAfterMutation,
    loadServerBlock,
    getServerRowAt,
    findServerCachedRowById,
    patchServerCachedRow
  }
}
