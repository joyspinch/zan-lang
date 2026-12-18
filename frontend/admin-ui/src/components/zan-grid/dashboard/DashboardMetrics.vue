<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { metricTarget, type KpiCardItem } from './monitor-formatters';

const props = defineProps<{ cards: KpiCardItem[]; allowedPaths: Set<string> }>();
const metrics = computed(() => props.cards.map(card => ({
  ...card,
  target: metricTarget(card.path, props.allowedPaths)
})));
</script>

<template>
  <div v-if="metrics.length" class="metrics">
    <component
      :is="card.target ? RouterLink : 'div'"
      v-for="card in metrics"
      :key="card.key"
      :to="card.target"
      :data-tone="card.tone"
      class="metric"
    >
      <div class="metric-head">
        <span>{{ card.label }}</span>
        <icon-lucide-arrow-up-right v-if="card.target" class="text-18px shrink-0" />
        <SvgIcon v-else :icon="card.icon" class="text-18px shrink-0" />
      </div>
      <strong class="tabular-nums">
        {{ card.value }}<small v-if="card.suffix">{{ card.suffix }}</small>
      </strong>
      <div v-if="card.subText || card.trend" class="metric-detail">
        <span v-if="card.tone && card.badgeText">{{ card.badgeText }} · </span>{{ card.subText }}
        <span v-if="card.trend" class="metric-trend">{{ card.trend }}</span>
      </div>
    </component>
  </div>
</template>

<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 178px), 1fr));
  gap: 12px;
}
.metric {
  display: block;
  padding: 16px;
  border-radius: var(--zan-radius);
  color: var(--zan-ink);
  background: var(--zan-subtle);
  overflow-wrap: anywhere;
}
.metric:first-child { background: var(--zan-active); color: var(--zan-accent); }
.metric-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 500; }
.metric strong { display: block; margin-block: 8px 2px; font-size: clamp(22px, 2vw, 30px); line-height: 1.2; letter-spacing: -.025em; }
.metric small { margin-inline-start: 4px; font-size: 13px; font-weight: 500; }
.metric-detail { font-size: 12px; color: var(--zan-muted); margin-top: 8px; }
.metric-trend { display: inline-block; margin-inline-start: 6px; font-weight: 600; }
.metric[data-tone='primary'] strong, .metric[data-tone='info'] strong { color: var(--zan-accent); }
.metric[data-tone='success'] strong { color: rgb(var(--success-color)); }
.metric[data-tone='warning'] strong { color: rgb(var(--warning-color)); }
.metric[data-tone='error'] strong { color: rgb(var(--error-color)); }
a.metric:hover, a.metric:focus-visible { outline: 1px solid var(--zan-accent); color: var(--zan-accent); }
@media (max-width: 640px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .metric { padding: 12px; }
  .metric:first-child:nth-last-child(odd) { grid-column: 1 / -1; }
}
</style>
