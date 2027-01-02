<script setup lang="ts">
import { NButton, NEmpty, NSkeleton } from 'naive-ui';
import type { LeftPanelSpec } from '../protocol/protocol-normalizer';

defineProps<{
  tableWidth: number;
  pending: boolean;
  loading: boolean;
  rowsLength: number;
  leftPanel: LeftPanelSpec | null;
  leftPanelSelectedValue: string | number | null;
  leftPanelReady: boolean;
  leftPanelLoading: boolean;
  leftPanelFailed: boolean;
  filteredResult: boolean;
}>();

const emit = defineEmits<{
  reset: [];
  clearColumnFilters: [];
}>();
</script>

<template>
  <div class="table-feedback" :style="{ width: `${Math.max(0, tableWidth - 18)}px` }">
    <div v-if="pending && !rowsLength" role="status" aria-label="正在加载列表">
      <NSkeleton v-if="loading" text :repeat="4" />
    </div>
    <template v-else-if="leftPanel && leftPanelSelectedValue == null">
      <NSkeleton v-if="!leftPanelReady || leftPanelLoading" text :repeat="4" />
      <NEmpty
        v-else
        size="small"
        :description="
          leftPanelFailed
            ? `请重试加载${leftPanel.title || '分类'}`
            : `暂无可用${leftPanel.title || '分类'}`
        "
      />
    </template>
    <NEmpty v-else-if="!rowsLength && filteredResult" size="small" description="没有符合查询条件的记录">
      <template #extra><NButton text type="primary" @click="emit('reset')">重置查询条件</NButton></template>
    </NEmpty>
    <NEmpty v-else-if="rowsLength" size="small" description="没有符合表头筛选的记录">
      <template #extra><NButton text type="primary" @click="emit('clearColumnFilters')">清除列筛选</NButton></template>
    </NEmpty>
    <NEmpty v-else size="small" description="暂无记录" />
  </div>
</template>

<style scoped>
.table-feedback {
  position: sticky;
  left: 0;
  box-sizing: border-box;
  padding: 24px 12px;
  white-space: normal;
  line-height: 1.5;
}
</style>
