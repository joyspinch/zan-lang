import { request } from '../request';
import { shellEndpoints } from '../protocol';

/** get user routes */
export function fetchGetUserRoutes() {
  return request<Api.Route.MenuRoute[]>({ url: shellEndpoints.menu });
}

/**
 * whether the route is exist
 *
 * @param routeName route name
 */
export function fetchIsRouteExist(routeName: string) {
  return request<boolean>({ url: shellEndpoints.routeExist, params: { routeName } });
}
