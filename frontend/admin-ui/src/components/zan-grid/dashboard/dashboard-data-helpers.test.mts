import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildHistoryQueryParams,
  buildHistoryRequestPayload,
  extractSeriesPoints,
  mergeOverviewMetricsSnapshot,
  shouldShowServerMetrics,
  unwrapRawOrEnvelope
} from './dashboard-data-helpers';

test('unwrapRawOrEnvelope extracts data from raw or nested response envelopes', () => {
  assert.equal(unwrapRawOrEnvelope(null), null);
  assert.equal(unwrapRawOrEnvelope({ data: 'not-object' }), null);
  assert.deepEqual(unwrapRawOrEnvelope({ data: { total: 42 } }), { total: 42 });
  assert.deepEqual(unwrapRawOrEnvelope({ response: { data: { ok: true } } }), { ok: true });
});

test('extractSeriesPoints handles arrays, wrapped points, and invalid payloads', () => {
  const pts = [{ t: 1, v: 2 }];
  assert.equal(extractSeriesPoints(pts), pts);
  assert.equal(extractSeriesPoints({ points: pts }), pts);
  assert.deepEqual(extractSeriesPoints({ points: 'bad' }), []);
  assert.deepEqual(extractSeriesPoints(null), []);
});

test('shouldShowServerMetrics follows conf -> overview -> stream/series fallback precedence', () => {
  assert.equal(shouldShowServerMetrics({ showGlobalMetrics: false, seriesUrl: '/s' }, { showGlobalMetrics: true }), false);
  assert.equal(shouldShowServerMetrics({ showGlobalMetrics: true }, { showGlobalMetrics: false }), true);
  assert.equal(shouldShowServerMetrics({}, { showGlobalMetrics: true }), true);
  assert.equal(shouldShowServerMetrics({}, { showGlobalMetrics: false }), false);
  assert.equal(shouldShowServerMetrics({ seriesUrl: '/series' }, {}), true);
  assert.equal(shouldShowServerMetrics({ streamUrl: '/stream' }, {}), true);
  assert.equal(shouldShowServerMetrics({}, {}), false);
});

test('buildHistoryRequestPayload and buildHistoryQueryParams normalize query fields', () => {
  const query = {
    h: '0',
    d: ' 2026-12-01 ',
    d2: ' 2026-12-02 ',
    g: 'hour',
    m: 'GET',
    route: ' /api/users ',
    by: 'calls'
  };
  assert.deepEqual(buildHistoryRequestPayload(query), {
    h: 24,
    d: '2026-12-01',
    d2: '2026-12-02',
    g: 'hour',
    m: 'GET',
    route: '/api/users',
    by: 'calls'
  });

  const qs = buildHistoryQueryParams({
    h: '12',
    d: '2026-12-01',
    d2: '',
    g: 'day',
    m: '',
    route: '/health',
    by: 'errors'
  });
  assert.equal(qs.toString(), 'h=12&d=2026-12-01&g=day&route=%2Fhealth');
});

test('mergeOverviewMetricsSnapshot updates counters, error rate, and formatted duration', () => {
  const current = { title: 'Main', requests: 10, errors: 1, avgUs: 500 };
  assert.equal(mergeOverviewMetricsSnapshot(current, {}), current);

  const merged = mergeOverviewMetricsSnapshot(current, {
    requests: { count: 200, errors: 5, avg_us: 1500 }
  });
  assert.equal(merged.title, 'Main');
  assert.equal(merged.requests, 200);
  assert.equal(merged.errors, 5);
  assert.equal(merged.errorRate, '2.5%');
  assert.equal(merged.avgUs, 1500);
  assert.equal(merged.avg, '1.5 ms');

  const zero = mergeOverviewMetricsSnapshot(current, {
    requests: { count: 0, errors: 0, avg_us: 0 }
  });
  assert.equal(zero.errorRate, '0.0%');
});
