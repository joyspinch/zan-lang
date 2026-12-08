<script lang="ts" setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import { useBoolean } from '@sa/hooks';
import { $t } from '@/locales';

defineOptions({ name: 'GlobalSearch' });

const SearchModal = defineAsyncComponent(() => import('./components/search-modal.vue'));

const { bool: show, toggle } = useBoolean();
const modalMounted = ref(false);
watch(show, visible => {
  if (visible) modalMounted.value = true;
});

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
const searchTooltip = computed(() => `${$t('common.search')} (${isMac ? '⌘K' : 'Ctrl+K'})`);

useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'k') {
    ev.preventDefault();
    toggle();
  }
});
</script>

<template>
  <ButtonIcon :tooltip-content="searchTooltip" @click="toggle">
    <icon-uil-search />
  </ButtonIcon>
  <SearchModal v-if="modalMounted" v-model:show="show" />
</template>

<style lang="scss" scoped></style>
