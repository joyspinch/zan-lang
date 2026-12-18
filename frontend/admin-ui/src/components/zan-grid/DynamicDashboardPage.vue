<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NEmpty,
  NInput,
  NProgress,
  NSelect,
  NSpace,
  NSpin,
  NTabPane,
  NTabs,
  NTag
} from 'naive-ui';
import { createChart, type ZanChartHandle } from 'zan-charts';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useAuthStore } from '@/store/modules/auth';
import { downloadUrlInPlace } from '@/utils/download';
import {
  type QuickLinkItem,
  buildHistoryKpis,
  buildLiveSeriesRows as buildSeriesRows,
  buildMonitorKpis,
  buildOverviewKpis,
  computeLatencyGrade,
  computeSuccessRatePct,
  fmtDurUs,
  fmtTimeShort,
  makeTickFormatter
} from './dashboard/monitor-formatters';
import {
  HISTORY_BUCKET_COLUMNS,
  LOGIN_TABLE_COLUMNS,
  createHistoryRouteColumns,
  createTopRouteColumns
} from './dashboard/monitor-columns';
import MonitorTracesDrawer from './dashboard/MonitorTracesDrawer.vue';
import MonitorDiagnosticsDrawer from './dashboard/MonitorDiagnosticsDrawer.vue';

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
const router = useRouter();
const authStore = useAuthStore();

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
const currentUserName = computed(() => String((authStore.userInfo as any)?.UserName || '管理员'));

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

// Overview state
const overviewData = ref<Record<string, any>>({});
const liveUptimeMs = ref(0);

// Monitor state
const monitorDay = ref('');
const todayData = shallowRef<Record<string, any>>({});
const snapshotData = shallowRef<Record<string, any>>({});
const liveSeries = shallowRef<Array<Record<string, any>>>([]);
const alerts = shallowRef<Array<{ msg: string }>>([]);

// History state
const historyQuery = reactive({
  h: '24',
  d: '',
  d2: '',
  g: '',
  m: '',
  route: '',
  by: 'calls'
});
const historyData = shallowRef<Record<string, any>>({});

// Drawers: Request Traces & Route Diagnostics
const tracesDrawer = reactive({
  visible: false,
  loading: false,
  items: [] as Array<Record<string, any>>,
  nextBefore: 0,
  error: ''
});

const diagDrawer = reactive({
  visible: false,
  loading: false,
  method: '',
  route: '',
  hours: 1,
  data: null as Record<string, any> | null,
  error: ''
});

// Charts
const overviewChartEl = ref<HTMLElement | null>(null);
const liveChartEl = ref<HTMLElement | null>(null);
const dayChartEl = ref<HTMLElement | null>(null);
const historyChartEl = ref<HTMLElement | null>(null);
let overviewChartHandle: ZanChartHandle | null = null;
let liveChartHandle: ZanChartHandle | null = null;
let dayChartHandle: ZanChartHandle | null = null;
let historyChartHandle: ZanChartHandle | null = null;

function destroyCharts() {
  overviewChartHandle?.destroy();
  overviewChartHandle = null;
  liveChartHandle?.destroy();
  liveChartHandle = null;
  dayChartHandle?.destroy();
  dayChartHandle = null;
  historyChartHandle?.destroy();
  historyChartHandle = null;
}

function stopUptimeTicker() {
  if (uptimeTimer) {
    clearInterval(uptimeTimer);
    uptimeTimer = null;
  }
}

function startUptimeTicker() {
  stopUptimeTicker();
  uptimeTimer = setInterval(() => {
    if (liveUptimeMs.value > 0) {
      liveUptimeMs.value += 1000;
    }
  }, 1000);
}

let seriesRenderRafId: number | null = null;

function cancelSeriesRenderRaf() {
  if (seriesRenderRafId !== null) {
    window.cancelAnimationFrame(seriesRenderRafId);
    seriesRenderRafId = null;
  }
}

function scheduleSeriesChartRender() {
  if (isUnmounted || !isPageActive || seriesRenderRafId !== null) return;
  seriesRenderRafId = window.requestAnimationFrame(() => {
    seriesRenderRafId = null;
    if (isUnmounted || !isPageActive) return;
    if (mode.value === 'monitor') renderLiveChart();
    else if (mode.value === 'overview') renderOverviewChart();
  });
}

function closeSse() {
  cancelSeriesRenderRaf();
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  sseConnected.value = false;
}

