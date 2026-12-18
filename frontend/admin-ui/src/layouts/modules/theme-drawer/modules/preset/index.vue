<script lang="ts">
import { applySkin, makeSkin, matchesSkin, type Skin, type SkinSource } from '@/theme/skins';

const order = ['porcelain', 'graphite', 'obsidian', 'linen', 'luxe', 'compact'];
const sources = import.meta.glob<SkinSource>('@/theme/preset/*.json', { eager: true, import: 'default' });
const skins = Object.entries(sources)
  .map(([path, data]) => makeSkin(path.split('/').pop()!.replace('.json', ''), data))
  .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));

function rank(id: string) {
  const i = order.indexOf(id);
  return i < 0 ? order.length : i;
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { useThemeStore } from '@/store/modules/theme';
import { $t } from '@/locales';

const theme = useThemeStore();
const densities = ['auto', 'compact', 'standard', 'comfortable'] as const;
function label(skin: Skin, field: 'name' | 'desc') {
  if (!skin.i18nkey) return skin[field];
  const key = `${skin.i18nkey}.${field}` as App.I18n.I18nKey;
  const text = $t(key);
  return text === key ? skin[field] : text;
}

const selected = computed(() => skins.find(skin => matchesSkin(theme.settings, skin)));
function select(skin: Skin) {
  if (selected.value !== skin) theme.settings = applySkin(theme.settings, skin);
}
</script>

<template>
  <section :aria-label="$t('theme.appearance.preset.title')">
    <div class="skin-heading">
      <strong>{{ $t('theme.appearance.preset.title') }}</strong>
      <span aria-live="polite">{{ selected ? label(selected, 'name') : $t('theme.appearance.preset.custom') }}</span>
    </div>
    <div class="skin-list">
      <button v-for="skin in skins" :key="skin.id" type="button" class="skin-card"
        :class="{ 'is-active': selected === skin }" :aria-pressed="selected === skin" @click="select(skin)">
        <span class="sample" :style="skin.preview" aria-hidden="true">
          <span class="type-sample">Aa</span>
          <span class="swatch" />
          <icon-lucide-moon v-if="skin.dark" />
          <icon-lucide-sun v-else />
        </span>
        <span class="skin-title">
          {{ label(skin, 'name') }}
          <icon-lucide-circle-check v-if="selected === skin" class="shrink-0 text-16px" />
        </span>
        <span class="skin-desc">{{ label(skin, 'desc') }}</span>
      </button>
    </div>
    <p class="skin-hint">{{ $t('theme.appearance.preset.hint') }}</p>
    <div class="skin-heading">
      <strong id="grid-density-label">{{ $t('theme.appearance.gridDensity.title') }}</strong>
      <span aria-live="polite">{{ theme.gridRowHeight }} px</span>
    </div>
    <NRadioGroup
      v-model:value="theme.settings.gridDensity"
      name="grid-density"
      role="radiogroup"
      aria-labelledby="grid-density-label"
      class="grid-density"
    >
      <NRadioButton v-for="density in densities" :key="density" :value="density">
        {{ $t(`theme.appearance.gridDensity.${density}`) }}
      </NRadioButton>
    </NRadioGroup>
    <p class="skin-hint">{{ $t('theme.appearance.gridDensity.hint') }}</p>
  </section>
</template>

<style scoped>
.skin-heading, .skin-title, .sample { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.skin-heading { font-size: 14px; margin: 22px 0 12px; }
.skin-heading span { color: var(--zan-accent); font-size: 13px; }
.skin-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.skin-card {
  display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 10px; text-align: left;
  border: 1px solid var(--zan-line); border-radius: 10px; color: var(--zan-ink); background: var(--zan-surface);
  transition: border-color .16s, box-shadow .16s;
}
.skin-card:hover { border-color: var(--zan-accent); }
.skin-card.is-active { border-color: var(--zan-accent); box-shadow: 0 0 0 1px var(--zan-accent); }
.is-active .skin-title { color: var(--zan-accent); }
.sample {
  width: 100%; padding: 10px; gap: 8px; border-radius: 6px;
  background: var(--sample-bg); color: var(--sample-text); font-size: 16px;
}
.type-sample { font-weight: 650; font-size: 20px; line-height: 32px; margin-right: auto; }
.swatch { width: 22px; height: 22px; border-radius: 50%; background: var(--sample-accent); box-shadow: -9px 0 var(--sample-surface); }
.skin-title { width: 100%; font-size: 13px; font-weight: 600; line-height: 1.5; }
.skin-desc, .skin-hint { color: var(--zan-muted); font-size: 12px; line-height: 1.6; }
.skin-hint { margin: 14px 0 0; }
.grid-density { display: flex; width: 100%; }
.grid-density :deep(.n-radio-button) { flex: 1 0 auto; padding-inline: 3px; text-align: center; }
@media (max-width: 420px) {
  .skin-list { grid-template-columns: 1fr; gap: 8px; }
  .skin-card { display: grid; grid-template-columns: 70px 1fr; gap: 2px 12px; }
  .sample { grid-row: span 2; height: 100%; justify-content: center; }
  .sample svg { display: none; }
  .type-sample { font-size: 16px; }
  .swatch { width: 16px; height: 16px; }
}
</style>
