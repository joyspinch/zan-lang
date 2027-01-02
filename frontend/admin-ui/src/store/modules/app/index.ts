import { computed, effectScope, onScopeDispose, ref, watch } from 'vue';
import { breakpointsTailwind, useBreakpoints, useTitle } from '@vueuse/core';
import { defineStore } from 'pinia';
import { useBoolean } from '@/hooks/common/boolean';
import { router } from '@/router';
import { localStg } from '@/utils/storage';
import { SetupStoreId } from '@/enum';
import { $t, setLocale } from '@/locales';
import { setDayjsLocale } from '@/locales/dayjs';
import { useRouteStore } from '../route';
import { useTabStore } from '../tab';
import { useThemeStore } from '../theme';

export const useAppStore = defineStore(SetupStoreId.App, () => {
  const themeStore = useThemeStore();
  const routeStore = useRouteStore();
  const tabStore = useTabStore();
  const scope = effectScope();
  const breakpoints = useBreakpoints(breakpointsTailwind);
  const { bool: themeDrawerVisible, setTrue: openThemeDrawer, setFalse: closeThemeDrawer } = useBoolean();
  const { bool: fullContent, toggle: toggleFullContent } = useBoolean();
  const { bool: contentXScrollable, setBool: setContentXScrollable } = useBoolean();
  const { bool: siderCollapse, setBool: setSiderCollapse, toggle: toggleSiderCollapse } = useBoolean();

  /** Is mobile layout */
  const isMobile = breakpoints.smaller('sm');
  const menuMode = computed<UnionKey.ThemeLayoutMode>(() =>
    isMobile.value || themeStore.layout.mode !== 'horizontal' ? 'vertical' : 'horizontal'
  );

  const locale = ref<App.I18n.LangType>(localStg.get('lang') || 'zh-CN');

  const localeOptions: App.I18n.LangOption[] = [
    {
      label: '中文',
      key: 'zh-CN'
    },
    {
      label: 'English',
      key: 'en-US'
    }
  ];

  function changeLocale(lang: App.I18n.LangType) {
    locale.value = lang;
    setLocale(lang);
    localStg.set('lang', lang);
  }

  function updateDocumentTitleByLocale() {
    const { i18nKey, title } = router.currentRoute.value.meta;
    const documentTitle = i18nKey ? $t(i18nKey) : title;
    useTitle(documentTitle);
  }

  function init() {
    setDayjsLocale(locale.value);
  }

  scope.run(() => {
    let desktopCollapsed = false;
    watch(
      isMobile,
      mobile => {
        if (mobile) desktopCollapsed = siderCollapse.value;
        setSiderCollapse(mobile || desktopCollapsed);
      },
      { immediate: true }
    );

    watch(locale, () => {
      updateDocumentTitleByLocale();
      routeStore.updateGlobalMenusByLocale();
      tabStore.updateTabsByLocale();
      setDayjsLocale(locale.value);
    });
  });

  onScopeDispose(() => {
    scope.stop();
  });

  init();

  return {
    isMobile,
    menuMode,
    fullContent,
    locale,
    localeOptions,
    changeLocale,
    themeDrawerVisible,
    openThemeDrawer,
    closeThemeDrawer,
    toggleFullContent,
    contentXScrollable,
    setContentXScrollable,
    siderCollapse,
    setSiderCollapse,
    toggleSiderCollapse
  };
});
