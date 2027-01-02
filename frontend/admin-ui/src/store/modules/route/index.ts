import { computed, ref, shallowRef, watch } from 'vue';
import type { RouteRecordRaw } from 'vue-router';
import { defineStore } from 'pinia';
import { useBoolean } from '@/hooks/common/boolean';
import {
  getRouteName,
  getRoutePath,
  type ZanRouteKey,
  type ZanRouteNode,
  type ZanRoutePath
} from '@/router/routes/zan-routes';
import { router } from '@/router';
import { fetchGetUserRoutes, fetchIsRouteExist } from '@/service/api';
import { SetupStoreId } from '@/enum';
import { createStaticRoutes, getAuthVueRoutes } from '@/router/routes';
import { ROOT_ROUTE } from '@/router/routes/builtin';
import { useAuthStore } from '../auth';
import { useTabStore } from '../tab';
import {
  getBreadcrumbsByRoute,
  getGlobalMenusByAuthRoutes,
  getSelectedMenuKeyPathByKey,
  isRouteExistByRouteName,
  sortRoutesByOrder,
  transformMenuToSearchMenus,
  updateLocaleOfGlobalMenus
} from './shared';

export const useRouteStore = defineStore(SetupStoreId.Route, () => {
  const authStore = useAuthStore();
  const tabStore = useTabStore();
  const { bool: isInitConstantRoute, setBool: setIsInitConstantRoute } = useBoolean();
  const { bool: isInitAuthRoute, setBool: setIsInitAuthRoute } = useBoolean();

  const authRouteMode = ref(import.meta.env.VITE_AUTH_ROUTE_MODE || 'dynamic');
  const routeHome = ref<ZanRouteKey>(import.meta.env.VITE_ROUTE_HOME || 'home');

  const constantRoutes = shallowRef<ZanRouteNode[]>([]);

  function addConstantRoutes(routes: ZanRouteNode[]) {
    const map = new Map<string, ZanRouteNode>();
    routes.forEach(route => map.set(route.name, route));
    constantRoutes.value = Array.from(map.values());
  }

  const authRoutes = shallowRef<ZanRouteNode[]>([]);

  function addAuthRoutes(routes: ZanRouteNode[]) {
    const map = new Map<string, ZanRouteNode>();
    routes.forEach(route => map.set(route.name, route));
    authRoutes.value = Array.from(map.values());
  }

  const removeRouteFns: (() => void)[] = [];

  const menus = ref<App.Global.Menu[]>([]);
  const searchMenus = computed(() => transformMenuToSearchMenus(menus.value));

  const recentKeys = ref<string[]>([]);
  const recentMenus = computed(() =>
    recentKeys.value.flatMap(key => {
      const menu = searchMenus.value.find(item => item.key === key);
      return menu && key !== router.currentRoute.value.name ? [menu] : [];
    })
  );
  watch(
    () => router.currentRoute.value.name,
    name => {
      if (typeof name !== 'string' || !searchMenus.value.some(menu => menu.key === name)) return;
      recentKeys.value = [name, ...recentKeys.value.filter(key => key !== name)].slice(0, 9);
    }
  );

  function getGlobalMenus(routes: ZanRouteNode[]) {
    menus.value = getGlobalMenusByAuthRoutes(routes);
  }

  function updateGlobalMenusByLocale() {
    menus.value = updateLocaleOfGlobalMenus(menus.value);
  }

  const breadcrumbs = computed(() => getBreadcrumbsByRoute(router.currentRoute.value, menus.value));

  async function resetStore() {
    const routeStore = useRouteStore();
    routeStore.$reset();
    resetVueRoutes();
    await initConstantRoute();
  }

  function resetVueRoutes() {
    removeRouteFns.forEach(fn => fn());
    removeRouteFns.length = 0;
  }

  async function initConstantRoute() {
    if (isInitConstantRoute.value) return;

    const staticRoute = createStaticRoutes();
    const isLogin = Boolean(authStore.token);

    if (!isLogin || authRouteMode.value === 'static') {
      addConstantRoutes(staticRoute.constantRoutes);
      handleConstantAndAuthRoutes();
      setIsInitConstantRoute(true);
      tabStore.initHomeTab();
      return;
    }

    setIsInitConstantRoute(true);
  }

  let initAuthRoutePromise: Promise<void> | null = null;

  async function initAuthRoute() {
    if (initAuthRoutePromise) {
      return initAuthRoutePromise;
    }

    initAuthRoutePromise = (async () => {
      if (!authStore.userInfo.UserID) {
        await authStore.initUserInfo();
      }
      if (!authStore.isLogin) {
        return;
      }
      if (authRouteMode.value === 'static') {
        initStaticAuthRoute();
      } else {
        await initDynamicAuthRoute();
      }
      tabStore.initHomeTab();
    })().finally(() => {
      initAuthRoutePromise = null;
    });

    return initAuthRoutePromise;
  }

  function initStaticAuthRoute() {
    const { authRoutes: staticAuthRoutes } = createStaticRoutes();
    addAuthRoutes(staticAuthRoutes);
    handleConstantAndAuthRoutes();
    setIsInitAuthRoute(true);
  }

  function findDeepestRoute(route: ZanRouteNode): ZanRouteNode | null {
    if (!route.children || route.children.length === 0) {
      return route;
    }
    return findDeepestRoute(route.children[0]);
  }

  async function initDynamicAuthRoute() {
    const { data, error } = await fetchGetUserRoutes();

    if (!error) {
      addAuthRoutes((data || []) as ZanRouteNode[]);

      if (!isInitConstantRoute.value) {
        const staticRoute = createStaticRoutes();
        addConstantRoutes(staticRoute.constantRoutes);
        setIsInitConstantRoute(true);
      }

      handleConstantAndAuthRoutes();

      let defaultHome: ZanRouteKey | null = null;
      let defaultHomePath: string | null = null;

      if (data && Array.isArray(data) && data.length > 0) {
        const deepestRoute = findDeepestRoute(data[0] as ZanRouteNode);
        if (deepestRoute) {
          defaultHome = deepestRoute.name;
          defaultHomePath = deepestRoute.path;
          routeHome.value = defaultHome;
        }
      }

      if (!defaultHome) {
        defaultHome = routeHome.value || import.meta.env.VITE_ROUTE_HOME || 'home';
      }

      if (defaultHomePath) {
        handleUpdateRootRouteRedirectByPath(defaultHomePath);
      } else {
        handleUpdateRootRouteRedirect(defaultHome);
      }

      setIsInitAuthRoute(true);
    } else {
      await authStore.resetStore();
    }
  }

  function handleConstantAndAuthRoutes() {
    const allRoutes = [...constantRoutes.value, ...authRoutes.value];
    const sortedRoutes = sortRoutesByOrder(allRoutes);
    const vueRoutes = getAuthVueRoutes(sortedRoutes);

    resetVueRoutes();
    addRoutesToVueRouter(vueRoutes);
    getGlobalMenus(sortedRoutes);
  }

  function addRoutesToVueRouter(routes: RouteRecordRaw[]) {
    routes.forEach(route => {
      const removeFn = router.addRoute(route);
      removeRouteFns.push(removeFn);
    });
  }

  function handleUpdateRootRouteRedirect(redirectKey: ZanRouteKey) {
    const redirect = getRoutePath(redirectKey);
    if (redirect) {
      handleUpdateRootRouteRedirectByPath(redirect);
    }
  }

  function handleUpdateRootRouteRedirectByPath(redirectPath: string) {
    if (redirectPath) {
      const rootRoute: ZanRouteNode = { ...ROOT_ROUTE, redirect: redirectPath };
      router.removeRoute(rootRoute.name);
      const [rootVueRoute] = getAuthVueRoutes([rootRoute]);
      router.addRoute(rootVueRoute);
    }
  }

  async function getIsAuthRouteExist(routePath: ZanRoutePath) {
    const routeName = getRouteName(routePath);
    if (!routeName) {
      return false;
    }

    if (authRouteMode.value === 'static') {
      const { authRoutes: staticAuthRoutes } = createStaticRoutes();
      return isRouteExistByRouteName(routeName, staticAuthRoutes);
    }

    const { data } = await fetchIsRouteExist(routeName);
    return data;
  }

  function getSelectedMenuKeyPath(selectedKey: string) {
    return getSelectedMenuKeyPathByKey(selectedKey, menus.value);
  }

  async function onRouteSwitchWhenLoggedIn() {}

  async function onRouteSwitchWhenNotLoggedIn() {}

  return {
    resetStore,
    routeHome,
    menus,
    searchMenus,
    recentKeys,
    recentMenus,
    updateGlobalMenusByLocale,
    breadcrumbs,
    initConstantRoute,
    isInitConstantRoute,
    initAuthRoute,
    isInitAuthRoute,
    setIsInitAuthRoute,
    getIsAuthRouteExist,
    getSelectedMenuKeyPath,
    onRouteSwitchWhenLoggedIn,
    onRouteSwitchWhenNotLoggedIn
  };
});
