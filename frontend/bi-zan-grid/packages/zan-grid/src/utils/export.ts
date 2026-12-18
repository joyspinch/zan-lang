import type { Range as XlsxRange } from 'xlsx'
import type { ColumnDef, CsvExportOptions, ExcelExportOptions, HeaderGroupExportCell } from '../types'

const defaultCsvFilename = 'grid-export.csv'
const defaultExcelFilename = 'grid-export.xlsx'

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/
const PURE_SIGNED_NUMBER_RE = /^[+-]\d+(?:\.\d+)?$/

const includeColumn = (column: ColumnDef, includeHiddenColumns: boolean) => {
  if (includeHiddenColumns) {
    return true
  }
  return !column.hide
}

export interface ExportBuildOptions {
  formatCell?: (row: any, column: ColumnDef) => any
  headerGroupRows?: HeaderGroupExportCell[][]
}

export interface ExportMatrix {
  columns: ColumnDef[]
  headers: string[]
  rows: any[][]
  headerGroupRows: HeaderGroupExportCell[][]
}

export interface GridRuntimeExportColumnInput {
  includeHiddenColumns: boolean
  isPivotMode: boolean
  localColumns: ColumnDef[]
  pivotResultColumns: ColumnDef[]
  renderColumns: ColumnDef[]
  activeGroupTreeField?: string
  isExcludedColumn?: (column: ColumnDef) => boolean
}

export const parseCsvExportOptions = (options?: CsvExportOptions | string): CsvExportOptions => {
  if (!options) {
    return {}
  }
  if (typeof options === 'string') {
    return { filename: options }
  }
  return { ...options }
}

export const parseExcelExportOptions = (options?: ExcelExportOptions | string): ExcelExportOptions => {
  if (!options) {
    return {}
  }
  if (typeof options === 'string') {
    return { filename: options }
  }
  return { ...options }
}

export const getExportColumns = (columns: ColumnDef[], includeHiddenColumns: boolean) => {
  return columns.filter(col => includeColumn(col, includeHiddenColumns))
}

export const resolveGridExportColumns = (
  columns: ColumnDef[],
  includeHiddenColumns: boolean,
  activeGroupTreeField = ''
): ColumnDef[] => {
  const exportColumns = getExportColumns(columns, includeHiddenColumns)
  if (!activeGroupTreeField) {
    return exportColumns
  }

  return exportColumns.map((column) => {
    if (column.field !== activeGroupTreeField) {
      return column
    }

    return {
      ...column,
      kind: 'groupTree'
    }
  })
}

export const resolveGridRuntimeExportColumns = (
  input: GridRuntimeExportColumnInput
): ColumnDef[] => {
  const sourceColumns = input.includeHiddenColumns
    ? (input.isPivotMode ? input.pivotResultColumns : input.localColumns)
    : input.renderColumns.filter((column) => {
      return !column.hide && !input.isExcludedColumn?.(column)
    })

  return resolveGridExportColumns(sourceColumns, true, input.activeGroupTreeField || '')
}

const normalizeHeaderGroupRows = (
  groupRows: HeaderGroupExportCell[][] | undefined,
  columnCount: number
): HeaderGroupExportCell[][] => {
  if (!groupRows?.length || columnCount <= 0) {
    return []
  }

  return groupRows
    .map((groupRow) => {
      const cells: HeaderGroupExportCell[] = []
      let usedColumns = 0

      groupRow.forEach((cell) => {
        if (usedColumns >= columnCount) {
          return
        }

        const remaining = columnCount - usedColumns
        const colSpan = Math.max(1, Math.min(Number(cell.colSpan || 1), remaining))
        cells.push({
          label: String(cell.label || ''),
          colSpan
        })
        usedColumns += colSpan
      })

      if (usedColumns < columnCount) {
        cells.push({
          label: '',
          colSpan: columnCount - usedColumns
        })
      }

      return cells
    })
    .filter(groupRow => groupRow.length > 0)
}

export const buildExportMatrix = (
  rows: any[],
  columns: ColumnDef[],
  includeHiddenColumns: boolean,
  buildOptions: ExportBuildOptions = {}
): ExportMatrix => {
  const exportColumns = getExportColumns(columns, includeHiddenColumns)
  const headers = exportColumns.map(column => column.header || column.field)
  const matrixRows = rows.map((row) => {
    return exportColumns.map((column) => {
      return buildOptions.formatCell
        ? buildOptions.formatCell(row, column)
        : row?.[column.field]
    })
  })
  return {
    columns: exportColumns,
    headers,
    rows: matrixRows,
    headerGroupRows: normalizeHeaderGroupRows(buildOptions.headerGroupRows, headers.length)
  }
}

const sanitizeCsvFormulaValue = (raw: string): string => {
  if (!raw || !CSV_FORMULA_PREFIX_RE.test(raw) || PURE_SIGNED_NUMBER_RE.test(raw)) {
    return raw
  }
  return `'${raw}`
}

