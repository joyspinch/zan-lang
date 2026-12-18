import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';
import dayjs from 'dayjs';
import { useDebounceFn, useNow, usePreferredColorScheme } from '@vueuse/core';
import { defineStore } from 'pinia';
import { getPaletteColorByNumber } from '@sa/color';
import { getThemeSettingsAsync, saveThemeSettingsAsync } from '@/service/api/common';
import { mergeThemeSettings, resolveGridRowHeight, themeSettings } from '@/theme/settings';
import { localStg } from '@/utils/storage';
import { setScopedLocalStorageItem } from '@/utils/account';
import { SetupStoreId } from '@/enum';
import { useAuthStore } from '../auth';
import { useShellStore } from '../shell';
import {
  addThemeVarsToGlobal,
  createThemePaletteColors,
  createThemeToken,
  getNaiveTheme,
  initThemeSettings,
  toggleAuxiliaryColorModes,
  toggleCssDarkMode
} from './shared';

/** Theme store */
export const useThemeStore = defineStore(SetupStoreId.Theme, () => {
  const osTheme = usePreferredColorScheme();
  const authStore = useAuthStore();
  const shellStore = useShellStore();

  /** Theme settings */
  const settings: Ref<App.Theme.ThemeSetting> = ref(initThemeSettings());

  /** Watermark time instance with controls */
  const { now: watermarkTime, pause: pauseWatermarkTime, resume: resumeWatermarkTime } = useNow({
    controls: true,
    interval: 1000,
    immediate: false
  });

  /** Dark mode */
  const darkMode = computed(() => {
    if (settings.value.themeScheme === 'auto') {
      return osTheme.value === 'dark';
    }
    return settings.value.themeScheme === 'dark';
  });

  /** grayscale mode */
  const grayscaleMode = computed(() => settings.value.grayscale);

  /** colourWeakness mode */
  const colourWeaknessMode = computed(() => settings.value.colourWeakness);

  /** Theme colors */
  const themeColors = computed(() => {
    const { themeColor, otherColor, isInfoFollowPrimary } = settings.value;
    // Use Zan Sky for the default blue in dark mode without changing the saved palette.
    const primary = darkMode.value && themeColor.toLowerCase() === '#2b5cff' ? '#7da2ff' : themeColor;
    const colors: App.Theme.ThemeColor = {
      primary,
      ...otherColor,
      info: isInfoFollowPrimary ? primary : otherColor.info
    };
    return colors;
  });

  const palette = computed(() => createThemePaletteColors(themeColors.value, settings.value.recommendColor));

  /** Naive theme */
  const naiveTheme = computed(() =>
    getNaiveTheme(themeColors.value, palette.value, settings.value, darkMode.value, settings.value.naiveui)
  );

  const settingsJson = computed(() => JSON.stringify(settings.value));

  /** Watermark time date formatter */
  const formattedWatermarkTime = computed(() => {
    const { watermark } = settings.value;
    return dayjs(watermarkTime.value).format(watermark.timeFormat);
  });

  /** Watermark content */
  const watermarkContent = computed(() => {
    const { watermark } = settings.value;

    if (watermark.enableUserName && authStore.userInfo.UserName) {
      return authStore.userInfo.UserName;
    }

    if (watermark.enableTime) {
      return formattedWatermarkTime.value;
    }

    const custom = String(watermark.text || '').trim();
    if (custom && custom !== 'SoybeanAdmin') {
      return custom;
    }
    return shellStore.displayBrand || authStore.userInfo.UserName || '';
  });

  /** Reset store */
  function resetStore() {
    settings.value = structuredClone(themeSettings);
  }

  /**
   * Set theme scheme
   *
   * @param themeScheme
   */
  function setThemeScheme(themeScheme: UnionKey.ThemeScheme) {
    settings.value.themeScheme = themeScheme;
  }

  /**
   * Set grayscale value
   *
   * @param isGrayscale
   */
  function setGrayscale(isGrayscale: boolean) {
    settings.value.grayscale = isGrayscale;
  }

  /**
   * Set colourWeakness value
   *
   * @param isColourWeakness
   */
  function setColourWeakness(isColourWeakness: boolean) {
    settings.value.colourWeakness = isColourWeakness;
  }

  /** Toggle theme scheme */
  function toggleThemeScheme() {
    const themeSchemes: UnionKey.ThemeScheme[] = ['light', 'dark', 'auto'];

    const index = themeSchemes.findIndex(item => item === settings.value.themeScheme);

    const nextIndex = index === themeSchemes.length - 1 ? 0 : index + 1;

    const nextThemeScheme = themeSchemes[nextIndex];

    setThemeScheme(nextThemeScheme);
  }

  /**
   * Update theme colors
   *
   * @param key Theme color key
   * @param color Theme color
   */
  function updateThemeColors(key: App.Theme.ThemeColorKey, color: string) {
    let colorValue = color;

    if (settings.value.recommendColor) {
      // get a color palette by provided color and color name, and use the suitable color

      colorValue = getPaletteColorByNumber(color, 500, true);
    }

    if (key === 'primary') {
      settings.value.themeColor = colorValue;
    } else {
      settings.value.otherColor[key] = colorValue;
    }
  }

  // Authentication owns preference loading. A late response must never overwrite a newer login or edit.
  async function initThemeSettingsFromServer() {
    const userId = authStore.userInfo.UserID;
    const initial = settingsJson.value;
    const serverSettings = await loadThemeSettingsFromServer();
    if (!serverSettings || userId !== authStore.userInfo.UserID || initial !== settingsJson.value) return false;
    if (JSON.stringify(serverSettings) !== initial) settings.value = serverSettings;
    return true;
  }

  /**
   * Set watermark enable user name
   *
   * @param enable Whether to enable user name watermark
   */
  function setWatermarkEnableUserName(enable: boolean) {
    settings.value.watermark.enableUserName = enable;

    if (enable) {
      settings.value.watermark.enableTime = false;
    }
  }

  /**
   * Set watermark enable time
   *
   * @param enable Whether to enable time watermark
   */
  function setWatermarkEnableTime(enable: boolean) {
    settings.value.watermark.enableTime = enable;

    if (enable) {
      settings.value.watermark.enableUserName = false;
    }
  }

  /** Only run timer when watermark is visible and time display is enabled */
  function updateWatermarkTimer() {
    const { watermark } = settings.value;
    const shouldRunTimer = watermark.visible && watermark.enableTime;

    if (shouldRunTimer) {
      watermarkTime.value = new Date();
      resumeWatermarkTime();
    } else {
      pauseWatermarkTime();
    }
  }

  /** Cache theme settings to local storage */
  function cacheThemeSettings() {
    setScopedLocalStorageItem('themeSettings', settings.value);
  }

  /** Load theme settings from server */
  async function loadThemeSettingsFromServer() {
    try {
      const response = await getThemeSettingsAsync();

      const responseData = response?.data;
      if (responseData && 'Theme' in responseData && responseData.Theme) {
        // Theme field is a JSON string, parse it
        try {
          const parsed = JSON.parse(responseData.Theme as string);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
          return mergeThemeSettings(parsed);
        } catch (parseError) {
          // eslint-disable-next-line no-console
          console.warn('解析主题设置 JSON 失败:', parseError);
          return null;
        }
      }

      return null;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('从服务器加载主题设置失败:', error);
      return null;
    }
  }

  async function saveThemeSettings() {
    cacheThemeSettings();
    const { error } = await saveThemeSettingsAsync(settings.value);
    return !error;
  }

  // Pinia disposes these watchers with the store.
  watch(darkMode, value => {
    toggleCssDarkMode(value);
    localStg.set('darkMode', value);
  }, { immediate: true });
  watch([grayscaleMode, colourWeaknessMode], ([gray, weak]) => {
    toggleAuxiliaryColorModes(gray, weak);
  }, { immediate: true });
  watch([palette, () => settings.value.tokens], ([colors, tokens]) => {
    const { themeTokens, darkThemeTokens } = createThemeToken(colors, tokens);
    addThemeVarsToGlobal(themeTokens, darkThemeTokens);
    localStg.set('themeColor', themeColors.value.primary);
  }, { immediate: true });
  watch(() => settings.value.themeRadius, radius => {
    document.documentElement.style.setProperty('--zan-radius', `${radius}px`);
  }, { immediate: true });
  watch(() => [settings.value.watermark.visible, settings.value.watermark.enableTime], updateWatermarkTimer, { immediate: true });
  watch(settingsJson, useDebounceFn(cacheThemeSettings, 200));

  // Resolve through the current object after a preset, reset or account change.
  function setting<K extends keyof App.Theme.ThemeSetting>(key: K) {
    return computed({
      get: () => settings.value[key],
      set: (value: App.Theme.ThemeSetting[K]) => { settings.value[key] = value; }
    });
  }

  return {
    settings,
    themeScheme: setting('themeScheme'),
    grayscale: setting('grayscale'),
    colourWeakness: setting('colourWeakness'),
    recommendColor: setting('recommendColor'),
    themeColor: setting('themeColor'),
    themeRadius: setting('themeRadius'),
    gridRowHeight: computed(() => resolveGridRowHeight(settings.value)),
    otherColor: setting('otherColor'),
    isInfoFollowPrimary: setting('isInfoFollowPrimary'),
    fixedHeaderAndTab: setting('fixedHeaderAndTab'),
    tokens: setting('tokens'),
    footer: setting('footer'),
    header: setting('header'),
    tab: setting('tab'),
    sider: setting('sider'),
    page: setting('page'),
    layout: setting('layout'),
    watermark: setting('watermark'),
    darkMode,
    themeColors,
    naiveTheme,
    settingsJson,
    watermarkContent,
    setGrayscale,
    setColourWeakness,
    resetStore,
    setThemeScheme,
    toggleThemeScheme,
    updateThemeColors,
    setWatermarkEnableUserName,
    setWatermarkEnableTime,
    saveThemeSettings,
    initThemeSettingsFromServer
  };
});
