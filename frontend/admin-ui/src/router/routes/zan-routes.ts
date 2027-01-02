import type { RouteComponent, RouteMeta, RouteRecordRaw } from 'vue-router';

export type ZanLayoutKey = 'base' | 'blank';
export type ZanComponentLoader = RouteComponent | (() => Promise<RouteComponent>);

export interface ZanRouteMap {
  root: '/';
  'not-found': '/:pathMatch(.*)*';
  '403': '/403';
  '404': '/404';
  '500': '/500';
  home: '/home';
  login: '/login/:module(pwd-login)?';
  vlist: '/vlist';
}

export type BuiltinRouteKey = keyof ZanRouteMap;
export type ZanRouteKey = BuiltinRouteKey | (string & {});
export type ZanRoutePath = ZanRouteMap[BuiltinRouteKey] | (string & {});

export interface ZanRouteNode {
  id?: string;
  name: string;
  path: string;
  redirect?: string | { name: string };
  component?: string;
  props?: boolean | Record<string, unknown>;
  meta?: Partial<RouteMeta>;
  children?: ZanRouteNode[];
}

export const ZAN_ROUTE_MAP: ZanRouteMap = {
  root: '/',
  'not-found': '/:pathMatch(.*)*',
  '403': '/403',
  '404': '/404',
  '500': '/500',
  home: '/home',
  login: '/login/:module(pwd-login)?',
  vlist: '/vlist'
};

export const ZAN_BUILTIN_ROUTES: ZanRouteNode[] = [
  {
    name: '403',
    path: '/403',
    component: 'layout.blank$view.403',
    meta: { title: '403', i18nKey: 'route.403', constant: true, hideInMenu: true }
  },
  {
    name: '404',
    path: '/404',
    component: 'layout.blank$view.404',
    meta: { title: '404', i18nKey: 'route.404', constant: true, hideInMenu: true }
  },
  {
    name: '500',
    path: '/500',
    component: 'layout.blank$view.500',
    meta: { title: '500', i18nKey: 'route.500', constant: true, hideInMenu: true }
  },
  {
    name: 'login',
    path: '/login/:module(pwd-login)?',
    component: 'layout.blank$view.login',
    props: true,
    meta: { title: 'login', i18nKey: 'route.login', constant: true, hideInMenu: true }
  },
  {
    name: 'home',
    path: '/home',
    component: 'layout.base$view.home',
    meta: { title: 'home', i18nKey: 'route.home', icon: 'mdi:monitor-dashboard', order: 1 }
  },
  {
    name: 'vlist',
    path: '/vlist',
    component: 'layout.base$view.vlist',
    meta: { title: 'vlist', i18nKey: 'route.vlist', hideInMenu: true }
  }
];

export function getRoutePath(name: string): string {
  if (Object.prototype.hasOwnProperty.call(ZAN_ROUTE_MAP, name)) {
    return ZAN_ROUTE_MAP[name as BuiltinRouteKey];
  }
  return name.startsWith('/') ? name : `/${name}`;
}

export function getRouteName(path: string): ZanRouteKey | null {
  const entry = (Object.entries(ZAN_ROUTE_MAP) as [BuiltinRouteKey, string][]).find(([, p]) => p === path);
  return entry ? entry[0] : null;
}

/**
 * 为异步视图包裹唯一组件名（同时保留编译期 SFC scoped CSS id），使多页签 KeepAlive 按路由隔离缓存。
 */
function wrapComponentWithName(component: ZanComponentLoader, name: string): ZanComponentLoader {
  if (typeof component === 'function') {
    return async () => {
      const loader = component as () => Promise<unknown>;
      const mod = await loader();
      const modRecord = mod && typeof mod === 'object' ? (mod as Record<string, unknown>) : null;
      const comp = modRecord && 'default' in modRecord && modRecord.default ? modRecord.default : mod;
      if (comp && typeof comp === 'object') {
        const compRecord = comp as Record<string, unknown>;
        if (compRecord.name === name) return comp as RouteComponent;
        return { ...compRecord, name } as RouteComponent;
      }
      return comp as RouteComponent;
    };
  }
  if (component && typeof component === 'object') {
    const compRecord = component as Record<string, unknown>;
    if (!compRecord.name) {
      compRecord.name = name;
    }
  }
  return component;
}

function resolveLayout(raw: string, layouts: Record<string, RouteComponent>): RouteComponent {
  const key = raw.replace(/^layout\./, '');
  const layout = layouts[key];
  if (!layout) {
    throw new Error(`Unknown Zan layout "${key}"`);
  }
  return layout;
}

function resolveView(raw: string, views: Record<string, ZanComponentLoader>): ZanComponentLoader {
  const key = raw.replace(/^view\./, '');
  const view = views[key] || views.vlist;
  if (!view) {
    throw new Error(`Unknown Zan view "${key}"`);
  }
  return view;
}

function transformSingleZanRoute(
  route: ZanRouteNode,
  layouts: Record<string, RouteComponent>,
  views: Record<string, ZanComponentLoader>,
  parentPath = ''
): RouteRecordRaw[] {
  const nextRoute: ZanRouteNode = { ...route };
  if (nextRoute.path.includes(':') && !nextRoute.props) {
    nextRoute.props = true;
  }

  const { name, path, component, children, ...rest } = nextRoute;
  const fullPath = path.startsWith('/')
    ? path
    : parentPath
      ? `${parentPath}/${path}`.replace(/\/+/g, '/')
      : path;

  const isTopLevel = parentPath === '';
  const hasChildren = Boolean(children?.length);

  if (component && !hasChildren && component.includes('$')) {
    const [layoutToken, viewToken] = component.split('$');
    const layoutComp = resolveLayout(layoutToken, layouts);
    const viewComp = wrapComponentWithName(resolveView(viewToken, views), fullPath || name);
    return [
      {
        path,
        component: layoutComp,
        meta: { title: nextRoute.meta?.title || '' },
        children: [
          {
            name,
            path: '',
            component: viewComp,
            ...rest
          } as RouteRecordRaw
        ]
      }
    ];
  }

  const vueRoute = { name, path, ...rest } as RouteRecordRaw;

  if (component) {
    if (component.startsWith('layout.') && !component.includes('$')) {
      vueRoute.component = resolveLayout(component, layouts);
    } else if (component.startsWith('view.')) {
      vueRoute.component = wrapComponentWithName(resolveView(component, views), fullPath || name);
    }
  }

  const emitted: RouteRecordRaw[] = [];

  if (children?.length && !vueRoute.redirect) {
    vueRoute.redirect = { name: children[0].name };
  }

  if (children?.length) {
    const childRoutes = children.flatMap(child => transformSingleZanRoute(child, layouts, views, fullPath));
    if (isTopLevel) {
      vueRoute.children = childRoutes;
    } else {
      emitted.push(...childRoutes);
    }
  }

  emitted.unshift(vueRoute);
  return emitted;
}

export function transformZanRoutesToVueRoutes(
  routes: ZanRouteNode[],
  layouts: Record<string, RouteComponent>,
  views: Record<string, ZanComponentLoader>
): RouteRecordRaw[] {
  return routes.flatMap(item => transformSingleZanRoute(item, layouts, views));
}
