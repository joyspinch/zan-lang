import type {
  GridExportKey,
  GridSideBarConfig,
  GridStatusBarConfig,
  GridStatusPanelKey,
  GridToolbarConfig,
  GridToolPanelKey
} from '../types'

const defaultPanelOrder: GridToolPanelKey[] = ['columns', 'filters', 'groups', 'aggregates']
const defaultExportOrder: GridExportKey[] = ['csv', 'excel']
const defaultStatusPanelOrder: GridStatusPanelKey[] = ['rowCount', 'selectedRows', 'page', 'numericSummary']

const uniqueKnownItems = <T extends string>(items: T[] | undefined, allowed: readonly T[]): T[] => {
  if (!Array.isArray(items)) {
    return [...allowed]
  }

  const allowedSet = new Set<T>(allowed)
  const result: T[] = []
  items.forEach((item) => {
    if (allowedSet.has(item) && !result.includes(item)) {
      result.push(item)
    }
  })
  return result
}

export interface ResolvedGridToolbarConfig {
  enabled: boolean
  panels: GridToolPanelKey[]
  exports: GridExportKey[]
  compact: boolean
}

export interface ResolvedGridSideBarConfig {
  enabled: boolean
  panels: GridToolPanelKey[]
  defaultPanel: GridToolPanelKey | null
}

export interface ResolvedGridStatusBarConfig {
  enabled: boolean
  panels: GridStatusPanelKey[]
}

export interface GridToolbarPanelButton {
  key: GridToolPanelKey
  label: string
  testId: string
}

export interface GridToolbarExportButton {
  key: GridExportKey
  label: string
}

export interface GridSideBarRuntimeState {
  visible: boolean
  activePanel: GridToolPanelKey
}

export interface GridSideBarToggleInput extends GridSideBarRuntimeState {
  config: ResolvedGridSideBarConfig
  panel: GridToolPanelKey
}

export const gridToolPanelLabels: Record<GridToolPanelKey, string> = {
  columns: '列',
  filters: '筛选',
  groups: '分组',
  aggregates: '聚合'
}

export const gridToolPanelTestIds: Record<GridToolPanelKey, string> = {
  columns: 'toolbar-toggle-columns',
  filters: 'toolbar-toggle-filters',
  groups: 'toolbar-toggle-groups',
  aggregates: 'toolbar-toggle-aggregates'
}

export const gridExportLabels: Record<GridExportKey, string> = {
  csv: 'CSV',
  excel: 'Excel'
}

export const resolveGridToolbarConfig = (
  config: boolean | GridToolbarConfig | undefined
): ResolvedGridToolbarConfig => {
  if (config === false) {
    return {
      enabled: false,
      panels: [...defaultPanelOrder],
      exports: [...defaultExportOrder],
      compact: true
    }
  }

  if (config === true || config === undefined) {
    return {
      enabled: true,
      panels: [...defaultPanelOrder],
      exports: [...defaultExportOrder],
      compact: true
    }
  }

  return {
    enabled: config.enabled !== false,
    panels: uniqueKnownItems(config.panels, defaultPanelOrder),
    exports: uniqueKnownItems(config.exports, defaultExportOrder),
    compact: config.compact !== false
  }
}

export const resolveGridSideBarConfig = (
  config: boolean | GridSideBarConfig | undefined
): ResolvedGridSideBarConfig => {
  if (config === false) {
    return {
      enabled: false,
      panels: [...defaultPanelOrder],
      defaultPanel: 'columns'
    }
  }

  const panels = typeof config === 'object'
    ? uniqueKnownItems(config.panels, defaultPanelOrder)
    : [...defaultPanelOrder]
  const requestedDefaultPanel = typeof config === 'object' ? config.defaultPanel : undefined
  const defaultPanel = requestedDefaultPanel && panels.includes(requestedDefaultPanel)
    ? requestedDefaultPanel
    : panels[0] ?? null

  return {
    enabled: typeof config === 'object' ? config.enabled !== false : true,
    panels,
    defaultPanel
  }
}

