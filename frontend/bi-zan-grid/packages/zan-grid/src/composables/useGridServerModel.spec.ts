import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { ServerSideDatasource, ServerSideGetRowsResult } from '../types'
import { useGridServerModel, type UseGridServerModelOptions } from './useGridServerModel'

function createServerModel(getRows: ServerSideDatasource['getRows']) {
  const datasource = shallowRef<ServerSideDatasource>({ getRows })
  const mode = ref<'server' | 'client'>('server')
  const blockSize = ref(50)
  const options: UseGridServerModelOptions = {
    getRowModelType: () => mode.value,
    getServerDatasource: () => datasource.value,
    getServerBlockSize: () => blockSize.value,
    getServerRowCountProp: () => undefined,
    sortModel: ref([]),
    filterModel: ref([]),
    quickFilterAppliedText: ref(''),
    getActiveSummaryFields: () => [],
    resolveRowId: row => row.id,
    evaluateRows: rows => rows,
    resetViewport: vi.fn(),
    onResetCacheMeta: vi.fn(),
    onInvalidateServerSummaryMeta: vi.fn()
  }

  const scope = effectScope()
  const model = scope.run(() => useGridServerModel(options))
  if (!model) {
    throw new Error('server model scope was not created')
  }
  return { model, scope, datasource, mode, blockSize }
}

const settleRequests = () => new Promise<void>(resolve => setTimeout(resolve, 0))

describe('server model lifecycle', () => {
  it('keeps edits for numeric and string IDs independent across reads and removal', async () => {
    const { model, scope } = createServerModel(() => ({ rows: [{ id: 1 }, { id: '1' }] }))
    try {
      model.setServerEditedRowValues(1, { name: 'numeric' })
      model.setServerEditedRowValues('1', { name: 'string' })
      model.setServerEditedRowValues('1', { active: true })
      await model.loadServerBlock(0)
      expect(model.getLoadedServerRows()).toEqual([
        { id: 1, name: 'numeric' }, { id: '1', name: 'string', active: true }
      ])
      model.deleteServerEditedRowValues(1)
      model.refreshServerData()
      await settleRequests()
      expect(model.getLoadedServerRows()).toEqual([{ id: 1 }, { id: '1', name: 'string', active: true }])
      expect(model.areAllServerRowsLoaded()).toBe(true)
    } finally {
      scope.stop()
    }
  })

  it.each(['resolve', 'reject'])('keeps the newer read in flight when an old read ends with %s', async outcome => {
    const pending: Array<{ resolve: (result: ServerSideGetRowsResult) => void; reject: () => void }> = []
    const getRows = vi.fn(() => new Promise<ServerSideGetRowsResult>((resolve, reject) => {
      pending.push({ resolve, reject })
    }))
    const { model, scope } = createServerModel(getRows)
    try {
      const first = model.loadServerBlock(0)
      model.refreshServerData()
      if (outcome === 'resolve') pending[0].resolve({ rows: [{ id: 'old' }] })
      else pending[0].reject()
      await first
      expect(model.getServerRowAt(0)).toBeNull()
      expect(getRows).toHaveBeenCalledTimes(2)
      pending[1].resolve({ rows: [{ id: 'new' }], totalRows: 80 })
      await settleRequests()
      expect(model.getServerRowAt(0)?.id).toBe('new')
      expect(model.serverRowCount.value).toBe(80)
      expect(model.serverBlockLoading.value.size).toBe(0)
    } finally {
      scope.stop()
    }
  })

  it('isolates pending saves across sources but coalesces writes on the current source', async () => {
    const { model, scope, datasource } = createServerModel(() => ({ rows: [] }))
    const getRows = vi.fn(() => ({ rows: [{ id: 1, name: 'fresh' }] }))
    let finishOld!: () => void
    try {
      model.setServerEditedRowValues(1, { name: 'old' })
      model.queueServerRefreshAfterMutation(new Promise<void>(resolve => { finishOld = resolve }))
      datasource.value = { getRows }
      await nextTick()
      await settleRequests()
      expect(model.getServerRowAt(0)?.name).toBe('fresh')
      expect(model.serverRowCount.value).toBe(1)
      model.queueServerRefreshAfterMutation(Promise.resolve())
      model.queueServerRefreshAfterMutation(Promise.resolve())
      await settleRequests()
      expect(getRows).toHaveBeenCalledTimes(2)
      finishOld()
      await settleRequests()
      expect(getRows).toHaveBeenCalledTimes(2)
    } finally {
      scope.stop()
    }
  })

  it('reads back the current query after a rejected edit even if the user refreshed while saving', async () => {
    const getRows = vi.fn(() => ({ rows: [{ id: 1, name: 'confirmed' }] }))
    const { model, scope } = createServerModel(getRows)
    try {
      let rejectEdit!: () => void
      model.queueServerRefreshAfterMutation(new Promise<void>((_, reject) => { rejectEdit = reject }))
      model.refreshServerData()
      await settleRequests()
      model.patchServerCachedRow(1, { name: 'draft' }, { persistEditedValues: false })
      expect(model.getServerRowAt(0)?.name).toBe('draft')
      rejectEdit()
      await settleRequests()
      expect(getRows).toHaveBeenCalledTimes(2)
      expect(model.getServerRowAt(0)?.name).toBe('confirmed')
    } finally {
      scope.stop()
    }
  })

  it('reloads changed block boundaries and drops pending reads on return to client rows', async () => {
    let complete!: (result: ServerSideGetRowsResult) => void
    const getRows = vi.fn(() => new Promise<ServerSideGetRowsResult>(resolve => { complete = resolve }))
    const { model, scope, mode, blockSize } = createServerModel(getRows)
    try {
      blockSize.value = 100
      await nextTick()
      expect(getRows).toHaveBeenCalledWith(expect.objectContaining({ startRow: 0, endRow: 100 }))
      mode.value = 'client'
      await nextTick()
      complete({ rows: [{ id: 1 }], totalRows: 200 })
      await settleRequests()
      expect(model.serverBlockCache.value.size).toBe(0)
      expect(model.serverBlockLoading.value.size).toBe(0)
      expect(model.serverRowCount.value).toBe(0)
    } finally {
      scope.stop()
    }
  })

  it('ignores a block response after its scope is disposed', async () => {
    let resolveRows!: (value: { rows: any[]; totalRows: number }) => void
    const rowsPromise = new Promise<{ rows: any[]; totalRows: number }>(resolve => {
      resolveRows = resolve
    })
    const { model, scope } = createServerModel(() => rowsPromise)

    const loading = model.loadServerBlock(0)
    expect(model.serverBlockLoading.value.has(0)).toBe(true)

    scope.stop()
    resolveRows({ rows: [{ id: 1 }], totalRows: 1 })
    await loading

    expect(model.serverBlockCache.value.size).toBe(0)
  })

  it('does not refresh after a mutation promise settles after disposal', async () => {
    let resolveMutation!: () => void
    const mutation = new Promise<void>(resolve => {
      resolveMutation = resolve
    })
    const getRows = vi.fn(async () => ({ rows: [{ id: 1 }], totalRows: 1 }))
    const { model, scope } = createServerModel(getRows)

    model.queueServerRefreshAfterMutation(mutation)
    scope.stop()
    resolveMutation()
    await settleRequests()

    expect(getRows).not.toHaveBeenCalled()
  })
})
