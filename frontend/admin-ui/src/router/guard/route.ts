import type {
  LocationQueryRaw,
  NavigationGuardNext,
  RouteLocationNormalized,
  RouteLocationRaw,
  Router
} from 'vue-router';
import type { RouteKey, RoutePath } from '@elegant-router/types';
import { useAuthStore } from '@/store/modules/auth';
import { useRouteStore } from '@/store/modules/route';
import { useShellStore } from '@/store/modules/shell';
import { getRouteName } from '@/router/elegant/transform';
import { appendAccountKeyToPath, syncAccountKeyFromQuery, withAccountKeyQuery } from '@/utils/account';
import { runExternalAuthPipeline } from '@/utils/external-auth';
import { isSafeUrl } from '@/utils/sanitize-html';
import { getToken } from '@/store/modules/auth/shared';

interface InitRouteDecision {
  location: RouteLocationRaw | null;
  abort?: boolean;
}

/**
 * create route guard
 *
 * @param router router instance
 */
export function createRouteGuard(router: Router) {
  router.beforeEach(async (to, from, next) => {
    syncAccountKeyFromQuery(to.query);
    if (to.path === '/forgot') {
      next({ path: '/login', query: { ...to.query, recovery: '1' }, replace: true });
      return;
    }

    const decision = await initRoute(to);

    if (decision.abort) {
      next(false);
      return;
    }

    if (decision.location) {
      next(decision.location);
      return;
    }

    const authStore = useAuthStore();

    const rootRoute: RouteKey = 'root';
    const loginRoute: RouteKey = 'login';
    const noAuthorizationRoute: RouteKey = '403';

    const isLogin = Boolean(getToken());
    const needLogin = !to.meta.constant;
    const routeRoles = to.meta.roles || [];

    const hasAuth = authStore.isStaticSuper || !routeRoles.length;

    // if it is login route when logged in, then switch to the root page
    if (to.name === loginRoute && isLogin) {
      next({ name: rootRoute, query: withAccountKeyQuery() });
      return;
    }

    // if the route does not need login, then it is allowed to access directly
    if (!needLogin) {
      handleRouteSwitch(to, from, next);
      return;
    }

    // the route need login but the user is not logged in, then switch to the login page
    if (!isLogin) {
      next({ name: loginRoute, query: withAccountKeyQuery({ redirect: appendAccountKeyToPath(to.fullPath) }) });
      return;
    }

    // if the user is logged in but does not have authorization, then switch to the 403 page
    if (!hasAuth) {
      next({ name: noAuthorizationRoute });
      return;
    }

    // switch route normally
    handleRouteSwitch(to, from, next);
  });
}

/**
 * initialize route
 *
 * @param to to route
 */
async function initRoute(to: RouteLocationNormalized): Promise<InitRouteDecision> {
  const routeStore = useRouteStore();
  const shellStore = useShellStore();
  const authStore = useAuthStore();

  const notFoundRoute: RouteKey = 'not-found';
  const isNotFoundRoute = to.name === notFoundRoute;
  const isLogin = Boolean(getToken());

  // if the constant route is not initialized, then initialize the constant route
  if (!routeStore.isInitConstantRoute) {
    // 未登录时，只初始化静态常量路由，不请求后端
    // 已登录时，才根据路由模式决定是否请求后端
    await routeStore.initConstantRoute();

    // the route is captured by the "not-found" route because the constant route is not initialized
    // after the constant route is initialized, redirect to the original route
    const path = to.fullPath;
    const location: RouteLocationRaw = {
      path,
      replace: true,
      query: withAccountKeyQuery(to.query as LocationQueryRaw),
      hash: to.hash
    };

    return { location };
  }

  if (!isLogin) {
    await shellStore.initShellMeta();
    if (shellStore.externalAuth?.enabled) {
      const outcome = await runExternalAuthPipeline(shellStore.externalAuth);
      if (outcome.status === 'redirecting') {
        return { location: null, abort: true };
      }
      if (outcome.status === 'authenticated') {
        const ok = await authStore.loginByExternalPayload(outcome.payload, false);
        if (ok) {
          const cleanQuery: Record<string, any> = { ...(to.query as Record<string, any>) };
          delete cleanQuery.oauth_code;
          delete cleanQuery.auth_error;
          delete cleanQuery.error_description;
          const targetPath =
            to.name === 'login' ? (typeof cleanQuery.redirect === 'string' && cleanQuery.redirect ? cleanQuery.redirect : '/') : to.path;
          if (to.name === 'login') {
            delete cleanQuery.redirect;
          }
          return {
            location: {
              path: targetPath,
              replace: true,
              query: withAccountKeyQuery(cleanQuery as LocationQueryRaw),
              hash: to.hash
            }
          };
        }
      }
    }

    // if the user is not logged in and the route is a constant route but not the "not-found" route, then it is allowed to access.
    if (to.meta.constant && !isNotFoundRoute) {
      routeStore.onRouteSwitchWhenNotLoggedIn();

      return { location: null };
    }

    // if the user is not logged in, then switch to the login page
    const loginRoute: RouteKey = 'login';
    const query = getRouteQueryOfLoginRoute(to, routeStore.routeHome);

    const location: RouteLocationRaw = {
      name: loginRoute,
      query: withAccountKeyQuery(query)
    };

    return { location };
  }

  if (!routeStore.isInitAuthRoute) {
    // initialize the auth route
    await routeStore.initAuthRoute();

    // the route is captured by the "not-found" route because the auth route is not initialized
    // after the auth route is initialized, redirect to the original route
    if (isNotFoundRoute) {
      const rootRoute: RouteKey = 'root';
      const path = to.redirectedFrom?.name === rootRoute ? '/' : to.fullPath;

      const location: RouteLocationRaw = {
        path,
        replace: true,
        query: withAccountKeyQuery(to.query as LocationQueryRaw),
        hash: to.hash
      };

      return { location };
    }
  }

  routeStore.onRouteSwitchWhenLoggedIn();

  // the auth route is initialized
  // it is not the "not-found" route, then it is allowed to access
  if (!isNotFoundRoute) {
    return { location: null };
  }

  // it is captured by the "not-found" route, then check whether the route exists
  const exist = await routeStore.getIsAuthRouteExist(to.path as RoutePath);
  const noPermissionRoute: RouteKey = '403';

  if (exist) {
    const location: RouteLocationRaw = {
      name: noPermissionRoute
    };

    return { location };
  }

  return { location: null };
}

function handleRouteSwitch(to: RouteLocationNormalized, from: RouteLocationNormalized, next: NavigationGuardNext) {
  // route with href
  if (to.meta.href) {
    if (isSafeUrl(to.meta.href)) {
      window.open(to.meta.href, '_blank', 'noopener,noreferrer');
    }

    next({ path: from.fullPath, replace: true, query: withAccountKeyQuery(from.query as LocationQueryRaw), hash: to.hash });

    return;
  }

  next();
}

function getRouteQueryOfLoginRoute(to: RouteLocationNormalized, routeHome: RouteKey) {
  const loginRoute: RouteKey = 'login';
  const redirect = to.fullPath;
  const [redirectPath, redirectQuery] = redirect.split('?');
  const redirectName = getRouteName(redirectPath as RoutePath);

  const isRedirectHome = routeHome === redirectName;

  const query: LocationQueryRaw = to.name !== loginRoute && !isRedirectHome ? { redirect } : {};

  if (isRedirectHome && redirectQuery) {
    query.redirect = `/?${redirectQuery}`;
  }

  return query;
}
