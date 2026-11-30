import { describe, expect, it } from 'vitest'
import {
  buildGridPaginationPageItems,
  clampGridCurrentPage,
  getGridPagedRows,
  getGridPaginationTotalRows,
  getGridTotalPages,
  normalizeGridPageSize,
  normalizeGridPageSizeOptions
} from './gridPagination'

describe('grid pagination utils', () => {
  it('normalizes page sizes defensively', () => {
    expect(normalizeGridPageSize(25.6)).toBe(26)
    expect(normalizeGridPageSize(0)).toBe(1)
    expect(normalizeGridPageSize('bad', 75)).toBe(75)
    expect(normalizeGridPageSize('bad', 'also-bad' as unknown as number)).toBe(50)
  })

  it('normalizes and sorts page size options with the selected size', () => {
    expect(normalizeGridPageSizeOptions([100, 25, 25.4, 0, Number.NaN], 75)).toEqual([1, 25, 75, 100])
    expect(normalizeGridPageSizeOptions(undefined, 75)).toEqual([50, 75, 100, 200])
  })

  it('calculates total pages only for client pagination', () => {
    expect(getGridTotalPages('server', true, 100, 25)).toBe(1)
    expect(getGridTotalPages('client', false, 100, 25)).toBe(1)
    expect(getGridTotalPages('client', true, 101, 25)).toBe(5)
    expect(getGridTotalPages('client', true, -1, 25)).toBe(1)
  })

  it('selects pagination total rows from the active row model', () => {
    expect(getGridPaginationTotalRows('server', 123.6, 10)).toBe(124)
    expect(getGridPaginationTotalRows('server', -1, 10)).toBe(0)
    expect(getGridPaginationTotalRows('client', 123, 10.4)).toBe(10)
    expect(getGridPaginationTotalRows('client', 123, Number.NaN)).toBe(0)
  })

  it('slices client rows and keeps disabled pagination rows by reference', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]

    expect(getGridPagedRows('server', rows, true, 1, 2)).toEqual([])
    expect(getGridPagedRows('client', rows, false, 1, 2)).toBe(rows)
    expect(getGridPagedRows('client', rows, true, 2, 2)).toEqual([{ id: 3 }, { id: 4 }])
    expect(getGridPagedRows('client', rows, true, 'bad' as unknown as number, 2)).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('clamps current page to the available page range', () => {
    expect(clampGridCurrentPage(3, 5)).toBe(3)
    expect(clampGridCurrentPage(9, 5)).toBe(5)
    expect(clampGridCurrentPage(-1, 5)).toBe(1)
    expect(clampGridCurrentPage(Number.NaN, Number.NaN)).toBe(1)
  })

  it('builds common page number items with boundaries and ellipsis', () => {
    expect(buildGridPaginationPageItems(1, 5)).toEqual([1, 2, 3, 4, 5])
    expect(buildGridPaginationPageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 20])
    expect(buildGridPaginationPageItems(10, 20)).toEqual([1, 'ellipsis', 9, 10, 11, 'ellipsis', 20])
    expect(buildGridPaginationPageItems(20, 20)).toEqual([1, 'ellipsis', 16, 17, 18, 19, 20])
    expect(buildGridPaginationPageItems(100, 20)).toEqual([1, 'ellipsis', 16, 17, 18, 19, 20])
  })
})
