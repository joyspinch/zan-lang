<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onDeactivated, reactive, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { NAlert, NButton, NCard, NDataTable, NProgress, NSpin } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useAuthStore } from '@/store/modules/auth';
import { useTabStore } from '@/store/modules/tab';
import { downloadUrlInPlace } from '@/utils/download';
import {
  type QuickLinkItem,
  buildBusinessKpis,
  buildHistoryKpis,
  buildMonitorKpis,
  buildOverviewKpis,
  computeLatencyGrade,
  computeSuccessRatePct,
  fmtDurUs
} from './dashboard/monitor-formatters';
import {
  HISTORY_BUCKET_COLUMNS,
  LOGIN_TABLE_COLUMNS,
  createHistoryRouteColumns,
  createTopRouteColumns
} from './dashboard/monitor-columns';
import { useVisiblePage } from './composables/useVisiblePage';
import { useDashboardCharts } from './dashboard/useDashboardCharts';
import { useMonitorDrawers } from './dashboard/useMonitorDrawers';
import DashboardHeroBar from './dashboard/DashboardHeroBar.vue';
import DashboardHistorySection, { type HistoryQueryState } from './dashboard/DashboardHistorySection.vue';
import DashboardMetrics from './dashboard/DashboardMetrics.vue';
import MonitorTracesDrawer from './dashboard/MonitorTracesDrawer.vue';
import MonitorDiagnosticsDrawer from './dashboard/MonitorDiagnosticsDrawer.vue';

