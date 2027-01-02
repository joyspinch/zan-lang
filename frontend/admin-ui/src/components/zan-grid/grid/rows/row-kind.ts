export const cloneGridRows = (source: any[]): any[] => {
  return source.map(item => (item && typeof item === 'object' ? { ...item } : item))
}

export interface GridRenderRowItem {
  row: any
  sourceIndex: number
  rowId: string | number
  rowKey: string
  dataIndex: number
}

export interface BuildGridRenderRowsInput {
  rowModelType?: 'client' | 'server'
  start: number
  end: number
  pagedRows: any[]
  dataRowPrefixCounts?: Int32Array | number[] | null
  getServerRowAt: (index: number) => any | null | undefined
  resolveRowId: (row: any, index: number) => string | number
}

export const buildGridDataRowPrefixCounts = (rows: any[]): Int32Array => {
  const len = rows.length
  const prefix = new Int32Array(len + 1)
  let count = 0
  for (let i = 0; i < len; i += 1) {
    prefix[i] = count
    const row = rows[i]
    if (!isGridSyntheticRowData(row) && !isGridLoadingRowData(row)) {
      count += 1
    }
  }
  prefix[len] = count
  return prefix
}

export const isGridGroupRowData = (row: any): boolean => row?.__kind === 'group'

export const isGridDetailRowData = (row: any): boolean => row?.__kind === 'detail'

export const isGridTreeRowData = (row: any): boolean => row?.__kind === 'tree'

export const isGridPivotRowData = (row: any): boolean => row?.__kind === 'pivot'

export const isGridLoadingRowData = (row: any): boolean => {
  return row?.__kind === 'loading' || row?.__loadingRow === true
}

export const isGridSyntheticRowData = (row: any): boolean => {
  return isGridGroupRowData(row) || isGridDetailRowData(row) || isGridPivotRowData(row)
}

export const canRenderGridTreeToggle = (row: any): boolean => {
  return isGridTreeRowData(row) && !!row?.__treeHasChildren
}

export const isGridSelectableLeafRow = (row: any): boolean => {
  return !isGridSyntheticRowData(row) && !isGridLoadingRowData(row)
}

export const getGridRenderRowKey = (
  row: any,
  fallbackIndex: number,
  rowId: string | number
): string => {
  if (isGridGroupRowData(row)) {
    return `group:${String(row.__groupKey)}:${row.__groupFooter ? 'footer' : 'header'}`
  }
  if (isGridDetailRowData(row)) {
    return `detail:${String(row.__detailParentId)}:${fallbackIndex}`
  }
  return String(rowId)
}

export const buildGridRenderRows = (input: BuildGridRenderRowsInput): GridRenderRowItem[] => {
  const start = Math.max(0, Math.round(Number(input.start) || 0))
  const end = Math.max(start, Math.round(Number(input.end) || start))

  if (input.rowModelType === 'server') {
    const rows: GridRenderRowItem[] = []
    for (let index = start; index < end; index += 1) {
      const serverRow = input.getServerRowAt(index)
      if (!serverRow) {
        rows.push({
          row: { __kind: 'loading', __loadingRow: true },
          sourceIndex: index,
          dataIndex: index,
          rowId: `loading_${index}`,
          rowKey: `loading:${index}`
        })
        continue
      }

      const rowId = input.resolveRowId(serverRow, index)
      rows.push({
        row: serverRow,
        sourceIndex: index,
        dataIndex: index,
        rowId,
        rowKey: getGridRenderRowKey(serverRow, index, rowId)
      })
    }
    return rows
  }

  const clampedStart = Math.min(start, input.pagedRows.length)
  let dataIndex = 0
  if (input.dataRowPrefixCounts && clampedStart < input.dataRowPrefixCounts.length) {
    dataIndex = input.dataRowPrefixCounts[clampedStart]
  } else {
    for (let i = 0; i < clampedStart; i += 1) {
      const row = input.pagedRows[i]
      if (!isGridSyntheticRowData(row) && !isGridLoadingRowData(row)) {
        dataIndex += 1
      }
    }
  }

  const clampedEnd = Math.min(end, input.pagedRows.length)
  const result: GridRenderRowItem[] = new Array(Math.max(0, clampedEnd - clampedStart))
  for (let i = clampedStart; i < clampedEnd; i += 1) {
    const row = input.pagedRows[i]
    const rowId = input.resolveRowId(row, i)
    const nextDataIndex = isGridSyntheticRowData(row) || isGridLoadingRowData(row) ? -1 : dataIndex++
    result[i - clampedStart] = {
      row,
      sourceIndex: i,
      dataIndex: nextDataIndex,
      rowId,
      rowKey: getGridRenderRowKey(row, i, rowId)
    }
  }
  return result
}