const showServerMetrics = computed(() => {
  if (typeof props.conf?.showGlobalMetrics === 'boolean') return props.conf.showGlobalMetrics;
  if (typeof overviewData.value?.showGlobalMetrics === 'boolean') return overviewData.value.showGlobalMetrics;
  return Boolean(props.conf?.seriesUrl || props.conf?.streamUrl);
});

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
const monitorKpis = computed(() => buildMonitorKpis(todayData.value));
const historyKpis = computed(() => buildHistoryKpis(historyData.value));

const QUICK_LINK_PALETTE = [
  { color: 'rgb(var(--primary-color))', bg: 'rgba(var(--primary-color), 0.1)' },
  { color: '#0284c7', bg: 'rgba(2, 132, 199, 0.1)' },
  { color: '#16a34a', bg: 'rgba(22, 163, 74, 0.1)' },
  { color: '#d97706', bg: 'rgba(217, 119, 6, 0.1)' },
  { color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.1)' },
  { color: '#e11d48', bg: 'rgba(225, 29, 72, 0.1)' }
];

const monitorUrl = computed(() => String(props.conf?.monitorUrl || '').trim());
const docsUrl = computed(() => String(props.conf?.docsUrl || '').trim());
const loginLogUrl = computed(() => String(props.conf?.loginLogUrl || '').trim());

const quickLinks = computed<QuickLinkItem[]>(() => {
  const rawList = Array.isArray(props.conf?.quickLinks) ? props.conf.quickLinks : [];
  if (rawList.length > 0) {
    return rawList
      .map((item: any, idx: number) => {
        const pal = QUICK_LINK_PALETTE[idx % QUICK_LINK_PALETTE.length];
        return {
          label: String(item?.label || item?.title || ''),
          desc: String(item?.desc || item?.group || '快捷入口'),
          icon: String(item?.icon || 'mdi:view-grid-outline'),
          color: String(item?.color || pal.color),
          bg: String(item?.bg || pal.bg),
          path: String(item?.path || '').trim()
        };
      })
      .filter((item: QuickLinkItem) => Boolean(item.path) && hasRoutePermission(item.path));
  }
  const currentPath = String(props.apiObj || '').split('?')[0];
  const fallback: QuickLinkItem[] = [];
  for (const r of router.getRoutes()) {
    if (fallback.length >= 6) break;
    const p = String(r.path || '').trim();
    const meta = (r.meta || {}) as Record<string, any>;
    if (!p || p === currentPath || meta.hideInMenu || meta.constant || r.children?.length) continue;
    if (!meta.title) continue;
    const pal = QUICK_LINK_PALETTE[fallback.length % QUICK_LINK_PALETTE.length];
    fallback.push({
      label: String(meta.title),
      desc: '快捷入口',
      icon: String(meta.icon || 'mdi:view-grid-outline'),
      color: pal.color,
      bg: pal.bg,
      path: p
    });
  }
  return fallback;
});

function goQuickLink(path: string) {
  router.push(path);
}

function buildLiveSeriesRows() {
  return buildSeriesRows(liveSeries.value);
}

function renderOverviewChart() {
  if (!overviewChartEl.value) return;
  const rows = buildLiveSeriesRows();
  if (rows.length === 0) return;
  const opts = {
    type: 'combo' as const,
    categoryField: 'label',
    autoFit: true,
    height: 235,
    showLegend: true,
    xAxisFormatter: makeTickFormatter(rows.length, 6),
    tooltip: { shared: true, crosshair: true },
    series: [
      { field: 'rps', label: '请求/秒', type: 'area' as const, smooth: true, yAxisIndex: 0 as const },
      { field: 'avgMs', label: '平均延迟(ms)', type: 'line' as const, smooth: true, yAxisIndex: 1 as const }
    ],
    data: rows
  };
  if (!overviewChartHandle) {
    overviewChartHandle = createChart(overviewChartEl.value, opts);
  } else {
    overviewChartHandle.update(opts);
  }
}

function renderLiveChart() {
  if (!liveChartEl.value) return;
  const rows = buildLiveSeriesRows();
  const opts = {
    type: 'combo' as const,
    categoryField: 'label',
    autoFit: true,
    height: 240,
    showLegend: true,
    xAxisFormatter: makeTickFormatter(rows.length, 6),
    tooltip: { shared: true, crosshair: true },
    series: [
      { field: 'rps', label: '请求/秒', type: 'bar' as const, yAxisIndex: 0 as const },
      { field: 'avgMs', label: '平均延迟(ms)', type: 'line' as const, smooth: true, yAxisIndex: 1 as const }
    ],
    data: rows
  };
  if (!liveChartHandle) {
    liveChartHandle = createChart(liveChartEl.value, opts);
  } else {
    liveChartHandle.update(opts);
  }
}

