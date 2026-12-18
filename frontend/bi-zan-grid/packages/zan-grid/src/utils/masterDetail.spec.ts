import { describe, expect, test } from 'vitest'
import {
  buildMasterDetailRows,
  canRenderMasterDetailToggle,
  collectVisibleMasterDetailParentRowIds,
  getMasterDetailCellValue,
  getMasterDetailJson,
  normalizeDetailRowHeight,
  updateMasterDetailExpandedRowIdSet
} from './masterDetail'

describe('master detail utils', () => {
  const rows = [
    { id: 1, name: 'one', detail: { info: 'd1' } },
    { id: 2, name: 'two', detail: { info: 'd2' } }
  ]

  test('append detail rows for expanded ids', () => {
    const result = buildMasterDetailRows(rows, {
      expandedRowIds: new Set([1]),
      getRowId: (row) => row.id
    })

    expect(result).toHaveLength(3)
    expect(result[1].__kind).toBe('detail')
    expect(result[1].__detailParentId).toBe(1)
    expect(result[1].__detailHeight).toBe(96)
  })

  test('marks detail rows deferred until parent is visible', () => {
    const result = buildMasterDetailRows(rows, {
      expandedRowIds: new Set([1, 2]),
      visibleRowIds: new Set([2]),
      deferRender: true,
      detailHeight: 120,
      getRowId: (row) => row.id
    })

    expect(result[1].__detailDeferred).toBe(true)
    expect(result[3].__detailDeferred).toBe(false)
    expect(result[1].__detailHeight).toBe(120)
  })

  test('collects visible detail parent row ids from render rows', () => {
    const result = collectVisibleMasterDetailParentRowIds([
      { row: rows[0] },
      { row: { __kind: 'detail', __detailParentId: 1 } },
      { row: { __kind: 'loading', __loadingRow: true } },
      { row: { __kind: 'detail', __detailParentId: 2 } },
      { row: { __kind: 'detail', __detailParentId: 1 } }
    ])

    expect([...result]).toEqual([1, 2])
  })

  test('normalizes detail height defensively', () => {
    expect(normalizeDetailRowHeight(20)).toBe(48)
    expect(normalizeDetailRowHeight('bad')).toBe(96)
    expect(normalizeDetailRowHeight(128.7)).toBe(129)
  })

  test('updates expanded detail row id set immutably', () => {
    const source = new Set<string | number>([1])
    const expanded = updateMasterDetailExpandedRowIdSet(source, 2, true)
    const collapsed = updateMasterDetailExpandedRowIdSet(expanded, 1, false)

    expect([...source]).toEqual([1])
    expect([...expanded]).toEqual([1, 2])
    expect([...collapsed]).toEqual([2])
  })

  test('checks detail toggle render eligibility', () => {
    const excluded = (row: any) => row.synthetic || row.loading

    expect(canRenderMasterDetailToggle({ id: 1 }, true, excluded)).toBe(true)
    expect(canRenderMasterDetailToggle({ id: 1 }, false, excluded)).toBe(false)
    expect(canRenderMasterDetailToggle({ synthetic: true }, true, excluded)).toBe(false)
    expect(canRenderMasterDetailToggle({ loading: true }, true, excluded)).toBe(false)
  })

  test('resolves detail cell values and formatter output', () => {
    const row = {
      __detailData: { info: 'd1', count: 2 },
      __detailParentRow: { id: 1, name: 'one' }
    }

    expect(getMasterDetailCellValue(row, { field: 'info' })).toBe('d1')
    expect(getMasterDetailCellValue(row, { field: 'missing' })).toBe('')
    expect(getMasterDetailCellValue(row, {
      field: 'count',
      formatter: (value, detail, parentRow) => `${parentRow.name}:${detail.info}:${value}`
    })).toBe('one:d1:2')
    expect(getMasterDetailCellValue({ __detailDeferred: true }, { field: 'info' })).toBe('')
  })

  test('serializes detail json defensively', () => {
    expect(getMasterDetailJson({ __detailData: { info: 'd1' } })).toBe('{\n  "info": "d1"\n}')
    expect(getMasterDetailJson({ __detailDeferred: true, __detailData: { info: 'd1' } })).toBe('')
    expect(getMasterDetailJson({})).toBe('{}')

    const circular: any = {}
    circular.self = circular
    expect(getMasterDetailJson({ __detailData: circular })).toBe('')
  })
})
