import { effectScope, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGridSortWorker } from './useGridSortWorker'

const worker = vi.hoisted(() => ({
  postMessage: vi.fn(),
  terminate: vi.fn(),
  onmessage: null as null | ((event: { data: { token: number; indices: number[] } }) => void)
}))
vi.mock('../workers/sortWorker?worker&inline', () => ({
  default: class { constructor() { return worker } }
}))

function createSorter() {
  vi.stubGlobal('Worker', class {})
  const scope = effectScope()
  const localRows = shallowRef([{ id: 2 }, { id: 1 }])
  const sorter = scope.run(() => useGridSortWorker({
    getRowModelType: () => 'client',
    isPivotMode: () => false,
    localRows,
    threshold: 2
  }))!
  const sorts = [{ field: 'id', sort: 'asc' as const }]
  const columns = [{ field: 'id' }]
  const sort = (ids: number[]) => {
    localRows.value = ids.map(id => ({ id }))
    sorter.startWorkerSortIfNeeded(localRows.value, sorts, columns)
  }
  const read = (rows = localRows.value) => sorter.getWorkerRows(rows, sorts, columns)
  return { scope, sort, read, ...sorter }
}

describe('client sort worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('posts only the latest pending snapshot and ignores obsolete replies', () => {
    const { scope, sort, read, sortWorkerState } = createSorter()
    try {
      sort([2, 1])
      sort([4, 3])
      sort([6, 5])
      expect(worker.postMessage).toHaveBeenCalledTimes(1)
      const first = worker.postMessage.mock.calls[0][0]
      worker.onmessage!({ data: { token: first.token, indices: [1, 0] } })
      expect(read()).toBeNull()
      expect(sortWorkerState.value.running).toBe(true)
      expect(worker.postMessage).toHaveBeenCalledTimes(2)
      const last = worker.postMessage.mock.calls[1][0]
      expect(last.rows).toEqual([{ id: 6 }, { id: 5 }])
      worker.onmessage!({ data: { token: last.token, indices: [1, 0] } })
      expect(read()).toEqual([{ id: 5 }, { id: 6 }])
      expect(read([{ id: 5 }, { id: 6 }])).toBeNull()
      expect(sortWorkerState.value.running).toBe(false)
      sort([8, 7])
      expect(read()).toBeNull()
    } finally {
      scope.stop()
    }
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('drops queued work on switch to small data and falls back on posting errors', () => {
    const { scope, sort, read, sortWorkerState } = createSorter()
    try {
      sort([2, 1])
      const reply = worker.onmessage!
      const { token } = worker.postMessage.mock.calls[0][0]
      sort([4, 3])
      sort([5])
      reply({ data: { token, indices: [1, 0] } })
      expect(read()).toBeNull()
      expect(sortWorkerState.value.running).toBe(false)
      expect(worker.postMessage).toHaveBeenCalledTimes(1)
      expect(worker.terminate).toHaveBeenCalledTimes(1)
      worker.postMessage.mockImplementationOnce(() => { throw new Error('unavailable') })
      sort([8, 7])
      expect(sortWorkerState.value.fallback).toBe(true)
      expect(worker.terminate).toHaveBeenCalledTimes(2)
    } finally {
      scope.stop()
    }
  })
})
