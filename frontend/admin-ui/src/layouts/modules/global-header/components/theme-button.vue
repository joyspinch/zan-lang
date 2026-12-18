<script setup lang="ts">
import { useAppStore } from '@/store/modules/app';
import { $t } from '@/locales';

defineOptions({
  name: 'ThemeButton'
});

const appStore = useAppStore();
</script>

<template>
  <ButtonIcon
    id="zan-skin-switch"
    :tooltip-content="$t('icon.themeConfig')"
    aria-haspopup="dialog"
    :aria-expanded="appStore.themeDrawerVisible"
    @click="appStore.openThemeDrawer"
  >
    <icon-lucide-palette class="text-18px text-primary" />
    <span class="text-13px lt-xl:hidden">{{ $t('theme.tabs.preset') }}</span>
  </ButtonIcon>
</template>
