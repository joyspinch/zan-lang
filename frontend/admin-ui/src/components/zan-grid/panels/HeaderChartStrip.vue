<script setup lang="ts">
import { reactive, watch } from 'vue';
import { NEmpty, NRadioButton, NRadioGroup } from 'naive-ui';
import { createGridRangeChart, type GridRangeChartHandle } from '@/components/zan-grid/charts/grid-range-chart';
import type { HeaderChartSpec } from '../protocol/protocol-normalizer';
import { useVisiblePage } from '../composables/useVisiblePage';

type UnknownRecord = Record<string, unknown>;

interface Props {
  charts: HeaderChartSpec[];
  rows?: UnknownRecord[];
  columns?: UnknownRecord[];
}

const props = withDefaults(defineProps<Props>(), {
  charts: () => [],
  rows: () => [],
  columns: () => []
});

const containers = new Map<number, HTMLElement>();
const chartsByIndex = new Map<number, {
  el: HTMLElement;
  handle: GridRangeChartHandle;
  schema: string;
  data: UnknownRecord[];
}>();
const activeMetricIdx = reactive<Record<number, number>>({});

function setContainerRef(index: number, el: unknown) {
  if (el instanceof HTMLElement) containers.set(index, el);
  else containers.delete(index);
}

function destroy(index: number) {
  const chart = chartsByIndex.get(index);
  chartsByIndex.delete(index);
  chart?.handle.destroy();
}

function renderChart(spec: HeaderChartSpec, idx: number) {
  const el = containers.get(idx);
  const data = spec.data?.length ? spec.data : props.rows;
  const metric = spec.metrics?.[activeMetricIdx[idx] ?? 0] ?? spec.metrics?.[0];
  const valueFields = metric?.valueFields?.length ? metric.valueFields : spec.valueFields;
  if (!el || !data.length || !valueFields.length) {
    destroy(idx);
    return;
  }

  const type = metric?.type || spec.type;
  const columns = spec.columns?.length ? spec.columns : [
    { field: spec.categoryField, header: spec.categoryField },
    ...valueFields.map(field => {
      const column = props.columns.find(c => (c.field || c.prop) === field);
      return { field, header: String(column?.headerName || column?.label || field) };
    })
  ];
  const schema = JSON.stringify([type, spec.categoryField, valueFields, columns, spec.height]);
  const current = chartsByIndex.get(idx);
  try {
    if (current?.el === el && current.schema === schema) {
      if (current.data !== data) current.handle.update(data);
      current.data = data;
      return;
    }

    destroy(idx);
    const handle = createGridRangeChart({
      columns,
      categoryField: spec.categoryField,
      valueFields,
      data,
      options: {
        container: el,
        type,
        title: '',
        autoFit: true,
        tooltip: { shared: true, crosshair: true },
        toolbar: { enabled: false }
      }
    });
    chartsByIndex.set(idx, { el, handle, schema, data });
  } catch {
    destroy(idx);
  }
}

function renderCharts() {
  if (!isVisible()) return;
  for (const idx of chartsByIndex.keys()) {
    if (idx >= props.charts.length) destroy(idx);
  }
  props.charts.forEach((spec, idx) => {
    if (!spec.metrics?.[activeMetricIdx[idx]]) delete activeMetricIdx[idx];
    renderChart(spec, idx);
  });
}

function selectMetric(chartIdx: number, metricIndex: number) {
  activeMetricIdx[chartIdx] = metricIndex;
  if (isVisible()) renderChart(props.charts[chartIdx], chartIdx);
}

const isVisible = useVisiblePage(renderCharts, () => {
  for (const idx of chartsByIndex.keys()) destroy(idx);
});
watch([() => props.charts, () => props.rows, () => props.columns], renderCharts, { flush: 'post' });
</script>

<template>
  <div
    v-if="charts.length > 0"
    class="grid gap-10px mb-10px"
    :class="charts.length === 1 ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'"
  >
    <div
      v-for="(chart, idx) in charts"
      :key="idx"
      class="min-w-0 rounded-8px border border-[var(--zan-line)] px-14px py-10px"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 min-h-28px mb-6px">
        <span class="text-13px font-600">{{ chart.title }}</span>
        <NRadioGroup
          v-if="chart.metrics && chart.metrics.length > 0"
          :value="activeMetricIdx[idx] ?? 0"
          size="small"
          @update:value="val => selectMetric(idx, Number(val))"
        >
          <NRadioButton
            v-for="(m, mIdx) in chart.metrics"
            :key="mIdx"
            :value="mIdx"
            :label="m.label"
          />
        </NRadioGroup>
      </div>
      <NEmpty v-if="!chart.data?.length && !rows.length" class="py-6" description="暂无图表数据" />
      <div
        v-else
        :ref="el => setContainerRef(idx, el)"
        :style="{ width: '100%', height: `${chart.height || 220}px` }"
      />
    </div>
  </div>
</template>
