import type { ComputedRef, Ref } from 'vue'
import type {
  ColumnDef,
  CsvExportOptions,
  ExcelExportOptions,
  HeaderGroupExportCell
} from '../types'
import {
  buildCsv,
  downloadCsv,
  exportExcel,
  parseCsvExportOptions,
  parseExcelExportOptions,
  resolveGridRuntimeExportColumns
} from '../controls/export'

export interface UseGridExportOptions {
  getRowModelType: () => 'client' | 'server'
  getLoadedServerRows: () => any[]
  processedRows: ComputedRef<any[]>
  isPivotMode: ComputedRef<boolean>
  localColumns: Ref<ColumnDef[]>
  pivotResultColumns: ComputedRef<ColumnDef[]>
  renderColumns: ComputedRef<ColumnDef[]>
  activeGroupTreeField: ComputedRef<string>
  isStructuralColumn: (column: ColumnDef) => boolean
  formatCell: (row: any, column: ColumnDef) => any
  exportHeaderGroupRows: ComputedRef<HeaderGroupExportCell[][]>
}

export function useGridExport(options: UseGridExportOptions) {
  const getExportRows = (): any[] => {
    if (options.getRowModelType() === 'server') {
      return options.getLoadedServerRows()
    }
    return options.processedRows.value
  }

  const getExportColumns = (includeHiddenColumns: boolean): ColumnDef[] => {
    return resolveGridRuntimeExportColumns({
      includeHiddenColumns,
      isPivotMode: options.isPivotMode.value,
      localColumns: options.localColumns.value,
      pivotResultColumns: options.pivotResultColumns.value,
      renderColumns: options.renderColumns.value,
      activeGroupTreeField: options.activeGroupTreeField.value,
      isExcludedColumn: options.isStructuralColumn
    })
  }

  const exportCsvInternal = (exportOptions?: CsvExportOptions | string): string => {
    const parsed = parseCsvExportOptions(exportOptions)
    const csv = buildCsv(getExportRows(), getExportColumns(!!parsed.includeHiddenColumns), parsed, {
      formatCell: options.formatCell,
      headerGroupRows: options.exportHeaderGroupRows.value
    })
    if (typeof window !== 'undefined') {
      downloadCsv(csv, parsed.filename || 'grid-export.csv')
    }
    return csv
  }

  const exportExcelInternal = (exportOptions?: ExcelExportOptions | string) => {
    const parsed = parseExcelExportOptions(exportOptions)
    if (typeof window === 'undefined') {
      return
    }
    return exportExcel(getExportRows(), getExportColumns(!!parsed.includeHiddenColumns), parsed, {
      formatCell: options.formatCell,
      headerGroupRows: options.exportHeaderGroupRows.value
    })
  }

  return {
    getExportRows,
    getExportColumns,
    exportCsvInternal,
    exportExcelInternal
  }
}
