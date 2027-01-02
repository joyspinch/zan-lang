<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import ZanScrollbar from '@/layouts/components/zan-scrollbar.vue';
import { GLOBAL_SIDER_MENU_ID } from '@/constants/app';
import { useAppStore } from '@/store/modules/app';
import { useThemeStore } from '@/store/modules/theme';
import { useRouteStore } from '@/store/modules/route';
import { useRouterPush } from '@/hooks/common/router';
import { useMenu } from '../context';

defineOptions({
  name: 'VerticalMenu'
});

const appStore = useAppStore();
const themeStore = useThemeStore();
const routeStore = useRouteStore();
const { routerPushByKeyWithMetaQuery } = useRouterPush();
const { selectedKey } = useMenu();

const inverted = computed(() => !themeStore.darkMode && themeStore.sider.inverted);

const expandedKeys = ref<string[]>([]);

function updateExpandedKeys() {
  if (appStore.siderCollapse || !selectedKey.value) {
    expandedKeys.value = [];
    return;
  }
  expandedKeys.value = routeStore.getSelectedMenuKeyPath(selectedKey.value);
}

const nav = ref<HTMLElement>();
function selectedRow() {
  return nav.value?.querySelector<HTMLElement>('.n-menu-item-content--selected');
}

watch(
  [selectedKey, () => appStore.siderCollapse],
  async ([key, collapsed], [previous, wasCollapsed]) => {
    const from = selectedRow()?.getBoundingClientRect().top;
    updateExpandedKeys();
    await nextTick();
    const row = selectedRow();
    if (!row || !key || key === previous || collapsed) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (from !== undefined && !wasCollapsed && !reduce) {
      const delta = from - row.getBoundingClientRect().top;
      row.style.setProperty('--zan-from', `${delta}px`);
      row.classList.add('zan-arriving');
      row.addEventListener('animationend', () => row.classList.remove('zan-arriving'), { once: true });
    }
    row.scrollIntoView({ block: 'nearest' });
  },
  { immediate: true }
);
</script>

<template>
  <Teleport :to="`#${GLOBAL_SIDER_MENU_ID}`">
    <ZanScrollbar>
      <nav ref="nav" aria-label="主导航" class="zan-nav">
        <NMenu
          v-model:expanded-keys="expandedKeys"
          mode="vertical"
          :value="selectedKey"
          :collapsed="appStore.siderCollapse"
          :collapsed-width="themeStore.sider.collapsedWidth"
          :collapsed-icon-size="20"
          :options="routeStore.menus"
          :inverted="inverted"
          :indent="20"
          @update:value="routerPushByKeyWithMetaQuery"
        />
      </nav>
    </ZanScrollbar>
  </Teleport>
</template>

<style scoped>
.zan-nav { padding: 8px 0; border-top: 1px solid var(--zan-line); }
.zan-nav :deep(.n-menu-item-content) { font-size: 14px; }
.zan-nav :deep(.n-menu-item-content::before) { left: 10px; right: 10px; }
.zan-nav :deep(.n-menu-item-content--selected) { font-weight: 600; }
.zan-nav :deep(.n-menu-item-content--child-active) { font-weight: 600; }
.zan-nav :deep(.n-menu-item-content--selected.zan-arriving::before) {
  transition: none;
  animation: slide-selection var(--zan-move);
}
@keyframes slide-selection {
  from { transform: translateY(var(--zan-from)); opacity: .5; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
