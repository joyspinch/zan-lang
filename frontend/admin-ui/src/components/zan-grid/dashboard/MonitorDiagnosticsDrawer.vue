<script setup lang="ts">
import { computed } from 'vue';
import { NAlert, NCard, NDrawer, NDrawerContent, NEmpty, NSpin, NStatistic } from 'naive-ui';
import { fmtDurUs } from './monitor-formatters';

interface DiagnosticsRouteSummary {
  samples?: number;
  failed?: number;
  elapsed_us?: number;
  max_us?: number;
  sql_calls?: number;
  sql_us?: number;
  [key: string]: unknown;
}

interface DiagnosticsPayload {
  routes?: DiagnosticsRouteSummary[];
  sample_every?: number;
  slow_sqls?: Array<string | { sql?: string }>;
  [key: string]: unknown;
}

interface Props {
  show: boolean;
  loading: boolean;
  method: string;
  route: string;
  error: string;
  data: DiagnosticsPayload | null;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
}>();

const routeSummary = computed<DiagnosticsRouteSummary | null>(() => {
  const routes = props.data?.routes;
  if (Array.isArray(routes) && routes.length > 0) return routes[0];
  return null;
});
</script>

<template>
  <NDrawer :show="show" :width="640" placement="right" @update:show="emit('update:show', $event)">
    <NDrawerContent :title="`路由诊断：${method} ${route}`" closable>
      <NSpin :show="loading">
        <NAlert v-if="error" type="warning">{{ error }}</NAlert>
        <div v-else-if="data" class="flex flex-col gap-3">
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <NCard size="small">
              <NStatistic label="采样次数" :value="routeSummary?.samples ?? 0" />
            </NCard>
            <NCard size="small">
              <NStatistic label="失败次数" :value="routeSummary?.failed ?? 0" />
            </NCard>
            <NCard size="small">
              <NStatistic
                label="平均耗时"
                :value="fmtDurUs(routeSummary?.samples ? Math.round((routeSummary.elapsed_us || 0) / routeSummary.samples) : 0)"
              />
            </NCard>
            <NCard size="small">
              <NStatistic label="峰值耗时" :value="fmtDurUs(routeSummary?.max_us ?? 0)" />
            </NCard>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <NCard size="small">
              <NStatistic label="采样率" :value="data.sample_every ? `1 / ${data.sample_every}` : '关闭'" />
            </NCard>
            <NCard size="small">
              <NStatistic label="SQL 调用数" :value="routeSummary?.sql_calls ?? 0" />
            </NCard>
            <NCard size="small">
              <NStatistic label="SQL 累计耗时" :value="fmtDurUs(routeSummary?.sql_us ?? 0)" />
            </NCard>
          </div>
          <NCard v-if="Array.isArray(data.slow_sqls) && data.slow_sqls.length" size="small" title="关联慢查询">
            <div class="flex flex-col gap-2 text-xs">
              <div
                v-for="(sq, idx) in data.slow_sqls"
                :key="idx"
                class="rounded border border-[var(--n-border-color)] p-2 font-mono"
              >
                {{ typeof sq === 'string' ? sq : sq.sql || sq }}
              </div>
            </div>
          </NCard>
          <NCard size="small" title="原始诊断明细">
            <pre class="max-h-360px overflow-auto rounded bg-black/5 p-3 text-xs dark:bg-white/5">{{ JSON.stringify(data, null, 2) }}</pre>
          </NCard>
        </div>
        <NEmpty v-else description="暂无诊断数据" />
      </NSpin>
    </NDrawerContent>
  </NDrawer>
</template>
