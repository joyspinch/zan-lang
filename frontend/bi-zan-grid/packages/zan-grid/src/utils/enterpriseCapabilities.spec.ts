import { describe, expect, it, vi } from 'vitest'
import { computed, effectScope, ref } from 'vue'
import type { ColumnDef, GridRowDataTransaction } from '../types'
import { buildVisibleCellSpanMap, getCellSpanMapKey } from './cellSpan'
import { coalesceRowTransactions } from './cellFlash'
import { applyRowTransactionToRows } from './batchEdit'
import { useGridAsyncTransactions } from '../composables/useGridAsyncTransactions'
import { useGridCellSpans } from '../composables/useGridCellSpans'

describe('Batch F: cellSpan, async transactions, flashCells, and composable reactivity', () => {
  it('returns null fast-path when no column defines colSpan or rowSpan', () => {
    const columns: ColumnDef[] = [
      { field: 'a', header: 'A' },
      { field: 'b', header: 'B' }
    ]
    const map = buildVisibleCellSpanMap(
      [{ row: { id: 1, a: 1, b: 2 }, rowId: 1, rowKey: '1', sourceIndex: 0 }],
      columns.map((column) => ({ key: column.field, column }))
    )
    expect(map).toBeNull()
  })

  it('computes 2D colSpan/rowSpan and respects pinned zone & non-spannable row boundaries', () => {
    const columns: ColumnDef[] = [
      {
        field: 'pin',
        header: 'Pin',
        pinned: 'left',
        colSpan: () => 3
      },
      {
        field: 'region',
        header: 'Region',
        rowSpan: ({ rowIndex }) => (rowIndex === 0 ? 3 : 1)
      },
      {
        field: 'name',
        header: 'Name',
        colSpan: ({ rowIndex }) => (rowIndex === 0 ? 2 : 1)
      },
      {
        field: 'val',
        header: 'Val'
      }
    ]

    const rows = [
      { row: { id: 1, pin: 'L', region: 'East', name: 'Merged', val: 10 }, rowId: 1, rowKey: 'r1', sourceIndex: 0 },
      { row: { id: 2, pin: 'L', region: 'East', name: 'Row2', val: 20 }, rowId: 2, rowKey: 'r2', sourceIndex: 1 },
      { row: { id: 3, __group: true }, rowId: 3, rowKey: 'g1', sourceIndex: 2 }
    ]

    const map = buildVisibleCellSpanMap(
      rows,
      columns.map((column) => ({ key: column.field, column })),
      { isSpannableRow: (row) => !row.__group }
    )

    expect(map).not.toBeNull()
    expect(map!.get(getCellSpanMapKey('r1', 'pin'))).toBeUndefined()
    expect(map!.get(getCellSpanMapKey('r1', 'region'))).toEqual({ rowSpan: 2, colSpan: 1, hidden: false })
    expect(map!.get(getCellSpanMapKey('r2', 'region'))).toEqual({ rowSpan: 1, colSpan: 1, hidden: true })
    expect(map!.get(getCellSpanMapKey('r1', 'name'))).toEqual({ rowSpan: 1, colSpan: 2, hidden: false })
    expect(map!.get(getCellSpanMapKey('r1', 'val'))).toEqual({ rowSpan: 1, colSpan: 1, hidden: true })
  })

  it('reactively computes span lookups via useGridCellSpans', () => {
    const scope = effectScope()
    scope.run(() => {
      const renderRows = computed(() => [
        { row: { id: 'r1', group: 'North', name: 'Banner', amount: 100 }, rowId: 'r1', rowKey: 'r1', sourceIndex: 0 },
        { row: { id: 'r2', group: 'North', name: 'Item B', amount: 50 }, rowId: 'r2', rowKey: 'r2', sourceIndex: 1 }
      ])
      const columns: ColumnDef[] = [
        { field: 'group', header: 'Group', rowSpan: ({ rowIndex }) => (rowIndex === 0 ? 2 : 1) },
        { field: 'name', header: 'Name', colSpan: ({ rowIndex }) => (rowIndex === 0 ? 2 : 1) },
        { field: 'amount', header: 'Amount' }
      ]
      const virtualRenderColumns = computed(() => columns.map((column) => ({ key: column.field, column })))

      const { isCellSpanHidden, getCellColSpan, getCellRowSpan } = useGridCellSpans({
        renderRows,
        virtualRenderColumns,
        isSpannableRow: () => true
      })

      expect(getCellRowSpan('r1', 'group')).toBe(2)
      expect(isCellSpanHidden('r2', 'group')).toBe(true)
      expect(getCellColSpan('r1', 'name')).toBe(2)
      expect(isCellSpanHidden('r1', 'amount')).toBe(true)
      expect(isCellSpanHidden('r2', 'amount')).toBe(false)
    })
    scope.stop()
  })

  it('coalesces sequential async transactions while preserving ordering barriers', () => {
    const coalesced = coalesceRowTransactions([
      { update: [{ id: 1, price: 10 }] },
      { update: [{ id: 2, price: 20 }], add: [{ id: 3, price: 30 }] },
      { remove: [1] },
      { add: [{ id: 4, price: 40 }], addIndex: 0 }
    ])

    expect(coalesced).toHaveLength(3)
    expect(coalesced[0]).toEqual({
      update: [{ id: 1, price: 10 }, { id: 2, price: 20 }],
      add: [{ id: 3, price: 30 }]
    })
    expect(coalesced[1]).toEqual({ remove: [1] })
    expect(coalesced[2]).toEqual({ add: [{ id: 4, price: 40 }], addIndex: 0 })
  })

  it('batches applyTransactionAsync, supports flushAsyncTransactions and auto-expiring flashCells', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    try {
      scope.run(() => {
        const rows = ref([
          { id: 1, price: 10 },
          { id: 2, price: 20 }
        ])
        const columns: ColumnDef[] = [
          { field: 'id', header: 'ID' },
          { field: 'price', header: 'Price', type: 'number' }
        ]
        const resolveRowId = (row: any, idx: number) => row?.id ?? idx
        const applyCalls = vi.fn((tx: GridRowDataTransaction) => {
          const plan = applyRowTransactionToRows(rows.value, tx, resolveRowId)
          if (plan.applied) {
            rows.value = plan.rows
          }
          return { add: plan.add, update: plan.update, remove: plan.remove }
        })

        const api = useGridAsyncTransactions({
          applyTransaction: applyCalls,
          resolveRowId,
          getVisibleColumns: () => columns,
          getRenderedRows: () => rows.value.map((row, idx) => ({ row, rowId: resolveRowId(row, idx) })),
          getAsyncWaitMillis: () => 40,
          isCellChangeFlashEnabled: () => true
        })

        const cb1 = vi.fn()
        const cb2 = vi.fn()
        api.applyTransactionAsync({ update: [{ id: 1, price: 15 }] }, cb1)
        api.applyTransactionAsync({ add: [{ id: 3, price: 30 }] }, cb2)

        expect(rows.value).toHaveLength(2)
        expect(applyCalls).toHaveBeenCalledTimes(0)

        vi.advanceTimersByTime(45)

        // Two async transactions coalesced into a single applyTransaction call
        expect(applyCalls).toHaveBeenCalledTimes(1)
        expect(rows.value).toHaveLength(3)
        expect(rows.value.find((r) => r.id === 1)?.price).toBe(15)
        expect(cb1).toHaveBeenCalledTimes(1)
        expect(cb2).toHaveBeenCalledTimes(1)

        // Flash is active for touched row 1 & added row 3, then auto-clears
        expect(api.isCellFlashing(1, 'price')).toBe(true)
        expect(api.isCellFlashing(3, 'price')).toBe(true)
        expect(api.isCellFlashing(2, 'price')).toBe(false)

        vi.advanceTimersByTime(1600)
        expect(api.isCellFlashing(1, 'price')).toBe(false)

        // Synchronous flushAsyncTransactions + explicit flashCells
        api.applyTransactionAsync({ update: [{ id: 2, price: 99 }] })
        const flushed = api.flushAsyncTransactions()
        expect(flushed.update).toHaveLength(1)
        expect(rows.value.find((r) => r.id === 2)?.price).toBe(99)

        // Let the auto-flash from flushAsyncTransactions expire before testing targeted flashCells
        vi.advanceTimersByTime(1600)
        expect(api.isCellFlashing(2, 'id')).toBe(false)

        api.flashCells({ rowIds: [2], columns: ['price'], flashDuration: 150, fadeDuration: 50 })
        expect(api.isCellFlashing(2, 'price')).toBe(true)
        expect(api.isCellFlashing(2, 'id')).toBe(false)

        vi.advanceTimersByTime(250)
        expect(api.isCellFlashing(2, 'price')).toBe(false)

        api.dispose()
      })
    } finally {
      scope.stop()
      vi.useRealTimers()
    }
  })
})
