import { describe, expect, it } from 'vitest'
import {
  buildGridHeaderViewportStyle,
  buildGridRootStyle,
  buildGridTableSizeStyle,
  createGridViewportStabilityState,
  getGridEffectiveVirtualContentHeight,
  getGridLogicalVirtualScrollTop,
  getGridViewportRowEndIndex,
  getGridViewportRowStartIndex,
  getGridVirtualContentHeight,
  getGridVirtualEndIndex,
  getGridVirtualPaddingBottom,
  getGridVirtualPaddingTop,
  getGridVirtualRowCount,
  getGridVirtualScrollableHeight,
  getGridVirtualStartIndex,
  getGridVirtualVisibleCount,
  isGridVirtualizationEnabled,
  isGridVirtualScrollNearBottom,
  isGridVirtualScrollNearTop,
  normalizeGridRowHeight,
  resolveStableGridViewportMetrics,
  splitGridVirtualSpacerHeight
} from './virtualScroll'

describe('virtual scroll', () => {
  it('builds root and header viewport styles without DOM access', () => {
    expect(buildGridRootStyle(420, 36)).toEqual({
      height: '420px',
      '--zan-grid-row-height': '36px'
    })
    expect(buildGridRootStyle('60vh', 42)).toEqual({
      height: '60vh',
      '--zan-grid-row-height': '42px'
    })
    expect(buildGridHeaderViewportStyle(0)).toEqual({
      '--zan-grid-header-end-cover-width': '0px'
    })
    expect(buildGridHeaderViewportStyle(12.4)).toEqual({
      '--zan-grid-header-end-cover-width': '12px',
      paddingRight: '12px',
      boxSizing: 'border-box'
    })
  })

  it('normalizes configured row height defensively', () => {
    expect(normalizeGridRowHeight(36.6, 36)).toBe(37)
    expect(normalizeGridRowHeight(19, 36)).toBe(36)
    expect(normalizeGridRowHeight('bad', 42)).toBe(42)
    expect(normalizeGridRowHeight('bad', 0)).toBe(36)
  })

  it('resolves visible count and content heights', () => {
    expect(getGridVirtualVisibleCount(100, 30, 8)).toBe(12)
    expect(getGridVirtualContentHeight(false, 100, 30)).toBe(0)
    expect(getGridVirtualContentHeight(true, 100, 30)).toBe(3000)
    expect(getGridVirtualContentHeight(true, -1, 30)).toBe(0)
    expect(getGridEffectiveVirtualContentHeight(false, 3000, 1000)).toBe(0)
    expect(getGridEffectiveVirtualContentHeight(true, 3000, 1000)).toBe(1000)
    expect(getGridVirtualScrollableHeight(false, 3000, 100)).toBe(0)
    expect(getGridVirtualScrollableHeight(true, 3000, 100)).toBe(2900)
  })

  it('selects virtual row count from the active row model', () => {
    expect(getGridVirtualRowCount('server', 1000.5, 25)).toBe(1001)
    expect(getGridVirtualRowCount('server', -1, 25)).toBe(0)
    expect(getGridVirtualRowCount('client', 1000, 25.4)).toBe(25)
    expect(getGridVirtualRowCount(undefined, 1000, Number.NaN)).toBe(0)
  })

  it('resolves row virtualization enablement', () => {
    expect(isGridVirtualizationEnabled({
      rowModelType: 'server',
      masterDetail: true,
      paginationEnabled: true,
      rowCount: 0
    })).toBe(true)
    expect(isGridVirtualizationEnabled({
      rowModelType: 'client',
      masterDetail: true,
      paginationEnabled: false,
      rowCount: 1000
    })).toBe(false)
    expect(isGridVirtualizationEnabled({
      rowModelType: 'client',
      masterDetail: false,
      paginationEnabled: true,
      rowCount: 1000
    })).toBe(false)
    expect(isGridVirtualizationEnabled({
      rowModelType: 'client',
      masterDetail: false,
      paginationEnabled: false,
      rowCount: 120
    })).toBe(false)
    expect(isGridVirtualizationEnabled({
      rowModelType: 'client',
      masterDetail: false,
      paginationEnabled: false,
      rowCount: 121
    })).toBe(true)
  })

  it('maps effective scroll top to logical scroll top with snap edges', () => {
    const base = {
      enabled: true,
      virtualScrollTop: 250,
      logicalScrollableHeight: 9000,
      effectiveScrollableHeight: 900,
      rowHeight: 30,
      topSnapRows: 2,
      bottomSnapRows: 2
    }

    expect(getGridLogicalVirtualScrollTop(base)).toBe(2500)
    expect(getGridLogicalVirtualScrollTop({ ...base, enabled: false })).toBe(250)
    expect(getGridLogicalVirtualScrollTop({ ...base, virtualScrollTop: 60 })).toBe(0)
    expect(getGridLogicalVirtualScrollTop({ ...base, virtualScrollTop: 850 })).toBe(9000)
    expect(getGridLogicalVirtualScrollTop({ ...base, logicalScrollableHeight: 0 })).toBe(0)
  })

  it('detects virtual scroll edges without DOM side effects', () => {
    expect(isGridVirtualScrollNearBottom({
      enabled: true,
      virtualScrollTop: 870,
      logicalVirtualScrollTop: 4000,
      logicalScrollableHeight: 9000,
      rowHeight: 30,
      snapRows: 2,
      logicalEdgeRows: 8,
      domScrollableHeight: 900
    })).toBe(true)

    expect(isGridVirtualScrollNearBottom({
      enabled: true,
      virtualScrollTop: 200,
      logicalVirtualScrollTop: 8780,
      logicalScrollableHeight: 9000,
      rowHeight: 30,
      snapRows: 2,
      logicalEdgeRows: 8
    })).toBe(true)

    expect(isGridVirtualScrollNearTop({
      enabled: true,
      virtualScrollTop: 60,
      logicalVirtualScrollTop: 500,
      logicalScrollableHeight: 9000,
      rowHeight: 30,
      snapRows: 2,
      logicalEdgeRows: 8,
      hasDomElement: true
    })).toBe(true)

    expect(isGridVirtualScrollNearTop({
      enabled: true,
      virtualScrollTop: 600,
      logicalVirtualScrollTop: 240,
      logicalScrollableHeight: 9000,
      rowHeight: 30,
      snapRows: 2,
      logicalEdgeRows: 8
    })).toBe(true)

    expect(isGridVirtualScrollNearTop({
      enabled: false,
      virtualScrollTop: 0,
      logicalVirtualScrollTop: 0,
      logicalScrollableHeight: 0,
      rowHeight: 30,
      snapRows: 2,
      logicalEdgeRows: 8
    })).toBe(false)
  })

  it('resolves client and server row windows', () => {
    const base = {
      enabled: true,
      server: false,
      nearTop: false,
      nearBottom: false,
      maxRows: 1000,
      visibleCount: 20,
      logicalVirtualScrollTop: 600,
      rowHeight: 30,
      bufferRows: 8
    }
    const start = getGridVirtualStartIndex(base)
    expect(start).toBe(16)
    expect(getGridVirtualEndIndex({ ...base, virtualStartIndex: start })).toBe(36)

    expect(getGridVirtualStartIndex({ ...base, server: true, nearTop: true })).toBe(0)
    expect(getGridVirtualEndIndex({ ...base, server: true, nearTop: true, virtualStartIndex: 0 })).toBe(20)
    expect(getGridVirtualStartIndex({ ...base, server: true, nearBottom: true })).toBe(980)
    expect(getGridVirtualEndIndex({ ...base, server: true, nearBottom: true, virtualStartIndex: 980 })).toBe(1000)
    expect(getGridVirtualEndIndex({ ...base, enabled: false, virtualStartIndex: 0 })).toBe(1000)
  })

  it('resolves viewport row window', () => {
    const start = getGridViewportRowStartIndex(true, 620, 30)
    expect(start).toBe(20)
    expect(getGridViewportRowStartIndex(false, 620, 30)).toBe(0)
    expect(getGridViewportRowEndIndex({
      enabled: true,
      maxRows: 100,
      rowHeight: 30,
      viewportHeight: 95,
      viewportRowStartIndex: start
    })).toBe(25)
    expect(getGridViewportRowEndIndex({
      enabled: false,
      maxRows: 100,
      rowHeight: 30,
      viewportHeight: 95,
      viewportRowStartIndex: start
    })).toBe(100)
  })

  it('maps logical padding to effective padding', () => {
    expect(getGridVirtualPaddingTop({
      enabled: true,
      server: false,
      nearTop: false,
      nearBottom: false,
      virtualStartIndex: 10,
      virtualEndIndex: 30,
      logicalScrollableHeight: 9000,
      effectiveScrollableHeight: 900,
      effectiveContentHeight: 1000,
      rowHeight: 30
    })).toBe(30)

    expect(getGridVirtualPaddingTop({
      enabled: true,
      server: true,
      nearTop: false,
      nearBottom: true,
      virtualStartIndex: 80,
      virtualEndIndex: 100,
      logicalScrollableHeight: 9000,
      effectiveScrollableHeight: 900,
      effectiveContentHeight: 1000,
      rowHeight: 30
    })).toBe(400)

    expect(getGridVirtualPaddingBottom({
      enabled: true,
      server: false,
      nearBottom: false,
      virtualStartIndex: 10,
      virtualEndIndex: 30,
      virtualPaddingTop: 30,
      effectiveContentHeight: 1000,
      rowHeight: 30
    })).toBe(370)

    expect(getGridVirtualPaddingBottom({
      enabled: true,
      server: true,
      nearBottom: true,
      virtualStartIndex: 80,
      virtualEndIndex: 100,
      virtualPaddingTop: 400,
      effectiveContentHeight: 1000,
      rowHeight: 30
    })).toBe(0)
  })

  it('splits spacer height into bounded chunks', () => {
    expect(splitGridVirtualSpacerHeight(0, 250)).toEqual([])
    expect(splitGridVirtualSpacerHeight(-10, 250)).toEqual([])
    expect(splitGridVirtualSpacerHeight(625, 250)).toEqual([250, 250, 125])
    expect(splitGridVirtualSpacerHeight(10.6, 250)).toEqual([11])
  })

  it('prevents subpixel clientWidth rounding upward and breaks boundary scrollbar oscillation', () => {
    const state = createGridViewportStabilityState()

    // Subpixel fractional width at 125%/150% DPI: rectWidth=1161.6 rounds offsetWidth/clientWidth up to 1162
    const fractional = resolveStableGridViewportMetrics({
      clientWidth: 1162,
      clientHeight: 260,
      offsetWidth: 1162,
      offsetHeight: 260,
      scrollHeight: 256,
      rectWidth: 1161.6,
      layoutKey: '900:7:36'
    }, state)
    expect(fractional.clientWidth).toBe(1161)
    expect(fractional.verticalScrollbarWidth).toBe(0)
    expect(fractional.stabilized).toBe(false)

    // Simulate boundary oscillation on identical outer box & layoutKey: 1000 -> 985 -> 1000 -> 985
    const oscState = createGridViewportStabilityState()
    const m1 = resolveStableGridViewportMetrics({
      clientWidth: 1000,
      clientHeight: 265,
      offsetWidth: 1000,
      offsetHeight: 265,
      scrollHeight: 259,
      rectWidth: 1000,
      layoutKey: '992:7:36'
    }, oscState)
    expect(m1.clientWidth).toBe(1000)
    expect(m1.stabilized).toBe(false)

    const m2 = resolveStableGridViewportMetrics({
      clientWidth: 985,
      clientHeight: 250,
      offsetWidth: 1000,
      offsetHeight: 265,
      scrollHeight: 259,
      rectWidth: 1000,
      layoutKey: '992:7:36'
    }, oscState)
    expect(m2.clientWidth).toBe(985)
    expect(m2.stabilized).toBe(false)

    // Third flip back to 1000 triggers conservative lock (985px + 15px scrollbar)
    const m3 = resolveStableGridViewportMetrics({
      clientWidth: 1000,
      clientHeight: 265,
      offsetWidth: 1000,
      offsetHeight: 265,
      scrollHeight: 259,
      rectWidth: 1000,
      layoutKey: '992:7:36'
    }, oscState)
    expect(m3.clientWidth).toBe(985)
    expect(m3.verticalScrollbarWidth).toBe(15)
    expect(m3.stabilized).toBe(true)

    // Outer resize resets the lock cleanly
    const resized = resolveStableGridViewportMetrics({
      clientWidth: 1200,
      clientHeight: 400,
      offsetWidth: 1200,
      offsetHeight: 400,
      scrollHeight: 259,
      rectWidth: 1200,
      layoutKey: '992:7:36'
    }, oscState)
    expect(resized.clientWidth).toBe(1200)
    expect(resized.verticalScrollbarWidth).toBe(0)
    expect(resized.stabilized).toBe(false)
  })

  it('uses fluid 100% table width in auto-fill mode to avoid 1-frame horizontal overflow', () => {
    expect(buildGridTableSizeStyle(1000, 720, 1000)).toEqual({
      width: '100%',
      minWidth: '720px'
    })
    expect(buildGridTableSizeStyle(1480, 1480, 1000)).toEqual({
      width: '1480px',
      minWidth: '1480px'
    })
  })
})
