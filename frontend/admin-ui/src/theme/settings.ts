import { defu } from 'defu';

/** Default theme settings */
export const themeSettings: App.Theme.ThemeSetting = {
  themeScheme: 'light',
  grayscale: false,
  colourWeakness: false,
  recommendColor: false,
  themeColor: '#2b5cff',
  themeRadius: 8,
  otherColor: {
    info: '#0284c7',
    success: '#16a34a',
    warning: '#d97706',
    error: '#dc2626'
  },
  isInfoFollowPrimary: true,
  layout: {
    mode: 'vertical',
    scrollMode: 'content'
  },
  page: {
    animate: true,
    animateMode: 'fade-slide'
  },
  header: {
    height: 52,
    breadcrumb: {
      visible: true,
      showIcon: true
    },
    multilingual: {
      visible: true
    },
    globalSearch: {
      visible: true
    }
  },
  tab: {
    visible: true,
    cache: true,
    height: 40,
    mode: 'slider',
    closeTabByMiddleClick: true
  },
  fixedHeaderAndTab: true,
  sider: {
    inverted: false,
    width: 224,
    collapsedWidth: 64,
    mixWidth: 90,
    mixCollapsedWidth: 64,
    mixChildMenuWidth: 200,
    autoSelectFirstMenu: false
  },
  footer: {
    visible: true,
    fixed: false,
    height: 36,
    right: true
  },
  watermark: {
    visible: false,
    text: '',
    enableUserName: false,
    enableTime: false,
    timeFormat: 'YYYY-MM-DD HH:mm'
  },
  tokens: {
    light: {
      colors: {
        container: 'rgb(255, 255, 255)',
        layout: 'rgb(245, 247, 252)',
        inverted: 'rgb(15, 20, 40)',
        'base-text': 'rgb(15, 20, 40)'
      },
      boxShadow: {
        header: '0 1px 0 rgb(32 41 56 / 0.07)',
        sider: '1px 0 0 rgb(32 41 56 / 0.07)',
        tab: '0 1px 0 rgb(32 41 56 / 0.07)'
      }
    },
    dark: {
      colors: {
        container: 'rgb(41, 44, 49)',
        layout: 'rgb(32, 34, 38)',
        'base-text': 'rgb(238, 240, 243)'
      },
      boxShadow: {
        header: '0 1px 0 rgb(255 255 255 / 0.08)',
        sider: '1px 0 0 rgb(255 255 255 / 0.08)',
        tab: '0 1px 0 rgb(255 255 255 / 0.08)'
      }
    }
  }
};

/** Merge older partial account preferences without sharing writable defaults. */
export function mergeThemeSettings(values: Partial<App.Theme.ThemeSetting>, defaults = themeSettings): App.Theme.ThemeSetting {
  const merged = defu(values, structuredClone(defaults));
  return { ...merged, naiveui: merged.naiveui ?? undefined };
}

/**
 * Override theme settings
 *
 * If publish new version, use `overrideThemeSettings` to override certain theme settings
 */
export const overrideThemeSettings: Partial<App.Theme.ThemeSetting> = {};
