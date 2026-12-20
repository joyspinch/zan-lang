import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAuxiliaryColorFilter,
  computeThemeRadiusMetrics,
  createThemeToken,
  getNaiveThemeColors
} from './theme-helpers.ts';

test('createThemeToken merges light palette with nprogress and overlays dark overrides', () => {
  const palette = {
    primary: '#3366ff',
    'primary-500': '#3366ff',
    'primary-700': '#1f44b8'
  } as unknown as App.Theme.ThemePaletteColor;

  const tokens = {
    light: {
      colors: {
        container: '#ffffff',
        layout: '#f5f6f8',
        inverted: '#001428',
        'base-text': '#1f1f1f'
      },
      boxShadow: {
        header: '0 1px 2px #00000014',
        sider: '2px 0 8px #00000014',
        tab: '0 1px 2px #00000014'
      }
    },
    dark: {
      colors: {
        container: '#1c1c1e',
        layout: '#121214',
        'base-text': '#e5e5e7'
      },
      boxShadow: {
        header: '0 1px 2px #00000066'
      }
    }
  } as unknown as App.Theme.ThemeSetting['tokens'];

  const { themeTokens, darkThemeTokens } = createThemeToken(palette, tokens);

  assert.equal(themeTokens.colors.nprogress, '#3366ff');
  assert.equal(themeTokens.colors.container, '#ffffff');
  assert.equal(darkThemeTokens.colors.container, '#1c1c1e');
  assert.equal(darkThemeTokens.colors.primary, '#3366ff');
  assert.equal(darkThemeTokens.boxShadow.header, '0 1px 2px #00000066');
  assert.equal(darkThemeTokens.boxShadow.sider, '2px 0 8px #00000014');
});

test('getNaiveThemeColors emits standard, suppl, hover, pressed, and active alpha variants', () => {
  const colors = {
    primary: '#2563eb'
  } as unknown as App.Theme.ThemeColor;
  const palette = {
    'primary-500': '#3b82f6',
    'primary-700': '#1d4ed8'
  } as unknown as App.Theme.ThemePaletteColor;

  const result = getNaiveThemeColors(colors, palette);
  assert.equal(result.primaryColor, '#2563eb');
  assert.equal(result.primaryColorSuppl, '#2563eb');
  assert.equal(result.primaryColorHover, '#3b82f6');
  assert.equal(result.primaryColorPressed, '#1d4ed8');
  assert.ok(typeof result.primaryColorActive === 'string' && result.primaryColorActive.length > 0);
  assert.notEqual(result.primaryColorActive, '#2563eb');
});

test('buildAuxiliaryColorFilter and computeThemeRadiusMetrics enforce expected bounds', () => {
  assert.equal(buildAuxiliaryColorFilter(false, false), '');
  assert.equal(buildAuxiliaryColorFilter(true, false), 'grayscale(100%)');
  assert.equal(buildAuxiliaryColorFilter(false, true), 'invert(80%)');
  assert.equal(buildAuxiliaryColorFilter(true, true), 'grayscale(100%) invert(80%)');

  assert.deepEqual(computeThemeRadiusMetrics(2), {
    borderRadius: '2px',
    borderRadiusSmall: '4px',
    cardBorderRadius: '4px'
  });
  assert.deepEqual(computeThemeRadiusMetrics(8), {
    borderRadius: '8px',
    borderRadiusSmall: '6px',
    cardBorderRadius: '10px'
  });
  assert.deepEqual(computeThemeRadiusMetrics(16), {
    borderRadius: '16px',
    borderRadiusSmall: '14px',
    cardBorderRadius: '14px'
  });
});
