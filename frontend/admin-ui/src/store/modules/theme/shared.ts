import type { GlobalThemeOverrides } from 'naive-ui';
import { defu } from 'defu';
import { addColorAlpha, getColorPalette, getRgb } from '@sa/color';
import { DARK_CLASS } from '@/constants/app';
import { toggleHtmlClass } from '@/utils/common';
import { getScopedLocalStorageItem, setScopedLocalStorageItem } from '@/utils/account';
import { mergeThemeSettings, overrideThemeSettings, themeSettings } from '@/theme/settings';
import { themeVars } from '@/theme/vars';
import { accentText, controlForeground } from '@/theme/contrast';
import { workbenchTheme } from '@/theme/workbench';

/** Init theme settings */
export function initThemeSettings() {
  const isProd = import.meta.env.PROD;

  // if it is development mode, the theme settings will not be cached, by update `themeSettings` in `src/theme/settings.ts` to update theme settings
  if (!isProd) return structuredClone(themeSettings);

  // if it is production mode, the theme settings will be cached in localStorage
  // if want to update theme settings when publish new version, please update `overrideThemeSettings` in `src/theme/settings.ts`

  const localSettings = getScopedLocalStorageItem<App.Theme.ThemeSetting>('themeSettings');

  let settings = mergeThemeSettings(localSettings ?? {});

  const isOverride = getScopedLocalStorageItem<string>('overrideThemeFlag') === BUILD_TIME;

  if (!isOverride) {
    settings = mergeThemeSettings(overrideThemeSettings, settings);

    setScopedLocalStorageItem('overrideThemeFlag', BUILD_TIME);
  }

  return settings;
}

/**
 * create theme token css vars value by theme settings
 *
 * @param paletteColors Shared with the component theme
 */
export function createThemeToken(paletteColors: App.Theme.ThemePaletteColor, tokens: App.Theme.ThemeSetting['tokens']) {
  const { light, dark } = tokens;

  const themeTokens: App.Theme.ThemeTokenCSSVars = {
    colors: {
      ...paletteColors,
      nprogress: paletteColors.primary,
      ...light.colors
    },
    boxShadow: {
      ...light.boxShadow
    }
  };

  const darkThemeTokens: App.Theme.ThemeTokenCSSVars = {
    colors: {
      ...themeTokens.colors,
      ...dark?.colors
    },
    boxShadow: {
      ...themeTokens.boxShadow,
      ...dark?.boxShadow
    }
  };

  return {
    themeTokens,
    darkThemeTokens
  };
}

/**
 * Create theme palette colors
 *
 * @param colors Theme colors
 * @param [recommended=false] Use recommended color. Default is `false`
 */
export function createThemePaletteColors(colors: App.Theme.ThemeColor, recommended = false) {
  const colorKeys = Object.keys(colors) as App.Theme.ThemeColorKey[];
  const colorPaletteVar = {} as App.Theme.ThemePaletteColor;

  colorKeys.forEach(key => {
    const colorMap = getColorPalette(colors[key], recommended);

    colorPaletteVar[key] = colorMap.get(500)!;

    colorMap.forEach((hex, number) => {
      colorPaletteVar[`${key}-${number}`] = hex;
    });
  });

  return colorPaletteVar;
}

/**
 * Get css var by tokens
 *
 * @param tokens Theme base tokens
 */
function getCssVarByTokens(tokens: App.Theme.BaseToken) {
  const styles: string[] = [];
  const ink = getRgb(tokens.colors['base-text']);
  const surface = getRgb(tokens.colors.container);

  function removeVarPrefix(value: string) {
    return value.replace('var(', '').replace(')', '');
  }

  function removeRgbPrefix(value: string) {
    return value.replace('rgb(', '').replace(')', '');
  }

  for (const [key, tokenValues] of Object.entries(themeVars)) {
    for (const [tokenKey, tokenValue] of Object.entries(tokenValues)) {
      let cssVarsKey = removeVarPrefix(tokenValue);
      let cssValue = tokens[key][tokenKey];

      if (key === 'colors') {
        cssVarsKey = removeRgbPrefix(cssVarsKey);
        const rgb = getRgb(cssValue);
        if (['primary', 'info', 'success', 'warning', 'error'].includes(tokenKey)) {
          const accent = accentText(rgb, ink, surface);
          const fg = `rgb(${accent.r} ${accent.g} ${accent.b})`;
          if (tokenKey === 'primary') styles.push(`--zan-on-primary: ${controlForeground(rgb)}`, `--zan-accent: ${fg}`);
          else styles.push(`--zan-status-${tokenKey}-text: ${fg}`);
        }
        const { r, g, b } = rgb;
        cssValue = `${r} ${g} ${b}`;
      }

      styles.push(`${cssVarsKey}: ${cssValue}`);
    }
  }

  const styleStr = styles.join(';');

  return styleStr;
}

/**
 * Add theme vars to global
 *
 * @param tokens
 */
