import type { RouteKey } from '@elegant-router/types';

function isFixedTab(tab: App.Global.Tab) {
  return tab.fixedIndex !== undefined && tab.fixedIndex !== null;
}

function updateTabsLabel(tabs: App.Global.Tab[]) {
  return tabs.map(tab => ({
    ...tab,
    label: tab.newLabel || tab.oldLabel || tab.label
  }));
}

/** Get all tabs ordered as: home tab, fixed tabs by fixedIndex, remaining tabs */
export function getAllTabs(tabs: App.Global.Tab[], homeTab?: App.Global.Tab) {
  if (!homeTab) {
    return [];
  }

  const filterHomeTabs = tabs.filter(tab => tab.id !== homeTab.id);
  const fixedTabs = filterHomeTabs.filter(isFixedTab).sort((a, b) => a.fixedIndex! - b.fixedIndex!);
  const remainTabs = filterHomeTabs.filter(tab => !isFixedTab(tab));

  return updateTabsLabel([homeTab, ...fixedTabs, ...remainTabs]);
}

/** Get fixed tabs */
export function getFixedTabs(tabs: App.Global.Tab[]) {
  return tabs.filter(isFixedTab);
}

/** Get fixed tab ids */
export function getFixedTabIds(tabs: App.Global.Tab[]) {
  return getFixedTabs(tabs).map(tab => tab.id);
}

/** Reorder fixed tabs fixedIndex sequentially */
export function reorderFixedTabs(tabs: App.Global.Tab[]) {
  const fixedTabs = getFixedTabs(tabs);
  fixedTabs.forEach((t, i) => {
    t.fixedIndex = i;
  });
}

/** Find tab by route name */
export function findTabByRouteName(name: RouteKey, tabs: App.Global.Tab[]) {
  return tabs.find(tab => tab.routeKey === name);
}
