import type { ColumnDef, GridFindMatch } from '../types'

export interface GridFindRowEntry {
  row: any
  rowId: string | number
  sourceIndex?: number | null
}

export type GridFindMatchEntry = GridFindMatch & { sourceIndex?: number | null }

export interface BuildGridClientFindRowEntriesInput {
  rows: any[]
  getRowId: (row: any, index: number) => string | number
  isExcludedRow?: (row: any) => boolean
}

export const getGridFindMatchKey = (rowId: string | number, field: string): string => {
  return `${String(rowId)}::${field}`
}

export const buildGridFindMatches = (
  text: string,
  rows: GridFindRowEntry[],
  columns: ColumnDef[]
): GridFindMatchEntry[] => {
  const normalized = String(text ?? '').trim().toLowerCase()
  if (!normalized) {
    return []
  }

  const matches: GridFindMatchEntry[] = []
  rows.forEach(({ row, rowId, sourceIndex }) => {
    columns.forEach((column) => {
      const value = row?.[column.field]
      if (String(value ?? '').toLowerCase().includes(normalized)) {
        matches.push({ rowId, field: column.field, sourceIndex })
      }
    })
  })
  return matches
}

export const buildGridClientFindRowEntries = (
  input: BuildGridClientFindRowEntriesInput
): GridFindRowEntry[] => {
  return input.rows
    .filter(row => !input.isExcludedRow?.(row))
    .map((row, rowIndex) => ({
      row,
      rowId: input.getRowId(row, rowIndex),
      sourceIndex: rowIndex
    }))
}

export const getNextGridFindIndex = (
  currentIndex: number,
  matchCount: number,
  direction: 1 | -1
): number => {
  const total = Math.max(0, Math.round(Number(matchCount) || 0))
  if (total === 0) {
    return -1
  }

  if (currentIndex < 0 || currentIndex >= total) {
    return direction === 1 ? 0 : total - 1
  }

  return (currentIndex + direction + total) % total
}

export const buildGridFindMatchKeySet = (
  matches: GridFindMatchEntry[]
): Set<string> => {
  return new Set(matches.map(item => getGridFindMatchKey(item.rowId, item.field)))
}

export const getActiveGridFindMatchKey = (
  match: GridFindMatchEntry | null | undefined
): string => {
  if (!match) {
    return ''
  }
  return getGridFindMatchKey(match.rowId, match.field)
}
