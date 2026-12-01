<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NRadioButton, NRadioGroup, useThemeVars } from 'naive-ui';
import { createGridRangeChart, type GridRangeChartHandle } from 'zan-grid-charts';
import type { HeaderChartSpec } from './protocol-normalizer';

interface Props {
  charts: HeaderChartSpec[];
  rows: any[];
  columns: any[];
}

const props = withDefaults(defineProps<Props>(), {
  charts: () => [],
  rows: () => [],
  columns: () => []
});

const themeVars = useThemeVars();

const containerRefs = ref<Array<HTMLElement | null>>([]);
const handles = new Map<number, GridRangeChartHandle>();
const activeMetricIdx = reactive<Record<number, number>>({});

function setContainerRef(index: number, el: any) {
  containerRefs.value[index] = el as HTMLElement | null;
}

function destroyAll() {
  handles.forEach(h => {
    try {
      h.destroy();
    } catch {
      // ignore
    }
  });
  handles.clear();
}

function renderCharts() {
  destroyAll();
  props.charts.forEach((spec, idx) => {
    const el = containerRefs.value[idx];
    if (!el) return;
    const data = Array.isArray(spec.data) && spec.data.length > 0 ? spec.data : props.rows;
    if (!data || data.length === 0) return;

    const mIdx = activeMetricIdx[idx] ?? 0;
    const metric = spec.metrics?.[mIdx];
    const valueFields = metric?.valueFields?.length ? metric.valueFields : spec.valueFields;
    if (!valueFields || valueFields.length === 0) return;

    const cols =
      spec.columns && spec.columns.length > 0
        ? spec.columns
        : [
            { field: spec.categoryField, header: spec.categoryField },
            ...valueFields.map(f => {
              const found = props.columns.find((c: any) => (c.field || c.prop) === f);
              return { field: f, header: String(found?.headerName || found?.label || f) };
            })
          ];

    try {
      const handle = createGridRangeChart({
        columns: cols as any,
        categoryField: spec.categoryField,
        valueFields,
        data,
        options: {
          container: el,
          type: metric?.type || spec.type || 'line',
          title: '',
          tooltip: { shared: true, crosshair: true },
          toolbar: { enabled: false }
        }
      });
      handles.set(idx, handle);
    } catch {
      // ignore invalid chart payload
    }
  });
}

function selectMetric(chartIdx: number, metricIndex: number) {
  activeMetricIdx[chartIdx] = metricIndex;
  renderCharts();
}

watch(
  () => [props.charts, props.rows] as const,
  () => {
    renderCharts();
  }
);

onMounted(() => {
  renderCharts();
});

onBeforeUnmount(() => {
  destroyAll();
});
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
      class="rounded-8px border px-14px py-10px"
      :style="{ backgroundColor: themeVars.cardColor, borderColor: themeVars.borderColor }"
    >
      <div class="flex items-center justify-between gap-2 mb-6px">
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
      <div
        :ref="el => setContainerRef(idx, el)"
        :style="{ width: '100%', height: `${chart.height || 220}px` }"
      />
    </div>
  </div>
</template>
