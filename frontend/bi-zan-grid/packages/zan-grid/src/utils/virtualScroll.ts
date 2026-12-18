export interface GridLogicalVirtualScrollTopInput {
  enabled: boolean
  virtualScrollTop: number
  logicalScrollableHeight: number
  effectiveScrollableHeight: number
  rowHeight: number
  topSnapRows: number
  bottomSnapRows: number
}

export interface GridVirtualScrollEdgeInput {
  enabled: boolean
  virtualScrollTop: number
  logicalVirtualScrollTop: number
  logicalScrollableHeight: number
  rowHeight: number
  snapRows: number
  logicalEdgeRows: number
  domScrollableHeight?: number | null
  hasDomElement?: boolean
}

export interface GridVirtualRowWindowInput {
  enabled: boolean
  server: boolean
  nearTop: boolean
  nearBottom: boolean
  maxRows: number
  visibleCount: number
  logicalVirtualScrollTop: number
  rowHeight: number
  bufferRows: number
}

export interface GridVirtualViewportWindowInput {
  enabled: boolean
  maxRows: number
  rowHeight: number
  viewportHeight: number
}

export interface GridVirtualizationEnabledInput {
  rowModelType?: 'client' | 'server'
  masterDetail?: boolean
  paginationEnabled?: boolean
  rowCount: number
  threshold?: number
}

export interface GridVirtualPaddingTopInput {
  enabled: boolean
  server: boolean
  nearTop: boolean
  nearBottom: boolean
  virtualStartIndex: number
  virtualEndIndex: number
  logicalScrollableHeight: number
  effectiveScrollableHeight: number
  effectiveContentHeight: number
  rowHeight: number
}

export interface GridVirtualPaddingBottomInput {
  enabled: boolean
  server: boolean
  nearBottom: boolean
  virtualStartIndex: number
  virtualEndIndex: number
  virtualPaddingTop: number
  effectiveContentHeight: number
  rowHeight: number
}

export const buildGridRootStyle = (
  height: string | number | undefined,
  rowHeight: number
): Record<string, string> => {
  const normalizedHeight = typeof height === 'number' ? `${height}px` : height
  return {
    height: normalizedHeight || '',
    '--zan-grid-row-height': `${rowHeight}px`
  }
}

export const buildGridHeaderViewportStyle = (
  scrollbarWidth: number
): Record<string, string> => {
  const width = Math.max(0, Math.round(Number(scrollbarWidth) || 0))
  return {
    '--zan-grid-header-end-cover-width': `${width}px`,
    ...(width > 0
      ? {
          paddingRight: `${width}px`,
          boxSizing: 'border-box'
        }
      : {})
  }
}

export const normalizeGridRowHeight = (
  rowHeight: unknown,
  fallbackRowHeight: number
): number => {
  const normalized = Number(rowHeight)
  if (Number.isFinite(normalized) && normalized >= 20) {
    return Math.round(normalized)
  }

  const fallback = Number(fallbackRowHeight)
  return Number.isFinite(fallback) && fallback >= 20
    ? Math.round(fallback)
    : 36
}

export const getGridVirtualVisibleCount = (
  viewportHeight: number,
  rowHeight: number,
  bufferRows: number
): number => {
  return Math.max(1, Math.ceil(viewportHeight / rowHeight) + bufferRows)
}

export const getGridVirtualRowCount = (
  rowModelType: 'client' | 'server' | undefined,
  serverRowCount: number,
  pagedRowCount: number
): number => {
  const sourceCount = rowModelType === 'server' ? serverRowCount : pagedRowCount
  return Math.max(0, Math.round(Number(sourceCount) || 0))
}

export const isGridVirtualizationEnabled = (
  input: GridVirtualizationEnabledInput
): boolean => {
  if (input.rowModelType === 'server') {
    return true
  }
  if (input.masterDetail) {
    return false
  }
  if (input.paginationEnabled) {
    return false
  }

  const threshold = Number.isFinite(Number(input.threshold))
    ? Number(input.threshold)
    : 120
  return Math.max(0, input.rowCount) > threshold
}

