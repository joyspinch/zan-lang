<script lang="ts" setup>
import { $t } from '@/locales';

defineOptions({ name: 'MenuToggler' });

interface Props {
  /** Show collapsed icon */
  collapsed?: boolean;
  /** Arrow style icon */
  arrowIcon?: boolean;
  zIndex?: number;
}

withDefaults(defineProps<Props>(), {
  arrowIcon: false,
  zIndex: 98
});

</script>

<template>
  <ButtonIcon
    :aria-expanded="!collapsed"
    :tooltip-content="collapsed ? $t('icon.expand') : $t('icon.collapse')"
    tooltip-placement="bottom-start"
    :z-index="zIndex"
  >
    <icon-lucide-chevrons-right v-if="arrowIcon && collapsed" />
    <icon-lucide-chevrons-left v-else-if="arrowIcon" />
    <icon-lucide-panel-left-open v-else-if="collapsed" />
    <icon-lucide-panel-left-close v-else />
  </ButtonIcon>
</template>

<style scoped></style>
