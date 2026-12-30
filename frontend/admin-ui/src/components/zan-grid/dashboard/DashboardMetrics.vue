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
        <SvgIcon :icon="card.icon" class="text-18px shrink-0" />
      </div>
      <strong class="tabular-nums">
        {{ card.value }}<small v-if="card.suffix">{{ card.suffix }}</small>
      </strong>
      <div v-if="card.subText || card.trend || card.target" class="metric-detail">
        <span v-if="card.tone && card.badgeText">{{ card.badgeText }} · </span>{{ card.subText || (card.target && !card.trend ? "查看明细 →" : "") }}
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
  border: 1px solid var(--zan-line);
  background: color-mix(in srgb, var(--zan-surface) 95%, var(--zan-accent));
  overflow-wrap: anywhere;
}
.metric:first-child { background: var(--zan-active); color: var(--zan-accent); }
.metric:nth-child(3n+2) { background: color-mix(in srgb, var(--zan-surface) 94%, rgb(var(--warning-color))); }
.metric:nth-child(3n+3) { background: color-mix(in srgb, var(--zan-surface) 94%, rgb(var(--success-color))); }
.metric-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 500; }
.metric-head :deep(svg) { opacity: .82; }
.metric strong { display: block; margin-block: 8px 2px; font-size: clamp(22px, 2vw, 30px); line-height: 1.2; letter-spacing: -.025em; }
.metric small { margin-inline-start: 4px; font-size: 13px; font-weight: 500; }
.metric-detail { font-size: 12px; color: var(--zan-muted); margin-top: 8px; }
.metric-trend { display: inline-block; margin-inline-start: 6px; font-weight: 600; }
.metric[data-tone='primary'] strong, .metric[data-tone='info'] strong { color: var(--zan-accent); }
.metric[data-tone='success'] strong { color: rgb(var(--success-color)); }
.metric[data-tone='warning'] strong { color: rgb(var(--warning-color)); }
.metric[data-tone='error'] strong { color: rgb(var(--error-color)); }
a.metric:hover, a.metric:focus-visible { outline: 1px solid var(--zan-accent); color: var(--zan-accent); }
@media (min-width: 641px) and (max-width: 1439px) {
  .metrics:has(> :first-child:nth-last-child(6)) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .metric { padding: 8px 10px; }
  .metric-head { font-size: 13px; }
  .metric strong { margin: 3px 0 0; font-size: 20px; }
  .metric-detail { margin-top: 2px; }
  .metric:first-child:nth-last-child(odd) { grid-column: 1 / -1; }
}
</style>
