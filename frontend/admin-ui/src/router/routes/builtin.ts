import { zanLayouts, zanViews } from './components';
import {
  type ZanRouteNode,
  getRoutePath,
  transformZanRoutesToVueRoutes
} from './zan-routes';

export const ROOT_ROUTE: ZanRouteNode = {
  name: 'root',
  path: '/',
  redirect: getRoutePath(import.meta.env.VITE_ROUTE_HOME || 'home') || '/home',
  meta: {
    title: 'root',
    constant: true
  }
};

const NOT_FOUND_ROUTE: ZanRouteNode = {
  name: 'not-found',
  path: '/:pathMatch(.*)*',
  component: 'layout.blank$view.404',
  meta: {
    title: 'not-found',
    constant: true
  }
};

const builtinRoutes: ZanRouteNode[] = [ROOT_ROUTE, NOT_FOUND_ROUTE];

export function createBuiltinVueRoutes() {
  return transformZanRoutesToVueRoutes(builtinRoutes, zanLayouts, zanViews);
}
