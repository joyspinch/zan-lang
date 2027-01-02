declare namespace App {
  namespace Theme {
    type ColorPaletteNumber = import('@/theme/color').ColorPaletteNumber;
    type NaiveUIThemeOverride = import('naive-ui').GlobalThemeOverrides;
    type GridDensity = 'auto' | 'compact' | 'standard' | 'comfortable';

    interface ThemeSetting {
      naiveui?: NaiveUIThemeOverride;
      themeScheme: UnionKey.ThemeScheme;
      grayscale: boolean;
      colourWeakness: boolean;
      themeColor: string;
      themeRadius: number;
      compactLayout: boolean;
      gridDensity: GridDensity;
      otherColor: OtherColor;
      isInfoFollowPrimary: boolean;
      layout: {
        mode: UnionKey.ThemeLayoutMode;
        scrollMode: UnionKey.ThemeScrollMode;
      };
      page: {
        animate: boolean;
        animateMode: UnionKey.ThemePageAnimateMode;
      };
      header: {
        height: number;
        breadcrumb: {
          visible: boolean;
          showIcon: boolean;
        };
        multilingual: {
          visible: boolean;
        };
        globalSearch: {
          visible: boolean;
        };
      };
      tab: {
        visible: boolean;
        cache: boolean;
        height: number;
        mode: UnionKey.ThemeTabMode;
        closeTabByMiddleClick: boolean;
      };
      fixedHeaderAndTab: boolean;
      sider: {
        inverted: boolean;
        width: number;
        collapsedWidth: number;
      };
      footer: {
        visible: boolean;
        fixed: boolean;
        height: number;
        right: boolean;
      };
      watermark: {
        visible: boolean;
        text: string;
        enableUserName: boolean;
        enableTime: boolean;
        timeFormat: string;
      };
      tokens: {
        light: ThemeSettingToken;
        dark?: {
          [K in keyof ThemeSettingToken]?: Partial<ThemeSettingToken[K]>;
        };
      };
    }

    interface OtherColor {
      info: string;
      success: string;
      warning: string;
      error: string;
    }

    interface ThemeColor extends OtherColor {
      primary: string;
    }

    type ThemeColorKey = keyof ThemeColor;

    type ThemePaletteColor = {
      [key in ThemeColorKey | `${ThemeColorKey}-${ColorPaletteNumber}`]: string;
    };

    type BaseToken = Record<string, Record<string, string>>;

    interface ThemeSettingTokenColor {
      nprogress?: string;
      container: string;
      layout: string;
      inverted: string;
      'base-text': string;
    }

    interface ThemeSettingTokenBoxShadow {
      header: string;
      sider: string;
      tab: string;
    }

    interface ThemeSettingToken {
      colors: ThemeSettingTokenColor;
      boxShadow: ThemeSettingTokenBoxShadow;
    }

    type ThemeTokenColor = ThemePaletteColor & ThemeSettingTokenColor;

    type ThemeTokenCSSVars = {
      colors: ThemeTokenColor & { [key: string]: string };
      boxShadow: ThemeSettingTokenBoxShadow & { [key: string]: string };
    };
  }

  namespace Global {
    type VNode = import('vue').VNode;
    type RouteLocationNormalizedLoaded = import('vue-router').RouteLocationNormalizedLoaded;
    type RouteKey = import('@/router/routes/zan-routes').ZanRouteKey;
    type RouteMap = import('@/router/routes/zan-routes').ZanRouteMap;
    type RoutePath = import('@/router/routes/zan-routes').ZanRoutePath;
    type LastLevelRouteKey = import('@/router/routes/zan-routes').ZanRouteKey;

    type RouterPushOptions = {
      query?: Record<string, string>;
      params?: Record<string, string>;
    };

    interface HeaderProps {
      showLogo?: boolean;
      showMenuToggler?: boolean;
      showMenu?: boolean;
    }

    type Menu = {
      key: string;
      label: string;
      i18nKey?: I18n.I18nKey | null;
      routeKey: RouteKey;
      routePath: RoutePath;
      icon?: () => VNode;
      children?: Menu[];
    };

    type Breadcrumb = Omit<Menu, 'children'> & {
      options?: Breadcrumb[];
    };

    type TabRoute = Pick<RouteLocationNormalizedLoaded, 'name' | 'path' | 'meta'> &
      Partial<Pick<RouteLocationNormalizedLoaded, 'fullPath' | 'query' | 'matched'>>;

    type Tab = {
      id: string;
      label: string;
      newLabel?: string;
      oldLabel?: string;
      routeKey: LastLevelRouteKey;
      routePath: RoutePath;
      fullPath: string;
      fixedIndex?: number | null;
      icon?: string;
      localIcon?: string;
      i18nKey?: I18n.I18nKey | null;
    };

    type FormRule = import('naive-ui').FormItemRule;

    type DropdownKey = 'closeCurrent' | 'closeOther' | 'closeLeft' | 'closeRight' | 'closeAll' | 'pin' | 'unpin';
  }

  namespace I18n {
    type BuiltinRouteKey = import('@/router/routes/zan-routes').BuiltinRouteKey;

    type LangType = 'en-US' | 'zh-CN';

    type LangOption = {
      label: string;
      key: LangType;
    };

    type I18nRouteKey = Exclude<BuiltinRouteKey, 'root' | 'not-found'>;

    type FormMsg = {
      required: string;
      invalid: string;
    };

    type Schema = {
      system: {
        title: string;
        updateTitle: string;
        updateContent: string;
        updateConfirm: string;
        updateCancel: string;
      };
      common: {
        action: string;
        add: string;
        addSuccess: string;
        backToHome: string;
        batchDelete: string;
        cancel: string;
        close: string;
        check: string;
        expandColumn: string;
        columnSetting: string;
        config: string;
        confirm: string;
        delete: string;
        deleteSuccess: string;
        confirmDelete: string;
        edit: string;
        warning: string;
        error: string;
        index: string;
        keywordSearch: string;
        logout: string;
        logoutConfirm: string;
        lookForward: string;
        modify: string;
        modifySuccess: string;
        noData: string;
        operate: string;
        pleaseCheckValue: string;
        refresh: string;
        reset: string;
        search: string;
        switch: string;
        tip: string;
        trigger: string;
        update: string;
        updateSuccess: string;
        userCenter: string;
        yesOrNo: {
          yes: string;
          no: string;
        };
      };
      request: {
        logout: string;
        logoutMsg: string;
        logoutWithModal: string;
        logoutWithModalMsg: string;
        tokenExpired: string;
      };
      theme: {
        themeDrawerTitle: string;
        tabs: {
          appearance: string;
          layout: string;
          general: string;
          preset: string;
        };
        appearance: {
          themeSchema: { title: string } & Record<UnionKey.ThemeScheme, string>;
          grayscale: string;
          colourWeakness: string;
          themeColor: {
            title: string;
            followPrimary: string;
          } & Record<Theme.ThemeColorKey, string>;
          themeRadius: {
            title: string;
          };
          gridDensity: { title: string; hint: string } & Record<Theme.GridDensity, string>;
          preset: {
            title: string;
            hint: string;
            custom: string;
            [key: string]:
              | {
                  name: string;
                  desc: string;
                }
              | string;
          };
        };
        layout: {
          layoutMode: { title: string } & Record<UnionKey.ThemeLayoutMode, string> & {
              [K in `${UnionKey.ThemeLayoutMode}_detail`]: string;
            };
          tab: {
            title: string;
            visible: string;
            cache: string;
            cacheTip: string;
            height: string;
            mode: { title: string } & Record<UnionKey.ThemeTabMode, string>;
            closeByMiddleClick: string;
            closeByMiddleClickTip: string;
          };
          header: {
            title: string;
            height: string;
            breadcrumb: {
              visible: string;
              showIcon: string;
            };
          };
          sider: {
            title: string;
            inverted: string;
            width: string;
            collapsedWidth: string;
          };
          footer: {
            title: string;
            visible: string;
            fixed: string;
            height: string;
            right: string;
          };
          content: {
            title: string;
            scrollMode: { title: string; tip: string } & Record<UnionKey.ThemeScrollMode, string>;
            page: {
              animate: string;
              mode: { title: string } & Record<UnionKey.ThemePageAnimateMode, string>;
            };
            fixedHeaderAndTab: string;
          };
        };
        general: {
          title: string;
          watermark: {
            title: string;
            visible: string;
            text: string;
            enableUserName: string;
            enableTime: string;
            timeFormat: string;
          };
          multilingual: {
            title: string;
            visible: string;
          };
          globalSearch: {
            title: string;
            visible: string;
          };
        };
        configOperation: {
          saveConfig: string;
          saveSuccessMsg: string;
          saveErrorMsg: string;
          undo: string;
          localOnly: string;
          resetConfig: string;
        };
      };
      route: Record<I18nRouteKey, string>;
      page: {
        login: {
          common: {
            userNameLabel: string;
            passwordLabel: string;
            userNamePlaceholder: string;
            phonePlaceholder: string;
            codePlaceholder: string;
            passwordPlaceholder: string;
            confirmPasswordPlaceholder: string;
            confirm: string;
            back: string;
            validateSuccess: string;
            loginSuccess: string;
            welcomeBack: string;
          };
          pwdLogin: {
            title: string;
            rememberMe: string;
            forgetPassword: string;
          };
          codeLogin: {
            getCode: string;
            sendCodeSuccess: string;
          };
          resetPwd: {
            title: string;
            email: string;
            code: string;
            password: string;
            back: string;
            success: string;
            invalid: string;
          };
        };
      };
      form: {
        required: string;
        userName: FormMsg;
        phone: FormMsg;
        pwd: FormMsg;
        confirmPwd: FormMsg;
        code: FormMsg;
        email: FormMsg;
      };
      dropdown: Record<Global.DropdownKey, string>;
      icon: {
        themeConfig: string;
        themeSchema: string;
        lang: string;
        fullscreen: string;
        fullscreenExit: string;
        reload: string;
        collapse: string;
        expand: string;
        pin: string;
        unpin: string;
      };
      datatable: {
        itemCount: string;
      };
    };

    type GetI18nKey<T extends Record<string, unknown>, K extends keyof T = keyof T> = K extends string
      ? T[K] extends Record<string, unknown>
        ? `${K}.${GetI18nKey<T[K]>}`
        : K
      : never;

    type I18nKey = GetI18nKey<Schema>;

    type TranslateOptions<Locales extends string> = import('vue-i18n').TranslateOptions<Locales>;

    interface $T {
      (key: I18nKey): string;
      (key: I18nKey, plural: number, options?: TranslateOptions<LangType>): string;
      (key: I18nKey, defaultMsg: string, options?: TranslateOptions<I18nKey>): string;
      (key: I18nKey, list: unknown[], options?: TranslateOptions<I18nKey>): string;
      (key: I18nKey, list: unknown[], plural: number): string;
      (key: I18nKey, list: unknown[], defaultMsg: string): string;
      (key: I18nKey, named: Record<string, unknown>, options?: TranslateOptions<LangType>): string;
      (key: I18nKey, named: Record<string, unknown>, plural: number): string;
      (key: I18nKey, named: Record<string, unknown>, defaultMsg: string): string;
    }
  }

  namespace Service {
    type OtherBaseURLKey = 'demo';

    interface ServiceConfigItem {
      baseURL: string;
      proxyPattern: string;
    }

    interface OtherServiceConfigItem extends ServiceConfigItem {
      key: OtherBaseURLKey;
    }

    interface ServiceConfig extends ServiceConfigItem {
      other: OtherServiceConfigItem[];
    }

    interface SimpleServiceConfig extends Pick<ServiceConfigItem, 'baseURL'> {
      other: Record<OtherBaseURLKey, string>;
    }

    type Response<T = unknown> = {
      resp_code: string;
      msg: string;
      data: T;
    };
  }
}
