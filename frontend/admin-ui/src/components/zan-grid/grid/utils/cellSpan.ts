import type { CellSpanParams, ColumnDef } from '../types'

export interface ResolvedCellSpan {
  rowSpan: number
  colSpan: number
  hidden: boolean
}

export interface CellSpanRowItem {
  row: any
  rowId: string | number
  rowKey: string
  sourceIndex: number
}

export interface CellSpanColumnItem {
  key: string
  column?: ColumnDef | null
}

export interface BuildVisibleCellSpanMapOptions {
  isSpannableRow?: (row: any) => boolean
}

export const getCellSpanMapKey = (rowKey: string, field: string): string => {
  return `${rowKey}\u0000${field}`
}

const getPinnedZone = (column: ColumnDef): 'left' | 'center' | 'right' => {
  if (column.pinned === 'left') {
    return 'left'
  }
  if (column.pinned === 'right') {
    return 'right'
  }
  return 'center'
}

const normalizeSpanCount = (raw: unknown): number => {
  const num = typeof raw === 'number' ? Math.floor(raw) : 1
  if (!Number.isFinite(num) || num <= 1) {
    return 1
  }
  return num
}

export const hasAnyColumnCellSpan = (columns: ColumnDef[]): boolean => {
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i]
    if (typeof col.colSpan === 'function' || typeof col.rowSpan === 'function') {
      return true
    }
  }
  return false
}

/**
 * Computes cell merge metadata for the currently visible row/column slice.
 * Returns null immediately when no column defines colSpan or rowSpan (zero overhead fast path).
 * Spans never cross pinned zones (left/center/right), spacer columns, or non-data rows.
 */
export const buildVisibleCellSpanMap = (
  rows: CellSpanRowItem[],
  columnItems: CellSpanColumnItem[],
  options?: BuildVisibleCellSpanMapOptions
): Map<string, ResolvedCellSpan> | null => {
  if (!rows.length || !columnItems.length) {
    return null
  }

  let hasSpanCallback = false
  for (let c = 0; c < columnItems.length; c += 1) {
    const col = columnItems[c].column
    if (col && (typeof col.colSpan === 'function' || typeof col.rowSpan === 'function')) {
      hasSpanCallback = true
      break
    }
  }
  if (!hasSpanCallback) {
    return null
  }

  const isSpannableRow = options?.isSpannableRow
  const rowSpannableFlags = new Array<boolean>(rows.length)
  for (let r = 0; r < rows.length; r += 1) {
    rowSpannableFlags[r] = isSpannableRow ? isSpannableRow(rows[r].row) : true
  }

  const map = new Map<string, ResolvedCellSpan>()
  const occupied = new Set<string>()
  const cellPosKey = (r: number, c: number) => `${r}:${c}`

  for (let r = 0; r < rows.length; r += 1) {
    if (!rowSpannableFlags[r]) {
      continue
    }
    const rowItem = rows[r]

    for (let c = 0; c < columnItems.length; c += 1) {
      const col = columnItems[c].column
      if (!col) {
        continue
      }

      const posKey = cellPosKey(r, c)
      if (occupied.has(posKey)) {
        map.set(getCellSpanMapKey(rowItem.rowKey, col.field), {
          rowSpan: 1,
          colSpan: 1,
          hidden: true
        })
        continue
      }

      const hasColFn = typeof col.colSpan === 'function'
      const hasRowFn = typeof col.rowSpan === 'function'
      if (!hasColFn && !hasRowFn) {
        continue
      }

      const params: CellSpanParams = {
        value: rowItem.row ? rowItem.row[col.field] : undefined,
        row: rowItem.row,
        column: col,
        rowId: rowItem.rowId,
        rowIndex: rowItem.sourceIndex,
        colIndex: c
      }

      const requestedColSpan = hasColFn ? normalizeSpanCount(col.colSpan!(params)) : 1
      const requestedRowSpan = hasRowFn ? normalizeSpanCount(col.rowSpan!(params)) : 1
      if (requestedColSpan <= 1 && requestedRowSpan <= 1) {
        continue
      }

      const zone = getPinnedZone(col)

      // Clamp colSpan within the same pinned zone and uninterrupted by spacers or already-occupied cells.
      let maxCols = 1
      while (maxCols < requestedColSpan && c + maxCols < columnItems.length) {
        const nextCol = columnItems[c + maxCols].column
        if (!nextCol || getPinnedZone(nextCol) !== zone) {
          break
        }
        if (occupied.has(cellPosKey(r, c + maxCols))) {
          break
        }
        maxCols += 1
      }

      // Clamp rowSpan within contiguous spannable rows and unobstructed columns across [c, c + maxCols).
      let maxRows = 1
      while (maxRows < requestedRowSpan && r + maxRows < rows.length) {
        if (!rowSpannableFlags[r + maxRows]) {
          break
        }
        let blocked = false
        for (let dc = 0; dc < maxCols; dc += 1) {
          if (occupied.has(cellPosKey(r + maxRows, c + dc))) {
            blocked = true
            break
          }
        }
        if (blocked) {
          break
        }
        maxRows += 1
      }

      if (maxCols <= 1 && maxRows <= 1) {
        continue
      }

      map.set(getCellSpanMapKey(rowItem.rowKey, col.field), {
        rowSpan: maxRows,
        colSpan: maxCols,
        hidden: false
      })

      for (let dr = 0; dr < maxRows; dr += 1) {
        for (let dc = 0; dc < maxCols; dc += 1) {
          if (dr === 0 && dc === 0) {
            continue
          }
          occupied.add(cellPosKey(r + dr, c + dc))
        }
      }
    }
  }

  return map.size > 0 ? map : null
}
