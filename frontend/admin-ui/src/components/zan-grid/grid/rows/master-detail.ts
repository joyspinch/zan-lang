import type { MasterDetailColumnDef } from '../types'

export interface MasterDetailOptions {
  expandedRowIds: Set<string | number>
  getRowId: (row: any, index: number) => string | number
  detailField?: string
  detailHeight?: number
  deferRender?: boolean
  visibleRowIds?: Set<string | number>
}

export interface DetailRow {
  __kind: 'detail'
  __detailParentId: string | number
  __detailData: any
  __detailParentRow: any
  __detailHeight: number
  __detailDeferred: boolean
}

export const normalizeDetailRowHeight = (height: unknown): number => {
  const parsed = Number(height)
  if (!Number.isFinite(parsed)) {
    return 96
  }
  return Math.max(48, Math.round(parsed))
}

export const buildMasterDetailRows = (rows: any[], options: MasterDetailOptions): any[] => {
  const result: any[] = []

  rows.forEach((row, index) => {
    result.push(row)

    const rowId = options.getRowId(row, index)
    if (!options.expandedRowIds.has(rowId)) {
      return
    }

    const detailField = options.detailField || 'detail'
    const detailData = row?.[detailField]
    const detailHeight = normalizeDetailRowHeight(options.detailHeight)

    const detailRow: DetailRow = {
      __kind: 'detail',
      __detailParentId: rowId,
      __detailData: detailData,
      __detailParentRow: row,
      __detailHeight: detailHeight,
      __detailDeferred: !!options.deferRender && !options.visibleRowIds?.has(rowId)
    }

    result.push(detailRow)
  })

  return result
}

export const collectVisibleMasterDetailParentRowIds = (
  renderRows: Iterable<{ row: any }>
): Set<string | number> => {
  const next = new Set<string | number>()
  for (const item of renderRows) {
    if (item?.row?.__kind === 'detail') {
      next.add(item.row.__detailParentId)
    }
  }
  return next
}

export const updateMasterDetailExpandedRowIdSet = (
  expandedRowIds: Set<string | number>,
  rowId: string | number,
  expanded: boolean
): Set<string | number> => {
  const next = new Set(expandedRowIds)
  if (expanded) {
    next.add(rowId)
  } else {
    next.delete(rowId)
  }
  return next
}

export const canRenderMasterDetailToggle = (
  row: any,
  enabled: boolean,
  isExcludedRow: (row: any) => boolean
): boolean => {
  return enabled && !isExcludedRow(row)
}

export const getMasterDetailCellValue = (
  row: any,
  column: MasterDetailColumnDef
): any => {
  if (row?.__detailDeferred) {
    return ''
  }

  const detail = row?.__detailData
  const parentRow = row?.__detailParentRow
  const value = detail?.[column.field]
  if (column.formatter) {
    return column.formatter(value, detail, parentRow)
  }

  return value ?? ''
}

export const getMasterDetailJson = (row: any): string => {
  if (row?.__detailDeferred) {
    return ''
  }

  try {
    return JSON.stringify(row?.__detailData ?? {}, null, 2)
  } catch {
    return ''
  }
}
