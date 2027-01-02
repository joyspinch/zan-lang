import type {
  LocationQueryRaw,
  NavigationGuardNext,
  RouteLocationNormalized,
  RouteLocationRaw,
  Router
} from 'vue-router';
import { useAuthStore } from '@/store/modules/auth';
import { useRouteStore } from '@/store/modules/route';
import { useShellStore } from '@/store/modules/shell';
import { getRouteName, type ZanRouteKey, type ZanRoutePath } from '@/router/routes/zan-routes';
import { appendAccountKeyToPath, syncAccountKeyFromQuery, withAccountKeyQuery } from '@/utils/auth/account';
import { runExternalAuthPipeline } from '@/utils/auth/external-auth';
import { isSafeUrl } from '@/utils/browser/sanitize-html';
import { getToken } from '@/store/modules/auth/shared';

interface InitRouteDecision {
  location: RouteLocationRaw | null;
  abort?: boolean;
}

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

    const rootRoute: ZanRouteKey = 'root';
    const loginRoute: ZanRouteKey = 'login';
    const noAuthorizationRoute: ZanRouteKey = '403';

    const isLogin = Boolean(getToken());
    const needLogin = !to.meta.constant;
    const routeRoles = to.meta.roles || [];

    const hasAuth = authStore.isStaticSuper || !routeRoles.length;

    if (to.name === loginRoute && isLogin) {
      next({ name: rootRoute, query: withAccountKeyQuery() });
      return;
    }

    if (!needLogin) {
      handleRouteSwitch(to, from, next);
      return;
    }

    if (!isLogin) {
      next({ name: loginRoute, query: withAccountKeyQuery({ redirect: appendAccountKeyToPath(to.fullPath) }) });
      return;
    }

    if (!hasAuth) {
      next({ name: noAuthorizationRoute });
      return;
    }

    handleRouteSwitch(to, from, next);
  });
}

async function initRoute(to: RouteLocationNormalized): Promise<InitRouteDecision> {
  const routeStore = useRouteStore();
  const shellStore = useShellStore();
  const authStore = useAuthStore();

  const notFoundRoute: ZanRouteKey = 'not-found';
  const isNotFoundRoute = to.name === notFoundRoute;
  const isLogin = Boolean(getToken());

  if (!routeStore.isInitConstantRoute) {
    await routeStore.initConstantRoute();

    const location: RouteLocationRaw = {
      path: to.fullPath,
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
            to.name === 'login'
              ? typeof cleanQuery.redirect === 'string' && cleanQuery.redirect
                ? cleanQuery.redirect
                : '/'
              : to.path;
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

    if (to.meta.constant && !isNotFoundRoute) {
      routeStore.onRouteSwitchWhenNotLoggedIn();
      return { location: null };
    }

    const loginRoute: ZanRouteKey = 'login';
    const query = getRouteQueryOfLoginRoute(to, routeStore.routeHome);

    return {
      location: {
        name: loginRoute,
        query: withAccountKeyQuery(query)
      }
    };
  }

  if (!routeStore.isInitAuthRoute) {
    await routeStore.initAuthRoute();

    if (isNotFoundRoute) {
      const rootRoute: ZanRouteKey = 'root';
      const path = to.redirectedFrom?.name === rootRoute ? '/' : to.fullPath;

      return {
        location: {
          path,
          replace: true,
          query: withAccountKeyQuery(to.query as LocationQueryRaw),
          hash: to.hash
        }
      };
    }
  }

  routeStore.onRouteSwitchWhenLoggedIn();

  if (!isNotFoundRoute) {
    return { location: null };
  }

  const exist = await routeStore.getIsAuthRouteExist(to.path as ZanRoutePath);
  if (exist) {
    return {
      location: {
        name: '403'
      }
    };
  }

  return { location: null };
}

function handleRouteSwitch(to: RouteLocationNormalized, from: RouteLocationNormalized, next: NavigationGuardNext) {
  if (to.meta.href) {
    if (isSafeUrl(to.meta.href)) {
      window.open(to.meta.href, '_blank', 'noopener,noreferrer');
    }
    next({ path: from.fullPath, replace: true, query: withAccountKeyQuery(from.query as LocationQueryRaw), hash: to.hash });
    return;
  }

  next();
}

function getRouteQueryOfLoginRoute(to: RouteLocationNormalized, routeHome: ZanRouteKey) {
  const loginRoute: ZanRouteKey = 'login';
  const redirect = to.fullPath;
  const [redirectPath, redirectQuery] = redirect.split('?');
  const redirectName = getRouteName(redirectPath);

  const isRedirectHome = routeHome === redirectName;
  const query: LocationQueryRaw = to.name !== loginRoute && !isRedirectHome ? { redirect } : {};

  if (isRedirectHome && redirectQuery) {
    query.redirect = `/?${redirectQuery}`;
  }

  return query;
}
