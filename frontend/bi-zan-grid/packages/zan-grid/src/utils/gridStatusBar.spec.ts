import { describe, expect, it } from 'vitest'
import {
  buildGridStatusNumericSummaries,
  countGridStatusSelectableRows,
  countGridStatusSelectableRowsInBlocks,
  getGridSelectedRangeStatus,
  getGridServerAggregationHint,
  getGridStatusDisplayedRows,
  getGridStatusLoadedRows,
  getGridStatusPageRows,
  getGridSortStatusText,
  getGridStatusSummaryScanRows,
  getGridStatusTotalRows,
  isGridStatusSummaryApproximate
} from './gridStatusBar'
import type { ColumnDef } from '../types'

const columns: ColumnDef[] = [
  { field: 'name', header: 'Name' },
  { field: 'score', header: 'Score', type: 'number' },
  { field: 'total', header: 'Total', type: 'number' }
]

describe('grid status bar utils', () => {
  const isSelectableRow = (row: any) => !row.synthetic

  it('counts selectable rows for status panels', () => {
    const rows = [{ id: 1 }, { id: 2, synthetic: true }, { id: 3 }]
    const blocks = new Map<number, any[]>([
      [0, [{ id: 'a' }, { id: 'b', synthetic: true }]],
      [1, [{ id: 'c' }]]
    ])

    expect(countGridStatusSelectableRows(rows, isSelectableRow)).toBe(2)
    expect(countGridStatusSelectableRowsInBlocks(blocks.values(), isSelectableRow)).toBe(2)
    expect(getGridStatusTotalRows('client', rows.length, 100)).toBe(3)
    expect(getGridStatusTotalRows('server', rows.length, 100)).toBe(100)
    expect(getGridStatusTotalRows('server', rows.length, -1)).toBe(0)
    expect(getGridStatusDisplayedRows('client', rows, 100, isSelectableRow)).toBe(2)
    expect(getGridStatusDisplayedRows('server', rows, 100, isSelectableRow)).toBe(100)
    expect(getGridStatusLoadedRows('client', rows, blocks.values(), isSelectableRow)).toBe(2)
    expect(getGridStatusLoadedRows('server', rows, blocks.values(), isSelectableRow)).toBe(2)
    expect(getGridStatusPageRows('client', rows, 100, isSelectableRow)).toBe(2)
    expect(getGridStatusPageRows('server', rows, 100, isSelectableRow)).toBe(100)
  })

  it('resolves sort status text for client worker state only', () => {
    expect(getGridSortStatusText({ rowModelType: 'server', running: true, fallback: true })).toBe('')
    expect(getGridSortStatusText({ rowModelType: 'client', running: true, fallback: false })).toBe('排序中...')
    expect(getGridSortStatusText({ rowModelType: 'client', running: false, fallback: true })).toBe('排序回退：主线程')
    expect(getGridSortStatusText({ rowModelType: 'client', running: false, fallback: false })).toBe('')
  })

  it('resolves experimental server aggregation hint', () => {
    expect(getGridServerAggregationHint({
      rowModelType: 'client',
      showPinnedBottomTotals: true,
      hasServerSummaryValues: true,
      serverSummaryScope: 'full',
      loadedRowCount: 10,
      totalRowCount: 100
    })).toBe('')

    expect(getGridServerAggregationHint({
      rowModelType: 'server',
      showPinnedBottomTotals: true,
      hasServerSummaryValues: true,
      serverSummaryScope: 'full',
      loadedRowCount: 10,
      totalRowCount: 100
    })).toBe('页脚聚合使用服务端全量汇总（100 行）')

    expect(getGridServerAggregationHint({
      rowModelType: 'server',
      showPinnedBottomTotals: true,
      hasServerSummaryValues: false,
      serverSummaryScope: 'loaded',
      loadedRowCount: 10,
      totalRowCount: 100
    })).toBe('页脚聚合使用已加载分块 10/100')

    expect(getGridServerAggregationHint({
      rowModelType: 'server',
      showPinnedBottomTotals: true,
      hasServerSummaryValues: false,
      serverSummaryScope: 'loaded',
      loadedRowCount: 100,
      totalRowCount: 100
    })).toBe('')
  })

  it('calculates scan rows and approximate state defensively', () => {
    expect(getGridStatusSummaryScanRows(120, 50)).toBe(50)
    expect(getGridStatusSummaryScanRows(-1, 50)).toBe(0)
    expect(isGridStatusSummaryApproximate(120, 50)).toBe(true)
    expect(isGridStatusSummaryApproximate(50, 50)).toBe(false)
  })

  it('formats selected range status', () => {
    expect(getGridSelectedRangeStatus([])).toBe('')
    expect(getGridSelectedRangeStatus([
      {
        columns: [columns[1], columns[2]],
        rows: [{ score: 1, total: 2 }],
        entries: [{}, {}]
      },
      {
        columns: [columns[1]],
        rows: [{ score: 3 }],
        entries: [{}]
      }
    ])).toBe('2 区 / 5 单元格')
  })

  it('summarizes visible numeric columns and caps summary count', () => {
    expect(buildGridStatusNumericSummaries({
      rowModelType: 'client',
      selectedMatrices: [],
      visibleColumns: columns,
      processedRows: [
        { name: 'A', score: 1, total: 10 },
        { name: 'B', score: 3, total: 14 },
        { name: 'C', score: 'skip', total: 16 }
      ],
      displayedRowCount: 3,
      maxScanRows: 10,
      maxSummaryItems: 1
    })).toEqual([
      {
        label: 'Score',
        field: 'score',
        count: 2,
        sum: 4,
        avg: 2,
        min: 1,
        max: 3
      }
    ])
  })

  it('uses selected range rows before full visible rows', () => {
    expect(buildGridStatusNumericSummaries({
      rowModelType: 'client',
      selectedMatrices: [{
        columns: [columns[1]],
        rows: [{ score: 5 }, { score: 7 }],
        entries: [{}, {}]
      }],
      visibleColumns: columns,
      processedRows: [{ score: 100 }],
      displayedRowCount: 1,
      maxScanRows: 10
    })).toEqual([
      {
        label: 'Score',
        field: 'score',
        count: 2,
        sum: 12,
        avg: 6,
        min: 5,
        max: 7
      }
    ])
  })

  it('does not summarize unselected experimental server rows', () => {
    expect(buildGridStatusNumericSummaries({
      rowModelType: 'server',
      selectedMatrices: [],
      visibleColumns: columns,
      processedRows: [{ score: 100 }],
      displayedRowCount: 1,
      maxScanRows: 10
    })).toEqual([])
  })

  it('samples visible rows when displayed count exceeds max scan rows', () => {
    expect(buildGridStatusNumericSummaries({
      rowModelType: 'client',
      selectedMatrices: [],
      visibleColumns: columns,
      processedRows: [{ score: 1 }, { score: 3 }, { score: 100 }],
      displayedRowCount: 3,
      maxScanRows: 2
    })[0]).toEqual({
      label: 'Score',
      field: 'score',
      count: 2,
      sum: 4,
      avg: 2,
      min: 1,
      max: 3
    })
  })

  it('formats numeric summary metrics when column.formatter is provided', () => {
    const formattedColumns: ColumnDef[] = [
      { field: 'costFen', header: '消耗', type: 'number', formatter: v => `¥${(Number(v) / 100).toFixed(2)}` }
    ]
    expect(buildGridStatusNumericSummaries({
      rowModelType: 'client',
      selectedMatrices: [],
      visibleColumns: formattedColumns,
      processedRows: [{ costFen: 1500 }, { costFen: 2500 }],
      displayedRowCount: 2,
      maxScanRows: 10
    })[0]).toEqual({
      label: '消耗',
      field: 'costFen',
      count: 2,
      sum: '¥40.00',
      avg: '¥20.00',
      min: '¥15.00',
      max: '¥25.00'
    })
  })
})
