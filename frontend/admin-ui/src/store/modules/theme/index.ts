import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';
import dayjs from 'dayjs';
import { useDebounceFn, useNow, usePreferredColorScheme } from '@vueuse/core';
import { defineStore } from 'pinia';
import { getThemeSettingsAsync, saveThemeSettingsAsync } from '@/service/api/common';
import { cloneThemeData, mergeThemeSettings, resolveGridRowHeight, themeSettings } from '@/theme/settings';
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

export const useThemeStore = defineStore(SetupStoreId.Theme, () => {
  const osTheme = usePreferredColorScheme();
  const authStore = useAuthStore();
  const shellStore = useShellStore();

  const settings: Ref<App.Theme.ThemeSetting> = ref(initThemeSettings());

  const { now: watermarkTime, pause: pauseWatermarkTime, resume: resumeWatermarkTime } = useNow({
    controls: true,
    interval: 1000,
    immediate: false
  });

  const darkMode = computed(() => {
    if (settings.value.themeScheme === 'auto') {
      return osTheme.value === 'dark';
    }
    return settings.value.themeScheme === 'dark';
  });

  const grayscaleMode = computed(() => settings.value.grayscale);
  const colourWeaknessMode = computed(() => settings.value.colourWeakness);

  const themeColors = computed(() => {
    const { themeColor, otherColor, isInfoFollowPrimary } = settings.value;
    const primary = darkMode.value && themeColor.toLowerCase() === '#2b5cff' ? '#7da2ff' : themeColor;
    const colors: App.Theme.ThemeColor = {
      primary,
      ...otherColor,
      info: isInfoFollowPrimary ? primary : otherColor.info
    };
    return colors;
  });

  const palette = computed(() => createThemePaletteColors(themeColors.value));

  const naiveTheme = computed(() =>
    getNaiveTheme(themeColors.value, palette.value, settings.value, darkMode.value, settings.value.naiveui)
  );

  const settingsJson = computed(() => JSON.stringify(settings.value));

  const formattedWatermarkTime = computed(() => {
    const { watermark } = settings.value;
    return dayjs(watermarkTime.value).format(watermark.timeFormat);
  });

  const watermarkContent = computed(() => {
    const { watermark } = settings.value;

    if (watermark.enableUserName && authStore.userInfo.UserName) {
      return authStore.userInfo.UserName;
    }

    if (watermark.enableTime) {
      return formattedWatermarkTime.value;
    }

    const custom = String(watermark.text || '').trim();
    if (custom) {
      return custom;
    }
    return shellStore.displayBrand || authStore.userInfo.UserName || '';
  });

  function resetStore() {
    settings.value = cloneThemeData(themeSettings);
  }

  function setThemeScheme(themeScheme: UnionKey.ThemeScheme) {
    settings.value.themeScheme = themeScheme;
  }

  function setGrayscale(isGrayscale: boolean) {
    settings.value.grayscale = isGrayscale;
  }

  function setColourWeakness(isColourWeakness: boolean) {
    settings.value.colourWeakness = isColourWeakness;
  }

  function toggleThemeScheme() {
    const themeSchemes: UnionKey.ThemeScheme[] = ['light', 'dark', 'auto'];
    const index = themeSchemes.findIndex(item => item === settings.value.themeScheme);
    const nextIndex = index === themeSchemes.length - 1 ? 0 : index + 1;
    setThemeScheme(themeSchemes[nextIndex]);
  }

  function updateThemeColors(key: App.Theme.ThemeColorKey, color: string) {
    if (key === 'primary') {
      settings.value.themeColor = color;
    } else {
      settings.value.otherColor[key] = color;
    }
  }

  async function initThemeSettingsFromServer() {
    const userId = authStore.userInfo.UserID;
    const initial = settingsJson.value;
    const serverSettings = await loadThemeSettingsFromServer();
    if (!serverSettings || userId !== authStore.userInfo.UserID || initial !== settingsJson.value) return false;
    if (JSON.stringify(serverSettings) !== initial) settings.value = serverSettings;
    return true;
  }

  function setWatermarkEnableUserName(enable: boolean) {
    settings.value.watermark.enableUserName = enable;
    if (enable) {
      settings.value.watermark.enableTime = false;
    }
  }

  function setWatermarkEnableTime(enable: boolean) {
    settings.value.watermark.enableTime = enable;
    if (enable) {
      settings.value.watermark.enableUserName = false;
    }
  }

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

  function cacheThemeSettings() {
    setScopedLocalStorageItem('themeSettings', settings.value);
  }

  async function loadThemeSettingsFromServer() {
    try {
      const response = await getThemeSettingsAsync();
      const responseData = response?.data;
      if (responseData && 'Theme' in responseData && responseData.Theme) {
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

  watch(
    darkMode,
    value => {
      toggleCssDarkMode(value);
      localStg.set('darkMode', value);
    },
    { immediate: true }
  );
  watch(
    [grayscaleMode, colourWeaknessMode],
    ([gray, weak]) => {
      toggleAuxiliaryColorModes(gray, weak);
    },
    { immediate: true }
  );
  watch(
    [palette, () => settings.value.tokens],
    ([colors, tokens]) => {
      const { themeTokens, darkThemeTokens } = createThemeToken(colors, tokens);
      addThemeVarsToGlobal(themeTokens, darkThemeTokens);
      localStg.set('themeColor', themeColors.value.primary);
    },
    { immediate: true }
  );
  watch(
    () => settings.value.themeRadius,
    radius => {
      document.documentElement.style.setProperty('--zan-radius', `${radius}px`);
    },
    { immediate: true }
  );
  watch(
    () => [settings.value.watermark.visible, settings.value.watermark.enableTime],
    updateWatermarkTimer,
    { immediate: true }
  );
  watch(settingsJson, useDebounceFn(cacheThemeSettings, 200));

  function setting<K extends keyof App.Theme.ThemeSetting>(key: K) {
    return computed({
      get: () => settings.value[key],
      set: (value: App.Theme.ThemeSetting[K]) => {
        settings.value[key] = value;
      }
    });
  }

  return {
    settings,
    themeScheme: setting('themeScheme'),
    grayscale: setting('grayscale'),
    colourWeakness: setting('colourWeakness'),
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
