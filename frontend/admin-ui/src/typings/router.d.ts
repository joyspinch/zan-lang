import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    title: string;
    i18nKey?: App.I18n.I18nKey | null;
    roles?: string[];
    keepAlive?: boolean | null;
    constant?: boolean | null;
    icon?: string;
    localIcon?: string;
    iconFontSize?: number;
    order?: number | null;
    href?: string | null;
    hideInMenu?: boolean | null;
    activeMenu?: import('@/router/routes/zan-routes').ZanRouteKey | null;
    multiTab?: boolean | null;
    fixedIndexInTab?: number | null;
    query?: { key: string; value: string }[] | null;
  }
}