export const getGridVirtualContentHeight = (
  enabled: boolean,
  rowCount: number,
  rowHeight: number
): number => {
  if (!enabled) {
    return 0
  }
  return Math.max(0, rowCount) * rowHeight
}

export const getGridEffectiveVirtualContentHeight = (
  enabled: boolean,
  logicalContentHeight: number,
  maxContentHeight: number
): number => {
  if (!enabled) {
    return 0
  }
  return Math.min(logicalContentHeight, maxContentHeight)
}

export const getGridVirtualScrollableHeight = (
  enabled: boolean,
  contentHeight: number,
  viewportHeight: number
): number => {
  if (!enabled) {
    return 0
  }
  return Math.max(0, contentHeight - viewportHeight)
}

export const getGridLogicalVirtualScrollTop = (
  input: GridLogicalVirtualScrollTopInput
): number => {
  if (!input.enabled) {
    return input.virtualScrollTop
  }

  if (input.logicalScrollableHeight <= 0 || input.effectiveScrollableHeight <= 0) {
    return 0
  }

  if (input.virtualScrollTop <= input.rowHeight * input.topSnapRows) {
    return 0
  }

  if (input.effectiveScrollableHeight - input.virtualScrollTop <= input.rowHeight * input.bottomSnapRows) {
    return input.logicalScrollableHeight
  }

  const ratio = Math.max(0, Math.min(1, input.virtualScrollTop / input.effectiveScrollableHeight))
  return ratio * input.logicalScrollableHeight
}

export const getGridEffectiveScrollTopForLogicalTop = (input: {
  enabled: boolean
  logicalScrollTop: number
  logicalScrollableHeight: number
  effectiveScrollableHeight: number
}): number => {
  const clampedLogical = Math.max(0, input.logicalScrollTop)
  if (!input.enabled || input.logicalScrollableHeight <= 0 || input.effectiveScrollableHeight <= 0) {
    return clampedLogical
  }
  if (input.logicalScrollableHeight <= input.effectiveScrollableHeight) {
    return Math.min(clampedLogical, input.effectiveScrollableHeight)
  }
  const ratio = Math.max(0, Math.min(1, clampedLogical / input.logicalScrollableHeight))
  return Math.round(ratio * input.effectiveScrollableHeight)
}

export const isGridVirtualScrollNearBottom = (
  input: GridVirtualScrollEdgeInput
): boolean => {
  if (!input.enabled) {
    return false
  }

  if (
    input.domScrollableHeight !== null
    && input.domScrollableHeight !== undefined
    && input.domScrollableHeight - input.virtualScrollTop <= input.rowHeight * input.snapRows
  ) {
    return true
  }

  if (input.logicalScrollableHeight <= 0) {
    return true
  }

  const logicalRemaining = Math.max(0, input.logicalScrollableHeight - input.logicalVirtualScrollTop)
  return logicalRemaining <= input.rowHeight * input.logicalEdgeRows
}

export const isGridVirtualScrollNearTop = (
  input: GridVirtualScrollEdgeInput
): boolean => {
  if (!input.enabled) {
    return false
  }

  if (input.hasDomElement && input.virtualScrollTop <= input.rowHeight * input.snapRows) {
    return true
  }

  return input.logicalVirtualScrollTop <= input.rowHeight * input.logicalEdgeRows
}

export const getGridVirtualStartIndex = (
  input: GridVirtualRowWindowInput
): number => {
  if (!input.enabled) {
    return 0
  }

  if (input.server && input.nearTop) {
    return 0
  }

  if (input.server && input.nearBottom) {
    return Math.max(0, Math.max(0, input.maxRows) - input.visibleCount)
  }

  return Math.max(
    0,
    Math.floor(input.logicalVirtualScrollTop / input.rowHeight) - Math.floor(input.bufferRows / 2)
  )
}

