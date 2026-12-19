import { computed, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { defineStore } from 'pinia';
import { useLoading } from '@sa/hooks';
import { fetchGetUserInfo, fetchLogin, fetchLogout } from '@/service/api';
import { useRouterPush } from '@/hooks/common/router';
import {
  getCurrentAccountKey,
  getScopedLocalStorageItem,
  removeScopedLocalStorageItem,
  setScopedLocalStorageItem
} from '@/utils/account';
import { SetupStoreId } from '@/enum';
import { $t } from '@/locales';
import { useRouteStore } from '../route';
import { useTabStore } from '../tab';
import { clearAuthStorage, getToken, setRefreshToken, setToken } from './shared';
import { clearExternalAuthAttemptFlag, extractExternalToken, markExternalAuthAttempted } from '@/utils/external-auth';

export const useAuthStore = defineStore(SetupStoreId.Auth, () => {
  const route = useRoute();
  const authStore = useAuthStore();
  const routeStore = useRouteStore();
  const tabStore = useTabStore();
  const { toLogin, redirectFromLogin } = useRouterPush(false);
  const { loading: loginLoading, startLoading, endLoading } = useLoading();

  const token = ref(getToken());

  const userInfo: Api.Auth.UserInfo = reactive({
    UserID: 0,
    RoleID: 0,
    NickName: '',
    UserName: '',
    CreateAt: ''
  });

  /** is super role in static route */
  const isStaticSuper = computed(() => {
    const { VITE_AUTH_ROUTE_MODE } = import.meta.env;
    return VITE_AUTH_ROUTE_MODE === 'static';
  });

  /** Is login */
  const isLogin = computed(() => Boolean(token.value));

  /** Reset auth store */
  async function resetStore(callServerLogout = false) {
    if (callServerLogout && token.value) {
      try {
        await fetchLogout();
      } catch {
        // ignore network errors during logout
      }
    }

    recordUserId();

    clearAuthStorage();
    markExternalAuthAttempted();

    import('../shell')
      .then(({ useShellStore }) => useShellStore().clearTenantSwitcher())
      .catch(() => {});

    authStore.$reset();

    if (!route.meta.constant) {
      await toLogin();
    }

    tabStore.cacheTabs();
    tabStore.resetTabs();
    await routeStore.resetStore();
  }

  /** Record the user ID of the previous login session Used to compare with the current user ID on next login */
  function recordUserId() {
    if (!userInfo.UserID) {
      return;
    }

    // Store current user ID locally for next login comparison
    setScopedLocalStorageItem('lastLoginUserId', userInfo.UserID.toString());
  }

  /**
   * Check if current login user is different from previous login user If different, clear all tabs
   *
   * @returns Whether the previous workspace was discarded
   */
  function checkTabClear(): boolean {
    if (!userInfo.UserID) {
      return false;
    }

    const lastLoginUserId = getScopedLocalStorageItem<string>('lastLoginUserId');

    // Clear all tabs if current user is different from previous user
    if (!lastLoginUserId || lastLoginUserId !== userInfo.UserID.toString()) {
      removeScopedLocalStorageItem('globalTabs');
      tabStore.resetTabs();

      removeScopedLocalStorageItem('lastLoginUserId');
      return true;
    }

    removeScopedLocalStorageItem('lastLoginUserId');
    return false;
  }

  /**
   * Login
   *
   * @param userName User name
   * @param password Password
   * @param [redirect=true] Whether to redirect after login. Default is `true`
   */
  async function login(userName: string, password: string, redirect = true, company?: string) {
    startLoading();

    const { data: loginToken, error } = await fetchLogin(userName, password, company);

    if (!error) {
      const pass = await loginByToken(loginToken);

      if (pass) {
        // Check if the tab needs to be cleared
        const isClear = checkTabClear();
        let needRedirect = redirect;

        if (isClear) {
          // If the tab needs to be cleared,it means we don't need to redirect.
          needRedirect = false;
        }
        await redirectFromLogin(needRedirect);

        window.$notification?.success({
          title: $t('page.login.common.loginSuccess'),
          content: $t('page.login.common.welcomeBack', { userName: userInfo.UserName }),
          duration: 4500
        });
      }
    } else {
      await resetStore();
    }

    endLoading();
  }

  async function loadUserPreferencesAfterAuth() {
    await Promise.allSettled([
      import('../shell')
        .then(({ useShellStore }) => useShellStore().initShellMeta(true, ''))
        .catch(error => {
          // eslint-disable-next-line no-console
          console.warn('刷新壳元数据失败:', error);
        }),
      import('../theme')
        .then(({ useThemeStore }) => useThemeStore().initThemeSettingsFromServer())
        .catch(error => {
          // eslint-disable-next-line no-console
          console.warn('加载主题设置失败:', error);
        }),
      import('../dict')
        .then(({ useDictStore }) => useDictStore().initDict())
        .catch(error => {
          // eslint-disable-next-line no-console
          console.warn('加载字典数据失败:', error);
        })
    ]);
  }

  async function loginByToken(loginToken: Api.Auth.LoginToken & { RefreshToken?: string; refreshToken?: string }) {
    // 1. stored in the localStorage, the later requests need it in headers
    setToken(loginToken.AccessToken);
    const refreshToken = String(loginToken.RefreshToken || loginToken.refreshToken || '').trim();
    if (refreshToken) {
      setRefreshToken(refreshToken);
    }

    // 2. get user info
    const pass = await getUserInfo();

    if (pass) {
      token.value = loginToken.AccessToken;
      await loadUserPreferencesAfterAuth();
      return true;
    }

    return false;
  }

  async function loginByExternalPayload(payload: Record<string, any>, redirect = true): Promise<boolean> {
    const extToken = extractExternalToken(payload);
    if (!extToken) return false;
    startLoading();
    try {
      const pass = await loginByToken({
        UserID: Number(payload.UserID || 0),
        RoleID: Number(payload.RoleID || 0),
        NickName: String(payload.NickName || ''),
        UserName: String(payload.UserName || ''),
        CreateAt: String(payload.CreateAt || ''),
        AccessToken: extToken,
        Expires: Number(payload.Expires || 0)
      });
      if (pass) {
        clearExternalAuthAttemptFlag();
        const isClear = checkTabClear();
        await redirectFromLogin(isClear ? false : redirect);
        return true;
      }
      await resetStore();
      return false;
    } finally {
      endLoading();
    }
  }

  async function getUserInfo() {
    const { data: info, error } = await fetchGetUserInfo();

    if (!error) {
      // update store
      Object.assign(userInfo, info);

      return true;
    }

    return false;
  }

  async function initUserInfo() {
    const hasToken = getToken();

    if (hasToken) {
      const pass = await getUserInfo();

      if (pass) {
        await loadUserPreferencesAfterAuth();
      } else {
        await resetStore();
      }
    }
  }

  return {
    token,
    userInfo,
    isStaticSuper,
    isLogin,
    loginLoading,
    resetStore,
    login,
    loginByExternalPayload,
    initUserInfo,
    accountKey: getCurrentAccountKey()
  };
});
