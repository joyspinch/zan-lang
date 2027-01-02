<template>
  <span v-if="renderData" class="zan-grid-sparkline-cell" :style="styleVars" :title="title">
    <svg
      class="zan-grid-sparkline"
      :width="renderData.width"
      :height="renderData.height"
      :viewBox="`0 0 ${renderData.width} ${renderData.height}`"
      aria-hidden="true"
    >
      <template v-if="renderData.type === 'bar'">
        <rect
          v-for="(bar, index) in renderData.bars"
          :key="index"
          :x="bar.x"
          :y="bar.y"
          :width="bar.width"
          :height="bar.height"
          :class="{ 'is-negative': bar.negative }"
        />
      </template>
      <template v-else>
        <polygon
          v-if="renderData.type === 'area'"
          class="zan-grid-sparkline-area"
          :points="renderData.areaPoints"
        />
        <polyline class="zan-grid-sparkline-line" :points="renderData.linePoints" />
      </template>
    </svg>
    <span v-if="showLastValue" class="zan-grid-sparkline-value">{{ renderData.lastValue }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { buildSparklineRenderData } from '../utils/sparkline'
import type { GridSparklineOptions } from '../types'

const props = defineProps<{
  value: any
  options?: boolean | GridSparklineOptions
}>()

const resolvedOptions = computed<GridSparklineOptions>(() => {
  return typeof props.options === 'object' && props.options
    ? props.options
    : {}
})

const renderData = computed(() => {
  return buildSparklineRenderData({
    ...resolvedOptions.value,
    values: props.value
  })
})

const showLastValue = computed(() => {
  return resolvedOptions.value.showLastValue !== false
})

const title = computed(() => {
  const data = renderData.value
  if (!data) {
    return ''
  }
  return `min ${data.min}, max ${data.max}, last ${data.lastValue ?? ''}`
})

const styleVars = computed(() => {
  const options = resolvedOptions.value
  return {
    '--zan-grid-sparkline-color': options.color || 'var(--zan-grid-accent, #2563eb)',
    '--zan-grid-sparkline-fill': options.fillColor || 'color-mix(in srgb, var(--zan-grid-sparkline-color) 14%, transparent)',
    '--zan-grid-sparkline-negative': options.negativeColor || 'var(--zan-grid-error-text, #dc2626)',
    '--zan-grid-sparkline-stroke-width': `${Math.max(1, Number(options.strokeWidth || 2))}px`
  }
})
</script>

<style scoped>
.zan-grid-sparkline-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  width: 100%;
}

.zan-grid-sparkline {
  flex: 0 0 auto;
  max-width: 100%;
  overflow: visible;
}

.zan-grid-sparkline-line {
  fill: none;
  stroke: var(--zan-grid-sparkline-color);
  stroke-width: var(--zan-grid-sparkline-stroke-width);
  stroke-linecap: round;
  stroke-linejoin: round;
}

.zan-grid-sparkline-area {
  fill: var(--zan-grid-sparkline-fill);
  stroke: none;
}

.zan-grid-sparkline rect {
  fill: var(--zan-grid-sparkline-color);
}

.zan-grid-sparkline rect.is-negative {
  fill: var(--zan-grid-sparkline-negative);
}

.zan-grid-sparkline-value {
  min-width: 0;
  color: var(--zan-grid-secondary-text-color, #475569);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
