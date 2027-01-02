import { stringifyQuery, type Router } from 'vue-router';
import { getRoutePath, type ZanRouteKey, type ZanRoutePath } from '@/router/routes/zan-routes';
import { $t } from '@/locales';
import {
  findTabByRouteName,
  getAllTabs,
  getFixedTabIds,
  getFixedTabs,
  reorderFixedTabs
} from './tab-helpers';

export {
  findTabByRouteName,
  getAllTabs,
  getFixedTabIds,
  getFixedTabs,
  reorderFixedTabs
};

export function getTabIdByRoute(route: App.Global.TabRoute) {
  const { path, query = {}, meta } = route;

  if (!path || !meta?.multiTab) return path || '';
  const ordered = Object.fromEntries(Object.keys(query).sort().map(key => [key, query[key]]));
  return `${path}?${stringifyQuery(ordered)}`;
}

export function getTabByRoute(route: App.Global.TabRoute) {
  const { name, path, fullPath = path, meta } = route;
  const { title, i18nKey, fixedIndexInTab } = meta || {};
  const { icon, localIcon } = getRouteIcons(route);

  let label = title || String(name || path || 'Unknown');
  if (i18nKey) {
    try {
      const translatedLabel = $t(i18nKey);
      if (translatedLabel !== i18nKey) {
        label = translatedLabel;
      }
    } catch {
      // eslint-disable-next-line no-console
      console.warn(`i18n key not found: ${i18nKey}, using fallback: ${label}`);
    }
  }

  const tab: App.Global.Tab = {
    id: getTabIdByRoute(route),
    label,
    routeKey: name as ZanRouteKey,
    routePath: path as ZanRoutePath,
    fullPath: fullPath || path,
    fixedIndex: fixedIndexInTab,
    icon,
    localIcon,
    i18nKey
  };

  return tab;
}

export function getRouteIcons(route: App.Global.TabRoute) {
  let icon: string = route?.meta?.icon || import.meta.env.VITE_MENU_ICON;
  let localIcon: string | undefined = route?.meta?.localIcon;

  if (route.matched) {
    const currentRoute = route.matched.find(r => r.path === route.path);
    icon = currentRoute?.meta?.icon || icon;
    localIcon = currentRoute?.meta?.localIcon;
  }

  return { icon, localIcon };
}

export function getDefaultHomeTab(router: Router, homeRouteName: ZanRouteKey) {
  const homeRoutePath = getRoutePath(homeRouteName);

  let i18nLabel: string;
  try {
    i18nLabel = $t(`route.${homeRouteName}` as App.I18n.I18nKey);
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

  const routes = router.getRoutes();
  const homeRoute = routes.find(route => route.name === homeRouteName);

  if (homeRoute && homeRoute.path) {
    const tabFromRoute = getTabByRoute(homeRoute);
    if (tabFromRoute.id && tabFromRoute.fullPath) {
      homeTab = tabFromRoute;
    }
  }

  return homeTab;
}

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

export function updateTabByI18nKey(tab: App.Global.Tab) {
  const { i18nKey, label } = tab;
  return {
    ...tab,
    label: i18nKey ? $t(i18nKey) : label
  };
}

export function updateTabsByI18nKey(tabs: App.Global.Tab[]) {
  return tabs.map(tab => updateTabByI18nKey(tab));
}
