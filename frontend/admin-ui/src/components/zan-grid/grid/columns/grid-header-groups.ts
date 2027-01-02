import type { ColumnDef, HeaderGroupExportCell } from '../types'

import type { GridVirtualRenderColumnItem } from './column-sizing'
export type { GridVirtualRenderColumnItem } from './column-sizing'

export interface GridHeaderGroupCell {
  key: string
  label: string
  colSpan: number
  width: number
  isSpacer: boolean
  pinned: 'left' | 'right' | null
  firstField?: string
  lastField?: string
}

export const getGridHeaderGroupPath = (column: ColumnDef): string[] => {
  const raw = column.headerGroup
  if (Array.isArray(raw)) {
    return raw
      .map(item => String(item ?? '').trim())
      .filter(item => item.length > 0)
  }

  if (typeof raw === 'string') {
    return raw
      .split('/')
      .map(item => item.trim())
      .filter(item => item.length > 0)
  }

  return []
}

export const getGridHeaderGroupDepth = (columns: ColumnDef[]): number => {
  return columns.reduce((maxDepth, column) => {
    return Math.max(maxDepth, getGridHeaderGroupPath(column).length)
  }, 0)
}

export const buildGridHeaderGroupRows = (
  renderColumns: GridVirtualRenderColumnItem[],
  groupDepth?: number
): GridHeaderGroupCell[][] => {
  const depth = typeof groupDepth === 'number'
    ? Math.max(0, groupDepth)
    : getGridHeaderGroupDepth(
      renderColumns
        .map(item => item.column)
        .filter((column): column is ColumnDef => !!column)
    )
  if (depth <= 0) {
    return []
  }

  const rows: GridHeaderGroupCell[][] = []

  for (let level = 0; level < depth; level += 1) {
    const rowCells: GridHeaderGroupCell[] = []
    let currentCell: GridHeaderGroupCell | null = null
    let currentMergeKey = ''

    renderColumns.forEach((item, itemIndex) => {
      const column = item.column
      const label = column ? (getGridHeaderGroupPath(column)[level] || '') : ''
      const pinned: 'left' | 'right' | null = column
        ? (column.pinned === 'left' || column.pinned === 'right' ? column.pinned : null)
        : null
      const isSpacer = !column
      const mergeKey = `${label}__${pinned || 'center'}__${isSpacer ? 'spacer' : 'column'}`

      if (currentCell && mergeKey === currentMergeKey) {
        currentCell.colSpan += 1
        currentCell.width += item.width
        if (column) {
          currentCell.lastField = column.field
        }
        return
      }

      currentMergeKey = mergeKey
      currentCell = {
        key: `group_${level}_${itemIndex}_${mergeKey}`,
        label,
        colSpan: 1,
        width: item.width,
        isSpacer,
        pinned,
        firstField: column ? column.field : undefined,
        lastField: column ? column.field : undefined
      }
      rowCells.push(currentCell)
    })

    rows.push(rowCells)
  }

  return rows
}

export const buildGridHeaderGroupExportRows = (
  columns: ColumnDef[]
): HeaderGroupExportCell[][] => {
  const depth = getGridHeaderGroupDepth(columns)
  if (depth <= 0) {
    return []
  }

  const rows: HeaderGroupExportCell[][] = []
  for (let level = 0; level < depth; level += 1) {
    const rowCells: HeaderGroupExportCell[] = []
    let currentCell: HeaderGroupExportCell | null = null
    let currentLabel = ''

    columns.forEach((column) => {
      const label = getGridHeaderGroupPath(column)[level] || ''
      if (currentCell && label === currentLabel) {
        currentCell.colSpan += 1
        return
      }
      currentLabel = label
      currentCell = {
        label,
        colSpan: 1
      }
      rowCells.push(currentCell)
    })

    rows.push(rowCells)
  }

  return rows
}
