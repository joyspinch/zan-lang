import { computed, nextTick, ref } from 'vue';
import { useEventListener } from '@vueuse/core';
import { defineStore } from 'pinia';
import type { ZanRouteKey } from '@/router/routes/zan-routes';
import { router } from '@/router';
import { useRouteStore } from '@/store/modules/route';
import { useRouterPush } from '@/hooks/common/router';
import { getScopedLocalStorageItem, removeScopedLocalStorageItem, setScopedLocalStorageItem } from '@/utils/account';
import { SetupStoreId } from '@/enum';
import { useThemeStore } from '../theme';
import {
  extractTabsByAllRoutes,
  findTabByRouteName,
  getAllTabs,
  getDefaultHomeTab,
  getFixedTabIds,
  getTabByRoute,
  getTabIdByRoute,
  reorderFixedTabs,
  updateTabByI18nKey,
  updateTabsByI18nKey
} from './shared';

export const useTabStore = defineStore(SetupStoreId.Tab, () => {
  const routeStore = useRouteStore();
  const themeStore = useThemeStore();
  const { routerPush, routerPushByKey } = useRouterPush(false);

  /** Tabs */
  const tabs = ref<App.Global.Tab[]>([]);

  /** Get active tab */
  const homeTab = ref<App.Global.Tab>();

  /** Init home tab */
  function initHomeTab() {
    homeTab.value = getDefaultHomeTab(router, routeStore.routeHome);
  }

  /** Get all tabs */
  const allTabs = computed(() => getAllTabs(tabs.value, homeTab.value));
  const fixedIds = computed(() => new Set(getFixedTabIds(tabs.value)));

  const resumeTabs = computed(() => {
    const menuPaths = new Set(routeStore.searchMenus.map(item => item.routePath));
    const current = router.currentRoute.value.path;
    return allTabs.value.filter(tab => tab.routePath !== current && menuPaths.has(tab.routePath)).slice(-6);
  });

  /** Active tab id */
  const activeTabId = ref<string>('');

  // KeepAlive prunes entries by component name after rendering. Leave the
  // current ID out for one render so a refresh replaces its only cached copy.
  const reloadingId = ref('');
  const cacheList = computed(() => allTabs.value.map(tab => tab.id).filter(id => id !== reloadingId.value));

  async function reloadTab() {
    if (!activeTabId.value || reloadingId.value) return;
    reloadingId.value = activeTabId.value;
    await nextTick();
    reloadingId.value = '';
  }

  /**
   * Init tab store
   *
   * @param currentRoute Current route
   */
  function initTabStore(currentRoute: App.Global.TabRoute) {
    if (themeStore.tab.cache && !activeTabId.value) {
      const saved = getScopedLocalStorageItem<App.Global.Tab[]>('globalTabs');
      if (Array.isArray(saved)) {
        tabs.value = extractTabsByAllRoutes(router, saved).filter(tab => tab.id !== homeTab.value?.id);
      }
    }

    addTab(currentRoute);
  }

  /**
   * Add tab
   *
   * @param route Tab route
   * @param active Whether to activate the added tab
   */
  function addTab(route: App.Global.TabRoute, active = true) {
    if (!route.path) return;
    const id = getTabIdByRoute(route);
    const existing = homeTab.value?.id === id ? homeTab.value : tabs.value.find(tab => tab.id === id);
    if (existing) {
      existing.fullPath = route.fullPath || route.path;
    } else {
      tabs.value.push(getTabByRoute(route));
    }
    if (active) activeTabId.value = id;
  }

  /**
   * Remove tab
   *
   * @param tabId Tab id
   */
  async function removeTab(tabId: string) {
    const index = tabs.value.findIndex(tab => tab.id === tabId);
    if (index === -1 || isTabRetain(tabId)) return;
    if (activeTabId.value === tabId) {
      const next = tabs.value[index + 1] || tabs.value[index - 1] || homeTab.value;
      if (!next || !(await switchRouteByTab(next))) return;
    }
    tabs.value = tabs.value.filter(tab => tab.id !== tabId);
  }

  /** remove active tab */
  async function removeActiveTab() {
    await removeTab(activeTabId.value);
  }

  /**
   * remove tab by route name
   *
   * @param routeName route name
   */
  async function removeTabByRouteName(routeName: ZanRouteKey) {
    const tab = findTabByRouteName(routeName, tabs.value);
    if (!tab) return;

    await removeTab(tab.id);
  }

  /**
   * Clear tabs
   *
   * @param excludes Exclude tab ids
   */
  async function clearTabs(excludes: string[] = []) {
    const keep = new Set([...fixedIds.value, ...excludes]);
    const remove = new Set(tabs.value.filter(tab => !keep.has(tab.id)).map(tab => tab.id));
    if (!remove.size) return;
    if (remove.has(activeTabId.value)) {
      const next = tabs.value.filter(tab => keep.has(tab.id)).at(-1) || homeTab.value;
      if (!next || !(await switchRouteByTab(next))) return;
    }
    tabs.value = tabs.value.filter(tab => !remove.has(tab.id));
  }

  /**
   * Replace tab
   *
   * @param key Route key
   * @param options Router push options
   */
  async function replaceTab(key: ZanRouteKey, options?: App.Global.RouterPushOptions) {
    const oldTabId = activeTabId.value;

    // push new route
    if (await routerPushByKey(key, options)) return;

    // remove old tab (exclude fixed tab)
    if (oldTabId !== activeTabId.value && !isTabRetain(oldTabId)) {
      await removeTab(oldTabId);
    }
  }

  /**
   * Switch route by tab
   *
   * @param tab
   */
  async function switchRouteByTab(tab: App.Global.Tab) {
    if (!tab.fullPath) return false;
    try {
      const failure = await routerPush(tab.fullPath);
      return !failure && getTabIdByRoute(router.currentRoute.value) === tab.id;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to switch route by tab:', error, tab);
      return false;
    }
  }

  /**
   * Clear left tabs
   *
   * @param tabId
   */
  async function clearLeftTabs(tabId: string) {
    const tabIds = tabs.value.map(tab => tab.id);
    const index = tabIds.indexOf(tabId);
    if (index === -1) return;

    const excludes = tabIds.slice(index);
    await clearTabs(excludes);
  }

  /**
   * Clear right tabs
   *
   * @param tabId
   */
  async function clearRightTabs(tabId: string) {
    const isHomeTab = tabId === homeTab.value?.id;
    if (isHomeTab) {
      await clearTabs();
      return;
    }

    const tabIds = tabs.value.map(tab => tab.id);
    const index = tabIds.indexOf(tabId);
    if (index === -1) return;

    const excludes = tabIds.slice(0, index + 1);
    await clearTabs(excludes);
  }

  /**
   * Fix tab
   *
   * @param tabId
   */
  function fixTab(tabId: string) {
    const tabIndex = tabs.value.findIndex(t => t.id === tabId);
    if (tabIndex === -1) return;

    const tab = tabs.value[tabIndex];
    const fixedCount = fixedIds.value.size;
    tab.fixedIndex = fixedCount;

    if (tabIndex !== fixedCount) {
      tabs.value.splice(tabIndex, 1);
      tabs.value.splice(fixedCount, 0, tab);
    }

    reorderFixedTabs(tabs.value);
  }

  /**
   * Unfix tab
   *
   * @param tabId
   */
  function unfixTab(tabId: string) {
    const tabIndex = tabs.value.findIndex(t => t.id === tabId);
    if (tabIndex === -1) return;

    const tab = tabs.value[tabIndex];
    tab.fixedIndex = undefined;

    const fixedCount = fixedIds.value.size;
    if (tabIndex !== fixedCount) {
      tabs.value.splice(tabIndex, 1);
      tabs.value.splice(fixedCount, 0, tab);
    }

    reorderFixedTabs(tabs.value);
  }

  /**
   * Set new label of tab
   *
   * @default activeTabId
   * @param label New tab label
   * @param tabId Tab id
   */
  function setTabLabel(label: string, tabId?: string) {
    const id = tabId || activeTabId.value;

    const tab = tabs.value.find(item => item.id === id);
    if (!tab) return;

    tab.oldLabel = tab.label;
    tab.newLabel = label;
  }

  /**
   * Reset tab label
   *
   * @default activeTabId
   * @param tabId Tab id
   */
  function resetTabLabel(tabId?: string) {
    const id = tabId || activeTabId.value;

    const tab = tabs.value.find(item => item.id === id);
    if (!tab) return;

    tab.newLabel = undefined;
  }

  /**
   * Is tab retain
   *
   * @param tabId
   */
  function isTabRetain(tabId: string) {
    return tabId === homeTab.value?.id || fixedIds.value.has(tabId);
  }

  /** Update tabs by locale */
  function updateTabsByLocale() {
    tabs.value = updateTabsByI18nKey(tabs.value);

    if (homeTab.value) {
      homeTab.value = updateTabByI18nKey(homeTab.value);
    }
  }

  /** Cache tabs */
  function cacheTabs() {
    if (!activeTabId.value) return;
    if (!themeStore.tab.cache) {
      removeScopedLocalStorageItem('globalTabs');
      return;
    }

    setScopedLocalStorageItem('globalTabs', tabs.value);
  }

  /** End the workspace without navigating to a pinned page of the previous user. */
  function resetTabs() {
    tabs.value = [];
    activeTabId.value = '';
    homeTab.value = undefined;
  }

  // cache tabs when page is closed or refreshed
  useEventListener(window, 'beforeunload', cacheTabs);

  return {
    /** All tabs */
    tabs: allTabs,
    resumeTabs,
    activeTabId,
    homeTab,
    cacheList,
    reloadingId,
    reloadTab,
    initHomeTab,
    initTabStore,
    resetTabs,
    addTab,
    removeTab,
    removeActiveTab,
    removeTabByRouteName,
    replaceTab,
    clearTabs,
    clearLeftTabs,
    clearRightTabs,
    fixTab,
    unfixTab,
    switchRouteByTab,
    setTabLabel,
    resetTabLabel,
    isTabRetain,
    updateTabsByLocale,
    getTabIdByRoute,
    cacheTabs
  };
});
