import { computed, onScopeDispose, ref, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import type { ColumnDef, SortModelItem } from '../types'
import { buildClientSortWorkerRequest, resolveClientSortWorkerRows } from '../utils/clientPipeline'
import SortWorker from '../workers/sortWorker?worker&inline'

export interface UseGridSortWorkerOptions {
  getRowModelType: () => 'client' | 'server'
  isPivotMode: () => boolean
  localRows: ShallowRef<any[]>
  threshold?: number
}

export function useGridSortWorker(options: UseGridSortWorkerOptions) {
  const threshold = options.threshold ?? 50000

  const sortWorkerState = ref({
    running: false,
    fallback: false,
    token: 0
  })
  const sortedRowsState = shallowRef<any[] | null>(null)
  const sortWorkerErrorCount = ref(0)
  const sortWorkerRowsSnapshot = shallowRef<{ token: number; rows: any[] } | null>(null)
  let sortWorker: Worker | null = null

  const shouldUseSortWorker = computed(() => {
    return (
      options.getRowModelType() !== 'server' &&
      !options.isPivotMode() &&
      options.localRows.value.length >= threshold
    )
  })

  const terminateSortWorker = () => {
    if (sortWorker) {
      sortWorker.terminate()
      sortWorker = null
    }
    sortWorkerRowsSnapshot.value = null
  }

  const ensureSortWorker = (): Worker | null => {
    if (typeof Worker === 'undefined') {
      return null
    }

    if (sortWorker) {
      return sortWorker
    }

    try {
      sortWorker = new SortWorker()
      sortWorker.onmessage = (event: MessageEvent<{ token: number; indices: number[] }>) => {
        const payload = event.data
        if (!payload || payload.token !== sortWorkerState.value.token) {
          return
        }

        const snapshot = sortWorkerRowsSnapshot.value
        if (!snapshot || snapshot.token !== payload.token || !Array.isArray(payload.indices)) {
          sortedRowsState.value = null
        } else {
          sortedRowsState.value = resolveClientSortWorkerRows(snapshot.rows, payload.indices)
        }

        sortWorkerRowsSnapshot.value = null
        sortWorkerState.value = {
          ...sortWorkerState.value,
          running: false
        }
      }

      sortWorker.onerror = () => {
        sortWorkerErrorCount.value += 1
        sortWorkerState.value = {
          ...sortWorkerState.value,
          running: false,
          fallback: true
        }
        sortedRowsState.value = null
        terminateSortWorker()
      }

      return sortWorker
    } catch {
      sortWorkerState.value = {
        ...sortWorkerState.value,
        fallback: true
      }
      return null
    }
  }

  const startWorkerSortIfNeeded = (
    quickFilteredRows: any[],
    sorts: SortModelItem[],
    columns: ColumnDef[]
  ) => {
    if (!shouldUseSortWorker.value || sortWorkerState.value.fallback || sorts.length === 0) {
      return
    }

    const worker = ensureSortWorker()
    if (!worker) {
      sortWorkerState.value = {
        ...sortWorkerState.value,
        fallback: true
      }
      return
    }

    const nextToken = sortWorkerState.value.token + 1
    sortWorkerState.value = {
      ...sortWorkerState.value,
      running: true,
      token: nextToken
    }

    const workerRequest = buildClientSortWorkerRequest(quickFilteredRows, sorts, columns)

    sortWorkerRowsSnapshot.value = {
      token: nextToken,
      rows: quickFilteredRows
    }

    try {
      worker.postMessage({
        token: nextToken,
        rows: workerRequest.rows,
        sortModel: workerRequest.sortModel,
        columns: workerRequest.columns
      })
    } catch {
      sortWorkerErrorCount.value += 1
      sortWorkerRowsSnapshot.value = null
      sortWorkerState.value = {
        ...sortWorkerState.value,
        running: false,
        fallback: true
      }
    }
  }

  onScopeDispose(terminateSortWorker)

  return {
    sortWorkerState,
    sortedRowsState,
    sortWorkerErrorCount,
    sortWorkerRowsSnapshot,
    shouldUseSortWorker,
    ensureSortWorker,
    startWorkerSortIfNeeded,
    terminateSortWorker
  }
}
