<script setup lang="ts">
import { computed } from 'vue';
import { useAppStore } from '@/store/modules/app';
import VerticalMenu from './modules/vertical-menu.vue';
import HorizontalMenu from './modules/horizontal-menu.vue';

defineOptions({
  name: 'GlobalMenu'
});

const appStore = useAppStore();
const activeMenu = computed(() => (appStore.menuMode === 'horizontal' ? HorizontalMenu : VerticalMenu));
</script>

<template>
  <component :is="activeMenu" :key="String(appStore.isMobile)" />
</template>

<style scoped></style>
