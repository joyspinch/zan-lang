import { computed, onScopeDispose, ref, shallowRef, type ShallowRef } from 'vue'
import type { ColumnDef, SortModelItem } from '../types'
import { buildClientSortWorkerRequest, resolveClientSortWorkerRows } from '../pipeline/client-pipeline'
import SortWorker from '../workers/sort-worker?worker&inline'

export interface UseGridSortWorkerOptions {
  getRowModelType: () => 'client' | 'server'
  isPivotMode: () => boolean
  localRows: ShallowRef<any[]>
  threshold?: number
}

interface SortInput {
  rows: any[]
  sorts: SortModelItem[]
  columns: ColumnDef[]
}

export function useGridSortWorker(options: UseGridSortWorkerOptions) {
  const threshold = options.threshold ?? 50000

  const sortWorkerState = ref({ running: false, fallback: false })
  const completed = shallowRef<{ input: SortInput; rows: any[] } | null>(null)
  const shouldUseSortWorker = computed(() =>
    options.getRowModelType() !== 'server' && !options.isPivotMode() && options.localRows.value.length >= threshold
  )

  let worker: Worker | null = null
  let token = 0
  let active: SortInput | null = null
  let pending: SortInput | null = null

  // Synchronous API reads can precede Vue's batched watcher for the next input.
  const getWorkerRows = (rows: any[], sorts: SortModelItem[], columns: ColumnDef[]) => {
    const result = completed.value
    const input = result?.input
    return input && input.rows === rows && input.sorts === sorts && input.columns === columns ? result.rows : null
  }

  const stop = () => {
    if (worker) {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
      worker = null
    }
    pending = null
    active = null
    completed.value = null
    sortWorkerState.value.running = false
  }

  const fallback = () => {
    stop()
    sortWorkerState.value.fallback = true
  }

  const receive = ({ data }: MessageEvent<{ token: number; indices: number[] }>) => {
    if (!active || data?.token !== token) return
    const input = active
    active = null
    if (pending) {
      const next = pending
      pending = null
      startWorkerSortIfNeeded(next.rows, next.sorts, next.columns)
      return
    }
    const rows = resolveClientSortWorkerRows(input.rows, data.indices)
    if (!rows || rows.length !== input.rows.length) {
      fallback()
      return
    }
    completed.value = { input, rows }
    sortWorkerState.value.running = false
  }

  const startWorkerSortIfNeeded = (rows: any[], sorts: SortModelItem[], columns: ColumnDef[]) => {
    if (!shouldUseSortWorker.value || !sorts.length || sortWorkerState.value.fallback) {
      stop()
      return
    }
    completed.value = null
    if (active) {
      // Delay projection and structured cloning until the worker can consume the latest request.
      pending = { rows, sorts, columns }
      return
    }
    try {
      if (!worker) {
        worker = new SortWorker()
        worker.onmessage = receive
        worker.onerror = fallback
      }
      active = { rows, sorts, columns }
      sortWorkerState.value.running = true
      worker.postMessage({ token: ++token, ...buildClientSortWorkerRequest(rows, sorts, columns) })
    } catch {
      fallback()
    }
  }

  onScopeDispose(stop)
  return { sortWorkerState, getWorkerRows, shouldUseSortWorker, startWorkerSortIfNeeded }
}