interface Props {
  apiObj: string;
  conf: Record<string, any>;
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
const meta = computed<Record<string, any>>(() =>
  props.conf?.meta && typeof props.conf.meta === 'object' ? props.conf.meta : {}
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

const loading = ref(false);
const sseConnected = ref(false);
let eventSource: EventSource | null = null;
let uptimeTimer: ReturnType<typeof setInterval> | null = null;
let uptimeOrigin = 0;

// Overview state
const overviewData = shallowRef<Record<string, any>>({});
const liveUptimeMs = ref(0);

// Monitor state
const monitorDay = ref('');
const todayData = shallowRef<Record<string, any>>({});
const snapshotData = shallowRef<Record<string, any>>({});
const liveSeries = shallowRef<Array<Record<string, any>>>([]);
const alerts = shallowRef<Array<{ msg: string }>>([]);

// History state
const historyQuery = reactive<HistoryQueryState>({
  h: '24',
  d: '',
  d2: '',
  g: '',
  m: '',
  route: '',
  by: 'calls'
});
const historyData = shallowRef<Record<string, any>>({});

const showServerMetrics = computed(() => {
  if (typeof props.conf?.showGlobalMetrics === 'boolean') return props.conf.showGlobalMetrics;
  if (typeof overviewData.value?.showGlobalMetrics === 'boolean') return overviewData.value.showGlobalMetrics;
  return Boolean(props.conf?.seriesUrl || props.conf?.streamUrl);
});

const {
  overviewChartEl,
  liveChartEl,
  dayChartEl,
  historyChartEl,
  renderOverviewChart,
  renderLiveChart,
  renderDayChart,
  renderHistoryChart,
  cancelSeriesRenderRaf,
  scheduleSeriesChartRender,
  destroyCharts
} = useDashboardCharts({
  isVisible: () => isVisible(),
  getMode: () => mode.value,
  getLiveSeries: () => liveSeries.value,
  getTodayPoints: () => (Array.isArray(todayData.value?.points) ? todayData.value.points : []),
  getHistoryRows: () => (Array.isArray(historyData.value?.rows) ? historyData.value.rows : [])
});

const { tracesDrawer, diagDrawer, openTraces, openDiagnostics, cancelDrawerRequests } = useMonitorDrawers({
  getApiObj: () => props.apiObj,
  getConf: () => props.conf,
  getMeta: () => meta.value
});

function stopUptimeTicker() {
  if (uptimeTimer) {
    clearInterval(uptimeTimer);
    uptimeTimer = null;
  }
}

function syncUptime(value: number) {
  if (!showServerMetrics.value || !(value > 0)) {
    stopUptimeTicker();
    liveUptimeMs.value = 0;
    return;
  }
  liveUptimeMs.value = value;
  uptimeOrigin = performance.now() - value;
  if (uptimeTimer === null) {
    uptimeTimer = setInterval(() => {
      liveUptimeMs.value = performance.now() - uptimeOrigin;
    }, 1000);
  }
}

function closeSse() {
  cancelSeriesRenderRaf();
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  sseConnected.value = false;
}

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
      .map((item: any) => ({
        label: String(item?.label || item?.title || ''),
        desc: String(item?.desc || item?.group || ''),
        icon: String(item?.icon || 'mdi:view-grid-outline'),
        color: String(item?.color || quickLinkStyle.color),
        bg: String(item?.bg || quickLinkStyle.bg),
        path: String(item?.path || '').trim()
      }))
      .filter((item: QuickLinkItem) => Boolean(item.path) && hasRoutePermission(item.path));
  }
  const currentPath = String(props.apiObj || '').split('?')[0];
  const resumed = new Set(tabStore.resumeTabs.map(tab => tab.fullPath));
  const fallback: QuickLinkItem[] = [];
  for (const r of router.getRoutes()) {
    if (fallback.length >= 6) break;
    const p = String(r.path || '').trim();
    const routeMeta = (r.meta || {}) as Record<string, any>;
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

function unwrapRawOrEnvelope(res: any): any {
  if (!res) return null;
  if (res.data && typeof res.data === 'object') return res.data;
  if (res.response?.data && typeof res.response.data === 'object') return res.response.data;
  return null;
}

async function loadOverview(signal: AbortSignal) {
  const url = resolveCrudActionUrl(props.apiObj, String(props.conf?.dataUrl || 'summary'));
  const seriesUrl = props.conf?.showGlobalMetrics === false ? '' : String(props.conf?.seriesUrl || '').trim();
  const [res, serRes] = await Promise.all([
    request({ url, method: 'GET', signal }),
    seriesUrl
      ? fetch(seriesUrl, { credentials: 'include', signal })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null)
  ]);
  if (signal.aborted) return;
  const d = unwrapRawOrEnvelope(res);
  if (d) {
    overviewData.value = d;
    syncUptime(Number(d.uptimeMs));
  }
  if (serRes) {
    const pts = Array.isArray(serRes) ? serRes : Array.isArray(serRes.points) ? serRes.points : [];
    liveSeries.value = pts;
  }
  await nextTick();
  if (signal.aborted) return;
  renderOverviewChart();
}

async function loadAlerts(signal: AbortSignal) {
  const aUrl = props.conf?.alertsUrl;
  if (!aUrl) return;
  try {
    const resp = await fetch(String(aUrl), { credentials: 'include', signal });
    if (signal.aborted) return;
    if (resp.ok) {
      const json = await resp.json();
      if (signal.aborted) return;
      alerts.value = Array.isArray(json?.alerts) ? json.alerts : [];
    }
  } catch {
    // ignore alert polling failure
  }
}

async function loadMonitor(signal: AbortSignal) {
  const todayBase = resolveCrudActionUrl(props.apiObj, String(props.conf?.todayUrl || 'today'));
  const todayUrl = monitorDay.value ? `${todayBase}?d=${encodeURIComponent(monitorDay.value)}` : todayBase;
  const snapUrl = resolveCrudActionUrl(props.apiObj, String(props.conf?.snapshotUrl || 'snapshot'));
  const seriesUrl = resolveCrudActionUrl(props.apiObj, String(props.conf?.seriesUrl || 'series'));

  const [todayRes, snapRes, serRes] = await Promise.all([
    fetch(todayUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    fetch(snapUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    fetch(seriesUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null)
  ]);
  if (signal.aborted) return;

  if (todayRes) {
    todayData.value = todayRes;
    if (!monitorDay.value && todayRes.day) monitorDay.value = String(todayRes.day);
  }
  if (snapRes) snapshotData.value = snapRes;
  if (serRes) {
    const pts = Array.isArray(serRes) ? serRes : Array.isArray(serRes.points) ? serRes.points : [];
    liveSeries.value = pts;
  }
  await nextTick();
  if (signal.aborted) return;
  renderLiveChart();
  renderDayChart();
}

async function loadHistory(signal: AbortSignal) {
  const url = resolveCrudActionUrl(props.apiObj, String(props.conf?.dataUrl || 'data'));
  const res = await request({
    url,
    method: 'POST',
    signal,
    data: {
      h: Number(historyQuery.h) || 24,
      d: historyQuery.d.trim(),
      d2: historyQuery.d2.trim(),
      g: historyQuery.g,
      m: historyQuery.m,
      route: historyQuery.route.trim(),
      by: historyQuery.by
    }
  });
  if (signal.aborted) return;
  const d = unwrapRawOrEnvelope(res);
  if (d) historyData.value = d;
  await nextTick();
  if (signal.aborted) return;
  renderHistoryChart();
}

function connectSse() {
  closeSse();
  const sUrl = props.conf?.streamUrl;
  if (!sUrl || typeof EventSource === 'undefined') return;
  try {
    const es = new EventSource(String(sUrl), { withCredentials: true });
    eventSource = es;
    es.onopen = () => {
      if (es === eventSource) sseConnected.value = true;
    };
    es.onerror = () => {
      if (es === eventSource) sseConnected.value = false;
    };
    es.addEventListener('metrics', (ev: MessageEvent) => {
      if (es !== eventSource) return;
      try {
        const snap = JSON.parse(ev.data);
        snapshotData.value = snap;
        if (mode.value === 'overview' && snap?.requests) {
          const reqCount = snap.requests.count ?? overviewData.value.requests;
          const errCount = snap.requests.errors ?? overviewData.value.errors;
          const errRate = reqCount > 0 ? `${((errCount / reqCount) * 100).toFixed(1)}%` : '0.0%';
          overviewData.value = {
            ...overviewData.value,
            requests: reqCount,
            errors: errCount,
            errorRate: errRate,
            avgUs: snap.requests.avg_us ?? overviewData.value.avgUs,
            avg: fmtDurUs(snap.requests.avg_us ?? 0)
          };
          if (Number(snap.uptime_ms) > 0) {
            syncUptime(Number(snap.uptime_ms));
          }
        }
      } catch {
        // ignore malformed sse chunk
      }
    });
    es.addEventListener('series', (ev: MessageEvent) => {
      if (es !== eventSource) return;
      try {
        const payload = JSON.parse(ev.data);
        const pts = Array.isArray(payload) ? payload : Array.isArray(payload?.points) ? payload.points : [];
        if (pts.length) {
          liveSeries.value = pts;
          scheduleSeriesChartRender();
        }
      } catch {
        // ignore
      }
    });
  } catch {
    sseConnected.value = false;
  }
}

function downloadHistory(kind: 'csv' | 'json') {
  const rawBase =
    kind === 'json'
      ? String(props.conf?.exportJsonUrl || 'export?format=json')
      : String(props.conf?.exportCsvUrl || 'export');
  const base = resolveCrudActionUrl(props.apiObj, rawBase);
  const sep = base.includes('?') ? '&' : '?';
  const qs = new URLSearchParams();
  if (historyQuery.h) qs.set('h', historyQuery.h);
  if (historyQuery.d) qs.set('d', historyQuery.d);
  if (historyQuery.d2) qs.set('d2', historyQuery.d2);
  if (historyQuery.g) qs.set('g', historyQuery.g);
  if (historyQuery.m) qs.set('m', historyQuery.m);
  if (historyQuery.route) qs.set('route', historyQuery.route);
  downloadUrlInPlace(`${base}${sep}${qs.toString()}`, `monitor-history.${kind}`);
}

const loginColumns = LOGIN_TABLE_COLUMNS;
const topRouteColumns = createTopRouteColumns(openDiagnostics);
const historyBucketColumns = HISTORY_BUCKET_COLUMNS;
const historyRouteColumns = createHistoryRouteColumns(openDiagnostics);

let activeFetchController: AbortController | null = null;
let needsRefresh = true;

function pauseDashboard() {
  needsRefresh ||=
    Boolean(activeFetchController) ||
    mode.value === 'monitor' ||
    (mode.value === 'overview' && showServerMetrics.value);
  activeFetchController?.abort();
  activeFetchController = null;
  loading.value = false;
  stopUptimeTicker();
  closeSse();
  cancelDrawerRequests();
}

async function refreshDashboard() {
  if (!isVisible()) return;
  needsRefresh = false;
  activeFetchController?.abort();
  const controller = new AbortController();
  activeFetchController = controller;
  const { signal } = controller;
  loading.value = true;
  try {
    if (mode.value === 'history') {
      await loadHistory(signal);
    } else {
      await Promise.all([mode.value === 'monitor' ? loadMonitor(signal) : loadOverview(signal), loadAlerts(signal)]);
      if (signal.aborted) return;
      if (mode.value === 'overview' && !showServerMetrics.value) closeSse();
      else if (!eventSource) connectSse();
    }
  } finally {
    if (!signal.aborted) {
      activeFetchController = null;
      loading.value = false;
    }
  }
}

const isVisible = useVisiblePage(() => {
  if (needsRefresh) refreshDashboard();
}, pauseDashboard);

watch([() => props.apiObj, () => props.conf], () => {
  pauseDashboard();
  destroyCharts();
  needsRefresh = true;
  refreshDashboard();
});

onDeactivated(() => {
  needsRefresh = true;
  destroyCharts();
});
onBeforeUnmount(destroyCharts);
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
      :scope-label="overviewData.scopeLabel"
      :scope-mode="overviewData.scopeMode"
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
      <!-- OVERVIEW MODE -->
      <template v-if="mode === 'overview'">
        <DashboardMetrics :cards="overviewKpis" :allowed-paths="authorizedPaths" />

        <DashboardMetrics v-if="showServerMetrics" class="mt-3" :cards="businessKpis" :allowed-paths="authorizedPaths" />
        <ResumeWork class="mt-3" />

        <!-- Middle Analytical Cockpit: Live Traffic Chart (monitor-authorized only) + Quick Links -->
        <div v-if="showServerMetrics || quickLinks.length > 0" class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <NCard v-if="showServerMetrics" size="small" class="panel-card lg:col-span-8" :bordered="false">
            <template #header>
              <div class="flex items-center gap-2">
                <span class="font-semibold">实时请求吞吐与延迟趋势</span>
              </div>
            </template>
            <template #header-extra>
              <NButton
                v-if="monitorUrl && hasRoutePermission(monitorUrl)"
                text
                size="tiny"
                type="primary"
                @click="goQuickLink(monitorUrl)"
              >
                进入深度监控 →
              </NButton>
            </template>
            <div v-if="liveSeries.length > 0" ref="overviewChartEl" class="min-h-235px w-full" />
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
                <span>数据库：{{ overviewData.dbDown ? '异常' : '正常在线' }}</span>
                <span>平均耗时：{{ overviewData.avg || '0 µs' }}</span>
              </div>
            </div>

            <div v-if="quickLinks.length > 0" class="quick-grid" :class="showServerMetrics ? 'mt-3' : ''">
              <button
                v-for="item in quickLinks"
                :key="item.path"
                type="button"
                class="quick-item"
                @click="goQuickLink(item.path)"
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
              v-if="loginLogUrl && hasRoutePermission(loginLogUrl)"
              text
              size="tiny"
              type="primary"
              @click="goQuickLink(loginLogUrl)"
            >
              查看全部登录日志 →
            </NButton>
          </template>
          <NDataTable
            size="small"
            :scroll-x="720"
            :columns="loginColumns"
            :data="Array.isArray(overviewData.logins) ? overviewData.logins : []"
            :bordered="false"
          />
        </NCard>
      </template>

      <!-- MONITOR MODE -->
      <template v-else-if="mode === 'monitor'">
        <DashboardMetrics :cards="monitorKpis" :allowed-paths="authorizedPaths" />

        <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <NCard size="small" class="panel-card" :bordered="false" title="实时吞吐与响应延迟（SSE）">
            <div ref="liveChartEl" class="min-h-240px w-full" />
          </NCard>
          <NCard size="small" class="panel-card" :bordered="false" :title="`${todayData.day || '当日'} 5 分钟分桶趋势`">
            <div ref="dayChartEl" class="min-h-240px w-full" />
          </NCard>
        </div>

        <NCard size="small" class="panel-card mt-3" :bordered="false" title="当日接口 Top 排行">
          <NDataTable
            size="small"
            :columns="topRouteColumns"
            :data="Array.isArray(todayData.top) ? todayData.top : []"
            :bordered="false"
            :max-height="360"
          />
        </NCard>
      </template>

      <!-- HISTORY MODE -->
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
