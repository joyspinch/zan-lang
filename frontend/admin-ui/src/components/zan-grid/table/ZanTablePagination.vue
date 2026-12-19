<script setup lang="ts">
import { NPagination } from 'naive-ui';

defineProps<{
  page: number;
  pageSize: number;
  pageSizes: number[];
  total: number;
  compact: boolean;
}>();

const emit = defineEmits<{
  'update:page': [page: number];
  'update:pageSize': [pageSize: number];
}>();
</script>

<template>
  <div class="zan-table-pagination">
    <span class="tabular-nums">共 {{ total }} 条</span>
    <NPagination
      :page="page"
      :simple="compact"
      :page-size="pageSize"
      :page-sizes="pageSizes"
      :item-count="total"
      size="small"
      :show-size-picker="!compact"
      :show-quick-jumper="!compact"
      @update:page="emit('update:page', $event)"
      @update:page-size="emit('update:pageSize', $event)"
    />
  </div>
</template>

<style scoped>
.zan-table-pagination {
  flex: none;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  white-space: nowrap;
  padding: 12px var(--zan-gutter);
  color: var(--zan-muted);
  font-size: 13px;
  border-top: 1px solid var(--zan-line);
}
</style>