export function addThemeVarsToGlobal(tokens: App.Theme.BaseToken, darkTokens: App.Theme.BaseToken) {
  const cssVarStr = getCssVarByTokens(tokens);
  const darkCssVarStr = getCssVarByTokens(darkTokens);

  const css = `
    :root {
      ${cssVarStr}
    }
  `;

  const darkCss = `
    html.${DARK_CLASS} {
      ${darkCssVarStr}
    }
  `;

  const styleId = 'theme-vars';

  const style = document.getElementById(styleId) || document.createElement('style');
  const text = css + darkCss;
  if (style.textContent !== text) style.textContent = text;
  if (!style.isConnected) {
    style.id = styleId;
    document.head.appendChild(style);
  }
}

/**
 * Toggle css dark mode
 *
 * @param darkMode Is dark mode
 */
export function toggleCssDarkMode(darkMode = false) {
  const { add, remove } = toggleHtmlClass(DARK_CLASS);

  if (darkMode) {
    add();
  } else {
    remove();
  }
}

/**
 * Toggle auxiliary color modes
 *
 * @param grayscaleMode
 * @param colourWeakness
 */
export function toggleAuxiliaryColorModes(grayscaleMode = false, colourWeakness = false) {
  const htmlElement = document.documentElement;
  htmlElement.style.filter = [grayscaleMode ? 'grayscale(100%)' : '', colourWeakness ? 'invert(80%)' : '']
    .filter(Boolean)
    .join(' ');
}

type NaiveColorScene = '' | 'Suppl' | 'Hover' | 'Pressed' | 'Active';
type NaiveColorKey = `${App.Theme.ThemeColorKey}Color${NaiveColorScene}`;
type NaiveThemeColor = Partial<Record<NaiveColorKey, string>>;
function getNaiveThemeColors(colors: App.Theme.ThemeColor, palette: App.Theme.ThemePaletteColor) {
  const themeColors: NaiveThemeColor = {};
  for (const key of Object.keys(colors) as App.Theme.ThemeColorKey[]) {
    themeColors[`${key}Color`] = colors[key];
    themeColors[`${key}ColorSuppl`] = colors[key];
    themeColors[`${key}ColorHover`] = palette[`${key}-500`];
    themeColors[`${key}ColorPressed`] = palette[`${key}-700`];
    themeColors[`${key}ColorActive`] = addColorAlpha(colors[key], 0.1);
  }
  return themeColors;
}

/**
 * Get naive theme
 *
 * @param colors Theme colors
 * @param settings Theme settings object
 * @param overrides Optional manual overrides from preset
 */
export function getNaiveTheme(
  colors: App.Theme.ThemeColor,
  palette: App.Theme.ThemePaletteColor,
  settings: App.Theme.ThemeSetting,
  darkMode = false,
  overrides?: GlobalThemeOverrides
) {
  const { primary: colorLoading } = colors;
  const activeColors = darkMode
    ? { ...settings.tokens.light.colors, ...settings.tokens.dark?.colors }
    : settings.tokens.light.colors;
  const surfaceBg = activeColors.container;
  const layoutBg = activeColors.layout;
  const workbench = workbenchTheme(surfaceBg, activeColors['base-text'], colors.primary, settings.compactLayout);

  const theme: GlobalThemeOverrides = {
    ...workbench,
    common: {
      ...workbench.common,
      ...getNaiveThemeColors(colors, palette),
      bodyColor: layoutBg,
      cardColor: surfaceBg,
      modalColor: surfaceBg,
      popoverColor: surfaceBg,
      tableColor: surfaceBg,
      borderRadius: `${settings.themeRadius}px`,
      borderRadiusSmall: `${Math.max(4, settings.themeRadius - 2)}px`,
      fontFamily:
        "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      fontFamilyMono:
        "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace"
    },
    Button: {
      ...workbench.Button,
      textColorHoverPrimary: controlForeground(getRgb(palette['primary-500'])),
      textColorPressedPrimary: controlForeground(getRgb(palette['primary-700'])),
      textColorFocusPrimary: controlForeground(getRgb(palette['primary-500']))
    },
    Menu: {
      itemHeight: settings.compactLayout ? '34px' : '40px',
      itemIconSize: '18px',
      itemBorderRadius: `${settings.themeRadius}px`,
      itemColorActive: 'var(--zan-active)',
      itemColorActiveHover: 'var(--zan-active)',
      itemTextColorActive: 'var(--zan-accent)',
      itemTextColorActiveHover: 'var(--zan-accent)',
      itemIconColorActive: 'var(--zan-accent)',
      itemTextColorChildActive: 'var(--zan-accent)'
    },
    DataTable: {
      thColor: 'color-mix(in srgb, var(--zan-ink) 5%, var(--zan-surface))',
      tdColor: surfaceBg,
      tdColorHover: 'color-mix(in srgb, var(--zan-accent) 6%, var(--zan-surface))'
    },
    Card: {
      borderRadius: `${Math.min(14, settings.themeRadius + 2)}px`,
      color: surfaceBg,
      colorModal: surfaceBg,
      colorPopover: surfaceBg
    },
    LoadingBar: {
      colorLoading
    },
    Tag: {
      ...workbench.Tag,
      borderRadius: `${Math.max(4, settings.themeRadius - 2)}px`
    }
  };

  // If there are overrides, merge them with priority
  // overrides has higher priority than auto-generated theme
  return overrides ? defu(overrides, theme) : theme;
}
