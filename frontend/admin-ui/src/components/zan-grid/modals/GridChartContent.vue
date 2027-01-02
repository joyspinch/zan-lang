<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NButton, NSelect, NSpace } from 'naive-ui';
import type { GridChartType, GridRangeChartCandidate, GridRangeChartHandle } from '@/components/zan-grid/charts/grid-range-chart';
import { createGridRangeChart } from '@/components/zan-grid/charts/grid-range-chart';

interface Props {
  candidate: GridRangeChartCandidate;
  title?: string;
  onClose?: () => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '数据图表',
  onClose: undefined
});

const chartContainerRef = ref<HTMLElement | null>(null);
const chartHandle = ref<GridRangeChartHandle | null>(null);
const chartType = ref<GridChartType>('bar');

const chartTypeOptions = [
  { label: '柱状图', value: 'bar' },
  { label: '折线图', value: 'line' },
  { label: '面积图', value: 'area' },
  { label: '组合图', value: 'combo' }
];

const chartPayload = computed(() => ({
  columns: props.candidate.columns,
  categoryField: props.candidate.categoryField,
  valueFields: props.candidate.valueFields,
  data: props.candidate.rows,
  options: {
    type: chartType.value,
    title: props.title,
    enableZoom: true,
    tooltip: {
      shared: true,
      crosshair: true
    },
    toolbar: {
      enabled: true,
      showResetZoom: true,
      showExportPng: true,
      showExportSvg: true
    },
    emptyState: {
      text: '暂无图表数据'
    }
  }
}));

const destroyChart = () => {
  chartHandle.value?.destroy();
  chartHandle.value = null;
};

const renderChart = () => {
  const container = chartContainerRef.value;
  if (!container) {
    return;
  }

  destroyChart();
  chartHandle.value = createGridRangeChart({
    ...chartPayload.value,
    options: {
      ...chartPayload.value.options,
      container
    }
  });
};

watch(chartPayload, () => {
  renderChart();
});

onMounted(() => {
  renderChart();
});

onBeforeUnmount(() => {
  destroyChart();
});
</script>

<template>
  <div class="grid-chart-content">
    <div class="grid-chart-content__toolbar">
      <NSpace align="center" justify="space-between">
        <NSelect v-model:value="chartType" size="small" :options="chartTypeOptions" class="grid-chart-content__type" />
        <NButton quaternary @click="props.onClose?.()">关闭</NButton>
      </NSpace>
    </div>
    <div ref="chartContainerRef" class="grid-chart-content__body" />
  </div>
</template>

<style scoped>
.grid-chart-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 12px;
  background: var(--n-color);
}

.grid-chart-content__toolbar {
  flex: 0 0 auto;
  margin-bottom: 12px;
}

.grid-chart-content__type {
  width: 160px;
}

.grid-chart-content__body {
  flex: 1 1 auto;
  min-height: 420px;
  border: 1px solid var(--n-border-color);
  border-radius: 8px;
  overflow: hidden;
  background: #fff;
}
</style>
