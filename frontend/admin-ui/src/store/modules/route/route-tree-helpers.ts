import type { ElegantConstRoute, RouteKey } from '@elegant-router/types';

function filterAuthRouteByRoles(route: ElegantConstRoute, roles: string[]): ElegantConstRoute[] {
  const routeRoles = (route.meta && route.meta.roles) || [];
  const isEmptyRoles = !routeRoles.length;
  const hasPermission = routeRoles.some(role => roles.includes(role));

  const filterRoute = { ...route };

  if (filterRoute.children?.length) {
    filterRoute.children = filterRoute.children.flatMap(item => filterAuthRouteByRoles(item, roles));
  }

  // Exclude the route if it has no children after filtering
  if (filterRoute.children?.length === 0) {
    return [];
  }

  return hasPermission || isEmptyRoles ? [filterRoute] : [];
}

/** Filter auth routes by roles */
export function filterAuthRoutesByRoles(routes: ElegantConstRoute[], roles: string[]) {
  return routes.flatMap(route => filterAuthRouteByRoles(route, roles));
}

function sortRouteByOrder(route: ElegantConstRoute) {
  if (route.children?.length) {
    route.children.sort((next, prev) => (Number(next.meta?.order) || 0) - (Number(prev.meta?.order) || 0));
    route.children.forEach(sortRouteByOrder);
  }
  return route;
}

/** Sort routes recursively by meta.order */
export function sortRoutesByOrder(routes: ElegantConstRoute[]) {
  routes.sort((next, prev) => (Number(next.meta?.order) || 0) - (Number(prev.meta?.order) || 0));
  routes.forEach(sortRouteByOrder);
  return routes;
}

function recursiveGetIsRouteExistByRouteName(route: ElegantConstRoute, routeName: RouteKey): boolean {
  if (route.name === routeName) return true;
  if (route.children && route.children.length) {
    return route.children.some(item => recursiveGetIsRouteExistByRouteName(item, routeName));
  }
  return false;
}

/** Check whether a route exists by route name */
export function isRouteExistByRouteName(routeName: RouteKey, routes: ElegantConstRoute[]) {
  return routes.some(route => recursiveGetIsRouteExistByRouteName(route, routeName));
}

function findMenuPath(targetKey: string, menu: App.Global.Menu): string[] | null {
  const path: string[] = [];

  function dfs(item: App.Global.Menu): boolean {
    path.push(item.key);
    if (item.key === targetKey) return true;
    if (item.children) {
      for (const child of item.children) {
        if (dfs(child)) return true;
      }
    }
    path.pop();
    return false;
  }

  return dfs(menu) ? path : null;
}

/** Get selected menu key path by target key */
export function getSelectedMenuKeyPathByKey(selectedKey: string, menus: App.Global.Menu[]) {
  const keyPath: string[] = [];
  menus.some(menu => {
    const path = findMenuPath(selectedKey, menu);
    const find = Boolean(path?.length);
    if (find) {
      keyPath.push(...path!);
    }
    return find;
  });
  return keyPath;
}

/** Flatten leaf menus into searchable list */
export function transformMenuToSearchMenus(menus: App.Global.Menu[], treeMap: App.Global.Menu[] = []) {
  if (menus && menus.length === 0) return [];
  return menus.reduce((acc, cur) => {
    if (!cur.children) {
      acc.push(cur);
    }
    if (cur.children && cur.children.length > 0) {
      transformMenuToSearchMenus(cur.children, treeMap);
    }
    return acc;
  }, treeMap);
}