export const getGridVirtualEndIndex = (
  input: GridVirtualRowWindowInput & { virtualStartIndex: number }
): number => {
  const maxRows = Math.max(0, input.maxRows)
  if (!input.enabled) {
    return maxRows
  }

  if (input.server && input.nearTop) {
    return Math.min(maxRows, input.visibleCount)
  }

  if (input.server && input.nearBottom) {
    return maxRows
  }

  return Math.min(maxRows, input.virtualStartIndex + input.visibleCount)
}

export const getGridViewportRowStartIndex = (
  enabled: boolean,
  logicalVirtualScrollTop: number,
  rowHeight: number
): number => {
  if (!enabled) {
    return 0
  }

  return Math.max(0, Math.floor(logicalVirtualScrollTop / rowHeight))
}

export const getGridViewportRowEndIndex = (
  input: GridVirtualViewportWindowInput & { viewportRowStartIndex: number }
): number => {
  const maxRows = Math.max(0, input.maxRows)
  if (!input.enabled) {
    return maxRows
  }

  const visibleCount = Math.max(1, Math.ceil(input.viewportHeight / input.rowHeight) + 1)
  return Math.min(maxRows, input.viewportRowStartIndex + visibleCount)
}

export const getGridVirtualPaddingTop = (
  input: GridVirtualPaddingTopInput
): number => {
  if (!input.enabled) {
    return 0
  }

  if (input.server && input.nearTop) {
    return 0
  }

  const renderedHeight = Math.max(0, (input.virtualEndIndex - input.virtualStartIndex) * input.rowHeight)
  if (input.server && input.nearBottom) {
    return Math.max(0, Math.round(input.effectiveContentHeight - renderedHeight))
  }

  if (input.logicalScrollableHeight <= 0 || input.effectiveScrollableHeight <= 0) {
    return 0
  }

  const logicalTop = input.virtualStartIndex * input.rowHeight
  const mapped = Math.max(
    0,
    Math.min(input.effectiveScrollableHeight, (logicalTop / input.logicalScrollableHeight) * input.effectiveScrollableHeight)
  )
  return Math.round(mapped)
}

export const getGridVirtualPaddingBottom = (
  input: GridVirtualPaddingBottomInput
): number => {
  if (!input.enabled) {
    return 0
  }

  if (input.server && input.nearBottom) {
    return 0
  }

  const renderedHeight = Math.max(0, (input.virtualEndIndex - input.virtualStartIndex) * input.rowHeight)
  const remaining = Math.max(0, input.effectiveContentHeight - input.virtualPaddingTop - renderedHeight)
  return Math.round(remaining)
}

export const splitGridVirtualSpacerHeight = (
  height: number,
  maxSingleSpacerHeight: number
): number[] => {
  const normalized = Math.max(0, Math.round(Number(height) || 0))
  if (normalized <= 0) {
    return []
  }

  const chunkSize = Math.max(1, Math.round(Number(maxSingleSpacerHeight) || 1))
  const chunks: number[] = []
  let remaining = normalized
  while (remaining > 0) {
    const chunk = Math.min(chunkSize, remaining)
    chunks.push(chunk)
    remaining -= chunk
  }
  return chunks
}

export interface GridViewportMetricsInput {
  clientWidth: number
  clientHeight: number
  offsetWidth: number
  offsetHeight: number
  scrollHeight: number
  rectWidth?: number
  layoutKey?: string
}

export interface GridViewportStabilityState {
  layoutKey: string
  lastClientWidth: number | null
  lastScrollbarWidth: number | null
  toggleCount: number
  locked: boolean
  lockedClientWidth: number
  lockedScrollbarWidth: number
}

export interface GridViewportMetricsResult {
  clientWidth: number
  clientHeight: number
  scrollableHeight: number
  verticalScrollbarWidth: number
  stabilized: boolean
}

export const createGridViewportStabilityState = (): GridViewportStabilityState => ({
  layoutKey: '',
  lastClientWidth: null,
  lastScrollbarWidth: null,
  toggleCount: 0,
  locked: false,
  lockedClientWidth: 0,
  lockedScrollbarWidth: 0
})

