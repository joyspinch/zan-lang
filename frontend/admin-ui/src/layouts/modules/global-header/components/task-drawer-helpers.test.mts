import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canCancelTask,
  canRetryTask,
  canRollbackTask,
  getTaskProgressStatus,
  getTaskStatusText,
  getTaskStatusType,
  getTaskTimelineEventType,
  isTaskFinished
} from './task-drawer-helpers.ts';

test('getTaskStatusType and getTaskStatusText map all task statuses consistently', () => {
  assert.equal(getTaskStatusType('error'), 'error');
  assert.equal(getTaskStatusType('completed'), 'success');
  assert.equal(getTaskStatusType('running'), 'info');
  assert.equal(getTaskStatusType('pending'), 'warning');
  assert.equal(getTaskStatusType('minimized'), 'primary');

  assert.equal(getTaskStatusText('error'), '失败');
  assert.equal(getTaskStatusText('completed'), '已完成');
  assert.equal(getTaskStatusText('running'), '执行中');
  assert.equal(getTaskStatusText('pending'), '排队中');
  assert.equal(getTaskStatusText('minimized'), '已最小化');
});

test('getTaskProgressStatus and getTaskTimelineEventType classify states accurately', () => {
  assert.equal(getTaskProgressStatus('error'), 'error');
  assert.equal(getTaskProgressStatus('completed'), 'success');
  assert.equal(getTaskProgressStatus('running'), 'default');
  assert.equal(getTaskProgressStatus('pending'), 'default');

  assert.equal(getTaskTimelineEventType('batch_failed'), 'error');
  assert.equal(getTaskTimelineEventType('StreamError'), 'error');
  assert.equal(getTaskTimelineEventType('task_done'), 'success');
  assert.equal(getTaskTimelineEventType('plan_created'), 'info');
  assert.equal(getTaskTimelineEventType(''), 'info');
});

test('task action availability predicates enforce status and URL preconditions', () => {
  assert.equal(isTaskFinished('completed'), true);
  assert.equal(isTaskFinished('error'), true);
  assert.equal(isTaskFinished('running'), false);
  assert.equal(isTaskFinished('pending'), false);

  assert.equal(canCancelTask({ cancelUrl: '/cancel', status: 'running' }), true);
  assert.equal(canCancelTask({ cancelUrl: '/cancel', status: 'pending' }), true);
  assert.equal(canCancelTask({ cancelUrl: '/cancel', status: 'completed' }), false);
  assert.equal(canCancelTask({ status: 'running' }), false);

  assert.equal(canRetryTask({ retryUrl: '/retry', status: 'error' }), true);
  assert.equal(canRetryTask({ retryUrl: '/retry', status: 'completed' }), false);
  assert.equal(canRetryTask({ status: 'error' }), false);

  assert.equal(canRollbackTask({ rollbackUrl: '/rollback', status: 'completed' }), true);
  assert.equal(canRollbackTask({ rollbackUrl: '/rollback', status: 'error' }), true);
  assert.equal(canRollbackTask({ rollbackUrl: '/rollback', status: 'running' }), false);
  assert.equal(canRollbackTask({ status: 'completed' }), false);
});
