<script setup lang="ts">
import { NButton, NCard, NDataTable, NProgress } from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import WorkspaceLinks from './WorkspaceLinks.vue';
import DashboardMetrics from './DashboardMetrics.vue';
import type { KpiCardItem, QuickLinkItem } from './monitor-formatters';

type MonitorRow = Record<string, unknown>;

defineProps<{
  overviewKpis: KpiCardItem[];
  businessKpis: KpiCardItem[];
  authorizedPaths: Set<string>;
  showServerMetrics: boolean;
  hasLiveSeries: boolean;
  monitorUrl: string;
  canVisitMonitor: boolean;
  loginLogUrl: string;
  canVisitLoginLog: boolean;
  successRatePct: number;
  dbDown: boolean;
  avgLatencyText: string;
  quickLinks: QuickLinkItem[];
  loginColumns: DataTableColumns<MonitorRow>;
  logins: MonitorRow[];
  setChartEl: (el: HTMLElement | null) => void;
}>();

const emit = defineEmits<{
  (e: 'navigate', path: string): void;
}>();
</script>

<template>
  <div>
    <DashboardMetrics :cards="overviewKpis" :allowed-paths="authorizedPaths" />

    <DashboardMetrics v-if="showServerMetrics" class="mt-3" :cards="businessKpis" :allowed-paths="authorizedPaths" />
    <ResumeWork class="mt-3" />

    <WorkspaceLinks
      v-if="!showServerMetrics && (quickLinks.length || authorizedPaths.size)"
      class="mt-4"
      :links="quickLinks"
      :allowed="authorizedPaths"
      @navigate="path => emit('navigate', path)"
    />
    <div v-if="showServerMetrics" class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
      <NCard v-if="showServerMetrics" size="small" class="panel-card lg:col-span-8" :bordered="false">
        <template #header>
          <div class="flex items-center gap-2">
            <span class="font-semibold">实时请求吞吐与延迟趋势</span>
          </div>
        </template>
        <template #header-extra>
          <NButton
            v-if="canVisitMonitor"
            text
            size="tiny"
            type="primary"
            @click="emit('navigate', monitorUrl)"
          >
            进入深度监控 →
          </NButton>
        </template>
        <div v-if="hasLiveSeries" :ref="el => setChartEl(el as HTMLElement | null)" class="min-h-235px w-full" />
        <div v-else class="min-h-235px flex flex-col items-center justify-center gap-2 opacity-60">
          <SvgIcon icon="mdi:chart-areaspline" class="text-36px text-indigo-400" />
          <span class="text-12px">等待实时采样数据写入中，请稍候或发起请求...</span>
        </div>
      </NCard>

      <NCard
        v-if="showServerMetrics || quickLinks.length > 0"
        size="small"
        class="panel-card"
        :class="showServerMetrics ? 'lg:col-span-4' : 'lg:col-span-12'"
        :bordered="false"
      >
        <template #header>
          <div class="flex items-center gap-2">
            <span class="font-semibold">{{
              showServerMetrics ? (quickLinks.length ? '服务健康与快捷入口' : '服务健康') : '快捷入口'
            }}</span>
          </div>
        </template>

        <div v-if="showServerMetrics" class="health-box">
          <div class="flex items-center justify-between text-12px">
            <span class="font-medium">接口请求成功率</span>
            <span
              class="font-semibold tabular-nums"
              :class="successRatePct >= 99 ? 'text-emerald-600' : 'text-amber-500'"
            >
              {{ successRatePct }}%
            </span>
          </div>
          <NProgress
            type="line"
            :percentage="successRatePct"
            :show-indicator="false"
            :height="7"
            :status="successRatePct >= 99 ? 'success' : 'warning'"
            class="mt-1.5"
          />
          <div class="mt-2 flex items-center justify-between text-11px opacity-70">
            <span>数据库：{{ dbDown ? '异常' : '正常在线' }}</span>
            <span>平均耗时：{{ avgLatencyText || '0 µs' }}</span>
          </div>
        </div>

        <div v-if="quickLinks.length > 0" class="quick-grid" :class="showServerMetrics ? 'mt-3' : ''">
          <button
            v-for="item in quickLinks"
            :key="item.path"
            type="button"
            class="quick-item"
            @click="emit('navigate', item.path)"
          >
            <span class="quick-icon" :style="{ color: item.color, backgroundColor: item.bg }">
              <SvgIcon :icon="item.icon" class="text-18px" />
            </span>
            <span class="quick-text">
              <span class="quick-label">{{ item.label }}</span>
              <span v-if="item.desc" class="quick-desc">{{ item.desc }}</span>
            </span>
            <icon-lucide-arrow-up-right class="ml-auto shrink-0 opacity-60" />
          </button>
        </div>
      </NCard>
    </div>

    <!-- Bottom Recent Login Activity -->
    <NCard size="small" class="panel-card mt-3" :bordered="false">
      <template #header>
        <div class="flex items-center gap-2">
          <span class="font-semibold">最近登录记录</span>
        </div>
      </template>
      <template #header-extra>
        <NButton
          v-if="canVisitLoginLog"
          text
          size="tiny"
          type="primary"
          @click="emit('navigate', loginLogUrl)"
        >
          查看全部登录日志 →
        </NButton>
      </template>
      <NDataTable size="small" :scroll-x="720" :columns="loginColumns" :data="logins" :bordered="false" />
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
.health-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(22, 163, 74, 0.06);
  border: 1px solid rgba(22, 163, 74, 0.18);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
  gap: 8px;
}
.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: var(--zan-radius);
  text-align: left;
  background: var(--zan-subtle);
}
.quick-item:hover {
  background: var(--zan-active);
  color: var(--zan-accent);
}

.quick-item:focus-visible {
  outline: 2px solid var(--zan-accent);
  outline-offset: 2px;
}

.quick-icon {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.quick-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.quick-label {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
}

.quick-desc {
  font-size: 11px;
  opacity: 0.62;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
