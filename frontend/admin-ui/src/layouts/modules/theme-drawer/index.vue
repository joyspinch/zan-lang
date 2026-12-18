<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue';
import { useAppStore } from '@/store/modules/app';
import { $t } from '@/locales';
import ConfigOperation from './modules/config-operation.vue';
import PresetSettings from './modules/preset/index.vue';

defineOptions({
  name: 'ThemeDrawer'
});

const appStore = useAppStore();
const activeTab = ref('preset');

const AppearanceSettings = defineAsyncComponent(() => import('./modules/appearance/index.vue'));
const LayoutSettings = defineAsyncComponent(() => import('./modules/layout/index.vue'));
const GeneralSettings = defineAsyncComponent(() => import('./modules/general/index.vue'));
watch(() => appStore.themeDrawerVisible, open => {
  if (open) activeTab.value = 'preset';
});
</script>

<template>
  <NDrawer v-model:show="appStore.themeDrawerVisible" width="min(100vw, 448px)">
    <NDrawerContent :title="$t('theme.themeDrawerTitle')" :native-scrollbar="false" closable>
      <NTabs v-model:value="activeTab" type="segment" size="medium" class="mb-16px">
        <NTab name="preset" :tab="$t('theme.tabs.preset')"></NTab>
        <NTab name="appearance" :tab="$t('theme.tabs.appearance')"></NTab>
        <NTab name="layout" :tab="$t('theme.tabs.layout')"></NTab>
        <NTab name="general" :tab="$t('theme.tabs.general')"></NTab>
      </NTabs>

      <AppearanceSettings v-if="activeTab === 'appearance'" />
      <LayoutSettings v-else-if="activeTab === 'layout'" />
      <GeneralSettings v-else-if="activeTab === 'general'" />
      <PresetSettings v-else />

      <template #footer>
        <ConfigOperation />
      </template>
    </NDrawerContent>
  </NDrawer>
</template>

<style scoped>
:deep(.n-tab) {
  display: flex;
  align-items: center;
  gap: 8px;
}

:deep(.n-tab-pane) {
  padding: 0;
}
</style>
