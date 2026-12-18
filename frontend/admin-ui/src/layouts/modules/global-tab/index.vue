<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useResizeObserver } from '@vueuse/core';
import { PageTab } from '@sa/materials';
import { useAppStore } from '@/store/modules/app';
import { useThemeStore } from '@/store/modules/theme';
import { useTabStore } from '@/store/modules/tab';
import ContextMenu from './context-menu.vue';

defineOptions({
  name: 'GlobalTab'
});

const route = useRoute();
const appStore = useAppStore();
const themeStore = useThemeStore();
const tabStore = useTabStore();

let contextMenuTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
  if (contextMenuTimer) {
    clearTimeout(contextMenuTimer);
    contextMenuTimer = null;
  }
});

const viewport = ref<HTMLElement>();
const tabStrip = ref<HTMLElement>();

function revealActiveTab(animate = false) {
  const tab = tabStrip.value?.querySelector<HTMLElement>('[aria-current="page"]');
  if (!tab || !viewport.value) return;
  const bounds = viewport.value.getBoundingClientRect();
  const { left, right } = tab.getBoundingClientRect();
  if (left >= bounds.left && right <= bounds.right) return;
  viewport.value.scrollBy({
    left: (left + right - bounds.left - bounds.right) / 2,
    behavior: animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto'
  });
}

function handleWheel(event: WheelEvent) {
  const el = viewport.value;
  if (!el || el.scrollWidth <= el.clientWidth || event.ctrlKey || event.shiftKey) return;
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  event.preventDefault();
  el.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
}

useResizeObserver([viewport, tabStrip], () => revealActiveTab());

function getContextMenuDisabledKeys(tabId: string) {
  const disabledKeys: App.Global.DropdownKey[] = [];

  if (tabStore.isTabRetain(tabId)) {
    const homeDisable: App.Global.DropdownKey[] = ['closeCurrent', 'closeLeft'];
    disabledKeys.push(...homeDisable);
  }

  return disabledKeys;
}

function handleCloseTab(tab: App.Global.Tab) {
  tabStore.removeTab(tab.id);
}

function handleMousedown(e: MouseEvent, tab: App.Global.Tab) {
  const isMiddleClick = e.button === 1;
  if (!isMiddleClick || !themeStore.tab.closeTabByMiddleClick) {
    return;
  }

  if (tabStore.isTabRetain(tab.id)) {
    return;
  }

  e.preventDefault();
  handleCloseTab(tab);
}

async function refresh() {
  // 获取当前活跃标签页
  const currentTab = tabStore.tabs.find(tab => tab.id === tabStore.activeTabId);

  // 如果找到当前标签页，清除其缓存
  if (currentTab?.routePath) {
    // 更新缓存 key，强制清除缓存
    tabStore.updateCacheKey(currentTab.routePath);
  }

  // 重新加载页面
  appStore.reloadPage(500);
}

interface DropdownConfig {
  visible: boolean;
  x: number;
  y: number;
  tabId: string;
}

const dropdown: DropdownConfig = reactive({
  visible: false,
  x: 0,
  y: 0,
  tabId: ''
});

function setDropdown(config: Partial<DropdownConfig>) {
  Object.assign(dropdown, config);
}

let isClickContextMenu = false;

function handleDropdownVisible(visible: boolean | undefined) {
  if (!isClickContextMenu) {
    setDropdown({ visible });
  }
}

async function handleContextMenu(e: MouseEvent, tabId: string) {
  e.preventDefault();

  const { clientX, clientY } = e;

  isClickContextMenu = true;

  const DURATION = dropdown.visible ? 150 : 0;

  setDropdown({ visible: false });

  if (contextMenuTimer) clearTimeout(contextMenuTimer);
  contextMenuTimer = setTimeout(() => {
    contextMenuTimer = null;
    setDropdown({
      visible: true,
      x: clientX,
      y: clientY,
      tabId
    });
    isClickContextMenu = false;
  }, DURATION);
}

watch(() => route.fullPath, () => tabStore.addTab(route));
watch(() => tabStore.activeTabId, () => revealActiveTab(true), { flush: 'post' });

tabStore.initTabStore(route);
</script>

<template>
  <DarkModeContainer class="size-full flex-y-center px-16px shadow-tab">
    <div ref="viewport" class="tab-viewport h-full min-w-0 flex-1 overflow-x-auto overflow-y-hidden" @wheel="handleWheel">
      <div
        ref="tabStrip"
        class="h-full w-max flex pr-12px"
        :class="[
          themeStore.tab.mode === 'chrome' || themeStore.tab.mode === 'slider' ? 'items-end' : 'items-center gap-12px'
        ]"
      >
        <PageTab
          v-for="tab in tabStore.tabs"
          :key="tab.id"
          :data-tab-id="tab.id"
          role="link"
          tabindex="0"
          :aria-current="tab.id === tabStore.activeTabId ? 'page' : undefined"
          @keydown.enter.self="tabStore.switchRouteByTab(tab)"
          @keydown.delete.self="!tabStore.isTabRetain(tab.id) && handleCloseTab(tab)"
          :mode="themeStore.tab.mode"
          :dark-mode="themeStore.darkMode"
          :active="tab.id === tabStore.activeTabId"
          :active-color="themeStore.themeColors.primary"
          :closable="!tabStore.isTabRetain(tab.id)"
          @click="tabStore.switchRouteByTab(tab)"
          @mousedown="handleMousedown($event, tab)"
          @close="handleCloseTab(tab)"
          @contextmenu="handleContextMenu($event, tab.id)"
        >
          <template #prefix>
            <SvgIcon :icon="tab.icon" :local-icon="tab.localIcon" class="inline-block align-text-bottom text-16px" />
          </template>
          <div class="max-w-240px ellipsis-text">{{ tab.label }}</div>
        </PageTab>
      </div>
    </div>
    <ReloadButton :loading="!appStore.reloadFlag" @click="refresh" />
    <FullScreen :full="appStore.fullContent" @click="appStore.toggleFullContent" />
  </DarkModeContainer>
  <ContextMenu
    :visible="dropdown.visible"
    :tab-id="dropdown.tabId"
    :disabled-keys="getContextMenuDisabledKeys(dropdown.tabId)"
    :x="dropdown.x"
    :y="dropdown.y"
    @update:visible="handleDropdownVisible"
  />
</template>

<style scoped>
.tab-viewport { scrollbar-width: none; }
.tab-viewport::-webkit-scrollbar { display: none; }
.tab-viewport [data-tab-id]:focus-visible { outline: 2px solid var(--zan-accent); outline-offset: -2px; }
</style>
