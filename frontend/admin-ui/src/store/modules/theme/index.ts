import { computed, effectScope, onScopeDispose, ref, watch } from 'vue';
import type { Ref } from 'vue';
import dayjs from 'dayjs';
import { useDebounceFn, useEventListener, useNow, usePreferredColorScheme } from '@vueuse/core';
import { defineStore } from 'pinia';
import { getPaletteColorByNumber } from '@sa/color';
import { getThemeSettingsAsync, saveThemeSettingsAsync } from '@/service/api/common';
import { localStg } from '@/utils/storage';
import { setScopedLocalStorageItem } from '@/utils/account';
import { SetupStoreId } from '@/enum';
import { useAuthStore } from '../auth';
import { useShellStore } from '../shell';
import {
  addThemeVarsToGlobal,
  createThemeToken,
  getNaiveTheme,
  initThemeSettings,
  toggleAuxiliaryColorModes,
  toggleCssDarkMode
} from './shared';

/** Theme store */
export const useThemeStore = defineStore(SetupStoreId.Theme, () => {
  const scope = effectScope();
  const osTheme = usePreferredColorScheme();
  const authStore = useAuthStore();
  const shellStore = useShellStore();

  /** Theme settings */
  const settings: Ref<App.Theme.ThemeSetting> = ref(initThemeSettings());

  /** Optional NaiveUI theme overrides from preset */
  const naiveThemeOverrides: Ref<App.Theme.NaiveUIThemeOverride | undefined> = ref(undefined);

  /** Watermark time instance with controls */
  const { now: watermarkTime, pause: pauseWatermarkTime, resume: resumeWatermarkTime } = useNow({ controls: true });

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

  /** Naive theme */
  const naiveTheme = computed(() =>
    getNaiveTheme(themeColors.value, settings.value, darkMode.value, naiveThemeOverrides.value)
  );

  /**
   * Settings json
   *
   * It is for copy settings
   */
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
    const themeStore = useThemeStore();

    themeStore.$reset();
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

  /**
   * Set theme layout
   *
   * @param mode Theme layout mode
   */
  function setThemeLayout(mode: UnionKey.ThemeLayoutMode) {
    settings.value.layout.mode = mode;
  }

  /** Setup theme vars to global */
  function setupThemeVarsToGlobal() {
    const { themeTokens, darkThemeTokens } = createThemeToken(
      themeColors.value,
      settings.value.tokens,
      settings.value.recommendColor
    );
    addThemeVarsToGlobal(themeTokens, darkThemeTokens);
  }

  /** Apply theme settings to the UI */
  function applyThemeSettings() {
    // 重新应用所有主题相关的设置
    setupThemeVarsToGlobal();
    toggleCssDarkMode(darkMode.value);
    toggleAuxiliaryColorModes(grayscaleMode.value, colourWeaknessMode.value);
  }

  let inFlightThemeInit: Promise<boolean> | null = null;
  let serverSettingsSynced = false;

  /** Initialize theme settings from server (single-flight, deduplicated) */
  function initThemeSettingsFromServer(force = false): Promise<boolean> {
    if (inFlightThemeInit) return inFlightThemeInit;
    if (serverSettingsSynced && !force) return Promise.resolve(true);

    inFlightThemeInit = (async () => {
      try {
        const serverSettings = await loadThemeSettingsFromServer();
        if (serverSettings) {
          serverSettingsSynced = true;
          const currentSettingsStr = JSON.stringify(settings.value);
          const serverSettingsStr = JSON.stringify(serverSettings);

          if (currentSettingsStr !== serverSettingsStr) {
            settings.value = serverSettings;
            cacheThemeSettings();
            applyThemeSettings();
          }
          return true;
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn('从服务器加载主题设置失败，使用本地配置:', error);
      } finally {
        inFlightThemeInit = null;
      }
      return false;
    })();

    return inFlightThemeInit;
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

  /**
   * Set NaiveUI theme overrides
   *
   * @param overrides NaiveUI theme overrides or undefined to clear
   */
  function setNaiveThemeOverrides(overrides?: App.Theme.NaiveUIThemeOverride) {
    naiveThemeOverrides.value = overrides;
  }

  /** Only run timer when watermark is visible and time display is enabled */
  function updateWatermarkTimer() {
    const { watermark } = settings.value;
    const shouldRunTimer = watermark.visible && watermark.enableTime;

    if (shouldRunTimer) {
      resumeWatermarkTime();
    } else {
      pauseWatermarkTime();
    }
  }

  /** Cache theme settings to local storage */
  function cacheThemeSettings() {
    setScopedLocalStorageItem('themeSettings', settings.value);
  }

  /** Save theme settings to server */
  async function saveThemeSettingsToServer() {
    try {
      // Use settingsJson to ensure we save the current computed settings
      // settingsJson is a computed property that always reflects the current settings.value
      const currentSettings = JSON.parse(settingsJson.value) as App.Theme.ThemeSetting;
      await saveThemeSettingsAsync(currentSettings);
      return true;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('保存主题设置到服务器失败:', error);
      return false;
    }
  }

  /** Load theme settings from server */
  async function loadThemeSettingsFromServer() {
    try {
      const response = await getThemeSettingsAsync();

      const responseData = response?.data;
      if (responseData && 'Theme' in responseData && responseData.Theme) {
        // Theme field is a JSON string, parse it
        try {
          const themeSettings = JSON.parse(responseData.Theme as string);
          return themeSettings as App.Theme.ThemeSetting;
        } catch (parseError) {
          // eslint-disable-next-line no-console
          console.warn('解析主题设置 JSON 失败:', parseError);
          console.warn('原始数据:', responseData.Theme);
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

  /** Save theme settings (to both local and server) */
  async function saveThemeSettings(saveToServer = true) {
    // Always save to local storage first
    cacheThemeSettings();

    // Optionally save to server
    if (saveToServer) {
      return await saveThemeSettingsToServer();
    }
    return true;
  }

  // cache theme settings when page is closed or refreshed
  /*
  useEventListener(window, 'beforeunload', () => {
    cacheThemeSettings();
    // Also try to save to server on page unload
    saveThemeSettingsToServer().catch(() => {
      // Ignore errors on page unload
    });
  });
  */
  // watch store
  scope.run(() => {
    // watch dark mode
    watch(
      darkMode,
      val => {
        toggleCssDarkMode(val);
        localStg.set('darkMode', val);
      },
      { immediate: true }
    );

    watch(
      [grayscaleMode, colourWeaknessMode],
      val => {
        toggleAuxiliaryColorModes(val[0], val[1]);
      },
      { immediate: true }
    );

    // themeColors change, update css vars and storage theme color
    watch(
      themeColors,
      val => {
        setupThemeVarsToGlobal();
        localStg.set('themeColor', val.primary);
      },
      { immediate: true }
    );

    // watch watermark settings to control timer
    watch(
      () => [settings.value.watermark.visible, settings.value.watermark.enableTime],
      () => {
        updateWatermarkTimer();
      },
      { immediate: true }
    );

    const debouncedCacheThemeSettings = useDebounceFn(cacheThemeSettings, 200);

    // Watch serialized settings JSON and save to local storage automatically (debounced, avoids deep watch)
    watch(settingsJson, () => {
      debouncedCacheThemeSettings();
    });
  });

  /** On scope dispose */
  onScopeDispose(() => {
    scope.stop();
  });

  // Create computed refs for all simple properties to ensure reactivity
  const themeScheme = computed({
    get: () => settings.value.themeScheme,
    set: value => {
      settings.value.themeScheme = value;
    }
  });

  const grayscale = computed({
    get: () => settings.value.grayscale,
    set: value => {
      settings.value.grayscale = value;
    }
  });

  const colourWeakness = computed({
    get: () => settings.value.colourWeakness,
    set: value => {
      settings.value.colourWeakness = value;
    }
  });

  const recommendColor = computed({
    get: () => settings.value.recommendColor,
    set: value => {
      settings.value.recommendColor = value;
    }
  });

  const themeColor = computed({
    get: () => settings.value.themeColor,
    set: value => {
      settings.value.themeColor = value;
    }
  });

  const themeRadius = computed({
    get: () => settings.value.themeRadius,
    set: value => {
      settings.value.themeRadius = value;
    }
  });

  const otherColor = computed({
    get: () => settings.value.otherColor,
    set: value => {
      settings.value.otherColor = value;
    }
  });

  const isInfoFollowPrimary = computed({
    get: () => settings.value.isInfoFollowPrimary,
    set: value => {
      settings.value.isInfoFollowPrimary = value;
    }
  });

  const fixedHeaderAndTab = computed({
    get: () => settings.value.fixedHeaderAndTab,
    set: value => {
      settings.value.fixedHeaderAndTab = value;
    }
  });

  const tokens = computed({
    get: () => settings.value.tokens,
    set: value => {
      settings.value.tokens = value;
    }
  });

  // Create computed refs for nested objects to ensure reactivity
  // This ensures that changes to nested properties (e.g., footer.visible) are tracked
  const footer = computed({
    get: () => settings.value.footer,
    set: value => {
      settings.value.footer = value;
    }
  });

  const header = computed({
    get: () => settings.value.header,
    set: value => {
      settings.value.header = value;
    }
  });

  const tab = computed({
    get: () => settings.value.tab,
    set: value => {
      settings.value.tab = value;
    }
  });

  const sider = computed({
    get: () => settings.value.sider,
    set: value => {
      settings.value.sider = value;
    }
  });

  const page = computed({
    get: () => settings.value.page,
    set: value => {
      settings.value.page = value;
    }
  });

  const layout = computed({
    get: () => settings.value.layout,
    set: value => {
      settings.value.layout = value;
    }
  });

  const watermark = computed({
    get: () => settings.value.watermark,
    set: value => {
      settings.value.watermark = value;
    }
  });

  return {
    // Return settings as a ref so changes are tracked
    settings,
    // Use computed for all properties to ensure reactivity
    themeScheme,
    grayscale,
    colourWeakness,
    recommendColor,
    themeColor,
    themeRadius,
    otherColor,
    isInfoFollowPrimary,
    fixedHeaderAndTab,
    tokens,
    footer,
    header,
    tab,
    sider,
    page,
    layout,
    watermark,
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
    setThemeLayout,
    setWatermarkEnableUserName,
    setWatermarkEnableTime,
    setNaiveThemeOverrides,
    saveThemeSettings,
    loadThemeSettingsFromServer,
    initThemeSettingsFromServer,
    applyThemeSettings
  };
});
