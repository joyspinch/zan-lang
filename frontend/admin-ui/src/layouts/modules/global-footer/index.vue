<script setup lang="ts">
import { computed } from 'vue';
import { useShellStore } from '@/store/modules/shell';
import { $t } from '@/locales';

defineOptions({
  name: 'GlobalFooter'
});

const shellStore = useShellStore();
const footerLabel = computed(() => shellStore.footerText || shellStore.displayBrand || $t('system.title'));
</script>

<template>
  <DarkModeContainer class="h-full flex-center text-xs opacity-65">
    <span>{{ footerLabel }}</span>
  </DarkModeContainer>
</template>

<style scoped></style>
