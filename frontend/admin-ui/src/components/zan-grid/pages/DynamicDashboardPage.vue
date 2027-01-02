<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { NAlert, NSpin } from 'naive-ui';
import { useAuthStore } from '@/store/modules/auth';
import { useTabStore } from '@/store/modules/tab';
import {
  type QuickLinkItem,
  buildBusinessKpis,
  buildHistoryKpis,
  buildMonitorKpis,
  buildOverviewKpis,
  computeLatencyGrade,
  computeSuccessRatePct
} from '../dashboard/monitor-formatters';
import {
  HISTORY_BUCKET_COLUMNS,
  LOGIN_TABLE_COLUMNS,
  createHistoryRouteColumns,
  createTopRouteColumns
} from '../dashboard/monitor-columns';
import { useDashboardCharts } from '../dashboard/useDashboardCharts';
import { useDashboardData } from '../dashboard/useDashboardData';
import { useMonitorDrawers } from '../dashboard/useMonitorDrawers';
import DashboardHeroBar from '../dashboard/DashboardHeroBar.vue';
import DashboardHistorySection from '../dashboard/DashboardHistorySection.vue';
import DashboardMonitorSection from '../dashboard/DashboardMonitorSection.vue';
import DashboardOverviewSection from '../dashboard/DashboardOverviewSection.vue';
import MonitorTracesDrawer from '../dashboard/MonitorTracesDrawer.vue';
import MonitorDiagnosticsDrawer from '../dashboard/MonitorDiagnosticsDrawer.vue';

type UnknownRecord = Record<string, unknown>;

interface Props {
  apiObj: string;
  conf: UnknownRecord;
}

const props = defineProps<Props>();
const router = useRouter();
const authStore = useAuthStore();
const tabStore = useTabStore();

const mode = computed<'overview' | 'monitor' | 'history'>(() => {
  const m = String(props.conf?.mode || 'overview').toLowerCase();
  if (m === 'monitor' || m === 'history') return m;
  return 'overview';
});

const title = computed(() => String(props.conf?.title || '仪表盘'));
const subtitle = computed(() => String(props.conf?.subtitle || ''));
const meta = computed<UnknownRecord>(() =>
  props.conf?.meta && typeof props.conf.meta === 'object' ? (props.conf.meta as UnknownRecord) : {}
);
const currentUserName = computed(() => String(authStore.userInfo.NickName || authStore.userInfo.UserName || '管理员'));

const greetingText = computed(() => {
  const hr = new Date().getHours();
  if (hr < 6) return '夜深了';
  if (hr < 12) return '上午好';
  if (hr < 14) return '中午好';
  if (hr < 18) return '下午好';
  return '晚上好';
});

const { tracesDrawer, diagDrawer, openTraces, openDiagnostics, cancelDrawerRequests } = useMonitorDrawers({
  getApiObj: () => props.apiObj,
  getConf: () => props.conf,
  getMeta: () => meta.value
});

const {
  loading,
  sseConnected,
  overviewData,
  liveUptimeMs,
  monitorDay,
  todayData,
  liveSeries,
  alerts,
  historyQuery,
  historyData,
  showServerMetrics,
  isVisible,
  refreshDashboard,
  downloadHistory
} = useDashboardData({
  getApiObj: () => props.apiObj,
  getConf: () => props.conf,
  mode,
  getCharts: () => charts,
  cancelDrawerRequests
});

const charts = useDashboardCharts({
  isVisible: () => isVisible(),
  getMode: () => mode.value,
  getLiveSeries: () => liveSeries.value,
  getTodayPoints: () => (Array.isArray(todayData.value?.points) ? todayData.value.points : []),
  getHistoryRows: () => (Array.isArray(historyData.value?.rows) ? historyData.value.rows : [])
});

const { overviewChartEl, liveChartEl, dayChartEl, historyChartEl } = charts;

const authorizedPaths = computed(() => {
  const set = new Set<string>();
  router.getRoutes().forEach(r => {
    if (r.path) set.add(r.path);
  });
  return set;
});

function hasRoutePermission(path: string): boolean {
  return authorizedPaths.value.has(path);
}

const successRatePct = computed(() => computeSuccessRatePct(overviewData.value.requests, overviewData.value.errors));
const overviewLatencyGrade = computed(() => computeLatencyGrade(overviewData.value.avgUs));
const overviewKpis = computed(() =>
  buildOverviewKpis(
    overviewData.value,
    liveUptimeMs.value,
    sseConnected.value,
    successRatePct.value,
    overviewLatencyGrade.value,
    showServerMetrics.value
  )
);
const businessKpis = computed(() => buildBusinessKpis(overviewData.value.stats));
const monitorKpis = computed(() => buildMonitorKpis(todayData.value));
const historyKpis = computed(() => buildHistoryKpis(historyData.value));

const quickLinkStyle = { color: 'var(--zan-accent)', bg: 'var(--zan-active)' };

const monitorUrl = computed(() => String(props.conf?.monitorUrl || '').trim());
const docsUrl = computed(() => String(props.conf?.docsUrl || '').trim());
const loginLogUrl = computed(() => String(props.conf?.loginLogUrl || '').trim());

