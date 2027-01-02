import { zanLayouts, zanViews } from './components';
import {
  ZAN_BUILTIN_ROUTES,
  type ZanRouteNode,
  transformZanRoutesToVueRoutes
} from './zan-routes';

/** 提取内置常量路由（免登录路由）与内置受保护路由（如 /home, /vlist） */
export function createStaticRoutes() {
  const constantRoutes: ZanRouteNode[] = [];
  const authRoutes: ZanRouteNode[] = [];

  ZAN_BUILTIN_ROUTES.forEach(item => {
    if (item.meta?.constant) {
      constantRoutes.push(item);
    } else {
      authRoutes.push(item);
    }
  });

  return {
    constantRoutes,
    authRoutes
  };
}

export function getAuthVueRoutes(routes: ZanRouteNode[]) {
  return transformZanRoutesToVueRoutes(routes, zanLayouts, zanViews);
}