export const resolveGridStatusBarConfig = (
  config: boolean | GridStatusBarConfig | undefined
): ResolvedGridStatusBarConfig => {
  if (config === false) {
    return {
      enabled: false,
      panels: [...defaultStatusPanelOrder]
    }
  }

  if (config === undefined) {
    return {
      enabled: false,
      panels: [...defaultStatusPanelOrder]
    }
  }

  if (config === true) {
    return {
      enabled: true,
      panels: [...defaultStatusPanelOrder]
    }
  }

  return {
    enabled: config.enabled !== false,
    panels: uniqueKnownItems(config.panels, defaultStatusPanelOrder)
  }
}

export const canOpenGridSidePanel = (
  config: ResolvedGridSideBarConfig,
  panel: GridToolPanelKey
) => {
  return config.enabled && config.panels.includes(panel)
}

const getGridSideBarFallbackPanel = (
  config: ResolvedGridSideBarConfig,
  fallbackPanel: GridToolPanelKey = 'columns'
): GridToolPanelKey => {
  return config.defaultPanel || fallbackPanel
}

export const reconcileGridSideBarRuntimeState = (
  config: ResolvedGridSideBarConfig,
  state: GridSideBarRuntimeState,
  fallbackPanel: GridToolPanelKey = 'columns'
): GridSideBarRuntimeState => {
  if (!config.enabled) {
    return {
      visible: false,
      activePanel: getGridSideBarFallbackPanel(config, fallbackPanel)
    }
  }

  if (!config.panels.includes(state.activePanel)) {
    return {
      visible: false,
      activePanel: getGridSideBarFallbackPanel(config, fallbackPanel)
    }
  }

  return state
}

export const resolveGridSideBarToggleState = (
  input: GridSideBarToggleInput
): GridSideBarRuntimeState => {
  if (!canOpenGridSidePanel(input.config, input.panel)) {
    return {
      visible: false,
      activePanel: input.activePanel
    }
  }

  if (input.visible && input.activePanel === input.panel) {
    return {
      visible: false,
      activePanel: input.activePanel
    }
  }

  return {
    visible: true,
    activePanel: input.panel
  }
}

export const buildGridToolbarPanelButtons = (
  toolbarConfig: ResolvedGridToolbarConfig,
  sideBarConfig: ResolvedGridSideBarConfig
): GridToolbarPanelButton[] => {
  if (!toolbarConfig.enabled) {
    return []
  }

  return toolbarConfig.panels
    .filter(panel => canOpenGridSidePanel(sideBarConfig, panel))
    .map(panel => ({
      key: panel,
      label: gridToolPanelLabels[panel],
      testId: gridToolPanelTestIds[panel]
    }))
}

export const buildGridToolbarExportButtons = (
  toolbarConfig: ResolvedGridToolbarConfig
): GridToolbarExportButton[] => {
  if (!toolbarConfig.enabled) {
    return []
  }

  return toolbarConfig.exports.map(key => ({
    key,
    label: gridExportLabels[key]
  }))
}

export const getGridSidePanelTitle = (
  panel: GridToolPanelKey | null | undefined
) => {
  return panel ? gridToolPanelLabels[panel] || '筛选' : '筛选'
}

export const getGridFindStatusText = (
  query: string,
  matchCount: number,
  activeIndex: number
) => {
  if (!String(query ?? '').trim()) {
    return ''
  }
  if (matchCount <= 0) {
    return '0 / 0'
  }
  const current = activeIndex >= 0 ? activeIndex + 1 : 0
  return `${current} / ${matchCount}`
}

export const isGridStatusBarVisible = (config: ResolvedGridStatusBarConfig) => {
  return config.enabled && config.panels.length > 0
}

export const isGridStatusPanelVisible = (
  config: ResolvedGridStatusBarConfig,
  panel: GridStatusPanelKey
) => {
  return isGridStatusBarVisible(config) && config.panels.includes(panel)
}
