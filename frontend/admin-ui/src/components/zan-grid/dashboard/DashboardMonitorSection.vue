<script setup lang="ts">
import { NCard, NDataTable } from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import DashboardMetrics from './DashboardMetrics.vue';
import type { KpiCardItem } from './monitor-formatters';

type MonitorRow = Record<string, unknown>;

defineProps<{
  kpis: KpiCardItem[];
  authorizedPaths: Set<string>;
  dayLabel: string;
  topRouteColumns: DataTableColumns<MonitorRow>;
  topRoutes: MonitorRow[];
  setLiveChartEl: (el: HTMLElement | null) => void;
  setDayChartEl: (el: HTMLElement | null) => void;
}>();
</script>

<template>
  <div>
    <DashboardMetrics :cards="kpis" :allowed-paths="authorizedPaths" />

    <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
      <NCard size="small" class="panel-card" :bordered="false" title="实时吞吐与响应延迟（SSE）">
        <div :ref="el => setLiveChartEl(el as HTMLElement | null)" class="min-h-240px w-full" />
      </NCard>
      <NCard size="small" class="panel-card" :bordered="false" :title="`${dayLabel || '当日'} 5 分钟分桶趋势`">
        <div :ref="el => setDayChartEl(el as HTMLElement | null)" class="min-h-240px w-full" />
      </NCard>
    </div>

    <NCard size="small" class="panel-card mt-3" :bordered="false" title="当日接口 Top 排行">
      <NDataTable
        size="small"
        :columns="topRouteColumns"
        :data="topRoutes"
        :bordered="false"
        :max-height="360"
      />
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
