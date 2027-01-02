<script setup lang="ts">
import { NAlert, NButton, NCard, NDrawer, NDrawerContent, NEmpty, NSpace, NSpin, NTag } from 'naive-ui';
import { fmtDurUs } from './monitor-formatters';

interface Props {
  show: boolean;
  loading: boolean;
  error: string;
  items: Array<Record<string, unknown>>;
  nextBefore: number;
}

defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
  loadMore: [];
}>();
</script>

<template>
  <NDrawer :show="show" :width="680" placement="right" @update:show="emit('update:show', $event)">
    <NDrawerContent title="请求追踪（当前 Worker）" closable>
      <NSpin :show="loading">
        <NAlert v-if="error" type="warning">{{ error }}</NAlert>
        <NEmpty v-else-if="!items.length" description="暂无请求追踪样本" />
        <div v-else class="flex flex-col gap-2">
          <NCard v-for="(tr, idx) in items" :key="idx" size="small">
            <div class="flex items-center justify-between text-xs">
              <span class="font-mono font-semibold">{{ tr.method }} {{ tr.path }}</span>
              <NSpace :size="6">
                <NTag size="tiny" :type="Number(tr.status) >= 400 ? 'error' : 'success'">{{ tr.status }}</NTag>
                <NTag size="tiny">{{ fmtDurUs(Number(tr.duration_us || tr.total_us || 0)) }}</NTag>
              </NSpace>
            </div>
          </NCard>
          <NButton v-if="nextBefore > 0" size="small" block @click="emit('loadMore')">
            加载更早记录
          </NButton>
        </div>
      </NSpin>
    </NDrawerContent>
  </NDrawer>
</template>
