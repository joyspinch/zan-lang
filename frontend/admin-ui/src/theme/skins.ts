import { cloneThemeData, mergeThemeSettings } from './settings';

type Settings = App.Theme.ThemeSetting;
export type SkinSource = Partial<Settings> & { name: string; desc: string; i18nkey?: string; [key: string]: unknown };

export function makeSkin(id: string, source: SkinSource) {
  const { name, desc, i18nkey, version: _version, ...values } = source;
  const settings = mergeThemeSettings(values);
  const dark = settings.themeScheme === 'dark';
  const colors = dark ? settings.tokens.dark?.colors : settings.tokens.light.colors;
  return {
    id,
    name,
    desc,
    i18nkey,
    settings,
    dark,
    preview: {
      '--sample-bg': colors?.layout,
      '--sample-surface': colors?.container,
      '--sample-text': colors?.['base-text'],
      '--sample-accent': settings.themeColor
    }
  };
}

export type Skin = ReturnType<typeof makeSkin>;

export function matchesSkin(current: Settings, skin: Skin) {
  const target = skin.settings;
  const mode = skin.dark ? 'dark' : 'light';
  return (
    current.themeScheme === target.themeScheme &&
    current.themeColor.toLowerCase() === target.themeColor.toLowerCase() &&
    current.tokens[mode]?.colors?.layout === target.tokens[mode]?.colors?.layout &&
    current.themeRadius === target.themeRadius &&
    current.isInfoFollowPrimary === target.isInfoFollowPrimary &&
    current.compactLayout === target.compactLayout &&
    (Object.keys(target.otherColor) as (keyof Settings['otherColor'])[]).every(
      key => current.otherColor[key] === target.otherColor[key]
    )
  );
}

/** Skin changes leave navigation, accessibility, watermark and feature switches alone. */
export function applySkin(current: Settings, skin: Skin): Settings {
  const target = skin.settings;
  const next: Settings = {
    ...current,
    themeScheme: target.themeScheme,
    themeColor: target.themeColor,
    themeRadius: target.themeRadius,
    compactLayout: target.compactLayout,
    otherColor: { ...target.otherColor },
    isInfoFollowPrimary: target.isInfoFollowPrimary,
    tokens: cloneThemeData(target.tokens),
    naiveui: target.naiveui && cloneThemeData(target.naiveui)
  };
  if (current.compactLayout !== target.compactLayout) {
    next.header = { ...current.header, height: target.header.height };
    next.tab = { ...current.tab, height: target.tab.height };
    next.sider = { ...current.sider, width: target.sider.width, collapsedWidth: target.sider.collapsedWidth };
    next.footer = { ...current.footer, visible: target.footer.visible, height: target.footer.height };
  }
  return next;
}
