<script setup lang="ts">
import { computed } from 'vue';
import type { LocationQueryRaw } from 'vue-router';
import { NButton, NCard, NDataTable, NEmpty } from 'naive-ui';
import { buildBiTableColumns } from './bi-table-columns';
import type { BiTableSpec } from './bi-table-data';

type UnknownRecord = Record<string, unknown>;

const props = defineProps<{
  tables: BiTableSpec[];
}>();

const emit = defineEmits<{
  (e: 'navigate', route?: string, query?: LocationQueryRaw): void;
  (e: 'rowAction', btn: UnknownRecord, row: UnknownRecord): void;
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
