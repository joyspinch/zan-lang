import { describe, expect, it } from 'vitest'
import {
  buildGridConditionalFormatPreset,
  buildGridConditionalFormatColumnStats,
  canUseGridConditionalFormatColumn,
  getGridConditionalFormatRows,
  getGridConditionalFormatNumericValue,
  getGridConditionalFormatStats,
  normalizeGridConditionalFormats,
  resolveGridConditionalFormats,
  shouldRenderGridConditionalFormatCell,
  shouldSuppressGridConditionalFormatBackground,
  updateGridColumnConditionalFormat
} from './conditionalFormat'
import type { ColumnDef } from '../types'

const columns: ColumnDef[] = [
  { field: 'amount', type: 'number', conditionalFormat: { type: 'dataBar' } },
  { field: 'score', type: 'number', conditionalFormat: [{ type: 'colorScale' }, null as any] },
  { field: 'name', type: 'text', conditionalFormat: { type: 'iconSet' } },
  { field: 'group', type: 'number', kind: 'groupTree', conditionalFormat: { type: 'dataBar' } },
  { field: '__select', type: 'number', kind: 'selection', conditionalFormat: { type: 'dataBar' } }
]

const rows = [
  { amount: 10, score: -2, name: 'A', group: 1, __select: 1 },
  { amount: 25, score: 4, name: 'B', group: 2, __select: 1 },
  { amount: 'bad', score: 8, name: 'C', group: 3, __select: 1 }
]

const isSpecialColumn = (column: ColumnDef | null | undefined) => {
  return column?.kind === 'selection'
}

describe('conditional format helpers', () => {
  it('normalizes conditional format configs', () => {
    expect(normalizeGridConditionalFormats(undefined)).toEqual([])
    expect(normalizeGridConditionalFormats({ type: 'dataBar' })).toEqual([{ type: 'dataBar' }])
    expect(normalizeGridConditionalFormats([{ type: 'colorScale' }, null as any])).toEqual([{ type: 'colorScale' }])
  })

  it('builds and applies header menu conditional format presets for numeric data columns', () => {
    expect(buildGridConditionalFormatPreset('dataBar')).toEqual({
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#2563eb',
      negativeColor: '#dc2626'
    })
    expect(buildGridConditionalFormatPreset('colorScale')).toEqual({
      type: 'colorScale',
      minColor: '#fee2e2',
      midColor: '#fef3c7',
      maxColor: '#dcfce7'
    })
    expect(buildGridConditionalFormatPreset('iconSet')).toEqual({
      type: 'iconSet',
      variant: 'arrows',
      lowThreshold: 0.34,
      highThreshold: 0.67
    })
    expect(buildGridConditionalFormatPreset('clear')).toBeUndefined()

    const nextColumns = updateGridColumnConditionalFormat(columns, 'amount', 'colorScale', isSpecialColumn)
    expect(nextColumns[0].conditionalFormat).toEqual({
      type: 'colorScale',
      minColor: '#fee2e2',
      midColor: '#fef3c7',
      maxColor: '#dcfce7'
    })
    expect(updateGridColumnConditionalFormat(nextColumns, 'amount', 'clear', isSpecialColumn)[0].conditionalFormat).toBeUndefined()
    expect(updateGridColumnConditionalFormat(columns, 'name', 'dataBar', isSpecialColumn)[2]).toBe(columns[2])
    expect(canUseGridConditionalFormatColumn(columns[0], isSpecialColumn)).toBe(true)
    expect(canUseGridConditionalFormatColumn(columns[2], isSpecialColumn)).toBe(false)
  })

  it('builds numeric stats for eligible columns only', () => {
    const stats = buildGridConditionalFormatColumnStats(rows, columns, { isSpecialColumn })

    expect(Object.keys(stats)).toEqual(['amount', 'score'])
    expect(stats.amount).toEqual({
      min: 10,
      max: 25,
      sum: 35,
      maxAbs: 25,
      sumAbs: 35,
      count: 2
    })
    expect(stats.score).toEqual({
      min: -2,
      max: 8,
      sum: 10,
      maxAbs: 8,
      sumAbs: 14,
      count: 3
    })
  })

  it('selects rows for conditional format stats by row model', () => {
    const serverRows = [{ id: 'server' }]
    const processedRows = [
      { id: 1 },
      { id: 'group', __kind: 'group' },
      { id: 2 }
    ]

    expect(getGridConditionalFormatRows({
      rowModelType: 'server',
      serverRows,
      processedRows,
      isExcludedRow: row => !!row.__kind
    })).toBe(serverRows)

    expect(getGridConditionalFormatRows({
      rowModelType: 'client',
      serverRows,
      processedRows,
      isExcludedRow: row => !!row.__kind
    })).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('resolves numeric values and render eligibility', () => {
    const stats = buildGridConditionalFormatColumnStats(rows, columns, { isSpecialColumn })

    expect(getGridConditionalFormatNumericValue(rows[0], columns[0], { isSpecialColumn })).toBe(10)
    expect(getGridConditionalFormatNumericValue(rows[2], columns[0], { isSpecialColumn })).toBeNull()
    expect(getGridConditionalFormatNumericValue(rows[0], columns[3], { isSpecialColumn })).toBeNull()
    expect(shouldRenderGridConditionalFormatCell(rows[0], columns[0], stats, { isSpecialColumn })).toBe(true)
    expect(shouldRenderGridConditionalFormatCell(rows[0], { ...columns[0], cellRenderer: {} as any }, stats, { isSpecialColumn })).toBe(false)
    expect(shouldRenderGridConditionalFormatCell(rows[0], { ...columns[0], cellRenderer: {} as any }, stats, {
      allowCellRendererFallback: true,
      isSpecialColumn
    })).toBe(true)
  })

  it('returns active formats and display stats', () => {
    const stats = buildGridConditionalFormatColumnStats(rows, columns, { isSpecialColumn })

    expect(resolveGridConditionalFormats(rows[0], columns[1], stats, { isSpecialColumn })).toEqual([{ type: 'colorScale' }])
    expect(getGridConditionalFormatStats(rows[0], columns[1], stats, { isSpecialColumn })).toEqual({
      min: -2,
      max: 8,
      sum: 10,
      maxAbs: 8,
      sumAbs: 14
    })
    expect(resolveGridConditionalFormats(rows[2], columns[0], stats, { isSpecialColumn })).toEqual([])
    expect(getGridConditionalFormatStats(rows[2], columns[0], stats, { isSpecialColumn })).toBeNull()
  })

  it('suppresses conditional backgrounds for active selections', () => {
    expect(shouldSuppressGridConditionalFormatBackground(rows[0], columns[0], { rowSelected: true })).toBe(true)
    expect(shouldSuppressGridConditionalFormatBackground(rows[0], columns[0], { rangeSelected: true })).toBe(true)
    expect(shouldSuppressGridConditionalFormatBackground(rows[0], columns[0], { activeCell: true })).toBe(true)
    expect(shouldSuppressGridConditionalFormatBackground(rows[0], columns[0], {})).toBe(false)
    expect(shouldSuppressGridConditionalFormatBackground(null, columns[0], { rowSelected: true })).toBe(false)
  })
})
