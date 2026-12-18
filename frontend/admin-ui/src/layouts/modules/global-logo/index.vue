<script setup lang="ts">
import { computed } from 'vue';
import { useShellStore } from '@/store/modules/shell';
import { $t } from '@/locales';

defineOptions({
  name: 'GlobalLogo'
});

interface Props {
  /** Whether to show the title */
  showTitle?: boolean;
}

withDefaults(defineProps<Props>(), {
  showTitle: true
});

const shellStore = useShellStore();

const brandTitle = computed(() => shellStore.displayBrand || $t('system.title'));
</script>

<template>
  <RouterLink to="/" :aria-label="brandTitle" :title="brandTitle" class="w-full flex-y-center nowrap-hidden" :class="showTitle ? 'px-16px' : 'justify-center'">
    <SystemLogo class="size-36px" />
    <h2 v-show="showTitle" class="m-0 truncate pl-8px text-17px font-bold tracking--0.02em">
      {{ brandTitle }}
    </h2>
  </RouterLink>
</template>

<style scoped></style>
