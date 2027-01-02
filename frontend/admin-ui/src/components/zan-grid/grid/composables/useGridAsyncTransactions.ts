import { onScopeDispose, shallowRef, type Ref } from 'vue'
import type {
  ColumnDef,
  GridFlashCellsParams,
  GridRowDataTransaction,
  GridRowTransactionResult
} from '../types'
import { coalesceRowTransactions, createCellFlashKey } from '../cells/cell-flash'

export interface UseGridAsyncTransactionsOptions {
  applyTransaction: (transaction: GridRowDataTransaction) => GridRowTransactionResult
  resolveRowId: (row: any, index: number) => string | number
  getVisibleColumns: () => ColumnDef[]
  getRenderedRows: () => Array<{ row: any; rowId: string | number }>
  getAsyncWaitMillis: () => number
  isCellChangeFlashEnabled: () => boolean
}

interface PendingAsyncTransactionEntry {
  transaction: GridRowDataTransaction
  callback?: (result: GridRowTransactionResult) => void
}

const DEFAULT_FLASH_DURATION_MS = 500
const DEFAULT_FADE_DURATION_MS = 1000

export function useGridAsyncTransactions(options: UseGridAsyncTransactionsOptions) {
  const flashingCellExpiryMap = shallowRef<Map<string, number>>(new Map())
  let flashCleanupTimer: ReturnType<typeof setTimeout> | null = null

  let pendingQueue: PendingAsyncTransactionEntry[] = []
  let asyncBatchTimer: ReturnType<typeof setTimeout> | null = null

  const clearFlashCleanupTimer = () => {
    if (flashCleanupTimer !== null) {
      clearTimeout(flashCleanupTimer)
      flashCleanupTimer = null
    }
  }

  const scheduleFlashCleanup = () => {
    clearFlashCleanupTimer()
    const currentMap = flashingCellExpiryMap.value
    if (currentMap.size === 0) {
      return
    }
    const now = Date.now()
    let earliestExpiry = Number.POSITIVE_INFINITY
    currentMap.forEach((expiresAt) => {
      if (expiresAt < earliestExpiry) {
        earliestExpiry = expiresAt
      }
    })
    const delay = Math.max(16, earliestExpiry - now + 4)
    flashCleanupTimer = setTimeout(() => {
      flashCleanupTimer = null
      const checkNow = Date.now()
      let changed = false
      const nextMap = new Map<string, number>()
      flashingCellExpiryMap.value.forEach((expiresAt, key) => {
        if (expiresAt > checkNow) {
          nextMap.set(key, expiresAt)
        } else {
          changed = true
        }
      })
      if (changed) {
        flashingCellExpiryMap.value = nextMap
      }
      if (nextMap.size > 0) {
        scheduleFlashCleanup()
      }
    }, delay)
  }

  const flashCells = (params?: GridFlashCellsParams) => {
    const flashDuration = Math.max(50, params?.flashDuration ?? DEFAULT_FLASH_DURATION_MS)
    const fadeDuration = Math.max(0, params?.fadeDuration ?? DEFAULT_FADE_DURATION_MS)
    const totalDuration = flashDuration + fadeDuration
    const expiresAt = Date.now() + totalDuration

    const targetFields =
      params?.columns && params.columns.length > 0
        ? params.columns
        : options
            .getVisibleColumns()
            .filter((col) => !col.kind || col.kind === 'data')
            .map((col) => col.field)

    if (targetFields.length === 0) {
      return
    }

    const targetRowIds =
      params?.rowIds && params.rowIds.length > 0
        ? params.rowIds
        : options.getRenderedRows().map((entry) => entry.rowId)

    if (targetRowIds.length === 0) {
      return
    }

    const nextMap = new Map(flashingCellExpiryMap.value)
    for (let r = 0; r < targetRowIds.length; r += 1) {
      const rowId = targetRowIds[r]
      for (let c = 0; c < targetFields.length; c += 1) {
        nextMap.set(createCellFlashKey(rowId, targetFields[c]), expiresAt)
      }
    }
    flashingCellExpiryMap.value = nextMap
    scheduleFlashCleanup()
  }

  const flashCellsForTransactionResult = (result: GridRowTransactionResult) => {
    if (!options.isCellChangeFlashEnabled()) {
      return
    }
    const touchedRows = [...result.add, ...result.update]
    if (touchedRows.length === 0) {
      return
    }
    const rowIds = touchedRows.map((row, idx) => options.resolveRowId(row, idx))
    flashCells({ rowIds })
  }

  const isCellFlashing = (rowId: string | number, field: string): boolean => {
    const map = flashingCellExpiryMap.value
    if (map.size === 0) {
      return false
    }
    const expiresAt = map.get(createCellFlashKey(rowId, field))
    return expiresAt !== undefined && expiresAt > Date.now()
  }

  const flushAsyncTransactions = (): GridRowTransactionResult => {
    if (asyncBatchTimer !== null) {
      clearTimeout(asyncBatchTimer)
      asyncBatchTimer = null
    }

    if (pendingQueue.length === 0) {
      return { add: [], update: [], remove: [] }
    }

    const entries = pendingQueue
    pendingQueue = []

    const coalesced = coalesceRowTransactions(entries.map((entry) => entry.transaction))
    const aggregateResult: GridRowTransactionResult = {
      add: [],
      update: [],
      remove: []
    }

    for (let i = 0; i < coalesced.length; i += 1) {
      const step = options.applyTransaction(coalesced[i])
      if (step.add.length > 0) {
        aggregateResult.add.push(...step.add)
      }
      if (step.update.length > 0) {
        aggregateResult.update.push(...step.update)
      }
      if (step.remove.length > 0) {
        aggregateResult.remove.push(...step.remove)
      }
    }

    flashCellsForTransactionResult(aggregateResult)

    for (let i = 0; i < entries.length; i += 1) {
      const cb = entries[i].callback
      if (typeof cb === 'function') {
        cb(aggregateResult)
      }
    }

    return aggregateResult
  }

  const applyTransactionAsync = (
    transaction: GridRowDataTransaction,
    callback?: (result: GridRowTransactionResult) => void
  ) => {
    pendingQueue.push({ transaction, callback })
    if (asyncBatchTimer !== null) {
      return
    }
    const waitMs = Math.max(0, options.getAsyncWaitMillis())
    asyncBatchTimer = setTimeout(() => {
      asyncBatchTimer = null
      flushAsyncTransactions()
    }, waitMs)
  }

  const dispose = () => {
    if (asyncBatchTimer !== null) {
      clearTimeout(asyncBatchTimer)
      asyncBatchTimer = null
    }
    pendingQueue = []
    clearFlashCleanupTimer()
    if (flashingCellExpiryMap.value.size > 0) {
      flashingCellExpiryMap.value = new Map()
    }
  }

  onScopeDispose(dispose)

  return {
    flashingCellExpiryMap: flashingCellExpiryMap as Ref<Map<string, number>>,
    applyTransactionAsync,
    flushAsyncTransactions,
    flashCells,
    flashCellsForTransactionResult,
    isCellFlashing,
    dispose
  }
}
