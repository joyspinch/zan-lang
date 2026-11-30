export type GridPaginationRowModelType = 'client' | 'server'
export type GridPaginationPageItem = number | 'ellipsis'

const toFiniteGridPageSize = (value: unknown): number | null => {
  const normalized = Math.max(1, Math.round(Number(value)))
  return Number.isFinite(normalized) ? normalized : null
}

export const normalizeGridPageSize = (value: unknown, fallback = 50): number => {
  const normalized = toFiniteGridPageSize(value)
  if (normalized !== null) {
    return normalized
  }

  const fallbackValue = toFiniteGridPageSize(fallback)
  return fallbackValue ?? 50
}

export const normalizeGridPageSizeOptions = (
  options?: number[],
  selectedPageSize = 50
): number[] => {
  const normalized = new Set<number>()
  const sourceOptions = Array.isArray(options) && options.length > 0 ? options : [50, 100, 200]

  sourceOptions.forEach(option => {
    const value = toFiniteGridPageSize(option)
    if (value !== null) {
      normalized.add(value)
    }
  })

  normalized.add(normalizeGridPageSize(selectedPageSize))

  return [...normalized].sort((left, right) => left - right)
}

export const getGridTotalPages = (
  rowModelType: GridPaginationRowModelType,
  paginationEnabled: boolean,
  rowCount: number,
  pageSize: number
): number => {
  if (rowModelType === 'server' || !paginationEnabled) {
    return 1
  }

  const normalizedRowCount = Math.max(0, Math.round(Number(rowCount) || 0))
  const normalizedPageSize = normalizeGridPageSize(pageSize)
  return Math.max(1, Math.ceil(normalizedRowCount / normalizedPageSize))
}

export const getGridPaginationTotalRows = (
  rowModelType: GridPaginationRowModelType,
  serverRowCount: number,
  processedRowCount: number
): number => {
  const sourceCount = rowModelType === 'server' ? serverRowCount : processedRowCount
  return Math.max(0, Math.round(Number(sourceCount) || 0))
}

export const getGridPagedRows = <T>(
  rowModelType: GridPaginationRowModelType,
  rows: T[],
  paginationEnabled: boolean,
  currentPage: number,
  pageSize: number
): T[] => {
  if (rowModelType === 'server') {
    return []
  }
  if (!paginationEnabled) {
    return rows
  }

  const normalizedPage = Math.max(1, Math.round(Number(currentPage) || 1))
  const normalizedPageSize = normalizeGridPageSize(pageSize)
  const start = (normalizedPage - 1) * normalizedPageSize
  const end = start + normalizedPageSize
  return rows.slice(start, end)
}

export const clampGridCurrentPage = (currentPage: number, totalPages: number): number => {
  const normalizedTotalPages = Math.max(1, Math.round(Number(totalPages) || 1))
  const normalizedCurrentPage = Math.max(1, Math.round(Number(currentPage) || 1))
  return Math.min(normalizedCurrentPage, normalizedTotalPages)
}

export const buildGridPaginationPageItems = (
  currentPage: number,
  totalPages: number,
  siblingCount = 1,
  boundaryCount = 1
): GridPaginationPageItem[] => {
  const normalizedTotalPages = Math.max(1, Math.round(Number(totalPages) || 1))
  const normalizedCurrentPage = clampGridCurrentPage(currentPage, normalizedTotalPages)
  const normalizedSiblingCount = Math.max(0, Math.round(Number(siblingCount) || 0))
  const normalizedBoundaryCount = Math.max(1, Math.round(Number(boundaryCount) || 1))
  const allPageCount = normalizedBoundaryCount * 2 + normalizedSiblingCount * 2 + 3

  if (normalizedTotalPages <= allPageCount) {
    return Array.from({ length: normalizedTotalPages }, (_, index) => index + 1)
  }

  const startPages = Array.from(
    { length: Math.min(normalizedBoundaryCount, normalizedTotalPages) },
    (_, index) => index + 1
  )
  const endStart = Math.max(normalizedTotalPages - normalizedBoundaryCount + 1, normalizedBoundaryCount + 1)
  const endPages = Array.from(
    { length: normalizedTotalPages - endStart + 1 },
    (_, index) => endStart + index
  )
  const siblingsStart = Math.max(
    Math.min(
      normalizedCurrentPage - normalizedSiblingCount,
      normalizedTotalPages - normalizedBoundaryCount - normalizedSiblingCount * 2 - 1
    ),
    normalizedBoundaryCount + 2
  )
  const siblingsEnd = Math.min(
    Math.max(
      normalizedCurrentPage + normalizedSiblingCount,
      normalizedBoundaryCount + normalizedSiblingCount * 2 + 2
    ),
    endStart - 2
  )
  const items: GridPaginationPageItem[] = [...startPages]

  if (siblingsStart > normalizedBoundaryCount + 2) {
    items.push('ellipsis')
  } else {
    items.push(normalizedBoundaryCount + 1)
  }

  for (let page = siblingsStart; page <= siblingsEnd; page += 1) {
    items.push(page)
  }

  if (siblingsEnd < endStart - 2) {
    items.push('ellipsis')
  } else {
    items.push(endStart - 1)
  }

  endPages.forEach(page => items.push(page))

  return items.filter((item, index, source) => {
    if (item === 'ellipsis') {
      return source[index - 1] !== 'ellipsis' && source[index + 1] !== 'ellipsis'
    }
    return item >= 1 && item <= normalizedTotalPages && source.indexOf(item) === index
  })
}