export const resolveStableGridViewportMetrics = (
  input: GridViewportMetricsInput,
  state: GridViewportStabilityState
): GridViewportMetricsResult => {
  const rawClientWidth = Math.max(0, Number(input.clientWidth) || 0)
  const rawClientHeight = Math.max(0, Number(input.clientHeight) || 0)
  const rawOffsetWidth = Math.max(0, Number(input.offsetWidth) || 0)
  const rawOffsetHeight = Math.max(0, Number(input.offsetHeight) || 0)
  const rawScrollHeight = Math.max(0, Number(input.scrollHeight) || 0)
  const rawRectWidth = Number(input.rectWidth)

  let safeClientWidth = rawClientWidth
  if (Number.isFinite(rawRectWidth) && rawRectWidth > 0 && rawOffsetWidth > 0) {
    const exactInnerWidth = rawClientWidth + (rawRectWidth - rawOffsetWidth)
    safeClientWidth = Math.max(0, Math.min(rawClientWidth, Math.floor(exactInnerWidth + 1e-6)))
  }

  const rawScrollbarWidth = Math.max(0, rawOffsetWidth - rawClientWidth)
  const scrollableHeight = Math.max(0, rawScrollHeight - rawClientHeight)
  const nextLayoutKey = `${Math.round(rawOffsetWidth)}x${Math.round(rawOffsetHeight)}:${input.layoutKey || ''}`

  if (state.layoutKey !== nextLayoutKey) {
    state.layoutKey = nextLayoutKey
    state.lastClientWidth = safeClientWidth
    state.lastScrollbarWidth = rawScrollbarWidth
    state.toggleCount = 0
    state.locked = false
    state.lockedClientWidth = safeClientWidth
    state.lockedScrollbarWidth = rawScrollbarWidth
    return {
      clientWidth: safeClientWidth,
      clientHeight: rawClientHeight,
      scrollableHeight,
      verticalScrollbarWidth: rawScrollbarWidth,
      stabilized: false
    }
  }

  if (state.locked) {
    return {
      clientWidth: state.lockedClientWidth,
      clientHeight: rawClientHeight,
      scrollableHeight,
      verticalScrollbarWidth: state.lockedScrollbarWidth,
      stabilized: true
    }
  }

  if (state.lastClientWidth !== safeClientWidth || state.lastScrollbarWidth !== rawScrollbarWidth) {
    state.toggleCount += 1
    if (state.toggleCount >= 2) {
      state.locked = true
      state.lockedClientWidth = Math.min(state.lastClientWidth ?? safeClientWidth, safeClientWidth)
      state.lockedScrollbarWidth = Math.max(state.lastScrollbarWidth ?? rawScrollbarWidth, rawScrollbarWidth)
      return {
        clientWidth: state.lockedClientWidth,
        clientHeight: rawClientHeight,
        scrollableHeight,
        verticalScrollbarWidth: state.lockedScrollbarWidth,
        stabilized: true
      }
    }
    state.lastClientWidth = safeClientWidth
    state.lastScrollbarWidth = rawScrollbarWidth
  }

  return {
    clientWidth: safeClientWidth,
    clientHeight: rawClientHeight,
    scrollableHeight,
    verticalScrollbarWidth: rawScrollbarWidth,
    stabilized: false
  }
}

export const buildGridTableSizeStyle = (
  estimatedTotalTableWidth: number,
  baseTotalTableWidth: number,
  bodyClientWidth: number
): Record<string, string> => {
  if (bodyClientWidth > 0 && baseTotalTableWidth > 0 && baseTotalTableWidth <= bodyClientWidth) {
    return {
      width: '100%',
      minWidth: `${baseTotalTableWidth}px`
    }
  }
  return {
    width: `${estimatedTotalTableWidth}px`,
    minWidth: `${estimatedTotalTableWidth}px`
  }
}

