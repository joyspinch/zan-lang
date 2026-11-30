<script setup lang="ts">
import { NAlert, NButton, NDrawer, NDrawerContent, NPopconfirm, NSpin, NTabPane, NTabs } from 'naive-ui';

interface Props {
  show: boolean;
  loading: boolean;
  existsNote: string;
  files: Array<{ name: string; content: string }>;
  canUpdate: boolean;
}

defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
  forceRebuild: [];
}>();
</script>

<template>
  <NDrawer :show="show" :width="720" placement="right" @update:show="emit('update:show', $event)">
    <NDrawerContent title="生成源码预览（纯 JSON 控制器协议）" closable>
      <NSpin :show="loading">
        <NAlert v-if="existsNote" type="warning" class="mb-3">{{ existsNote }}</NAlert>
        <NTabs v-if="files.length" type="line">
          <NTabPane v-for="f in files" :key="f.name" :name="f.name" :tab="f.name">
            <pre class="max-h-65vh overflow-auto rounded bg-black/5 p-3 text-xs font-mono dark:bg-white/5">{{ f.content }}</pre>
          </NTabPane>
        </NTabs>
        <div v-if="canUpdate" class="mt-3 flex justify-end gap-2">
          <NPopconfirm @positive-click="emit('forceRebuild')">
            <template #trigger>
              <NButton size="small" type="warning" secondary>覆盖重新生成</NButton>
            </template>
            确定覆盖目标源码文件吗？
          </NPopconfirm>
        </div>
      </NSpin>
    </NDrawerContent>
  </NDrawer>
</template>
