<script setup lang="ts">
import type { SummaryCardItem } from '../protocol/protocol-normalizer';

defineProps<{
  cards: SummaryCardItem[];
}>();
</script>

<template>
  <div class="zan-summary">
    <div v-for="(card, idx) in cards" :key="idx" class="summary-kpi-card" :data-tone="card.tone">
      <div class="summary-kpi-label">{{ card.label }}</div>
      <div class="summary-kpi-value tabular-nums">
        {{ card.value }}<span v-if="card.suffix" class="summary-kpi-suffix">{{ card.suffix }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.zan-summary {
  flex: none;
  display: flex;
  overflow-x: auto;
  padding: 16px var(--zan-gutter);
  border-bottom: 1px solid var(--zan-line);
}
.summary-kpi-card {
  flex: 1 0 120px;
  padding-inline: var(--zan-gutter);
}
.summary-kpi-card:first-child {
  padding-left: 0;
}
.summary-kpi-card + .summary-kpi-card {
  border-left: 1px solid var(--zan-line);
}
.summary-kpi-label,
.summary-kpi-suffix {
  font-size: 13px;
  color: var(--zan-muted);
}
.summary-kpi-suffix {
  margin-left: 4px;
  font-weight: 400;
}
.summary-kpi-value {
  font-size: 23px;
  font-weight: 650;
  line-height: 1.35;
  margin-top: 4px;
}
.summary-kpi-card:first-child,
.summary-kpi-card[data-tone='primary'] {
  color: var(--zan-accent);
}
.summary-kpi-card[data-tone='warning'] {
  color: rgb(var(--warning-color));
}
.summary-kpi-card[data-tone='error'] {
  color: rgb(var(--error-color));
}
.summary-kpi-card[data-tone='success'] {
  color: rgb(var(--success-color));
}
@media (max-width: 700px) {
  .zan-summary {
    padding-block: 10px;
  }
  .summary-kpi-card {
    flex-basis: 96px;
  }
  .summary-kpi-value {
    font-size: 19px;
  }
}
</style>