function renderDayChart() {
  if (!dayChartEl.value) return;
  const pts = Array.isArray(todayData.value?.points) ? todayData.value.points : [];
  const rows = pts.map((pt: any) => ({
    label: pt.t ? fmtTimeShort(Number(pt.t)).slice(0, 5) : '',
    calls: Number(pt.calls || 0),
    errors: Number(pt.errors || 0)
  }));
  const opts = {
    type: 'combo' as const,
    categoryField: 'label',
    autoFit: true,
    height: 240,
    showLegend: true,
    xAxisFormatter: makeTickFormatter(rows.length, 8),
    tooltip: { shared: true, crosshair: true },
    series: [
      { field: 'calls', label: '请求数', type: 'area' as const, smooth: true, yAxisIndex: 0 as const },
      { field: 'errors', label: '错误数', type: 'line' as const, yAxisIndex: 1 as const }
    ],
    data: rows
  };
  if (!dayChartHandle) {
    dayChartHandle = createChart(dayChartEl.value, opts);
  } else {
    dayChartHandle.update(opts);
  }
}

function renderHistoryChart() {
  if (!historyChartEl.value) return;
  const rawRows = Array.isArray(historyData.value?.rows) ? historyData.value.rows : [];
  const rows = [...rawRows].reverse().map((r: any) => ({
    bucket: String(r.bucket || ''),
    calls: Number(r.calls || 0),
    errors: Number(r.errors || 0),
    avgMs: Number(((Number(r.avgUs || 0)) / 1000).toFixed(2))
  }));
  const opts = {
    type: 'combo' as const,
    categoryField: 'bucket',
    autoFit: true,
    height: 260,
    showLegend: true,
    enableZoom: true,
    xAxisFormatter: makeTickFormatter(rows.length, 8),
    tooltip: { shared: true, crosshair: true },
    series: [
      { field: 'calls', label: '调用数', type: 'bar' as const, yAxisIndex: 0 as const },
      { field: 'avgMs', label: '平均耗时(ms)', type: 'line' as const, smooth: true, yAxisIndex: 1 as const }
    ],
    data: rows
  };
  if (!historyChartHandle) {
    historyChartHandle = createChart(historyChartEl.value, opts);
  } else {
    historyChartHandle.update(opts);
  }
}

function unwrapRawOrEnvelope(res: any): any {
  if (!res) return null;
  if (res.data && typeof res.data === 'object') return res.data;
  if (res.response?.data && typeof res.response.data === 'object') return res.response.data;
  return null;
}

async function loadOverview(genArg?: number | Event) {
  const gen = typeof genArg === 'number' ? genArg : ++initGeneration;
  const signal = resetFetchController();
  loading.value = true;
  try {
    const url = resolveCrudActionUrl(props.apiObj, String(props.conf?.dataUrl || 'summary'));
    const seriesUrl = String(props.conf?.seriesUrl || '').trim();
    const [res, serRes] = await Promise.all([
      request({ url, method: 'GET', signal }),
      seriesUrl
        ? fetch(seriesUrl, { credentials: 'include', signal })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null)
    ]);
    if (!isInvocationAlive(gen)) return;
    const d = unwrapRawOrEnvelope(res);
    if (d) {
      overviewData.value = d;
      if (Number(d.uptimeMs) > 0) {
        liveUptimeMs.value = Number(d.uptimeMs);
        startUptimeTicker();
      }
    }
    if (serRes) {
      const pts = Array.isArray(serRes) ? serRes : Array.isArray(serRes.points) ? serRes.points : [];
      liveSeries.value = pts;
    }
    await loadAlerts(signal);
    if (!isInvocationAlive(gen)) return;
    await nextTick();
    if (!isInvocationAlive(gen)) return;
    renderOverviewChart();
  } finally {
    if (gen === initGeneration) loading.value = false;
  }
}

async function loadAlerts(signal?: AbortSignal) {
  const aUrl = props.conf?.alertsUrl;
  if (!aUrl) return;
  try {
    const resp = await fetch(String(aUrl), { credentials: 'include', signal });
    if (isUnmounted || !isPageActive) return;
    if (resp.ok) {
      const json = await resp.json();
      if (isUnmounted || !isPageActive) return;
      alerts.value = Array.isArray(json?.alerts) ? json.alerts : [];
    }
  } catch {
    // ignore alert polling failure
  }
}

