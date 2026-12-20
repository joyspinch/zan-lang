import { fmtDurUs } from './monitor-formatters';

export interface DashboardHistoryQuery {
  h: string;
  d: string;
  d2: string;
  g: string;
  m: string;
  route: string;
  by: string;
}

export function unwrapRawOrEnvelope(res: any): any {
  if (!res) return null;
  if (res.data && typeof res.data === 'object') return res.data;
  if (res.response?.data && typeof res.response.data === 'object') return res.response.data;
  return null;
}

export function extractSeriesPoints(payload: any): Array<Record<string, any>> {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.points)) return payload.points;
  return [];
}

export function shouldShowServerMetrics(
  conf: Record<string, any> | null | undefined,
  overviewData: Record<string, any> | null | undefined
): boolean {
  if (typeof conf?.showGlobalMetrics === 'boolean') return conf.showGlobalMetrics;
  if (typeof overviewData?.showGlobalMetrics === 'boolean') return overviewData.showGlobalMetrics;
  return Boolean(conf?.seriesUrl || conf?.streamUrl);
}

export function buildHistoryRequestPayload(query: DashboardHistoryQuery) {
  return {
    h: Number(query.h) || 24,
    d: query.d.trim(),
    d2: query.d2.trim(),
    g: query.g,
    m: query.m,
    route: query.route.trim(),
    by: query.by
  };
}

export function buildHistoryQueryParams(query: DashboardHistoryQuery): URLSearchParams {
  const qs = new URLSearchParams();
  if (query.h) qs.set('h', query.h);
  if (query.d) qs.set('d', query.d);
  if (query.d2) qs.set('d2', query.d2);
  if (query.g) qs.set('g', query.g);
  if (query.m) qs.set('m', query.m);
  if (query.route) qs.set('route', query.route);
  return qs;
}

export function mergeOverviewMetricsSnapshot(
  current: Record<string, any>,
  snap: any
): Record<string, any> {
  if (!snap?.requests) return current;
  const reqCount = snap.requests.count ?? current.requests;
  const errCount = snap.requests.errors ?? current.errors;
  const errRate = reqCount > 0 ? `${((errCount / reqCount) * 100).toFixed(1)}%` : '0.0%';
  return {
    ...current,
    requests: reqCount,
    errors: errCount,
    errorRate: errRate,
    avgUs: snap.requests.avg_us ?? current.avgUs,
    avg: fmtDurUs(snap.requests.avg_us ?? 0)
  };
}
