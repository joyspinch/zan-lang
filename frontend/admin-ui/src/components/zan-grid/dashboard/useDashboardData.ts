import { computed, nextTick, onBeforeUnmount, onDeactivated, reactive, ref, shallowRef, watch, type ComputedRef } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { downloadUrlInPlace } from '@/utils/download';
import { useVisiblePage } from '../composables/useVisiblePage';
import type { HistoryQueryState } from './DashboardHistorySection.vue';
import {
  buildHistoryQueryParams,
  buildHistoryRequestPayload,
  extractSeriesPoints,
  mergeOverviewMetricsSnapshot,
  shouldShowServerMetrics,
  unwrapRawOrEnvelope
} from './dashboard-data-helpers';

export interface DashboardChartHooks {
  renderOverviewChart: () => void;
  renderLiveChart: () => void;
  renderDayChart: () => void;
  renderHistoryChart: () => void;
  cancelSeriesRenderRaf: () => void;
  scheduleSeriesChartRender: () => void;
  destroyCharts: () => void;
}

export interface UseDashboardDataOptions {
  getApiObj: () => string;
  getConf: () => Record<string, any>;
  mode: ComputedRef<'overview' | 'monitor' | 'history'>;
  getCharts: () => DashboardChartHooks;
  cancelDrawerRequests: () => void;
}

export function useDashboardData(options: UseDashboardDataOptions) {
  const { getApiObj, getConf, mode, getCharts, cancelDrawerRequests } = options;

  const loading = ref(false);
  const sseConnected = ref(false);
  let eventSource: EventSource | null = null;
  let uptimeTimer: ReturnType<typeof setInterval> | null = null;
  let uptimeOrigin = 0;

  const overviewData = shallowRef<Record<string, any>>({});
  const liveUptimeMs = ref(0);

  const monitorDay = ref('');
  const todayData = shallowRef<Record<string, any>>({});
  const snapshotData = shallowRef<Record<string, any>>({});
  const liveSeries = shallowRef<Array<Record<string, any>>>([]);
  const alerts = shallowRef<Array<{ msg: string }>>([]);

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

  const showServerMetrics = computed(() => shouldShowServerMetrics(getConf(), overviewData.value));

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
    getCharts().cancelSeriesRenderRaf();
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    sseConnected.value = false;
  }

  async function loadOverview(signal: AbortSignal) {
    const conf = getConf();
    const url = resolveCrudActionUrl(getApiObj(), String(conf?.dataUrl || 'summary'));
    const seriesUrl = conf?.showGlobalMetrics === false ? '' : String(conf?.seriesUrl || '').trim();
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
      liveSeries.value = extractSeriesPoints(serRes);
    }
    await nextTick();
    if (signal.aborted) return;
    getCharts().renderOverviewChart();
  }

  async function loadAlerts(signal: AbortSignal) {
    const aUrl = getConf()?.alertsUrl;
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
    const conf = getConf();
    const apiObj = getApiObj();
    const todayBase = resolveCrudActionUrl(apiObj, String(conf?.todayUrl || 'today'));
    const todayUrl = monitorDay.value ? `${todayBase}?d=${encodeURIComponent(monitorDay.value)}` : todayBase;
    const snapUrl = resolveCrudActionUrl(apiObj, String(conf?.snapshotUrl || 'snapshot'));
    const seriesUrl = resolveCrudActionUrl(apiObj, String(conf?.seriesUrl || 'series'));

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
      liveSeries.value = extractSeriesPoints(serRes);
    }
    await nextTick();
    if (signal.aborted) return;
    const charts = getCharts();
    charts.renderLiveChart();
    charts.renderDayChart();
  }

  async function loadHistory(signal: AbortSignal) {
    const url = resolveCrudActionUrl(getApiObj(), String(getConf()?.dataUrl || 'data'));
    const res = await request({
      url,
      method: 'POST',
      signal,
      data: buildHistoryRequestPayload(historyQuery)
    });
    if (signal.aborted) return;
    const d = unwrapRawOrEnvelope(res);
    if (d) historyData.value = d;
    await nextTick();
    if (signal.aborted) return;
    getCharts().renderHistoryChart();
  }

  function connectSse() {
    closeSse();
    const sUrl = getConf()?.streamUrl;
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
            overviewData.value = mergeOverviewMetricsSnapshot(overviewData.value, snap);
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
          const pts = extractSeriesPoints(payload);
          if (pts.length) {
            liveSeries.value = pts;
            getCharts().scheduleSeriesChartRender();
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
    const conf = getConf();
    const rawBase =
      kind === 'json'
        ? String(conf?.exportJsonUrl || 'export?format=json')
        : String(conf?.exportCsvUrl || 'export');
    const base = resolveCrudActionUrl(getApiObj(), rawBase);
    const sep = base.includes('?') ? '&' : '?';
    const qs = buildHistoryQueryParams(historyQuery);
    downloadUrlInPlace(`${base}${sep}${qs.toString()}`, `monitor-history.${kind}`);
  }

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

  watch([getApiObj, getConf], () => {
    pauseDashboard();
    getCharts().destroyCharts();
    needsRefresh = true;
    refreshDashboard();
  });

  onDeactivated(() => {
    needsRefresh = true;
    getCharts().destroyCharts();
  });

  onBeforeUnmount(() => {
    getCharts().destroyCharts();
  });

  return {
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
  };
}
