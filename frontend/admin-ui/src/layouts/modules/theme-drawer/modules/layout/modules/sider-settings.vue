<script setup lang="ts">
import { useThemeStore } from '@/store/modules/theme';
import { $t } from '@/locales';
import SettingItem from '../../../components/setting-item.vue';

defineOptions({
  name: 'SiderSettings'
});

const themeStore = useThemeStore();
</script>

<template>
  <NDivider>{{ $t('theme.layout.sider.title') }}</NDivider>
  <div class="flex-col-stretch gap-12px">
    <SettingItem :label="$t('theme.layout.sider.inverted')">
      <NSwitch v-model:value="themeStore.sider.inverted" :disabled="themeStore.darkMode" />
    </SettingItem>
    <SettingItem :label="$t('theme.layout.sider.width')">
      <NInputNumber v-model:value="themeStore.sider.width" size="small" :step="4" class="w-120px" />
    </SettingItem>
    <SettingItem :label="$t('theme.layout.sider.collapsedWidth')">
      <NInputNumber v-model:value="themeStore.sider.collapsedWidth" size="small" :step="4" class="w-120px" />
    </SettingItem>
  </div>
</template>

<style scoped></style>
