<script setup lang="ts">
import { computed } from 'vue';
import type { Component } from 'vue';
import { useAppStore } from '@/store/modules/app';
import VerticalMenu from './modules/vertical-menu.vue';
import VerticalMixMenu from './modules/vertical-mix-menu.vue';
import VerticalHybridHeaderFirst from './modules/vertical-hybrid-header-first.vue';
import HorizontalMenu from './modules/horizontal-menu.vue';
import TopHybridSidebarFirst from './modules/top-hybrid-sidebar-first.vue';
import TopHybridHeaderFirst from './modules/top-hybrid-header-first.vue';

defineOptions({
  name: 'GlobalMenu'
});

const appStore = useAppStore();

const menuMap: Record<UnionKey.ThemeLayoutMode, Component> = {
  vertical: VerticalMenu,
  'vertical-mix': VerticalMixMenu,
  'vertical-hybrid-header-first': VerticalHybridHeaderFirst,
  horizontal: HorizontalMenu,
  'top-hybrid-sidebar-first': TopHybridSidebarFirst,
  'top-hybrid-header-first': TopHybridHeaderFirst
};
const activeMenu = computed(() => menuMap[appStore.menuMode]);
</script>

<template>
  <component :is="activeMenu" :key="appStore.isMobile" />
</template>

<style scoped></style>
