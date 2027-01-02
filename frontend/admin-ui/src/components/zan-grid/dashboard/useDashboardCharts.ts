import { ref } from 'vue';
import { createChart, type ZanChartHandle } from '@/components/zan-grid/charts';
import { buildLiveSeriesRows, fmtTimeShort, makeTickFormatter } from './monitor-formatters';

export interface DashboardChartSources {
  isVisible: () => boolean;
  getMode: () => 'overview' | 'monitor' | 'history';
  getLiveSeries: () => Array<Record<string, any>>;
  getTodayPoints: () => Array<Record<string, any>>;
  getHistoryRows: () => Array<Record<string, any>>;
}

export function buildOverviewChartOptions(liveSeries: Array<Record<string, any>>) {
  const rows = buildLiveSeriesRows(liveSeries);
  if (rows.length === 0) return null;
  return {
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
}

export function buildLiveChartOptions(liveSeries: Array<Record<string, any>>) {
  const rows = buildLiveSeriesRows(liveSeries);
  return {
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
}

export function buildDayChartOptions(points: Array<Record<string, any>>) {
  const rows = points.map((pt: any) => ({
    label: pt.t ? fmtTimeShort(Number(pt.t)).slice(0, 5) : '',
    calls: Number(pt.calls || 0),
    errors: Number(pt.errors || 0)
  }));
  return {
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
}

export function buildHistoryChartOptions(rawRows: Array<Record<string, any>>) {
  const rows = [...rawRows].reverse().map((r: any) => ({
    bucket: String(r.bucket || ''),
    calls: Number(r.calls || 0),
    errors: Number(r.errors || 0),
    avgMs: Number((Number(r.avgUs || 0) / 1000).toFixed(2))
  }));
  return {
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
}

export function useDashboardCharts(sources: DashboardChartSources) {
  const overviewChartEl = ref<HTMLElement | null>(null);
  const liveChartEl = ref<HTMLElement | null>(null);
  const dayChartEl = ref<HTMLElement | null>(null);
  const historyChartEl = ref<HTMLElement | null>(null);

  let overviewChartHandle: ZanChartHandle | null = null;
  let liveChartHandle: ZanChartHandle | null = null;
  let dayChartHandle: ZanChartHandle | null = null;
  let historyChartHandle: ZanChartHandle | null = null;
  let seriesRenderRafId: number | null = null;

  function renderOverviewChart() {
    if (!overviewChartEl.value) return;
    const opts = buildOverviewChartOptions(sources.getLiveSeries());
    if (!opts) return;
    if (!overviewChartHandle) {
      overviewChartHandle = createChart(overviewChartEl.value, opts);
    } else {
      overviewChartHandle.update(opts);
    }
  }

  function renderLiveChart() {
    if (!liveChartEl.value) return;
    const opts = buildLiveChartOptions(sources.getLiveSeries());
    if (!liveChartHandle) {
      liveChartHandle = createChart(liveChartEl.value, opts);
    } else {
      liveChartHandle.update(opts);
    }
  }

  function renderDayChart() {
    if (!dayChartEl.value) return;
    const opts = buildDayChartOptions(sources.getTodayPoints());
    if (!dayChartHandle) {
      dayChartHandle = createChart(dayChartEl.value, opts);
    } else {
      dayChartHandle.update(opts);
    }
  }

  function renderHistoryChart() {
    if (!historyChartEl.value) return;
    const opts = buildHistoryChartOptions(sources.getHistoryRows());
    if (!historyChartHandle) {
      historyChartHandle = createChart(historyChartEl.value, opts);
    } else {
      historyChartHandle.update(opts);
    }
  }

  function cancelSeriesRenderRaf() {
    if (seriesRenderRafId !== null) {
      window.cancelAnimationFrame(seriesRenderRafId);
      seriesRenderRafId = null;
    }
  }

  function scheduleSeriesChartRender() {
    if (!sources.isVisible() || seriesRenderRafId !== null) return;
    seriesRenderRafId = window.requestAnimationFrame(() => {
      seriesRenderRafId = null;
      if (!sources.isVisible()) return;
      const m = sources.getMode();
      if (m === 'monitor') renderLiveChart();
      else if (m === 'overview') renderOverviewChart();
    });
  }

  function destroyCharts() {
    cancelSeriesRenderRaf();
    overviewChartHandle?.destroy();
    overviewChartHandle = null;
    liveChartHandle?.destroy();
    liveChartHandle = null;
    dayChartHandle?.destroy();
    dayChartHandle = null;
    historyChartHandle?.destroy();
    historyChartHandle = null;
  }

  return {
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
  };
}
