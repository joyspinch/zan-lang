import { defu } from 'defu';

/** Zan AdminUI 默认主题与工作台几何配置 */
export const themeSettings: App.Theme.ThemeSetting = {
  themeScheme: 'light',
  grayscale: false,
  colourWeakness: false,
  themeColor: '#2b5cff',
  themeRadius: 8,
  compactLayout: false,
  gridDensity: 'auto',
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
    collapsedWidth: 64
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

const gridRowHeights = { compact: 30, standard: 36, comfortable: 42 } as const;

export function resolveGridRowHeight({ gridDensity, compactLayout }: App.Theme.ThemeSetting) {
  return gridDensity === 'auto' ? gridRowHeights[compactLayout ? 'compact' : 'standard'] : gridRowHeights[gridDensity];
}

export function cloneThemeData<T>(input: T): T {
  if (input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map(item => cloneThemeData(item)) as unknown as T;
  }
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    out[key] = cloneThemeData(source[key]);
  }
  return out as T;
}

/** Merge older partial account preferences without sharing writable defaults. */
export function mergeThemeSettings(
  values: Partial<App.Theme.ThemeSetting> | Record<string, unknown>,
  defaults = themeSettings
): App.Theme.ThemeSetting {
  const input = (values || {}) as Record<string, unknown>;
  const merged = defu(input, cloneThemeData(defaults)) as App.Theme.ThemeSetting & Record<string, unknown>;
  const inputHeader =
    input.header && typeof input.header === 'object' ? (input.header as Record<string, unknown>) : null;
  if (input.compactLayout == null && typeof inputHeader?.height === 'number') {
    merged.compactLayout = inputHeader.height <= 44;
  }
  if (merged.gridDensity !== 'auto' && !Object.prototype.hasOwnProperty.call(gridRowHeights, merged.gridDensity)) {
    merged.gridDensity = 'auto';
  }
  if (merged.layout.mode !== 'vertical' && merged.layout.mode !== 'horizontal') {
    merged.layout.mode = 'vertical';
  }
  if (merged.tab.mode !== 'slider' && merged.tab.mode !== 'button') {
    merged.tab.mode = 'slider';
  }
  delete merged.recommendColor;
  if (merged.sider) {
    const siderRecord = merged.sider as unknown as Record<string, unknown>;
    delete siderRecord.mixWidth;
    delete siderRecord.mixCollapsedWidth;
    delete siderRecord.mixChildMenuWidth;
    delete siderRecord.autoSelectFirstMenu;
  }
  return { ...merged, naiveui: merged.naiveui ?? undefined };
}

export const overrideThemeSettings: Partial<App.Theme.ThemeSetting> = {};
