<script setup lang="ts">
import { computed, useAttrs, watch } from 'vue';
import { Icon } from '@iconify/vue';
import { ensureLocalSvgIcon, resolveLocalSvgSymbolId } from '@/utils/browser/local-svg';

defineOptions({ name: 'SvgIcon', inheritAttrs: false });

/**
 * Props
 *
 * - Support iconify and local svg icon
 * - If icon and localIcon are passed at the same time, localIcon will be rendered first
 */
interface Props {
  /** Iconify icon name */
  icon?: string;
  /** Local svg icon name */
  localIcon?: string;
}

const props = defineProps<Props>();

const attrs = useAttrs();

const bindAttrs = computed<{ class: string; style: string }>(() => ({
  class: (attrs.class as string) || '',
  style: (attrs.style as string) || ''
}));

const resolvedLocalName = computed(() => props.localIcon || 'no-icon');

const symbolId = computed(() => `#${resolveLocalSvgSymbolId(resolvedLocalName.value)}`);

/** If localIcon is passed, render localIcon first */
const renderLocalIcon = computed(() => Boolean(props.localIcon || !props.icon));

watch(
  [renderLocalIcon, resolvedLocalName],
  ([shouldRenderLocal, name]) => {
    if (shouldRenderLocal) {
      ensureLocalSvgIcon(name);
    }
  },
  { immediate: true }
);
</script>

<template>
  <template v-if="renderLocalIcon">
    <svg aria-hidden="true" width="1em" height="1em" v-bind="bindAttrs">
      <use :xlink:href="symbolId" fill="currentColor" />
    </svg>
  </template>
  <template v-else>
    <Icon v-if="icon" :icon="icon" v-bind="bindAttrs" />
  </template>
</template>

<style scoped></style>
