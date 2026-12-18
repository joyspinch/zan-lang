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
  <RouterLink to="/" class="w-full flex-center nowrap-hidden">
    <SystemLogo class="size-32px" />
    <h2 v-show="showTitle" class="truncate pl-8px text-16px text-primary font-bold transition duration-300 ease-in-out">
      {{ brandTitle }}
    </h2>
  </RouterLink>
</template>

<style scoped></style>
