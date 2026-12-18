import { describe, expect, it } from 'vitest'
import {
  buildGridToolbarExportButtons,
  buildGridToolbarPanelButtons,
  canOpenGridSidePanel,
  getGridFindStatusText,
  getGridSidePanelTitle,
  isGridStatusBarVisible,
  isGridStatusPanelVisible,
  reconcileGridSideBarRuntimeState,
  resolveGridSideBarConfig,
  resolveGridSideBarToggleState,
  resolveGridStatusBarConfig,
  resolveGridToolbarConfig
} from './gridToolbar'

describe('grid toolbar config', () => {
  it('uses compact enterprise toolbar defaults', () => {
    expect(resolveGridToolbarConfig(undefined)).toEqual({
      enabled: true,
      panels: ['columns', 'filters', 'groups', 'aggregates'],
      exports: ['csv', 'excel'],
      compact: true
    })
  })

  it('can disable toolbar and filter invalid configured items', () => {
    expect(resolveGridToolbarConfig({
      enabled: false,
      panels: ['columns', 'unknown' as any, 'columns'],
      exports: ['excel', 'unknown' as any],
      compact: false
    })).toEqual({
      enabled: false,
      panels: ['columns'],
      exports: ['excel'],
      compact: false
    })
  })

  it('keeps an explicitly empty sidebar panel list empty', () => {
    expect(resolveGridSideBarConfig({
      panels: [],
      defaultPanel: 'filters'
    })).toEqual({
      enabled: true,
      panels: [],
      defaultPanel: null
    })
  })

  it('normalizes sidebar default panel to the first allowed panel', () => {
    expect(resolveGridSideBarConfig({
      panels: ['filters', 'columns'],
      defaultPanel: 'groups'
    })).toEqual({
      enabled: true,
      panels: ['filters', 'columns'],
      defaultPanel: 'filters'
    })
  })

  it('can disable selected status bar panels', () => {
    expect(resolveGridStatusBarConfig({
      panels: ['selectedRows', 'unknown' as any, 'selectedRows']
    })).toEqual({
      enabled: true,
      panels: ['selectedRows']
    })
  })

  it('hides the status bar by default and keeps explicit defaults available', () => {
    expect(resolveGridStatusBarConfig(undefined)).toEqual({
      enabled: false,
      panels: ['rowCount', 'selectedRows', 'page', 'numericSummary']
    })

    expect(resolveGridStatusBarConfig(true)).toEqual({
      enabled: true,
      panels: ['rowCount', 'selectedRows', 'page', 'numericSummary']
    })
  })

  it('builds toolbar buttons only for enabled side panels', () => {
    const toolbar = resolveGridToolbarConfig({
      panels: ['columns', 'filters', 'groups'],
      exports: ['excel']
    })
    const sideBar = resolveGridSideBarConfig({
      panels: ['columns', 'groups']
    })

    expect(canOpenGridSidePanel(sideBar, 'filters')).toBe(false)
    expect(buildGridToolbarPanelButtons(toolbar, sideBar)).toEqual([
      { key: 'columns', label: '列', testId: 'toolbar-toggle-columns' },
      { key: 'groups', label: '分组', testId: 'toolbar-toggle-groups' }
    ])
    expect(buildGridToolbarExportButtons(toolbar)).toEqual([
      { key: 'excel', label: 'Excel' }
    ])
  })

  it('resolves sidebar panel titles with the filter fallback', () => {
    expect(getGridSidePanelTitle('columns')).toBe('列')
    expect(getGridSidePanelTitle('groups')).toBe('分组')
    expect(getGridSidePanelTitle('aggregates')).toBe('聚合')
    expect(getGridSidePanelTitle('filters')).toBe('筛选')
    expect(getGridSidePanelTitle(null)).toBe('筛选')
  })

  it('resolves find status text', () => {
    expect(getGridFindStatusText('', 4, 1)).toBe('')
    expect(getGridFindStatusText('abc', 0, -1)).toBe('0 / 0')
    expect(getGridFindStatusText('abc', 3, -1)).toBe('0 / 3')
    expect(getGridFindStatusText('abc', 3, 1)).toBe('2 / 3')
  })

  it('checks status bar visibility from resolved config', () => {
    const hidden = resolveGridStatusBarConfig({ panels: [] })
    const visible = resolveGridStatusBarConfig({ panels: ['rowCount'] })

    expect(isGridStatusBarVisible(hidden)).toBe(false)
    expect(isGridStatusPanelVisible(hidden, 'rowCount')).toBe(false)
    expect(isGridStatusBarVisible(visible)).toBe(true)
    expect(isGridStatusPanelVisible(visible, 'rowCount')).toBe(true)
    expect(isGridStatusPanelVisible(visible, 'selectedRows')).toBe(false)
  })

  it('reconciles sidebar runtime state when config changes', () => {
    expect(reconcileGridSideBarRuntimeState(
      resolveGridSideBarConfig(false),
      { visible: true, activePanel: 'filters' }
    )).toEqual({ visible: false, activePanel: 'columns' })

    expect(reconcileGridSideBarRuntimeState(
      resolveGridSideBarConfig({ panels: ['groups'] }),
      { visible: true, activePanel: 'filters' }
    )).toEqual({ visible: false, activePanel: 'groups' })

    expect(reconcileGridSideBarRuntimeState(
      resolveGridSideBarConfig({ panels: ['filters', 'columns'] }),
      { visible: true, activePanel: 'filters' }
    )).toEqual({ visible: true, activePanel: 'filters' })
  })

  it('resolves sidebar toggle state without component-local branching', () => {
    const config = resolveGridSideBarConfig({ panels: ['columns', 'filters'] })

    expect(resolveGridSideBarToggleState({
      config,
      panel: 'groups',
      visible: true,
      activePanel: 'columns'
    })).toEqual({ visible: false, activePanel: 'columns' })

    expect(resolveGridSideBarToggleState({
      config,
      panel: 'columns',
      visible: true,
      activePanel: 'columns'
    })).toEqual({ visible: false, activePanel: 'columns' })

    expect(resolveGridSideBarToggleState({
      config,
      panel: 'filters',
      visible: false,
      activePanel: 'columns'
    })).toEqual({ visible: true, activePanel: 'filters' })
  })
})
