<script lang="ts" setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import { useBoolean } from '@/hooks/common/boolean';
import { useShellStore } from '@/store/modules/shell';
import { useAppStore } from '@/store/modules/app';
import { $t } from '@/locales';

defineOptions({ name: 'GlobalSearch' });

const SearchModal = defineAsyncComponent(() => import('./components/search-modal.vue'));

const { bool: show, toggle } = useBoolean();
const modalMounted = ref(false);
watch(show, visible => {
  if (visible) modalMounted.value = true;
});

const appStore = useAppStore();
const shell = useShellStore();
const searchLabel = computed(() => {
  if (appStore.locale === 'en-US') return shell.globalSearchUrl ? 'Search menus and records' : 'Search menus';
  return shell.globalSearchUrl ? '搜索菜单和业务记录' : '搜索菜单';
});
const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
const searchTooltip = computed(() => `${$t('common.search')} (${isMac ? '⌘K' : 'Ctrl+K'})`);

useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
  if (!ev.repeat && !ev.isComposing && (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'k') {
    ev.preventDefault();
    toggle();
  }
});
</script>

<template>
  <button type="button" class="zan-search" :title="searchTooltip" :aria-label="searchLabel" aria-haspopup="dialog" @click="toggle">
    <icon-lucide-search class="text-17px shrink-0" />
    <span>{{ searchLabel }}</span>
    <kbd class="zan-kbd">{{ isMac ? '⌘ K' : 'Ctrl K' }}</kbd>
  </button>
  <SearchModal v-if="modalMounted" v-model:show="show" :placeholder="searchLabel" />
</template>

<style scoped>
.zan-search {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
  min-width: 224px;
  height: 34px;
  margin-right: 8px;
  background: var(--zan-subtle);
  color: var(--zan-muted);
  border: 1px solid var(--zan-line);
  border-radius: 8px;
  font-size: 13px;
}
.zan-search:hover { color: var(--zan-accent); border-color: currentColor; }
kbd { margin-left: auto; }
@media (max-width: 1150px) {
  .zan-search { min-width: 36px; margin: 0; border: 0; background: none; color: inherit; }
  .zan-search span, kbd { display: none; }
}
</style>
