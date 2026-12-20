import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTaskStreamUrl, normalizeTaskStatus, parseSseBuffer, parseTaskPayload } from './sse-parser.ts';

test('buildTaskStreamUrl never embeds auth tokens in query params', () => {
  const url = buildTaskStreamUrl('/api/tasks/stream', 'task-42', 7);
  assert.equal(url, '/api/tasks/stream?taskId=task-42&after_seq=7');
  assert.doesNotMatch(url, /token=/i);

  const withQuery = buildTaskStreamUrl('/api/tasks/stream?scope=org', 't1', 0);
  assert.equal(withQuery, '/api/tasks/stream?scope=org&taskId=t1');
});

test('parseSseBuffer handles split chunks, CRLF, comments, and multi-line data', () => {
  const chunk1 = ': keepalive\r\nevent: batch_done\r\nid: 12\r\ndata: {"seq":12,"progress":50}\r\n\r\nevent: task_do';
  const r1 = parseSseBuffer(chunk1);
  assert.equal(r1.messages.length, 1);
  assert.equal(r1.messages[0].event, 'batch_done');
  assert.equal(r1.messages[0].id, '12');
  assert.equal(r1.messages[0].data, '{"seq":12,"progress":50}');
  assert.equal(r1.rest, 'event: task_do');

  const chunk2 = `${r1.rest}ne\ndata: line1\ndata: line2\n\n`;
  const r2 = parseSseBuffer(chunk2);
  assert.equal(r2.messages.length, 1);
  assert.equal(r2.messages[0].event, 'task_done');
  assert.equal(r2.messages[0].data, 'line1\nline2');
  assert.equal(r2.rest, '');
});

test('normalizeTaskStatus maps backend status aliases to canonical task states', () => {
  assert.equal(normalizeTaskStatus('done'), 'completed');
  assert.equal(normalizeTaskStatus('SUCCEEDED'), 'completed');
  assert.equal(normalizeTaskStatus('failed'), 'error');
  assert.equal(normalizeTaskStatus('canceled'), 'error');
  assert.equal(normalizeTaskStatus('in_progress'), 'running');
  assert.equal(normalizeTaskStatus('queued'), 'pending');
  assert.equal(normalizeTaskStatus(undefined), 'pending');
});

test('parseTaskPayload computes progress from counts, extracts action URLs and steps', () => {
  assert.equal(parseTaskPayload(null), null);
  assert.equal(parseTaskPayload({}), null);

  const parsed = parseTaskPayload({
    task: {
      taskId: 'job-9',
      title: '批量导出',
      status: 'processing',
      totalCount: 40,
      doneCount: 10,
      streamUrl: '/api/tasks/stream',
      cancelUrl: '/api/tasks/cancel',
      steps: [
        { seq: 1, title: '读取记录', status: 'done' },
        { seq: 2, action: '生成文件', status: 'running', dependsOnSeq: 1 }
      ]
    }
  });
  assert.ok(parsed);
  assert.equal(parsed.id, 'job-9');
  assert.equal(parsed.name, '批量导出');
  assert.equal(parsed.status, 'running');
  assert.equal(parsed.progress, 25);
  assert.equal(parsed.msg, '10/40');
  assert.equal(parsed.streamUrl, '/api/tasks/stream');
  assert.equal(parsed.cancelUrl, '/api/tasks/cancel');
  assert.equal(parsed.steps?.length, 2);
  assert.equal(parsed.steps?.[0].status, 'completed');
  assert.equal(parsed.steps?.[1].dependsOnSeq, 1);

  const completed = parseTaskPayload({ data: { taskId: 'job-10', status: 'finished' } });
  assert.equal(completed?.progress, 100);
  assert.equal(completed?.status, 'completed');
});