async function loadMonitor(genArg?: number | Event) {
  const gen = typeof genArg === 'number' ? genArg : ++initGeneration;
  const signal = resetFetchController();
  loading.value = true;
  try {
    const todayBase = resolveCrudActionUrl(props.apiObj, String(props.conf?.todayUrl || 'today'));
    const todayUrl = monitorDay.value ? `${todayBase}?d=${encodeURIComponent(monitorDay.value)}` : todayBase;
    const snapUrl = resolveCrudActionUrl(props.apiObj, String(props.conf?.snapshotUrl || 'snapshot'));
    const seriesUrl = resolveCrudActionUrl(props.apiObj, String(props.conf?.seriesUrl || 'series'));

    const [todayRes, snapRes, serRes] = await Promise.all([
      fetch(todayUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(snapUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(seriesUrl, { credentials: 'include', signal }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    ]);
    if (!isInvocationAlive(gen)) return;

    if (todayRes) {
      todayData.value = todayRes;
      if (!monitorDay.value && todayRes.day) monitorDay.value = String(todayRes.day);
    }
    if (snapRes) snapshotData.value = snapRes;
    if (serRes) {
      const pts = Array.isArray(serRes) ? serRes : Array.isArray(serRes.points) ? serRes.points : [];
      liveSeries.value = pts;
    }
    await loadAlerts(signal);
    if (!isInvocationAlive(gen)) return;
    await nextTick();
    if (!isInvocationAlive(gen)) return;
    renderLiveChart();
    renderDayChart();
  } finally {
    if (gen === initGeneration) loading.value = false;
  }
}

async function loadHistory(genArg?: number | Event) {
  const gen = typeof genArg === 'number' ? genArg : ++initGeneration;
  const signal = resetFetchController();
  loading.value = true;
  try {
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
    if (!isInvocationAlive(gen)) return;
    const d = unwrapRawOrEnvelope(res);
    if (d) historyData.value = d;
    await nextTick();
    if (!isInvocationAlive(gen)) return;
    renderHistoryChart();
  } finally {
    if (gen === initGeneration) loading.value = false;
  }
}

function connectSse() {
  closeSse();
  const sUrl = props.conf?.streamUrl;
  if (!sUrl || typeof EventSource === 'undefined') return;
  try {
    const es = new EventSource(String(sUrl), { withCredentials: true });
    eventSource = es;
    es.onopen = () => {
      sseConnected.value = true;
    };
    es.onerror = () => {
      sseConnected.value = false;
    };
    es.addEventListener('metrics', (ev: MessageEvent) => {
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
            liveUptimeMs.value = Number(snap.uptime_ms);
          }
        }
      } catch {
        // ignore malformed sse chunk
      }
    });
    es.addEventListener('series', (ev: MessageEvent) => {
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

let tracesAbortController: AbortController | null = null;
let tracesSeq = 0;
let diagAbortController: AbortController | null = null;
let diagSeq = 0;

async function safeParseJson(resp: Response): Promise<any> {
  try {
    return await resp.json();
  } catch {
    return null;
  }
}

async function openTraces(reset = true) {
  tracesDrawer.visible = true;
  tracesDrawer.error = '';
  if (reset) {
    tracesDrawer.items = [];
    tracesDrawer.nextBefore = 0;
  }
  if (meta.value.requestProfileEnabled === false) {
    tracesDrawer.loading = false;
    tracesDrawer.error = '当前服务未开启单请求耗时追踪（可通过环境变量 ZAN_REQUEST_PROFILE_CAPACITY=256 开启后查看）。';
    return;
  }
  tracesAbortController?.abort();
  const controller = new AbortController();
  tracesAbortController = controller;
  const reqId = ++tracesSeq;
  const timer = setTimeout(() => controller.abort(), 15000);
  tracesDrawer.loading = true;
  try {
    const rawBase = String(props.conf?.tracesUrl || '').trim();
    if (!rawBase) {
      tracesDrawer.error = '当前监控屏未配置请求追踪接口地址';
      return;
    }
    const base = resolveCrudActionUrl(props.apiObj, rawBase);
    const qs = new URLSearchParams({ limit: '50' });
    if (!reset && tracesDrawer.nextBefore > 0) qs.set('before', String(tracesDrawer.nextBefore));
    const resp = await fetch(`${base}?${qs.toString()}`, { credentials: 'include', signal: controller.signal });
    const json = await safeParseJson(resp);
    if (reqId !== tracesSeq || isUnmounted) return;
    if (!resp.ok) {
      tracesDrawer.error =
        resp.status === 503
          ? '当前服务未开启单请求耗时追踪（可通过环境变量 ZAN_REQUEST_PROFILE_CAPACITY=256 开启后查看）。'
          : json?.msg || `请求追踪加载失败（HTTP ${resp.status}）`;
      return;
    }
    const list = Array.isArray(json?.items) ? json.items : Array.isArray(json?.traces) ? json.traces : [];
    tracesDrawer.items = reset ? list : [...tracesDrawer.items, ...list];
    tracesDrawer.nextBefore = Number(json?.next_before || 0);
  } catch (err: any) {
    if (reqId !== tracesSeq || isUnmounted || err?.name === 'AbortError') return;
    tracesDrawer.error = err?.message || '加载请求追踪失败';
  } finally {
    clearTimeout(timer);
    if (reqId === tracesSeq) {
      tracesDrawer.loading = false;
    }
  }
}

async function openDiagnostics(method: string, route: string) {
  diagDrawer.visible = true;
  diagDrawer.method = method;
  diagDrawer.route = route;
  diagDrawer.error = '';
  diagDrawer.data = null;
  diagAbortController?.abort();
  const controller = new AbortController();
  diagAbortController = controller;
  const reqId = ++diagSeq;
  const timer = setTimeout(() => controller.abort(), 15000);
  diagDrawer.loading = true;
  try {
    const rawBase = String(props.conf?.diagnosticsUrl || '').trim();
    if (!rawBase) {
      diagDrawer.error = '当前监控屏未配置路由诊断接口地址';
      return;
    }
    const base = resolveCrudActionUrl(props.apiObj, rawBase);
    const qs = new URLSearchParams({ hours: String(diagDrawer.hours), method, route });
    const resp = await fetch(`${base}?${qs.toString()}`, { credentials: 'include', signal: controller.signal });
    const json = await safeParseJson(resp);
    if (reqId !== diagSeq || isUnmounted) return;
    if (!resp.ok) {
      diagDrawer.error = json?.msg || `路由诊断加载失败（HTTP ${resp.status}）`;
      return;
    }
    diagDrawer.data = json;
  } catch (err: any) {
    if (reqId !== diagSeq || isUnmounted || err?.name === 'AbortError') return;
    diagDrawer.error = err?.message || '路由诊断加载失败';
  } finally {
    clearTimeout(timer);
    if (reqId === diagSeq) {
      diagDrawer.loading = false;
    }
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

let isUnmounted = false;
let isPageActive = true;
let initGeneration = 0;
let activeFetchController: AbortController | null = null;

function resetFetchController(): AbortSignal {
  activeFetchController?.abort();
  activeFetchController = new AbortController();
  return activeFetchController.signal;
}

function abortActiveFetches() {
  activeFetchController?.abort();
  activeFetchController = null;
  tracesSeq += 1;
  tracesAbortController?.abort();
  tracesAbortController = null;
  diagSeq += 1;
  diagAbortController?.abort();
  diagAbortController = null;
}

function isInvocationAlive(gen: number): boolean {
  return !isUnmounted && isPageActive && gen === initGeneration;
}

async function initByMode() {
  const gen = ++initGeneration;
  abortActiveFetches();
  destroyCharts();
  closeSse();
  stopUptimeTicker();
  if (!isInvocationAlive(gen)) return;

  if (mode.value === 'overview') {
    await loadOverview(gen);
    if (isInvocationAlive(gen)) connectSse();
  } else if (mode.value === 'monitor') {
    await loadMonitor(gen);
    if (isInvocationAlive(gen)) connectSse();
  } else {
    await loadHistory(gen);
  }
}

onMounted(() => {
  isUnmounted = false;
  isPageActive = true;
  initByMode();
});

onActivated(() => {
  if (isPageActive) return;
  isPageActive = true;
  initByMode();
});

onDeactivated(() => {
  isPageActive = false;
  initGeneration += 1;
  abortActiveFetches();
  stopUptimeTicker();
  closeSse();
});

watch(
  () => [props.apiObj, props.conf],
  () => {
    if (!isPageActive || isUnmounted) return;
    initByMode();
  }
);

onBeforeUnmount(() => {
  isUnmounted = true;
  isPageActive = false;
  initGeneration += 1;
  abortActiveFetches();
  stopUptimeTicker();
  closeSse();
  destroyCharts();
});
</script>

<template>
  <div class="dynamic-dashboard-page h-full flex flex-col gap-3 overflow-auto p-1">
    <!-- Commercial Hero Header Banner -->
    <div class="dash-hero">
      <div class="dash-hero-left">
        <div class="dash-hero-icon">
          <SvgIcon
            :icon="mode === 'monitor' ? 'mdi:monitor-dashboard' : mode === 'history' ? 'mdi:chart-timeline-variant' : 'mdi:view-dashboard-outline'"
            class="text-22px"
          />
        </div>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="dash-hero-title">
              {{ mode === 'overview' ? `${greetingText}，${currentUserName}` : title }}
            </h2>
            <span
              v-if="mode === 'monitor' || (mode === 'overview' && showServerMetrics)"
              class="live-pill"
              :class="{ active: sseConnected }"
            >
              <span class="live-dot" />
              {{ sseConnected ? 'SSE 实时推送中' : '静态快照' }}
            </span>
            <NTag
              v-if="mode === 'overview' && overviewData.scopeLabel"
              size="small"
              :type="overviewData.scopeMode === 'all' ? 'success' : overviewData.scopeMode === 'dept' ? 'info' : 'warning'"
              :bordered="false"
              round
            >
              数据视角：{{ overviewData.scopeLabel }}
            </NTag>
            <NTag v-if="mode === 'monitor' && meta.workers" size="small" :bordered="false" round>
              Worker {{ meta.worker }} · 共 {{ meta.workers }} · PID {{ meta.pid }}
            </NTag>
          </div>
          <p class="dash-hero-sub">
            {{ subtitle || '系统运行态势、实时吞吐与近期安全活动总览' }}
          </p>
        </div>
      </div>

      <NSpace align="center" :size="8">
        <template v-if="mode === 'monitor'">
          <NInput v-model:value="monitorDay" size="small" placeholder="YYYY-MM-DD" style="width: 136px" />
          <NButton size="small" type="primary" secondary @click="loadMonitor">
            <template #icon><SvgIcon icon="mdi:refresh" /></template>
            查询 / 刷新
          </NButton>
          <NButton size="small" type="info" secondary @click="openTraces(true)">
            <template #icon><SvgIcon icon="mdi:timeline-text-outline" /></template>
            请求追踪
          </NButton>
        </template>
        <template v-else-if="mode === 'overview'">
          <NButton
            v-if="monitorUrl && hasRoutePermission(monitorUrl)"
            size="small"
            secondary
            @click="goQuickLink(monitorUrl)"
          >
            <template #icon><SvgIcon icon="mdi:pulse" /></template>
            实时监控
          </NButton>
          <NButton
            v-if="docsUrl && hasRoutePermission(docsUrl)"
            size="small"
            secondary
            @click="goQuickLink(docsUrl)"
          >
            <template #icon><SvgIcon icon="mdi:api" /></template>
            接口文档
          </NButton>
          <NButton size="small" type="primary" @click="loadOverview">
            <template #icon><SvgIcon icon="mdi:refresh" /></template>
            刷新数据
          </NButton>
        </template>
        <template v-else>
          <NButton size="small" secondary @click="downloadHistory('csv')">导出 CSV</NButton>
          <NButton size="small" secondary @click="downloadHistory('json')">导出 JSON</NButton>
        </template>
      </NSpace>
    </div>

    <NAlert v-for="(al, idx) in alerts" :key="idx" type="warning" :show-icon="true">
      {{ al.msg }}
    </NAlert>

    <NSpin :show="loading">
      <!-- OVERVIEW MODE -->
      <template v-if="mode === 'overview'">
        <!-- Commercial Gradient KPI Cards (server metrics only when authorized; business KPIs unified when scoped) -->
        <div
          v-if="overviewKpis.length > 0"
          class="grid grid-cols-1 gap-3"
          :class="
            showServerMetrics
              ? 'md:grid-cols-3 sm:grid-cols-2 xl:grid-cols-5'
              : overviewKpis.length <= 3
                ? 'sm:grid-cols-2 lg:grid-cols-3'
                : overviewKpis.length === 4
                  ? 'sm:grid-cols-2 lg:grid-cols-4'
                  : 'sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5'
          "
        >
          <div
            v-for="card in overviewKpis"
            :key="card.key"
            class="kpi-gradient-card"
            :style="{ backgroundImage: card.gradient }"
          >
            <div class="kpi-glow" />
            <div class="kpi-top">
              <span class="kpi-label">{{ card.label }}</span>
              <span v-if="card.badgeText" class="kpi-badge">{{ card.badgeText }}</span>
            </div>
            <div class="kpi-middle">
              <div class="kpi-icon-wrap">
                <SvgIcon :icon="card.icon" class="text-22px" />
              </div>
              <div class="kpi-value tabular-nums">{{ card.value }}</div>
            </div>
            <div class="kpi-foot">{{ card.subText }}</div>
          </div>
        </div>

        <!-- Extra Business Hook Stats (shown below server metrics row when ops monitoring is enabled) -->
        <div v-if="showServerMetrics && Array.isArray(overviewData.stats) && overviewData.stats.length" class="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div v-for="(st, idx) in overviewData.stats" :key="idx" class="metric-soft-card">
            <div class="metric-soft-label">{{ st.label }}</div>
            <div class="metric-soft-value tabular-nums">{{ st.value }}</div>
          </div>
        </div>

        <!-- Middle Analytical Cockpit: Live Traffic Chart (monitor-authorized only) + Quick Links -->
        <div v-if="showServerMetrics || quickLinks.length > 0" class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <NCard v-if="showServerMetrics" size="small" class="panel-card lg:col-span-8" :bordered="false">
            <template #header>
              <div class="flex items-center gap-2">
                <span class="panel-accent-dot" style="background: rgb(var(--primary-color))" />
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
                <span class="panel-accent-dot" style="background: #10b981" />
                <span class="font-semibold">{{ showServerMetrics ? '服务健康与快捷入口' : '常用快捷入口' }}</span>
              </div>
            </template>

            <div v-if="showServerMetrics" class="health-box">
              <div class="flex items-center justify-between text-12px">
                <span class="font-medium">接口请求成功率</span>
                <span class="font-semibold tabular-nums" :class="successRatePct >= 99 ? 'text-emerald-600' : 'text-amber-500'">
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
                  <span class="quick-desc">{{ item.desc }}</span>
                </span>
              </button>
            </div>
          </NCard>
        </div>

        <!-- Bottom Recent Login Activity -->
        <NCard size="small" class="panel-card mt-3" :bordered="false">
          <template #header>
            <div class="flex items-center gap-2">
              <span class="panel-accent-dot" style="background: #0ea5e9" />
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
            :columns="loginColumns"
            :data="Array.isArray(overviewData.logins) ? overviewData.logins : []"
            :bordered="false"
          />
        </NCard>
      </template>

      <!-- MONITOR MODE -->
      <template v-else-if="mode === 'monitor'">
        <div class="grid grid-cols-1 gap-3 lg:grid-cols-4 sm:grid-cols-2">
          <div
            v-for="card in monitorKpis"
            :key="card.key"
            class="kpi-gradient-card"
            :style="{ backgroundImage: card.gradient }"
          >
            <div class="kpi-glow" />
            <div class="kpi-top">
              <span class="kpi-label">{{ card.label }}</span>
              <span v-if="card.badgeText" class="kpi-badge">{{ card.badgeText }}</span>
            </div>
            <div class="kpi-middle">
              <div class="kpi-icon-wrap">
                <SvgIcon :icon="card.icon" class="text-22px" />
              </div>
              <div class="kpi-value tabular-nums">{{ card.value }}</div>
            </div>
            <div class="kpi-foot">{{ card.subText }}</div>
          </div>
        </div>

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
      <template v-else>
        <NCard size="small" class="panel-card" :bordered="false">
          <div class="flex flex-wrap items-center gap-2">
            <NSelect
              v-model:value="historyQuery.h"
              size="small"
              style="width: 120px"
              :options="[
                { label: '近 1 小时', value: '1' },
                { label: '近 6 小时', value: '6' },
                { label: '近 24 小时', value: '24' },
                { label: '近 3 天', value: '72' },
                { label: '近 7 天', value: '168' }
              ]"
            />
            <NInput v-model:value="historyQuery.d" size="small" placeholder="起日 YYYY-MM-DD" style="width: 140px" clearable />
            <NInput v-model:value="historyQuery.d2" size="small" placeholder="止日 YYYY-MM-DD" style="width: 140px" clearable />
            <NSelect
              v-model:value="historyQuery.g"
              size="small"
              style="width: 110px"
              placeholder="粒度"
              clearable
              :options="[
                { label: '自动粒度', value: '' },
                { label: '按分钟', value: 'min' },
                { label: '按小时', value: 'hour' },
                { label: '按天', value: 'day' }
              ]"
            />
            <NSelect
              v-model:value="historyQuery.m"
              size="small"
              style="width: 100px"
              placeholder="方法"
              clearable
              :options="[
                { label: '全部方法', value: '' },
                { label: 'GET', value: 'GET' },
                { label: 'POST', value: 'POST' },
                { label: 'PUT', value: 'PUT' },
                { label: 'DELETE', value: 'DELETE' }
              ]"
            />
            <NInput v-model:value="historyQuery.route" size="small" placeholder="路径过滤" style="width: 180px" clearable />
            <NSelect
              v-model:value="historyQuery.by"
              size="small"
              style="width: 120px"
              :options="[
                { label: '按调用量排序', value: 'calls' },
                { label: '按总耗时排序', value: 'time' }
              ]"
            />
            <NButton size="small" type="primary" @click="loadHistory">查询</NButton>
          </div>
        </NCard>

        <div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3 sm:grid-cols-2 xl:grid-cols-5">
          <div
            v-for="card in historyKpis"
            :key="card.key"
            class="kpi-gradient-card"
            :style="{ backgroundImage: card.gradient }"
          >
            <div class="kpi-glow" />
            <div class="kpi-top">
              <span class="kpi-label">{{ card.label }}</span>
            </div>
            <div class="kpi-middle">
              <div class="kpi-icon-wrap">
                <SvgIcon :icon="card.icon" class="text-22px" />
              </div>
              <div class="kpi-value tabular-nums">{{ card.value }}</div>
            </div>
            <div class="kpi-foot">{{ card.subText }}</div>
          </div>
        </div>

        <NCard size="small" class="panel-card mt-3" :bordered="false" title="历史吞吐与延迟趋势">
          <div ref="historyChartEl" class="min-h-260px w-full" />
        </NCard>

        <NCard size="small" class="panel-card mt-3" :bordered="false">
          <NTabs type="line" animated>
            <NTabPane name="buckets" tab="时间桶明细">
              <NDataTable
                size="small"
                :columns="historyBucketColumns"
                :data="Array.isArray(historyData.rows) ? historyData.rows : []"
                :bordered="false"
                :pagination="{ pageSize: 20 }"
              />
            </NTabPane>
            <NTabPane name="routes" tab="接口排行">
              <NDataTable
                size="small"
                :columns="historyRouteColumns"
                :data="Array.isArray(historyData.routes) ? historyData.routes : []"
                :bordered="false"
                :pagination="{ pageSize: 20 }"
              />
            </NTabPane>
          </NTabs>
        </NCard>
      </template>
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
.dash-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-radius: 12px;
  border: 1px solid rgba(99, 102, 241, 0.16);
  background: linear-gradient(120deg, rgba(99, 102, 241, 0.08) 0%, rgba(14, 165, 233, 0.05) 55%, rgba(16, 185, 129, 0.05) 100%);
}

.dash-hero-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.dash-hero-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  box-shadow: 0 6px 14px rgba(79, 70, 229, 0.28);
  flex-shrink: 0;
}

