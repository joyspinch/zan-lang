import { addColorAlpha } from '@/theme/color';

/**
 * Create theme token css vars value by theme settings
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

export type NaiveColorScene = '' | 'Suppl' | 'Hover' | 'Pressed' | 'Active';
export type NaiveColorKey = `${App.Theme.ThemeColorKey}Color${NaiveColorScene}`;
export type NaiveThemeColor = Partial<Record<NaiveColorKey, string>>;

export function getNaiveThemeColors(
  colors: App.Theme.ThemeColor,
  palette: App.Theme.ThemePaletteColor
): NaiveThemeColor {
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

export function buildAuxiliaryColorFilter(grayscaleMode = false, colourWeakness = false): string {
  return [grayscaleMode ? 'grayscale(100%)' : '', colourWeakness ? 'invert(80%)' : ''].filter(Boolean).join(' ');
}

export function computeThemeRadiusMetrics(themeRadius: number) {
  return {
    borderRadius: `${themeRadius}px`,
    borderRadiusSmall: `${Math.max(4, themeRadius - 2)}px`,
    cardBorderRadius: `${Math.min(14, themeRadius + 2)}px`
  };
}
