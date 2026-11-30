import { describe, expect, test, vi } from 'vitest'
import type { ColumnDef } from '../types'
import {
  buildCsv,
  buildExportMatrix,
  exportExcel,
  parseCsvExportOptions,
  parseExcelExportOptions,
  resolveGridExportColumns,
  resolveGridRuntimeExportColumns
} from './export'

vi.mock('xlsx', () => ({
  utils: {
    aoa_to_sheet: vi.fn((rows: any[][]) => ({ rows })),
    encode_cell: vi.fn(({ r, c }: { r: number; c: number }) => `${String.fromCharCode(65 + c)}${r + 1}`),
    book_new: vi.fn(() => ({})),
    book_append_sheet: vi.fn()
  },
  writeFile: vi.fn()
}))

describe('export utils', () => {
  const columns = [
    { field: 'name', header: 'Name', width: 180, headerGroup: 'Info' },
    { field: 'value', header: 'Value', width: 90, headerGroup: 'Metrics' }
  ]

  test('build csv with column groups and formatted rows', () => {
    const csv = buildCsv(
      [{ name: 'A', value: 10 }],
      columns,
      { includeColumnGroups: true },
      {
        headerGroupRows: [[
          { label: 'Info', colSpan: 1 },
          { label: 'Metrics', colSpan: 1 }
        ]],
        formatCell: (row, column) => column.field === 'value' ? `sum:${row.value}` : row[column.field]
      }
    )

    expect(csv).toContain('Info,Metrics')
    expect(csv).toContain('Name,Value')
    expect(csv).toContain('A,sum:10')
  })

  test('excel keeps column widths and group merges', async () => {
    const XLSX = await import('xlsx')

    await exportExcel(
      [{ name: 'A', value: 10 }],
      columns,
      { includeColumnGroups: true },
      {
        headerGroupRows: [[
          { label: 'Top', colSpan: 2 }
        ]]
      }
    )

    const worksheet = vi.mocked(XLSX.utils.aoa_to_sheet).mock.results[0].value
    expect(worksheet['!cols']).toEqual([{ wpx: 180 }, { wpx: 90 }])
    expect(worksheet['!merges']).toEqual([{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }])
  })

  test('excel applies numeric cell types, header styles and frozen header', async () => {
    const XLSX = await import('xlsx')
    vi.mocked(XLSX.utils.aoa_to_sheet).mockReturnValueOnce({
      A1: { v: 'Name' },
      B1: { v: 'Value' },
      A2: { v: 'A' },
      B2: { v: '12.5' }
    } as any)

    await exportExcel(
      [{ name: 'A', value: '12.5' }],
      [
        { field: 'name', header: 'Name', width: 180 },
        { field: 'value', header: 'Value', width: 90, type: 'number' }
      ]
    )

    const worksheet = vi.mocked(XLSX.utils.aoa_to_sheet).mock.results[1].value
    expect(worksheet.B2).toMatchObject({ v: 12.5, t: 'n' })
    expect(worksheet.A1.s.font.bold).toBe(true)
    expect(worksheet['!freeze']).toMatchObject({ ySplit: 1, topLeftCell: 'A2' })
    expect(worksheet['!views']).toEqual([{ state: 'frozen', xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft' }])
  })

  test('neutralizes CSV formula injection and preserves duplicate header columns', () => {
    const csv = buildCsv(
      [{ a: '=SUM(A1:A2)', b: '+1+2', c: '-cmd', d: '@HYPERLINK("x")', e: '\t=1' }],
      [
        { field: 'a', header: 'Amount' },
        { field: 'b', header: 'Amount' },
        { field: 'c', header: 'C' },
        { field: 'd', header: 'D' },
        { field: 'e', header: 'E' }
      ]
    )

    const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/)
    expect(lines[0]).toBe('Amount,Amount,C,D,E')
    expect(lines[1]).toBe("'=SUM(A1:A2),'+1+2,'-cmd,\"'@HYPERLINK(\"\"x\"\")\",'\t=1")
  })

  test('export matrix aligns group headers to exported columns only', () => {
    const matrix = buildExportMatrix(
      [{ name: 'A', value: 10, hidden: 'x' }],
      [
        ...columns,
        { field: 'hidden', header: 'Hidden', hide: true, headerGroup: 'Hidden' }
      ],
      false,
      {
        headerGroupRows: [[
          { label: 'Info', colSpan: 1 },
          { label: 'Metrics', colSpan: 1 },
          { label: 'Hidden', colSpan: 1 }
        ]]
      }
    )

    expect(matrix.headers).toEqual(['Name', 'Value'])
    expect(matrix.headerGroupRows[0]).toEqual([
      { label: 'Info', colSpan: 1 },
      { label: 'Metrics', colSpan: 1 }
    ])
    expect(matrix.rows).toEqual([['A', 10]])
  })

  test('parses export options and resolves grid export columns', () => {
    expect(parseCsvExportOptions('data.csv')).toEqual({ filename: 'data.csv' })
    expect(parseExcelExportOptions({ includeHiddenColumns: true })).toEqual({ includeHiddenColumns: true })

    const resolved = resolveGridExportColumns([
      { field: 'group', header: 'Group' },
      { field: 'hidden', header: 'Hidden', hide: true }
    ], false, 'group')

    expect(resolved).toEqual([
      { field: 'group', header: 'Group', kind: 'groupTree' }
    ])
  })

  test('resolves runtime export columns from visible, hidden, and pivot sources', () => {
    const localColumns: ColumnDef[] = [
      { field: 'name', header: 'Name' },
      { field: 'hidden', header: 'Hidden', hide: true },
      { field: '__row', kind: 'rowNumber' }
    ]
    const pivotResultColumns: ColumnDef[] = [
      { field: 'pivot_name', header: 'Pivot Name' },
      { field: 'pivot_hidden', header: 'Pivot Hidden', hide: true }
    ]
    const renderColumns: ColumnDef[] = [
      localColumns[2],
      localColumns[0],
      localColumns[1]
    ]

    expect(resolveGridRuntimeExportColumns({
      includeHiddenColumns: false,
      isPivotMode: false,
      localColumns,
      pivotResultColumns,
      renderColumns,
      isExcludedColumn: column => column.kind === 'rowNumber'
    })).toEqual([localColumns[0]])

    expect(resolveGridRuntimeExportColumns({
      includeHiddenColumns: true,
      isPivotMode: false,
      localColumns,
      pivotResultColumns,
      renderColumns,
      activeGroupTreeField: 'name'
    })).toEqual([
      { field: 'name', header: 'Name', kind: 'groupTree' },
      localColumns[1],
      localColumns[2]
    ])

    expect(resolveGridRuntimeExportColumns({
      includeHiddenColumns: true,
      isPivotMode: true,
      localColumns,
      pivotResultColumns,
      renderColumns
    })).toEqual(pivotResultColumns)
  })

  test('csv exports formatted group aggregate rows', () => {
    const csv = buildCsv(
      [{ __kind: 'group', __groupValue: 'CN', __groupCount: 2, __groupAgg: { value: 30 } }],
      [
        { field: 'name', header: 'Name', kind: 'groupTree' },
        { field: 'value', header: 'Value' }
      ],
      {},
      {
        formatCell: (row, column) => {
          if (column.kind === 'groupTree') {
            return `${row.__groupValue} (${row.__groupCount})`
          }
          return row.__groupAgg?.[column.field] ?? row[column.field]
        }
      }
    )

    expect(csv).toContain('Name,Value')
    expect(csv).toContain('CN (2),30')
  })
})
