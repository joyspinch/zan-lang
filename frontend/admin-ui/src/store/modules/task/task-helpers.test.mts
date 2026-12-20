import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASE_SSE_RETRY_MS,
  computeSseReconnectDelay,
  computeTaskBadgeCount,
  MAX_SSE_RETRY_MS,
  mergeTaskEventLog,
  resolveTaskActionUrl,
  selectTrimmedFinishedTaskIds
} from './task-helpers.ts';

test('computeSseReconnectDelay applies exponential backoff capped at MAX_SSE_RETRY_MS', () => {
  assert.equal(computeSseReconnectDelay(1), BASE_SSE_RETRY_MS);
  assert.equal(computeSseReconnectDelay(2), BASE_SSE_RETRY_MS * 2);
  assert.equal(computeSseReconnectDelay(3), BASE_SSE_RETRY_MS * 4);
  assert.equal(computeSseReconnectDelay(10), MAX_SSE_RETRY_MS);
  assert.equal(computeSseReconnectDelay(0), BASE_SSE_RETRY_MS);
});

test('selectTrimmedFinishedTaskIds retains layers and active tasks while trimming oldest finished items', () => {
  const tasks = [
    { id: 'layer-1', kind: 'layer', status: 'completed' },
    { id: 't-run', kind: 'sse', status: 'running' },
    { id: 't-1', kind: 'sse', status: 'completed' },
    { id: 't-2', kind: 'sse', status: 'error' },
    { id: 't-3', kind: 'sse', status: 'completed' }
  ];
  assert.deepEqual(selectTrimmedFinishedTaskIds(tasks, 2), ['t-3']);
  assert.deepEqual(selectTrimmedFinishedTaskIds(tasks, 1), ['t-2', 't-3']);
  assert.deepEqual(selectTrimmedFinishedTaskIds(tasks, 3), []);
});

test('computeTaskBadgeCount, mergeTaskEventLog, and resolveTaskActionUrl behave accurately', () => {
  const tasks = [
    { kind: 'layer', status: 'minimized' },
    { kind: 'sse', status: 'running' },
    { kind: 'sse', status: 'pending' },
    { kind: 'sse', status: 'completed' },
    { kind: 'sse', status: 'error' }
  ];
  assert.equal(computeTaskBadgeCount(tasks, 2), 5);
  assert.equal(computeTaskBadgeCount(tasks, -3), 3);

  assert.deepEqual(mergeTaskEventLog(['a', 'b'], 'c', 2), ['b', 'c']);
  assert.deepEqual(mergeTaskEventLog(undefined, 'first', 2), ['first']);

  const urls = { cancelUrl: '/c', retryUrl: '/r', rollbackUrl: '/b' };
  assert.equal(resolveTaskActionUrl(urls, 'cancel'), '/c');
  assert.equal(resolveTaskActionUrl(urls, 'retry'), '/r');
  assert.equal(resolveTaskActionUrl(urls, 'rollback'), '/b');
});
