import { effectScope, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useGridServerModel, type UseGridServerModelOptions } from './useGridServerModel'

function createServerModel(getRows: () => Promise<{ rows: any[]; totalRows: number }>) {
  const options: UseGridServerModelOptions = {
    getRowModelType: () => 'server',
    getServerDatasource: () => ({ getRows }),
    getServerBlockSize: () => 50,
    getServerRowCountProp: () => 1,
    sortModel: ref([]),
    filterModel: ref([]),
    quickFilterText: ref(''),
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
  return { model, scope }
}

describe('server model lifecycle', () => {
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
    await Promise.resolve()
    await Promise.resolve()

    expect(getRows).not.toHaveBeenCalled()
  })
})
