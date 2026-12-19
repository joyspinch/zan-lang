import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTaskStreamUrl, parseSseBuffer } from './sse-parser';

test('buildTaskStreamUrl never embeds auth tokens in query params', () => {
  const url = buildTaskStreamUrl('/api/tasks/stream', 'job-42', 7);
  assert.equal(url, '/api/tasks/stream?taskId=job-42&after_seq=7');
  assert.ok(!url.includes('token='));

  const existingQuery = buildTaskStreamUrl('/api/tasks/stream?scope=admin', 'job-42', 0);
  assert.equal(existingQuery, '/api/tasks/stream?scope=admin&taskId=job-42');
});

test('parseSseBuffer handles split chunks, CRLF, comments, and multi-line data', () => {
  const chunk1 = ': heartbeat\r\nevent: progress\r\nid: 12\r\ndata: {"progress":50}\r\n\r\nevent: batch_done\ndata: line1\ndata: line2';
  const r1 = parseSseBuffer(chunk1);
  assert.equal(r1.messages.length, 1);
  assert.deepEqual(r1.messages[0], {
    event: 'progress',
    id: '12',
    data: '{"progress":50}'
  });

  const r2 = parseSseBuffer(`${r1.rest}\n\n`);
  assert.equal(r2.messages.length, 1);
  assert.deepEqual(r2.messages[0], {
    event: 'batch_done',
    id: undefined,
    data: 'line1\nline2'
  });
  assert.equal(r2.rest, '');
});
