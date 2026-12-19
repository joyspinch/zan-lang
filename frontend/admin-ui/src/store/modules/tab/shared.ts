import { stringifyQuery, type Router } from 'vue-router';
import type { LastLevelRouteKey, RouteKey, RouteMap } from '@elegant-router/types';
import { $t } from '@/locales';
import { getRoutePath } from '@/router/elegant/transform';

/**
 * Get all tabs
 *
 * @param tabs Tabs
 * @param homeTab Home tab
 */
export function getAllTabs(tabs: App.Global.Tab[], homeTab?: App.Global.Tab) {
  if (!homeTab) {
    return [];
  }

  const filterHomeTabs = tabs.filter(tab => tab.id !== homeTab.id);

  const fixedTabs = filterHomeTabs.filter(isFixedTab).sort((a, b) => a.fixedIndex! - b.fixedIndex!);

  const remainTabs = filterHomeTabs.filter(tab => !isFixedTab(tab));

  const allTabs = [homeTab, ...fixedTabs, ...remainTabs];

  return updateTabsLabel(allTabs);
}

/**
 * Is fixed tab
 *
 * @param tab
 */
function isFixedTab(tab: App.Global.Tab) {
  return tab.fixedIndex !== undefined && tab.fixedIndex !== null;
}

/**
 * Get tab id by route
 *
 * @param route
 */
export function getTabIdByRoute(route: App.Global.TabRoute) {
  const { path, query = {}, meta } = route;

  if (!path || !meta?.multiTab) return path || '';
  const ordered = Object.fromEntries(Object.keys(query).sort().map(key => [key, query[key]]));
  return `${path}?${stringifyQuery(ordered)}`;
}

/**
 * Get tab by route
 *
 * @param route
 */
export function getTabByRoute(route: App.Global.TabRoute) {
  const { name, path, fullPath = path, meta } = route;

  const { title, i18nKey, fixedIndexInTab } = meta || {};

  // Get icon and localIcon from getRouteIcons function
  const { icon, localIcon } = getRouteIcons(route);

  // Try to get label from i18n, fallback to title, or use route name as last resort
  let label = title || String(name || path || 'Unknown');
  if (i18nKey) {
    try {
      const translatedLabel = $t(i18nKey);
      // Only use translated label if it's not the same as the key (meaning translation was successful)
      if (translatedLabel !== i18nKey) {
        label = translatedLabel;
      }
    } catch {
      // If i18n key not found, use title or fallback
      // eslint-disable-next-line no-console
      console.warn(`i18n key not found: ${i18nKey}, using fallback: ${label}`);
    }
  }

  const tab: App.Global.Tab = {
    id: getTabIdByRoute(route),
    label,
    routeKey: name as LastLevelRouteKey,
    routePath: path as RouteMap[LastLevelRouteKey],
    fullPath: fullPath || path,
    fixedIndex: fixedIndexInTab,
    icon,
    localIcon,
    i18nKey
  };

  return tab;
}

/**
 * The vue router will automatically merge the meta of all matched items, and the icons here may be affected by other
 * matching items, so they need to be processed separately
 *
 * @param route
 */
export function getRouteIcons(route: App.Global.TabRoute) {
  // Set default value for icon at the beginning
  let icon: string = route?.meta?.icon || import.meta.env.VITE_MENU_ICON;
  let localIcon: string | undefined = route?.meta?.localIcon;

  // Route.matched only appears when there are multiple matches,so check if route.matched exists
  if (route.matched) {
    // Find the meta of the current route from matched
    const currentRoute = route.matched.find(r => r.path === route.path);
    // If icon exists in currentRoute.meta, it will overwrite the default value
    icon = currentRoute?.meta?.icon || icon;
    localIcon = currentRoute?.meta?.localIcon;
  }

  return { icon, localIcon };
}

/**
 * Get default home tab
 *
 * @param router
 * @param homeRouteName routeHome in useRouteStore
 */
