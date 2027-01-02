import { fmtDurUs } from './monitor-formatters';

type UnknownRecord = Record<string, unknown>;

export interface DashboardHistoryQuery {
  h: string;
  d: string;
  d2: string;
  g: string;
  m: string;
  route: string;
  by: string;
}

interface RequestEnvelopeLike {
  data?: unknown;
  response?: { data?: unknown };
}

interface OverviewSnapshotLike {
  requests?: {
    count?: number;
    errors?: number;
    avg_us?: number;
  };
}

export function unwrapRawOrEnvelope(res: unknown): UnknownRecord | null {
  if (!res || typeof res !== 'object') return null;
  const envelope = res as RequestEnvelopeLike;
  if (envelope.data && typeof envelope.data === 'object') return envelope.data as UnknownRecord;
  if (envelope.response?.data && typeof envelope.response.data === 'object') {
    return envelope.response.data as UnknownRecord;
  }
  return null;
}

export function extractSeriesPoints(payload: unknown): UnknownRecord[] {
  if (Array.isArray(payload)) return payload as UnknownRecord[];
  if (payload && typeof payload === 'object') {
    const points = (payload as { points?: unknown }).points;
    if (Array.isArray(points)) return points as UnknownRecord[];
  }
  return [];
}

export function shouldShowServerMetrics(
  conf: UnknownRecord | null | undefined,
  overviewData: UnknownRecord | null | undefined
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
  current: UnknownRecord,
  snap: unknown
): UnknownRecord {
  const requests = (snap as OverviewSnapshotLike | null | undefined)?.requests;
  if (!requests) return current;
  const reqCount = requests.count ?? Number(current.requests ?? 0);
  const errCount = requests.errors ?? Number(current.errors ?? 0);
  const errRate = reqCount > 0 ? `${((errCount / reqCount) * 100).toFixed(1)}%` : '0.0%';
  return {
    ...current,
    requests: reqCount,
    errors: errCount,
    errorRate: errRate,
    avgUs: requests.avg_us ?? current.avgUs,
    avg: fmtDurUs(requests.avg_us ?? 0)
  };
}
