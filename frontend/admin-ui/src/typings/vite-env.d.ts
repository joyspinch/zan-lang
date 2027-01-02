declare namespace Env {
  type RouterHistoryMode = 'hash' | 'history' | 'memory';

  // eslint-disable-next-line @typescript-eslint/no-shadow
  interface ImportMeta extends ImportMetaEnv {}
}

interface ImportMetaEnv {
  readonly VITE_BASE_URL: string;
  readonly VITE_APP_TITLE: string;
  readonly VITE_APP_DESC: string;
  readonly VITE_ROUTER_HISTORY_MODE?: Env.RouterHistoryMode;
  readonly VITE_ICON_PREFIX: 'icon';
  readonly VITE_ICON_LOCAL_PREFIX: 'icon-local';
  readonly VITE_SERVICE_BASE_URL: string;
  readonly VITE_SERVICE_BASE_URL_LOCAL?: string;
  readonly VITE_SERVICE_REFRESH_TOKEN_URL?: string;
  readonly VITE_SERVICE_SUCCESS_CODE: string;
  readonly VITE_SERVICE_LOGOUT_CODES: string;
  readonly VITE_SERVICE_MODAL_LOGOUT_CODES: string;
  readonly VITE_SERVICE_EXPIRED_TOKEN_CODES: string;
  readonly VITE_OTHER_SERVICE_BASE_URL: string;
  readonly VITE_HTTP_PROXY?: CommonType.YesOrNo;
  readonly VITE_AUTH_ROUTE_MODE?: 'static' | 'dynamic';
  readonly VITE_ROUTE_HOME: import('@/router/routes/zan-routes').ZanRouteKey;
  readonly VITE_MENU_ICON: string;
  readonly VITE_SOURCE_MAP?: CommonType.YesOrNo;
  readonly VITE_ICONIFY_URL?: string;
  readonly VITE_STORAGE_PREFIX?: string;
  readonly VITE_AUTOMATICALLY_DETECT_UPDATE?: CommonType.YesOrNo;
  readonly VITE_PROXY_LOG?: CommonType.YesOrNo;
  readonly VITE_DEVTOOLS_LAUNCH_EDITOR?: import('vite-plugin-vue-devtools').VitePluginVueDevToolsOptions['launchEditor'];
}