const quickLinks = computed<QuickLinkItem[]>(() => {
  const rawList = Array.isArray(props.conf?.quickLinks) ? props.conf.quickLinks : [];
  if (rawList.length > 0) {
    return rawList
      .map((rawItem: unknown) => {
        const item = rawItem && typeof rawItem === 'object' ? (rawItem as UnknownRecord) : {};
        return {
          label: String(item.label || item.title || ''),
          desc: String(item.desc || item.group || ''),
          icon: String(item.icon || 'mdi:view-grid-outline'),
          color: String(item.color || quickLinkStyle.color),
          bg: String(item.bg || quickLinkStyle.bg),
          path: String(item.path || '').trim()
        };
      })
      .filter((item: QuickLinkItem) => Boolean(item.path) && hasRoutePermission(item.path));
  }
  const currentPath = String(props.apiObj || '').split('?')[0];
  const resumed = new Set(tabStore.resumeTabs.map(tab => tab.fullPath));
  const fallback: QuickLinkItem[] = [];
  for (const r of router.getRoutes()) {
    if (fallback.length >= 6) break;
    const p = String(r.path || '').trim();
    const routeMeta = (r.meta || {}) as UnknownRecord;
    if (!p || p === currentPath || resumed.has(p) || routeMeta.hideInMenu || routeMeta.constant || r.children?.length) {
      continue;
    }
    if (!routeMeta.title) continue;
    fallback.push({
      label: String(routeMeta.title),
      desc: '',
      icon: String(routeMeta.icon || 'mdi:view-grid-outline'),
      color: quickLinkStyle.color,
      bg: quickLinkStyle.bg,
      path: p
    });
  }
  return fallback;
});

function goQuickLink(path: string) {
  router.push(path);
}

const loginColumns = LOGIN_TABLE_COLUMNS;
const topRouteColumns = createTopRouteColumns(openDiagnostics);
const historyBucketColumns = HISTORY_BUCKET_COLUMNS;
const historyRouteColumns = createHistoryRouteColumns(openDiagnostics);
</script>

<template>
  <div class="dynamic-dashboard-page h-full flex flex-col gap-3 overflow-auto p-1">
    <DashboardHeroBar
      v-model:monitor-day="monitorDay"
      :mode="mode"
      :title="title"
      :subtitle="subtitle"
      :greeting-text="greetingText"
      :current-user-name="currentUserName"
      :show-server-metrics="showServerMetrics"
      :sse-connected="sseConnected"
      :scope-label="typeof overviewData.scopeLabel === 'string' ? overviewData.scopeLabel : undefined"
      :scope-mode="typeof overviewData.scopeMode === 'string' ? overviewData.scopeMode : undefined"
      :meta="meta"
      :loading="loading"
      :monitor-url="monitorUrl"
      :docs-url="docsUrl"
      :can-visit-monitor="Boolean(monitorUrl && hasRoutePermission(monitorUrl))"
      :can-visit-docs="Boolean(docsUrl && hasRoutePermission(docsUrl))"
      @refresh="refreshDashboard"
      @open-traces="openTraces(true)"
      @navigate="goQuickLink"
      @download-history="downloadHistory"
    />

    <NAlert v-for="(al, idx) in alerts" :key="idx" type="warning" :show-icon="true">
      {{ al.msg }}
    </NAlert>

    <NSpin :show="loading">
      <DashboardOverviewSection
        v-if="mode === 'overview'"
        :overview-kpis="overviewKpis"
        :business-kpis="businessKpis"
        :authorized-paths="authorizedPaths"
        :show-server-metrics="showServerMetrics"
        :has-live-series="liveSeries.length > 0"
        :monitor-url="monitorUrl"
        :can-visit-monitor="Boolean(monitorUrl && hasRoutePermission(monitorUrl))"
        :login-log-url="loginLogUrl"
        :can-visit-login-log="Boolean(loginLogUrl && hasRoutePermission(loginLogUrl))"
        :success-rate-pct="successRatePct"
        :db-down="Boolean(overviewData.dbDown)"
        :avg-latency-text="String(overviewData.avg || '0 µs')"
        :quick-links="quickLinks"
        :login-columns="loginColumns"
        :logins="Array.isArray(overviewData.logins) ? overviewData.logins : []"
        :set-chart-el="el => { overviewChartEl = el; }"
        @navigate="goQuickLink"
      />

      <DashboardMonitorSection
        v-else-if="mode === 'monitor'"
        :kpis="monitorKpis"
        :authorized-paths="authorizedPaths"
        :day-label="String(todayData.day || '当日')"
        :top-route-columns="topRouteColumns"
        :top-routes="Array.isArray(todayData.top) ? todayData.top : []"
        :set-live-chart-el="el => { liveChartEl = el; }"
        :set-day-chart-el="el => { dayChartEl = el; }"
      />

      <DashboardHistorySection
        v-else
        :query="historyQuery"
        :loading="loading"
        :kpis="historyKpis"
        :allowed-paths="authorizedPaths"
        :bucket-columns="historyBucketColumns"
        :route-columns="historyRouteColumns"
        :rows="Array.isArray(historyData.rows) ? historyData.rows : []"
        :routes="Array.isArray(historyData.routes) ? historyData.routes : []"
        :set-chart-el="el => { historyChartEl = el; }"
        @query="refreshDashboard"
      />
    </NSpin>

    <MonitorTracesDrawer
      v-model:show="tracesDrawer.visible"
      :loading="tracesDrawer.loading"
      :error="tracesDrawer.error"
      :items="tracesDrawer.items"
      :next-before="tracesDrawer.nextBefore"
      @load-more="openTraces(false)"
    />

    <MonitorDiagnosticsDrawer
      v-model:show="diagDrawer.visible"
      :loading="diagDrawer.loading"
      :method="diagDrawer.method"
      :route="diagDrawer.route"
      :error="diagDrawer.error"
      :data="diagDrawer.data"
    />
  </div>
</template>
