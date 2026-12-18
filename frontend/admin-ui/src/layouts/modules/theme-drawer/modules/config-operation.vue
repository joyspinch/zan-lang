<script setup lang="ts">
import { ref } from 'vue';
import { useThemeStore } from '@/store/modules/theme';
import { $t } from '@/locales';

const theme = useThemeStore();
const saving = ref(false);
const baseline = ref(theme.settingsJson);
const syncFailed = ref(false);

function undo() {
  theme.settings = JSON.parse(baseline.value);
  syncFailed.value = false;
}

async function handleSave() {
  if (saving.value) return;
  saving.value = true;
  syncFailed.value = false;
  const submitted = theme.settingsJson;
  try {
    if (await theme.saveThemeSettings()) {
      baseline.value = submitted;
      window.$message?.success($t('theme.configOperation.saveSuccessMsg'));
    } else {
      syncFailed.value = true;
    }
  } catch {
    window.$message?.error($t('theme.configOperation.saveErrorMsg'));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="w-full">
    <p v-if="syncFailed" role="alert" class="mb-10px text-13px text-error">{{ $t('theme.configOperation.localOnly') }}</p>
    <div class="flex flex-wrap items-center gap-8px">
      <NButton text :disabled="saving" class="mr-auto" @click="theme.resetStore">
        {{ $t('theme.configOperation.resetConfig') }}
      </NButton>
      <NButton :disabled="saving || baseline === theme.settingsJson" @click="undo">
        {{ $t('theme.configOperation.undo') }}
      </NButton>
      <NButton :loading="saving" type="primary" @click="handleSave">
        {{ $t('theme.configOperation.saveConfig') }}
      </NButton>
    </div>
  </div>
</template>
