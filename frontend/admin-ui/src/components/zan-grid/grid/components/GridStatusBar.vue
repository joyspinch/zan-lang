<template>
  <div v-if="visible" class="zan-grid-status-bar">
    <template v-if="showRowCount">
      <span>总数: {{ totalRows }}</span>
      <span>显示: {{ displayedRows }}</span>
      <span v-if="isServerMode">已加载: {{ loadedRows }}</span>
    </template>
    <span v-if="showPage">页: {{ pageRows }}</span>
    <template v-if="showSelectedRows">
      <span>已选: {{ selectedRows }}</span>
      <span v-if="selectedRangeStatus">选区: {{ selectedRangeStatus }}</span>
    </template>
    <template v-if="showNumericSummary">
      <span v-if="serverAggregationHint">{{ serverAggregationHint }}</span>
      <span v-if="sortStatusText">{{ sortStatusText }}</span>
      <span v-if="summaryApproximate">汇总采样: {{ summaryScanRows }} / {{ displayedRows }}</span>
      <span v-for="item in numericSummaries" :key="`status_${item.field}`">
        {{ item.label }}: 计数={{ item.count }} 求和={{ item.sum }} 均值={{ item.avg }} 最小={{ item.min }} 最大={{ item.max }}
      </span>
    </template>
  </div>
</template>

<script setup lang="ts">
export interface GridStatusNumericSummaryItem {
  field: string
  label: string
  count: number
  sum: number | string
  avg: number | string
  min: number | string
  max: number | string
}

defineProps<{
  visible: boolean
  isServerMode: boolean
  showRowCount: boolean
  showPage: boolean
  showSelectedRows: boolean
  showNumericSummary: boolean
  totalRows: number
  displayedRows: number
  loadedRows: number
  pageRows: number
  selectedRows: number
  selectedRangeStatus: string
  serverAggregationHint: string
  sortStatusText: string
  summaryApproximate: boolean
  summaryScanRows: number
  numericSummaries: GridStatusNumericSummaryItem[]
}>()
</script>

<style scoped>
.zan-grid-status-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 8px 10px;
  border-top: 1px solid var(--zan-grid-header-divider, #e5e7eb);
  font-size: 12px;
  color: var(--zan-grid-secondary-text-color);
  background: var(--zan-grid-header-bg, #fafafa);
}
</style>
