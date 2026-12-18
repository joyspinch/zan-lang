import { computed, ref } from 'vue';
import { useEventListener } from '@vueuse/core';
import { defineStore } from 'pinia';
import type { RouteKey } from '@elegant-router/types';
import { router } from '@/router';
import { useRouteStore } from '@/store/modules/route';
import { useRouterPush } from '@/hooks/common/router';
import { getScopedLocalStorageItem, setScopedLocalStorageItem } from '@/utils/account';
import { SetupStoreId } from '@/enum';
import { useThemeStore } from '../theme';
import {
  extractTabsByAllRoutes,
  filterTabsByIds,
  findTabByRouteName,
  getAllTabs,
  getDefaultHomeTab,
  getFixedTabIds,
  getTabByRoute,
  getTabIdByRoute,
  isTabInTabs,
  reorderFixedTabs,
  updateTabByI18nKey,
  updateTabsByI18nKey
} from './shared';

export const useTabStore = defineStore(SetupStoreId.Tab, () => {
  const routeStore = useRouteStore();
  const themeStore = useThemeStore();
  const { routerPush } = useRouterPush(false);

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

  const resumeTabs = computed(() => {
    const menuPaths = new Set(routeStore.searchMenus.map(item => item.routePath));
    const current = router.currentRoute.value.path;
    return allTabs.value.filter(tab => tab.routePath !== current && menuPaths.has(tab.routePath)).slice(-6);
  });

  /** Active tab id */
  const activeTabId = ref<string>('');

  /**
   * Cache key map - tracks which paths should be cached
   * When a tab is closed, we update its key to force KeepAlive to clear the cache
   * Note: Keys are cleaned up when tabs are removed to prevent memory leaks
   */
  const cacheKeyMap = ref<Record<string, number>>({});

  /**
   * Dynamic cache list for KeepAlive
   * Based on current open tabs' route paths
   * Use path directly as cache identifier (component name is set to path in router transform)
   */
  const cacheList = computed(() => {
    const cachePaths: string[] = [];

    // 先添加 homeTab 的缓存（如果存在）
    if (homeTab.value?.routePath) {
      cachePaths.push(homeTab.value.routePath);
    }

    // 添加其他 tabs 的缓存
    tabs.value.forEach(tab => {
      // Use routePath directly as cache identifier
      // Component name is set to path in router transform
      if (tab?.routePath && !cachePaths.includes(tab.routePath)) {
        cachePaths.push(tab.routePath);
      }
    });

    return cachePaths;
  });

  /**
   * Update cache key for a path
   * When key changes, KeepAlive will recreate the component
   */
  function updateCacheKey(path: string) {
    cacheKeyMap.value[path] = (cacheKeyMap.value[path] || 0) + 1;
  }

  /**
   * Get cache key for a path
   */
  function getCacheKey(path: string): string {
    const key = cacheKeyMap.value[path] || 0;
    return key > 0 ? `${path}_${key}` : path;
  }

  /**
   * Clean up cache key for a path
   * This prevents memory leaks when paths are no longer in use
   */
  function cleanupCacheKey(path: string) {
    // Only cleanup if the path is not in the current cache list
    // This ensures we don't remove keys for active tabs
    if (!cacheList.value.includes(path)) {
      // Use Reflect.deleteProperty instead of delete to avoid ESLint error
      Reflect.deleteProperty(cacheKeyMap.value, path);
    }
  }

  /**
   * Set active tab id
   *
   * @param id Tab id
   */
  function setActiveTabId(id: string) {
    activeTabId.value = id;
  }

  /**
   * Init tab store
   *
   * @param currentRoute Current route
   */
  function initTabStore(currentRoute: App.Global.TabRoute) {
    const storageTabs = getScopedLocalStorageItem<App.Global.Tab[]>('globalTabs');

    if (themeStore.tab.cache && storageTabs) {
      const extractedTabs = extractTabsByAllRoutes(router, storageTabs);
      tabs.value = updateTabsByI18nKey(extractedTabs);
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
    // Path is required for creating a valid tab - without path, we cannot navigate
    if (!route.path) {
      // eslint-disable-next-line no-console
      console.warn('Cannot add tab: route is missing path', route);
      return;
    }

    const tab = getTabByRoute(route);

    // Validate tab has valid id and fullPath (both should be non-empty strings)
    if (!tab.id || !tab.fullPath || tab.id === '' || tab.fullPath === '') {
      // eslint-disable-next-line no-console
      console.warn('Cannot add tab: tab is missing id or fullPath', tab);
      return;
    }

    const isHomeTab = tab.id === homeTab.value?.id;

    if (!isHomeTab && !isTabInTabs(tab.id, tabs.value)) {
      tabs.value.push(tab);
    }

    if (active) {
      setActiveTabId(tab.id);
    }
  }

  /**
   * Remove tab
   *
   * @param tabId Tab id
   */
  async function removeTab(tabId: string) {
    const removeTabIndex = tabs.value.findIndex(tab => tab.id === tabId);
    if (removeTabIndex === -1) return;

    const tabToRemove = tabs.value[removeTabIndex];
    const isRemoveActiveTab = activeTabId.value === tabId;

    // if remove the last tab, then switch to the second last tab
    const nextTab = tabs.value[removeTabIndex + 1] || tabs.value[removeTabIndex - 1] || homeTab.value;

    // 清除该 tab 的缓存：更新 cacheKey 强制重新创建组件
    if (tabToRemove?.routePath) {
      // 更新 cacheKey，强制清除缓存
      // 通过增加 key 值，确保下次打开时使用新的 key
      updateCacheKey(tabToRemove.routePath);
      // 清理旧的 cache key（延迟清理，确保组件已卸载）
      // 使用 setTimeout 确保在下一个事件循环中清理，避免立即清理导致的问题
      setTimeout(() => {
        cleanupCacheKey(tabToRemove.routePath);
      }, 0);
    }

    // remove tab
    tabs.value.splice(removeTabIndex, 1);

    // if current tab is removed, then switch to next tab
    if (isRemoveActiveTab && nextTab) {
      await switchRouteByTab(nextTab);
    }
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
  async function removeTabByRouteName(routeName: RouteKey) {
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
    const remainTabIds = [...getFixedTabIds(tabs.value), ...excludes];

    // Identify tabs to be removed and collect their routeKeys if strategy is 'close'
    const tabsToRemove = tabs.value.filter(tab => !remainTabIds.includes(tab.id));
    const removedPaths = tabsToRemove.map(tab => tab.routePath).filter(Boolean);

    const removedTabsIds = tabsToRemove.map(tab => tab.id);

    // If no tabs are actually being removed based on excludes and fixed tabs, exit
    if (removedTabsIds.length === 0) {
      return;
    }

    const isRemoveActiveTab = removedTabsIds.includes(activeTabId.value);
    // filterTabsByIds returns tabs NOT in removedTabsIds, so these are the tabs that will remain
    const updatedTabs = filterTabsByIds(removedTabsIds, tabs.value);

    function update() {
      tabs.value = updatedTabs;
      for (const routePath of removedPaths) {
        updateCacheKey(routePath);
        cleanupCacheKey(routePath);
      }
    }

    if (!isRemoveActiveTab) {
      update();
    } else {
      const activeTabCandidate = updatedTabs[updatedTabs.length - 1] || homeTab.value;

      if (activeTabCandidate) {
        // Ensure there's a tab to switch to
        await switchRouteByTab(activeTabCandidate);
      }
      // Update the tabs array regardless of switch success or if a candidate was found
      update();
    }
  }

  const { routerPushByKey } = useRouterPush();
  /**
   * Replace tab
   *
   * @param key Route key
   * @param options Router push options
   */
  async function replaceTab(key: RouteKey, options?: App.Global.RouterPushOptions) {
    const oldTabId = activeTabId.value;

    // push new route
    await routerPushByKey(key, options);

    // remove old tab (exclude fixed tab)
    if (!isTabRetain(oldTabId)) {
      await removeTab(oldTabId);
    }
  }

  /**
   * Switch route by tab
   *
   * @param tab
   */
  async function switchRouteByTab(tab: App.Global.Tab) {
    if (!tab.fullPath) {
      // eslint-disable-next-line no-console
      console.warn('Tab fullPath is undefined, cannot switch route:', tab);
      return;
    }

    try {
      const fail = await routerPush(tab.fullPath);
      if (!fail) {
        setActiveTabId(tab.id);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to switch route by tab:', error, tab);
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
    const fixedCount = getFixedTabIds(tabs.value).length;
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

    const fixedCount = getFixedTabIds(tabs.value).length;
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
    if (tabId === homeTab.value?.id) return true;

    const fixedTabIds = getFixedTabIds(tabs.value);

    return fixedTabIds.includes(tabId);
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
    if (!themeStore.tab.cache) return;

    setScopedLocalStorageItem('globalTabs', tabs.value);
  }

  // cache tabs when page is closed or refreshed
  useEventListener(window, 'beforeunload', () => {
    cacheTabs();
  });

  return {
    /** All tabs */
    tabs: allTabs,
    resumeTabs,
    activeTabId,
    homeTab,
    /** Dynamic cache list for KeepAlive - based on current open tabs */
    cacheList,
    initHomeTab,
    initTabStore,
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
    cacheTabs,
    getCacheKey,
    updateCacheKey,
    cleanupCacheKey
  };
});
