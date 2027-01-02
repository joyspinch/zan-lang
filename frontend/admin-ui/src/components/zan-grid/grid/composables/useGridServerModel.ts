import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { cloneFilterModelItems } from '../pipeline/filter'
import { clearFormulaField } from '../pipeline/formula'
import { isGridLoadingRowData, isGridSyntheticRowData } from '../rows/row-kind'
import { cloneSortModelItems } from '../pipeline/sort'
import type { GridActiveSummaryField } from '../pipeline/grid-aggregation'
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
  const serverEditedCellMap = new Map<string | number, Record<string, any>>()
  const serverSummaryValues = ref<Record<string, string | number | null>>({})
  const serverSummaryScope = ref<'full' | 'loaded'>('loaded')
  const createMutationBatch = () => ({
    pending: 0,
    scheduled: false,
    refresh: null as ServerSideRefreshOptions | null
  })
  let mutations = createMutationBatch()
  let disposed = false

  const serverBlockSize = computed(() => Math.max(50, Number(options.getServerBlockSize() || 500)))

  const resetServerEdits = () => {
    mutations = createMutationBatch()
    serverEditedCellMap.clear()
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

    return options.quickFilterAppliedText.value.trim().length > 0
  }

  const clearServerBlockCache = () => {
    serverBlockCache.value = new Map()
    serverBlockLoading.value = new Set()
    serverSummaryValues.value = {}
    serverSummaryScope.value = 'loaded'
    options.onResetCacheMeta()
    if (options.getRowModelType() !== 'server' || hasActiveServerQueryConstraints()) {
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
    if (serverBlockLoading.value.size) return false
    let loadedCount = 0
    for (const block of serverBlockCache.value.values()) {
      for (const row of block) {
        if (row && !isGridSyntheticRowData(row) && !isGridLoadingRowData(row)) loadedCount++
      }
    }
    return loadedCount === Math.max(0, serverRowCount.value)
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
    const patch = serverEditedCellMap.get(rowId)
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

    serverEditedCellMap.set(rowId, { ...serverEditedCellMap.get(rowId), ...data })
  }

  const deleteServerEditedRowValues = (rowId: string | number) => {
    serverEditedCellMap.delete(rowId)
  }

  const loadServerBlock = async (blockIndex: number) => {
    if (disposed) {
      return
    }
    const datasource = options.getServerDatasource()
    if (options.getRowModelType() !== 'server' || !datasource) {
      return
    }
    // A cache replacement owns a new set, even when it requests the same block.
    const loading = serverBlockLoading.value
    if (serverBlockCache.value.has(blockIndex) || loading.has(blockIndex)) {
      return
    }

    loading.add(blockIndex)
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

      if (loading !== serverBlockLoading.value) {
        return
      }

      const rows = Array.isArray(result?.rows) ? result.rows : []
      const patchedRows = options.evaluateRows(serverEditedCellMap.size === 0 ? rows : rows.map((row, rowIndex) =>
        applyServerEditedValuesToRow(row, options.resolveRowId(row, startRow + rowIndex))
      ))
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

      const configuredTotal = Number(options.getServerRowCountProp())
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
      // Leave failed blocks uncached so the next read can retry.
    } finally {
      loading.delete(blockIndex)
    }
  }

  const refreshServerData = (refreshOptions?: ServerSideRefreshOptions) => {
    if (disposed || options.getRowModelType() !== 'server') {
      return
    }

    mutations.refresh = null
    clearServerBlockCache()

    if (refreshOptions?.resetViewport !== false) {
      options.resetViewport()
    }

    void loadServerBlock(0)
  }

  watch(
    [options.getRowModelType, options.getServerDatasource, serverBlockSize, options.getServerRowCountProp],
    ([mode, source], [previousMode, previousSource]) => {
      if (mode !== previousMode || source !== previousSource) resetServerEdits()
      if (mode === 'server') refreshServerData()
      else if (previousMode === 'server') clearServerBlockCache()
    }
  )

  const queueServerRefreshAfterMutation = (
    result: Promise<unknown> | unknown,
    refreshOptions?: ServerSideRefreshOptions
  ) => {
    const batch = mutations
    batch.pending++
    const resetViewport = refreshOptions?.resetViewport === true
    const settled = () => {
      if (batch !== mutations || disposed) return
      batch.pending--
      batch.refresh = { resetViewport: resetViewport || !!batch.refresh?.resetViewport }
      if (batch.pending || batch.scheduled) return
      batch.scheduled = true
      queueMicrotask(() => {
        batch.scheduled = false
        if (batch === mutations && !batch.pending && batch.refresh) refreshServerData(batch.refresh)
      })
    }
    // Both successful and rejected optimistic edits need a readback.
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      void Promise.resolve(result).then(settled, settled)
    } else settled()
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
    resetServerEdits()
    serverBlockLoading.value = new Set()
  })

  return {
    serverBlockCache,
    serverBlockLoading,
    serverRowCount,
    serverSummaryValues,
    serverSummaryScope,
    serverBlockSize,
    resetServerEdits,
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
    queueServerRefreshAfterMutation,
    loadServerBlock,
    getServerRowAt,
    findServerCachedRowById,
    patchServerCachedRow
  }
}