.dash-hero-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.dash-hero-sub {
  margin: 3px 0 0;
  font-size: 12px;
  opacity: 0.68;
}

.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(148, 163, 184, 0.16);
  color: #64748b;
}

.live-pill.active {
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: currentColor;
}

.live-pill.active .live-dot {
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.25);
  animation: pulse-dot 2s infinite;
}

@keyframes pulse-dot {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.65;
    transform: scale(0.88);
  }
}

.kpi-gradient-card {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  padding: 15px 16px 13px;
  color: #fff;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.kpi-gradient-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.14);
}

.kpi-glow {
  position: absolute;
  right: -24px;
  top: -28px;
  width: 108px;
  height: 108px;
  border-radius: 999px;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0) 70%);
  pointer-events: none;
}

.kpi-top {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.kpi-label {
  font-size: 13px;
  font-weight: 500;
  opacity: 0.92;
}

.kpi-badge {
  font-size: 11px;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(4px);
}

.kpi-middle {
  position: relative;
  margin-top: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.kpi-icon-wrap {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.2);
  flex-shrink: 0;
}

.kpi-value {
  font-size: 25px;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.kpi-foot {
  position: relative;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.18);
  font-size: 11.5px;
  opacity: 0.88;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metric-soft-card {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--n-border-color, rgba(148, 163, 184, 0.24));
  border-left: 3px solid rgb(var(--primary-color));
  background: var(--n-card-color, rgb(var(--container-bg-color)));
  color: rgb(var(--base-text-color));
}

:global(.dark) .metric-soft-card {
  background: rgb(var(--container-bg-color));
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: rgb(var(--primary-color));
}

.metric-soft-label {
  font-size: 12px;
  opacity: 0.68;
}

.metric-soft-value {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.panel-card {
  border-radius: 12px;
  border: 1px solid var(--n-border-color, rgba(148, 163, 184, 0.22));
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.03);
}

.panel-accent-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
}

.health-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(22, 163, 74, 0.06);
  border: 1px solid rgba(22, 163, 74, 0.18);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid var(--n-border-color, rgba(148, 163, 184, 0.24));
  background: var(--n-card-color, rgb(var(--container-bg-color)));
  color: var(--n-text-color, inherit);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

:global(.dark) .quick-item {
  background: rgb(var(--container-bg-color));
  border-color: rgba(255, 255, 255, 0.12);
}

.quick-item:hover {
  border-color: rgba(var(--primary-color), 0.45);
  transform: translateY(-1px);
  box-shadow: 0 4px 10px rgba(var(--primary-color), 0.1);
}

.quick-item:focus-visible {
  outline: 2px solid rgba(var(--primary-color), 0.5);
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
