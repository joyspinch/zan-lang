import { describe, expect, it } from 'vitest'
import {
  applyRowPatchesBatchToRows,
  applyRowTransactionToRows,
  deleteBatchEditChange,
  getBatchEditStagedChange,
  upsertBatchEditChange
} from './batchEdit'
import {
  buildGridRangeMatrixFromResolver,
  isGridCellInSelectedRange
} from './cellRange'
import { buildEditHistoryEntries, pushUndoEntries, shiftUndoToRedo } from './editHistory'
import {
  applyAdvancedFilter,
  compileAdvancedFilterModel,
  removeGridAdvancedFilterConditionAt
} from './advancedFilter'
import { buildGridStatusNumericSummaries } from './gridStatusBar'
import { buildGroupedRows } from './grouping'
import { buildGridDataRowPrefixCounts, buildGridRenderRows } from './rowKind'
import { buildGridSelectionIndex, getGridSelectedRows } from './rowSelection'
import { multiSortRows } from './sort'
import { filterTreeRows, updateTreeSelection } from './treeData'
import {
  getGridEffectiveScrollTopForLogicalTop,
  getGridLogicalVirtualScrollTop
} from './virtualScroll'

describe('zan-grid deep optimization & enterprise regressions', () => {
  it('statusBar numeric summary ignores null/empty/boolean and avoids stack overflow on 200k rows', () => {
    const largeRows = Array.from({ length: 200_000 }, (_, i) => ({ id: i, amount: i + 1 }))
    const [largeSummary] = buildGridStatusNumericSummaries({
      rowModelType: 'client',
      visibleColumns: [{ field: 'amount', header: 'Amount', type: 'number' }],
      processedRows: largeRows,
      selectedMatrices: [],
      displayedRowCount: largeRows.length,
      maxScanRows: 250_000
    })
    expect(largeSummary.count).toBe(200_000)
    expect(largeSummary.min).toBe(1)
    expect(largeSummary.max).toBe(200_000)
    expect(largeSummary.sum).toBe(20_000_100_000)

    const dirtyRows = [
      { id: 1, amount: null },
      { id: 2, amount: '' },
      { id: 3, amount: false },
      { id: 4, amount: 'abc' },
      { id: 5, amount: '12.5' },
      { id: 6, amount: 7.5 }
    ]
    const [dirtySummary] = buildGridStatusNumericSummaries({
      rowModelType: 'client',
      visibleColumns: [{ field: 'amount', header: 'Amount', type: 'number' }],
      processedRows: dirtyRows,
      selectedMatrices: [],
      displayedRowCount: dirtyRows.length,
      maxScanRows: 100
    })
    expect(dirtySummary.count).toBe(2)
    expect(dirtySummary.sum).toBe(20)
    expect(dirtySummary.avg).toBe(10)
    expect(dirtySummary.min).toBe(7.5)
    expect(dirtySummary.max).toBe(12.5)
  })

  it('extracts cross-viewport range matrices from resolver without viewport truncation', () => {
    const allRows = Array.from({ length: 500 }, (_, i) => ({
      id: `r-${i}`,
      name: `Row ${i}`,
      score: i * 10
    }))
    const columns = [
      { field: 'name', header: 'Name' },
      { field: 'score', header: 'Score' }
    ]
    const matrix = buildGridRangeMatrixFromResolver(
      { startRowIndex: 10, endRowIndex: 309, startField: 'name', endField: 'score' },
      columns,
      (rowIndex: number) => {
        const row = allRows[rowIndex]
        return row ? { row, rowId: row.id, sourceIndex: rowIndex } : null
      }
    )
    expect(matrix).not.toBeNull()
    expect(matrix!.rows).toHaveLength(300)
    expect(matrix!.entries[0].rowId).toBe('r-10')
    expect(matrix!.entries[299].rowId).toBe('r-309')

    const visibleFields = columns.map(c => c.field)
    const fieldIndexMap = new Map(visibleFields.map((field, idx) => [field, idx]))
    const ranges = [{ startRowIndex: 10, endRowIndex: 309, startField: 'name', endField: 'score' }]
    expect(isGridCellInSelectedRange(250, 'score', ranges, visibleFields, fieldIndexMap)).toBe(true)
    expect(isGridCellInSelectedRange(350, 'score', ranges, visibleFields, fieldIndexMap)).toBe(false)
  })

  it('inverts virtual scroll top accurately for compressed >12M px tables', () => {
    const logicalScrollableHeight = 36_000_000 - 600
    const effectiveScrollableHeight = 12_000_000 - 600
    const logicalTarget = 18_000_000

    const effectiveScrollTop = getGridEffectiveScrollTopForLogicalTop({
      enabled: true,
      logicalScrollTop: logicalTarget,
      logicalScrollableHeight,
      effectiveScrollableHeight
    })
    const roundTripLogical = getGridLogicalVirtualScrollTop({
      enabled: true,
      virtualScrollTop: effectiveScrollTop,
      logicalScrollableHeight,
      effectiveScrollableHeight,
      rowHeight: 36,
      topSnapRows: 2,
      bottomSnapRows: 2
    })
    expect(Math.abs(roundTripLogical - logicalTarget)).toBeLessThan(5)
  })

  it('builds O(1) data row prefix counts matching non-prefix buildGridRenderRows', () => {
    const pagedRows = [
      { __kind: 'group', __groupKey: 'A' },
      { id: 1, name: 'r1' },
      { __kind: 'detail', __detailParentId: 1 },
      { id: 2, name: 'r2' },
      { __kind: 'group', __groupKey: 'B' },
      { id: 3, name: 'r3' },
      { id: 4, name: 'r4' }
    ]
    const prefixCounts = buildGridDataRowPrefixCounts(pagedRows)
    const fast = buildGridRenderRows({
      rowModelType: 'client',
      start: 3,
      end: 7,
      pagedRows,
      dataRowPrefixCounts: prefixCounts,
      getServerRowAt: () => null,
      resolveRowId: (row, idx) => row?.id ?? idx
    })
    const legacy = buildGridRenderRows({
      rowModelType: 'client',
      start: 3,
      end: 7,
      pagedRows,
      getServerRowAt: () => null,
      resolveRowId: (row, idx) => row?.id ?? idx
    })
    expect(fast).toEqual(legacy)
    expect(fast.map(item => item.dataIndex)).toEqual([1, -1, 2, 3])
  })

  it('keeps whole large multi-cell paste operations intact in undo history', () => {
    const changes = Array.from({ length: 450 }, (_, i) => ({
      rowId: i + 1,
      field: 'value',
      oldValue: 0,
      newValue: i + 1
    }))
    const entries = buildEditHistoryEntries(changes, 1)
    const stack = pushUndoEntries([], entries, 300)
    expect(stack).toHaveLength(450)

    const shifted = shiftUndoToRedo(stack, [])
    expect(shifted).not.toBeNull()
    expect(shifted!.entries).toHaveLength(450)
    expect(shifted!.undoStack).toHaveLength(0)
    expect(shifted!.redoStack).toHaveLength(450)
  })

  it('applies atomic multi-row patches, staged batch changes, and incremental transactions', () => {
    const rows = [
      { id: 1, name: 'A', score: 10 },
      { id: 2, name: 'B', score: 20 },
      { id: 3, name: 'C', score: 30 }
    ]

    const patched = applyRowPatchesBatchToRows(
      rows,
      [
        { rowId: 1, data: { score: 15 } },
        { rowId: 3, data: { score: 35, name: 'C2' } }
      ],
      row => row.id
    )
    expect(patched.applied).toBe(true)
    expect(patched.changes).toHaveLength(3)
    expect(patched.rows[0].score).toBe(15)
    expect(patched.rows[2]).toEqual({ id: 3, name: 'C2', score: 35 })

    let staged = upsertBatchEditChange(new Map(), { rowId: 1, field: 'score', oldValue: 10, newValue: 99 })
    expect(getBatchEditStagedChange(staged, 1, 'score')?.newValue).toBe(99)
    staged = deleteBatchEditChange(staged, 1, 'score')
    expect(getBatchEditStagedChange(staged, 1, 'score')).toBeUndefined()

    const tx = applyRowTransactionToRows(
      rows,
      {
        remove: [2],
        update: [{ id: 1, score: 100 }],
        add: [{ id: 4, name: 'D', score: 40 }],
        addIndex: 1
      },
      row => row.id
    )
    expect(tx.applied).toBe(true)
    expect(tx.remove).toHaveLength(1)
    expect(tx.update).toEqual([{ id: 1, name: 'A', score: 100 }])
    expect(tx.add).toEqual([{ id: 4, name: 'D', score: 40 }])
    expect(tx.rows.map(r => r.id)).toEqual([1, 4, 3])
  })

  it('sorts auto mode without treating generic text strings as dates while sorting ISO dates chronologically', () => {
    const textRows = [
      { id: 1, label: 'Order 2024' },
      { id: 2, label: 'Alpha 2025' },
      { id: 3, label: 'Item 10' },
      { id: 4, label: 'Item 2' }
    ]
    const sortedText = multiSortRows(textRows, [{ field: 'label', sort: 'asc' }], [{ field: 'label' }])
    expect(sortedText.map((r: any) => r.label)).toEqual(['Alpha 2025', 'Item 2', 'Item 10', 'Order 2024'])

    const dateRows = [
      { id: 1, created: '2024-12-01' },
      { id: 2, created: '2024-02-05' },
      { id: 3, created: '2024-01-19' }
    ]
    const sortedDates = multiSortRows(dateRows, [{ field: 'created', sort: 'asc' }], [{ field: 'created' }])
    expect(sortedDates.map((r: any) => r.created)).toEqual(['2024-01-19', '2024-02-05', '2024-12-01'])
  })

  it('supports extended advancedFilter operators, date comparisons, compiled predicate, and condition removal', () => {
    const rows = [
      { id: 1, name: 'Alpha', score: 10, joined: '2024-01-10' },
      { id: 2, name: 'Beta', score: 20, joined: '2024-06-15' },
      { id: 3, name: 'Gamma', score: 30, joined: '2024-12-20' }
    ]

    const model = {
      relation: 'and' as const,
      conditions: [
        { field: 'name', operator: 'notContains' as const, value: 'gam' },
        { field: 'score', operator: 'gte' as const, value: 10 },
        { field: 'joined', operator: 'lte' as const, value: '2024-06-15' }
      ]
    }
    expect(applyAdvancedFilter(rows, model).map(r => r.id)).toEqual([1, 2])

    const compiled = compileAdvancedFilterModel({
      relation: 'and',
      conditions: [{ field: 'name', operator: 'notEquals', value: 'beta' }]
    })
    expect(rows.filter(r => compiled!(r)).map(r => r.id)).toEqual([1, 3])

    const reduced = removeGridAdvancedFilterConditionAt(model, 0)
    expect(reduced?.conditions).toHaveLength(2)
    expect(removeGridAdvancedFilterConditionAt({
      relation: 'and',
      conditions: [{ field: 'name', operator: 'equals', value: 'Alpha' }]
    }, 0)).toBeNull()
  })

  it('rolls up multi-level grouping aggregates bottom-up with collapsed branches', () => {
    const rows = [
      { id: 1, region: 'East', team: 'A', sales: 100 },
      { id: 2, region: 'East', team: 'A', sales: 200 },
      { id: 3, region: 'East', team: 'B', sales: 50 },
      { id: 4, region: 'West', team: 'C', sales: 400 }
    ]
    const grouped = buildGroupedRows(rows, {
      fields: ['region', 'team'],
      collapsedKeys: new Set(['region:East']),
      columns: [
        { field: 'sales', aggFunc: 'sum' },
        { field: 'id', aggFunc: 'count' }
      ]
    })
    const eastGroup = grouped.find(r => r.__kind === 'group' && r.__groupKey === 'region:East')
    expect(eastGroup).toBeDefined()
    expect(eastGroup.__groupAgg).toEqual({ sales: 350, id: 3 })
    expect(eastGroup.__groupLeafRowIds).toEqual([1, 2, 3])
    expect(grouped.some(r => r.__groupKey === 'region:East>team:A')).toBe(false)
    expect(grouped.some(r => r.__groupKey === 'region:West>team:C')).toBe(true)
  })

  it('filters tree rows with compiled predicates and updates tree ancestor selection in one pass', () => {
    const tree = [
      {
        id: 'p1',
        name: 'Parent 1',
        children: [
          { id: 'c1', name: 'Target Leaf' },
          { id: 'c2', name: 'Other Leaf' }
        ]
      },
      {
        id: 'p2',
        name: 'Parent 2',
        children: [{ id: 'c3', name: 'Ignored' }]
      }
    ]
    const filtered = filterTreeRows(tree, {
      getRowId: r => r.id,
      quickFilterText: 'target',
      quickFilterFields: ['name']
    })
    expect(filtered).toHaveLength(1)
    expect(filtered[0].id).toBe('p1')
    expect(filtered[0].children.map((c: any) => c.id)).toEqual(['c1'])

    let selected = updateTreeSelection({
      rootRows: tree,
      selectedRowIds: new Set(),
      row: tree[0].children[0],
      checked: true,
      getRowId: r => r.id
    })
    expect(selected.has('p1')).toBe(false)
    selected = updateTreeSelection({
      rootRows: tree,
      selectedRowIds: selected,
      row: tree[0].children[1],
      checked: true,
      getRowId: r => r.id
    })
    expect(selected.has('p1')).toBe(true)
  })

  it('reuses resolved client IDs across selection changes without rescanning row data', () => {
    const rows = [
      { id: 1 },
      { __kind: 'group', __groupKey: 'g1' },
      { id: 2 },
      { id: 3 }
    ]
    const selectedSet = new Set<string | number>([1, 3, 999])
    const isSelectable = (r: any) => !r.__kind
    let reads = 0
    const items = buildGridSelectionIndex(rows, row => { reads += 1; return row.id }, isSelectable)
    expect(getGridSelectedRows(items, selectedSet, rows)).toEqual([rows[0], rows[3]])
    expect(getGridSelectedRows(items, new Set([2]), rows)).toEqual([rows[2]])
    expect(reads).toBe(3)
  })
})
