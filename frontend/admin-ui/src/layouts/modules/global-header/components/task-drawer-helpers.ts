import type { TaskStatus } from '../../../../store/modules/task/sse-parser';

export type TaskTagType = 'error' | 'success' | 'info' | 'warning' | 'primary' | 'default';
export type TaskProgressStatus = 'error' | 'success' | 'default';
export type TaskTimelineType = 'error' | 'success' | 'info';

export function getTaskStatusType(status: TaskStatus): TaskTagType {
  switch (status) {
    case 'error':
      return 'error';
    case 'completed':
      return 'success';
    case 'running':
      return 'info';
    case 'pending':
      return 'warning';
    case 'minimized':
      return 'primary';
    default:
      return 'default';
  }
}

export function getTaskStatusText(status: TaskStatus): string {
  switch (status) {
    case 'error':
      return '失败';
    case 'completed':
      return '已完成';
    case 'running':
      return '执行中';
    case 'pending':
      return '排队中';
    case 'minimized':
      return '已最小化';
    default:
      return '未知';
  }
}

export function getTaskProgressStatus(status: TaskStatus): TaskProgressStatus {
  if (status === 'error') return 'error';
  if (status === 'completed') return 'success';
  return 'default';
}

export function getTaskTimelineEventType(eventType: string): TaskTimelineType {
  const normalized = String(eventType || '').toLowerCase();
  if (normalized.includes('fail') || normalized.includes('error')) return 'error';
  if (normalized.includes('done')) return 'success';
  return 'info';
}

export function isTaskFinished(status: TaskStatus): boolean {
  return status === 'completed' || status === 'error';
}

export function canCancelTask(task: { cancelUrl?: string; status: TaskStatus }): boolean {
  return Boolean(task.cancelUrl && (task.status === 'running' || task.status === 'pending'));
}

export function canRetryTask(task: { retryUrl?: string; status: TaskStatus }): boolean {
  return Boolean(task.retryUrl && task.status === 'error');
}

export function canRollbackTask(task: { rollbackUrl?: string; status: TaskStatus }): boolean {
  return Boolean(task.rollbackUrl && isTaskFinished(task.status));
}
