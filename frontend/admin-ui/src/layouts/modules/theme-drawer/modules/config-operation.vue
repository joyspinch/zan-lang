<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useThemeStore } from '@/store/modules/theme';
import { $t } from '@/locales';

defineOptions({
  name: 'ConfigOperation'
});

const themeStore = useThemeStore();
const saving = ref(false);
let resetMsgTimer: ReturnType<typeof setTimeout> | null = null;

function handleReset() {
  themeStore.resetStore();

  if (resetMsgTimer) clearTimeout(resetMsgTimer);
  resetMsgTimer = setTimeout(() => {
    resetMsgTimer = null;
    window.$message?.success($t('theme.configOperation.resetSuccessMsg'));
  }, 50);
}

onBeforeUnmount(() => {
  if (resetMsgTimer) {
    clearTimeout(resetMsgTimer);
    resetMsgTimer = null;
  }
});

async function handleSave() {
  try {
    saving.value = true;
    await themeStore.saveThemeSettings(true);
    window.$message?.success($t('theme.configOperation.saveSuccessMsg'));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('保存主题设置失败:', error);
    window.$message?.error($t('theme.configOperation.saveErrorMsg'));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="w-full flex justify-between gap-12px">
    <NButton type="error" ghost @click="handleReset">{{ $t('theme.configOperation.resetConfig') }}</NButton>
    <div class="flex gap-12px">
      <NButton :loading="saving" type="primary" @click="handleSave">
        {{ $t('theme.configOperation.saveConfig') }}
      </NButton>
    </div>
  </div>
</template>

<style scoped></style>