export const buildCsv = (
  rows: any[],
  columns: ColumnDef[],
  options: CsvExportOptions = {},
  buildOptions: ExportBuildOptions = {}
): string => {
  const exportColumns = getExportColumns(columns, !!options.includeHiddenColumns)
  if (exportColumns.length === 0) {
    return ''
  }

  const matrix = buildExportMatrix(rows, columns, !!options.includeHiddenColumns, buildOptions)
  const headers = matrix.headers
  const escape = (value: any) => {
    const raw = sanitizeCsvFormulaValue(String(value ?? ''))
    if (raw.includes(',') || raw.includes('"') || raw.includes('\n') || raw.includes('\r')) {
      return `"${raw.replace(/"/g, '""')}"`
    }
    return raw
  }

  const lines: string[] = []
  if (options.includeColumnGroups && matrix.headerGroupRows.length) {
    matrix.headerGroupRows.forEach((groupRow) => {
      const rowValues: string[] = []
      groupRow.forEach((cell) => {
        rowValues.push(escape(cell.label))
        for (let i = 1; i < cell.colSpan; i += 1) {
          rowValues.push('')
        }
      })
      lines.push(rowValues.slice(0, headers.length).join(','))
    })
  }
  lines.push(headers.map(header => escape(header)).join(','))
  matrix.rows.forEach((row) => {
    lines.push(row.map(value => escape(value)).join(','))
  })

  return lines.join('\n')
}

export const downloadCsv = (csvText: string, filename = defaultCsvFilename) => {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return
  }
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

const loadXlsxModule = async () => {
  const globalXlsx = (globalThis as { XLSX?: typeof import('xlsx') }).XLSX
  if (globalXlsx?.utils && typeof globalXlsx.writeFile === 'function') {
    return globalXlsx
  }
  return import('xlsx')
}

export const exportExcel = async (
  rows: any[],
  columns: ColumnDef[],
  options: ExcelExportOptions = {},
  buildOptions: ExportBuildOptions = {}
): Promise<void> => {
  const XLSX = await loadXlsxModule()
  const matrix = buildExportMatrix(rows, columns, !!options.includeHiddenColumns, buildOptions)
  const groupRows = options.includeColumnGroups && matrix.headerGroupRows.length
    ? matrix.headerGroupRows.map(groupRow => groupRow.flatMap((cell) => {
      const values = [cell.label]
      for (let i = 1; i < cell.colSpan; i += 1) {
        values.push('')
      }
      return values
    }).slice(0, matrix.headers.length))
    : []
  const worksheet = XLSX.utils.aoa_to_sheet([
    ...groupRows,
    matrix.headers,
    ...matrix.rows
  ])
  const headerRowCount = groupRows.length + 1
  worksheet['!cols'] = matrix.columns.map(column => ({
    wpx: Math.max(40, Number(column.width || 120))
  }))
  if (options.freezeHeader !== false) {
    const freezePane = {
      xSplit: 0,
      ySplit: headerRowCount,
      topLeftCell: `A${headerRowCount + 1}`,
      activePane: 'bottomLeft',
      state: 'frozen'
    }
    ;(worksheet as any)['!freeze'] = freezePane
    ;(worksheet as any)['!views'] = [freezePane]
  }
  matrix.columns.forEach((column, columnIndex) => {
    if (column.type !== 'number') {
      return
    }
    for (let rowIndex = headerRowCount; rowIndex < headerRowCount + matrix.rows.length; rowIndex += 1) {
      const cellRef = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })
      const cell = worksheet[cellRef]
      if (!cell || cell.v === null || cell.v === undefined || cell.v === '') {
        continue
      }
      const numericValue = Number(cell.v)
      if (!Number.isFinite(numericValue)) {
        continue
      }
      cell.v = numericValue
      cell.t = 'n'
    }
  })
  if (options.applyBasicStyles !== false) {
    for (let rowIndex = 0; rowIndex < headerRowCount; rowIndex += 1) {
      for (let columnIndex = 0; columnIndex < matrix.headers.length; columnIndex += 1) {
        const cellRef = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })
        const cell = worksheet[cellRef]
        if (!cell) {
          continue
        }
        cell.s = {
          font: { bold: true },
          fill: { fgColor: { rgb: 'F8FAFC' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        }
      }
    }
  }
  if (groupRows.length > 0) {
    const merges: XlsxRange[] = []
    matrix.headerGroupRows.forEach((groupRow, rowIndex) => {
      let columnIndex = 0
      groupRow.forEach((cell) => {
        const colSpan = Math.max(1, Math.min(cell.colSpan, matrix.headers.length - columnIndex))
        if (colSpan > 1 && cell.label) {
          merges.push({
            s: { r: rowIndex, c: columnIndex },
            e: { r: rowIndex, c: columnIndex + colSpan - 1 }
          })
        }
        columnIndex += colSpan
      })
    })
    worksheet['!merges'] = merges
  }
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1')
  XLSX.writeFile(workbook, options.filename || defaultExcelFilename)
}
