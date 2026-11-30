import { describe, expect, it } from 'vitest'
import {
  buildGridHeaderGroupExportRows,
  buildGridHeaderGroupRows,
  getGridHeaderGroupDepth,
  getGridHeaderGroupPath,
  type GridVirtualRenderColumnItem
} from './gridHeaderGroups'
import type { ColumnDef } from '../types'

const columns: ColumnDef[] = [
  { field: 'name', header: 'Name', headerGroup: 'Info / Core', pinned: 'left' },
  { field: 'age', header: 'Age', headerGroup: ['Info', 'Core'], pinned: 'left' },
  { field: 'amount', header: 'Amount', headerGroup: ['Metrics', 'Money'] },
  { field: 'status', header: 'Status', headerGroup: 'Metrics / State', pinned: 'right' }
]

describe('grid header group helpers', () => {
  it('normalizes header group paths', () => {
    expect(getGridHeaderGroupPath(columns[0])).toEqual(['Info', 'Core'])
    expect(getGridHeaderGroupPath({ field: 'raw', headerGroup: [' A ', '', null as any, 'B'] })).toEqual(['A', 'B'])
    expect(getGridHeaderGroupPath({ field: 'plain' })).toEqual([])
    expect(getGridHeaderGroupDepth(columns)).toBe(2)
  })

  it('builds render header group rows with pinned and spacer boundaries', () => {
    const renderItems: GridVirtualRenderColumnItem[] = [
      { key: 'name', column: columns[0], width: 120 },
      { key: 'age', column: columns[1], width: 80 },
      { key: 'spacer', column: null, width: 30 },
      { key: 'amount', column: columns[2], width: 100 },
      { key: 'status', column: columns[3], width: 90 }
    ]

    const rows = buildGridHeaderGroupRows(renderItems)

    expect(rows).toHaveLength(2)
    expect(rows[0].map(cell => ({
      label: cell.label,
      colSpan: cell.colSpan,
      width: cell.width,
      pinned: cell.pinned,
      isSpacer: cell.isSpacer,
      firstField: cell.firstField,
      lastField: cell.lastField
    }))).toEqual([
      { label: 'Info', colSpan: 2, width: 200, pinned: 'left', isSpacer: false, firstField: 'name', lastField: 'age' },
      { label: '', colSpan: 1, width: 30, pinned: null, isSpacer: true, firstField: undefined, lastField: undefined },
      { label: 'Metrics', colSpan: 1, width: 100, pinned: null, isSpacer: false, firstField: 'amount', lastField: 'amount' },
      { label: 'Metrics', colSpan: 1, width: 90, pinned: 'right', isSpacer: false, firstField: 'status', lastField: 'status' }
    ])
    expect(rows[1].map(cell => cell.label)).toEqual(['Core', '', 'Money', 'State'])
  })

  it('keeps explicit header depth for virtualized column slices', () => {
    const renderItems: GridVirtualRenderColumnItem[] = [
      { key: 'status', column: { field: 'status', headerGroup: 'Metrics' }, width: 90 }
    ]

    const rows = buildGridHeaderGroupRows(renderItems, 2)

    expect(rows).toHaveLength(2)
    expect(rows[0][0].label).toBe('Metrics')
    expect(rows[1][0].label).toBe('')
  })

  it('builds export header group rows from visible columns', () => {
    expect(buildGridHeaderGroupExportRows(columns)).toEqual([
      [
        { label: 'Info', colSpan: 2 },
        { label: 'Metrics', colSpan: 2 }
      ],
      [
        { label: 'Core', colSpan: 2 },
        { label: 'Money', colSpan: 1 },
        { label: 'State', colSpan: 1 }
      ]
    ])
  })
})
