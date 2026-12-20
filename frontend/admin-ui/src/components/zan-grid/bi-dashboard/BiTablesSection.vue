<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NCard, NDataTable, NEmpty } from 'naive-ui';
import { buildBiTableColumns } from './bi-table-columns';

const props = defineProps<{
  tables: Array<Record<string, any>>;
}>();

const emit = defineEmits<{
  (e: 'navigate', route?: string, query?: Record<string, any>): void;
  (e: 'rowAction', btn: any, row: any): void;
}>();

const tableColumns = computed(() =>
  props.tables.map(tbl => buildBiTableColumns(tbl, (btn, row) => emit('rowAction', btn, row)))
);
</script>

<template>
  <NCard
    v-for="(tbl, tIdx) in tables"
    :key="`tbl_${tIdx}`"
    size="small"
    :title="tbl.title"
  >
    <template v-if="tbl.route" #header-extra>
      <NButton size="tiny" text type="primary" @click="emit('navigate', tbl.route)">
        {{ tbl.routeLabel || '查看更多' }} →
      </NButton>
    </template>
    <NDataTable
      v-if="tbl.rows && tbl.rows.length > 0"
      size="small"
      :bordered="true"
      :single-line="false"
      :columns="tableColumns[tIdx]"
      :data="tbl.rows"
      :max-height="tbl.maxHeight || 360"
      :scroll-x="tbl.scrollX || undefined"
    />
    <NEmpty v-else :description="tbl.emptyText || '暂无数据'" class="py-16px" />
  </NCard>
</template>