export function getDefaultHomeTab(router: Router, homeRouteName: LastLevelRouteKey) {
  const homeRoutePath = getRoutePath(homeRouteName);

  // Try to get i18n label, fallback to route name if translation fails
  let i18nLabel: string;
  try {
    i18nLabel = $t(`route.${homeRouteName}`);
    // If translation returns the same as the key, it means translation failed
    if (i18nLabel === `route.${homeRouteName}`) {
      i18nLabel = homeRouteName;
    }
  } catch {
    i18nLabel = homeRouteName;
  }

  let homeTab: App.Global.Tab = {
    id: homeRoutePath,
    label: i18nLabel,
    routeKey: homeRouteName,
    routePath: homeRoutePath,
    fullPath: homeRoutePath
  };

  // Try to find the route by name (not path)
  const routes = router.getRoutes();
  const homeRoute = routes.find(route => route.name === homeRouteName);

  // Only use getTabByRoute if the route has a valid path
  if (homeRoute && homeRoute.path) {
    const tabFromRoute = getTabByRoute(homeRoute);
    // Only use the tab from route if it's valid (has id and fullPath)
    if (tabFromRoute.id && tabFromRoute.fullPath) {
      homeTab = tabFromRoute;
    }
  }

  return homeTab;
}

/** Rebuild stored tabs from the currently registered routes, including dynamic menus. */
export function extractTabsByAllRoutes(router: Router, saved: App.Global.Tab[]) {
  const tabs = new Map<string, App.Global.Tab>();
  for (const tab of saved) {
    if (typeof tab?.fullPath !== 'string' || !tab.fullPath.startsWith('/') || tab.fullPath.startsWith('//')) continue;
    const { name, path, fullPath, query, meta } = router.resolve(tab.fullPath);
    if (!name || name !== tab.routeKey || path !== tab.routePath) continue;
    const current = getTabByRoute({ name, path, fullPath, query, meta });
    if (Number.isInteger(tab.fixedIndex)) current.fixedIndex = tab.fixedIndex;
    if (typeof tab.newLabel === 'string') current.newLabel = tab.newLabel;
    tabs.set(current.id, current);
  }
  return [...tabs.values()];
}

/**
 * Get fixed tabs
 *
 * @param tabs
 */
export function getFixedTabs(tabs: App.Global.Tab[]) {
  return tabs.filter(isFixedTab);
}

/**
 * Get fixed tab ids
 *
 * @param tabs
 */
export function getFixedTabIds(tabs: App.Global.Tab[]) {
  const fixedTabs = getFixedTabs(tabs);

  return fixedTabs.map(tab => tab.id);
}

/**
 * Reorder fixed tabs fixedIndex
 *
 * @param tabs
 */
export function reorderFixedTabs(tabs: App.Global.Tab[]) {
  const fixedTabs = getFixedTabs(tabs);
  fixedTabs.forEach((t, i) => {
    t.fixedIndex = i;
  });
}

/**
 * Update tabs label
 *
 * @param tabs
 */
function updateTabsLabel(tabs: App.Global.Tab[]) {
  const updated = tabs.map(tab => ({
    ...tab,
    label: tab.newLabel || tab.oldLabel || tab.label
  }));

  return updated;
}

/**
 * Update tab by i18n key
 *
 * @param tab
 */
export function updateTabByI18nKey(tab: App.Global.Tab) {
  const { i18nKey, label } = tab;

  return {
    ...tab,
    label: i18nKey ? $t(i18nKey) : label
  };
}

/**
 * Update tabs by i18n key
 *
 * @param tabs
 */
export function updateTabsByI18nKey(tabs: App.Global.Tab[]) {
  return tabs.map(tab => updateTabByI18nKey(tab));
}

/**
 * find tab by route name
 *
 * @param name
 * @param tabs
 */
export function findTabByRouteName(name: RouteKey, tabs: App.Global.Tab[]) {
  return tabs.find(tab => tab.routeKey === name);
}
