<script setup lang="ts">
import { computed } from 'vue';
import { defu } from 'defu';
import { useThemeStore } from '@/store/modules/theme';
import { themeSettings } from '@/theme/settings';
import { $t } from '@/locales';

defineOptions({
  name: 'ThemePreset'
});

type ThemePreset = Pick<
  App.Theme.ThemeSetting,
  | 'themeScheme'
  | 'grayscale'
  | 'colourWeakness'
  | 'recommendColor'
  | 'themeColor'
  | 'themeRadius'
  | 'otherColor'
  | 'isInfoFollowPrimary'
  | 'layout'
  | 'page'
  | 'header'
  | 'tab'
  | 'fixedHeaderAndTab'
  | 'sider'
  | 'footer'
  | 'watermark'
  | 'tokens'
> & {
  id: string;
  name: string;
  desc: string;
  i18nkey?: string;
  version: string;
  /** Optional NaiveUI theme overrides */
  naiveui?: App.Theme.NaiveUIThemeOverride;
};

const PRESET_ORDER = ['porcelain', 'graphite', 'obsidian', 'linen', 'luxe', 'compact'];

const presetModules = import.meta.glob('@/theme/preset/*.json', { eager: true, import: 'default' });

const themeStore = useThemeStore();

const presets = computed(() =>
  Object.entries(presetModules)
    .map(([path, presetData]) => {
      const fileName = path.split('/').pop()?.replace('.json', '') || '';
      const merged = defu(presetData as Partial<ThemePreset>, themeSettings);
      return {
        ...merged,
        id: fileName,
        name: (presetData as Partial<ThemePreset>).name || fileName,
        desc: (presetData as Partial<ThemePreset>).desc || '',
        i18nkey: (presetData as Partial<ThemePreset>).i18nkey,
        version: (presetData as Partial<ThemePreset>).version || '1.0.0',
        naiveui: (presetData as Partial<ThemePreset>).naiveui
      } as ThemePreset;
    })
    .sort((a, b) => {
      const ia = PRESET_ORDER.indexOf(a.id);
      const ib = PRESET_ORDER.indexOf(b.id);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }
      return a.name.localeCompare(b.name);
    })
);

const getPresetName = (preset: ThemePreset): string => {
  if (!preset.i18nkey) return preset.name;
  try {
    const key = `${preset.i18nkey}.name` as App.I18n.I18nKey;
    const translated = $t(key);
    return translated !== key ? translated : preset.name;
  } catch {
    return preset.name;
  }
};

const getPresetDesc = (preset: ThemePreset): string => {
  if (!preset.i18nkey) return preset.desc;
  try {
    const key = `${preset.i18nkey}.desc` as App.I18n.I18nKey;
    const translated = $t(key);
    return translated !== key ? translated : preset.desc;
  } catch {
    return preset.desc;
  }
};

const getPreviewColors = (preset: ThemePreset) => {
  const isDark = preset.themeScheme === 'dark';
  const c = isDark ? preset.tokens?.dark?.colors || themeSettings.tokens.dark?.colors : preset.tokens?.light?.colors;
  return {
    layout: c?.layout || (isDark ? 'rgb(32, 34, 38)' : 'rgb(246, 247, 249)'),
    container: c?.container || (isDark ? 'rgb(41, 44, 49)' : 'rgb(255, 255, 255)'),
    border: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(32, 41, 56, 0.1)',
    accent: preset.themeColor
  };
};

const isActivePreset = (preset: ThemePreset): boolean => {
  const sameColor = themeStore.themeColor.toLowerCase() === preset.themeColor.toLowerCase();
  const sameScheme = themeStore.themeScheme === preset.themeScheme;
  const activeColors = preset.themeScheme === 'dark' ? themeStore.tokens.dark?.colors : themeStore.tokens.light.colors;
  const presetColors = preset.themeScheme === 'dark' ? preset.tokens.dark?.colors : preset.tokens.light.colors;
  const sameLayout = activeColors?.layout === presetColors?.layout;
  const sameDensity = preset.id === 'compact' ? themeStore.header.height <= 46 : themeStore.header.height > 46;
  return sameColor && sameScheme && sameLayout && sameDensity;
};

