<script setup lang="ts">
import { NButton, NCard, NDataTable, NInput, NSelect, NTabPane, NTabs } from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import type { KpiCardItem } from './monitor-formatters';
import DashboardMetrics from './DashboardMetrics.vue';

export interface HistoryQueryState {
  h: string;
  d: string;
  d2: string;
  g: string;
  m: string;
  route: string;
  by: string;
}

type MonitorRow = Record<string, unknown>;

interface Props {
  query: HistoryQueryState;
  loading: boolean;
  kpis: KpiCardItem[];
  allowedPaths: Set<string>;
  bucketColumns: DataTableColumns<MonitorRow>;
  routeColumns: DataTableColumns<MonitorRow>;
  rows: MonitorRow[];
  routes: MonitorRow[];
  setChartEl: (el: HTMLElement | null) => void;
}

defineProps<Props>();

const emit = defineEmits<{
  query: [];
}>();

const HOUR_OPTIONS = [
  { label: '近 1 小时', value: '1' },
  { label: '近 6 小时', value: '6' },
  { label: '近 24 小时', value: '24' },
  { label: '近 3 天', value: '72' },
  { label: '近 7 天', value: '168' }
];

const GRANULARITY_OPTIONS = [
  { label: '自动粒度', value: '' },
  { label: '按分钟', value: 'min' },
  { label: '按小时', value: 'hour' },
  { label: '按天', value: 'day' }
];

const METHOD_OPTIONS = [
  { label: '全部方法', value: '' },
  { label: 'GET', value: 'GET' },
  { label: 'POST', value: 'POST' },
  { label: 'PUT', value: 'PUT' },
  { label: 'DELETE', value: 'DELETE' }
];

const SORT_OPTIONS = [
  { label: '按调用量排序', value: 'calls' },
  { label: '按总耗时排序', value: 'time' }
];
</script>

<template>
  <div>
    <NCard size="small" class="panel-card" :bordered="false">
      <div class="flex flex-wrap items-center gap-2">
        <NSelect v-model:value="query.h" size="small" style="width: 120px" :options="HOUR_OPTIONS" />
        <NInput v-model:value="query.d" size="small" placeholder="起日 YYYY-MM-DD" style="width: 140px" clearable />
        <NInput v-model:value="query.d2" size="small" placeholder="止日 YYYY-MM-DD" style="width: 140px" clearable />
        <NSelect
          v-model:value="query.g"
          size="small"
          style="width: 110px"
          placeholder="粒度"
          clearable
          :options="GRANULARITY_OPTIONS"
        />
        <NSelect
          v-model:value="query.m"
          size="small"
          style="width: 100px"
          placeholder="方法"
          clearable
          :options="METHOD_OPTIONS"
        />
        <NInput v-model:value="query.route" size="small" placeholder="路径过滤" style="width: 180px" clearable />
        <NSelect v-model:value="query.by" size="small" style="width: 120px" :options="SORT_OPTIONS" />
        <NButton size="small" type="primary" :loading="loading" @click="emit('query')">查询</NButton>
      </div>
    </NCard>

    <DashboardMetrics class="mt-3" :cards="kpis" :allowed-paths="allowedPaths" />

    <NCard size="small" class="panel-card mt-3" :bordered="false" title="历史吞吐与延迟趋势">
      <div :ref="el => setChartEl(el as HTMLElement | null)" class="min-h-260px w-full" />
    </NCard>

    <NCard size="small" class="panel-card mt-3" :bordered="false">
      <NTabs type="line" animated>
        <NTabPane name="buckets" tab="时间桶明细">
          <NDataTable
            size="small"
            :columns="bucketColumns"
            :data="rows"
            :bordered="false"
            :pagination="{ pageSize: 20 }"
          />
        </NTabPane>
        <NTabPane name="routes" tab="接口排行">
          <NDataTable
            size="small"
            :columns="routeColumns"
            :data="routes"
            :bordered="false"
            :pagination="{ pageSize: 20 }"
          />
        </NTabPane>
      </NTabs>
    </NCard>
  </div>
</template>

<style scoped>
.panel-card {
  border: 1px solid var(--zan-line);
  border-radius: var(--zan-radius);
}
.panel-card :deep(.n-card-header__main) {
  font-size: 15px;
  font-weight: 600;
}
</style>