const applyPreset = (preset: ThemePreset): void => {
  const mergedPreset = defu(preset, themeSettings);
  const { themeScheme, grayscale, colourWeakness, layout, watermark, naiveui, ...rest } = mergedPreset;
  themeStore.setThemeScheme(themeScheme);
  themeStore.setGrayscale(grayscale);
  themeStore.setColourWeakness(colourWeakness);
  themeStore.setThemeLayout(layout.mode);
  themeStore.setWatermarkEnableUserName(watermark.enableUserName);
  themeStore.setWatermarkEnableTime(watermark.enableTime);

  Object.assign(themeStore, {
    ...rest,
    layout: { ...themeStore.layout, scrollMode: layout.scrollMode },
    page: { ...rest.page },
    header: { ...rest.header },
    tab: { ...rest.tab },
    sider: { ...rest.sider },
    footer: { ...rest.footer },
    watermark: { ...watermark },
    tokens: { ...rest.tokens }
  });

  themeStore.setNaiveThemeOverrides(naiveui);

  window.$message?.success($t('theme.appearance.preset.applySuccess'));
};
</script>

<template>
  <NDivider>{{ $t('theme.appearance.preset.title') }}</NDivider>

  <div class="flex flex-col gap-10px">
    <button
      v-for="preset in presets"
      :key="preset.id"
      type="button"
      class="skin-card"
      :class="{ 'is-active': isActivePreset(preset) }"
      @click="applyPreset(preset)"
    >
      <div
        class="skin-preview"
        :style="{
          backgroundColor: getPreviewColors(preset).layout,
          borderColor: getPreviewColors(preset).border
        }"
      >
        <div
          class="skin-preview-sider"
          :style="{
            backgroundColor: getPreviewColors(preset).container,
            borderColor: getPreviewColors(preset).border
          }"
        >
          <span class="skin-preview-dot" :style="{ backgroundColor: getPreviewColors(preset).accent }" />
          <span class="skin-preview-bar" :style="{ backgroundColor: getPreviewColors(preset).border }" />
          <span class="skin-preview-bar short" :style="{ backgroundColor: getPreviewColors(preset).border }" />
        </div>
        <div class="skin-preview-main">
          <div
            class="skin-preview-head"
            :style="{
              backgroundColor: getPreviewColors(preset).container,
              borderColor: getPreviewColors(preset).border
            }"
          />
          <div
            class="skin-preview-body"
            :style="{
              backgroundColor: getPreviewColors(preset).container,
              borderColor: getPreviewColors(preset).border
            }"
          >
            <span class="skin-preview-accent" :style="{ backgroundColor: getPreviewColors(preset).accent }" />
          </div>
        </div>
      </div>

      <div class="min-w-0 flex-1 text-left">
        <div class="flex items-center justify-between gap-8px">
          <span class="truncate text-13.5px font-600">
            {{ getPresetName(preset) }}
          </span>
          <span
            class="skin-mode-pill"
            :style="{
              color: isActivePreset(preset) ? 'rgb(var(--primary-color))' : undefined,
              borderColor: isActivePreset(preset) ? 'rgba(var(--primary-color), 0.35)' : undefined
            }"
          >
            {{
              isActivePreset(preset)
                ? '✓'
                : preset.themeScheme === 'dark'
                  ? $t('theme.appearance.themeSchema.dark')
                  : $t('theme.appearance.themeSchema.light')
            }}
          </span>
        </div>
        <p class="m-0 mt-4px line-clamp-2 text-12px leading-1.45 opacity-68">
          {{ getPresetDesc(preset) }}
        </p>
      </div>
    </button>
  </div>
</template>

<style scoped>
.skin-card {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(var(--base-text-color), 0.1);
  background: rgb(var(--container-bg-color));
  color: rgb(var(--base-text-color));
  cursor: pointer;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
}

.skin-card:hover {
  border-color: rgba(var(--primary-color), 0.45);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
}

.skin-card.is-active {
  border-color: rgb(var(--primary-color));
  box-shadow: 0 0 0 1px rgba(var(--primary-color), 0.25);
}

.skin-preview {
  width: 64px;
  height: 46px;
  border-radius: 6px;
  border: 1px solid;
  overflow: hidden;
  display: flex;
  flex-shrink: 0;
}

.skin-preview-sider {
  width: 18px;
  height: 100%;
  border-right: 1px solid;
  padding: 5px 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.skin-preview-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}

.skin-preview-bar {
  height: 2px;
  width: 100%;
  border-radius: 1px;
}

.skin-preview-bar.short {
  width: 68%;
}

.skin-preview-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 4px;
  gap: 4px;
}

.skin-preview-head {
  height: 7px;
  border-radius: 2px;
  border: 1px solid;
}

.skin-preview-body {
  flex: 1;
  border-radius: 3px;
  border: 1px solid;
  padding: 4px;
  display: flex;
  align-items: flex-start;
}

.skin-preview-accent {
  width: 16px;
  height: 4px;
  border-radius: 2px;
}

.skin-mode-pill {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  padding: 3px 7px;
  border-radius: 999px;
  border: 1px solid rgba(var(--base-text-color), 0.12);
  opacity: 0.78;
}
</style>
