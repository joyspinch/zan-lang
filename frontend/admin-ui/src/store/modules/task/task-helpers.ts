export const MAX_SSE_RETRIES = 6;
export const BASE_SSE_RETRY_MS = 1500;
export const MAX_SSE_RETRY_MS = 30000;
export const MAX_FINISHED_TASKS = 50;
export const MAX_TASK_EVENT_LOGS = 60;

export function computeSseReconnectDelay(
  attempt: number,
  baseMs = BASE_SSE_RETRY_MS,
  maxMs = MAX_SSE_RETRY_MS
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt || 1));
  return Math.min(maxMs, baseMs * 2 ** (safeAttempt - 1));
}

export function selectTrimmedFinishedTaskIds(
  tasks: Array<{ id: string; kind: string; status: string }>,
  maxFinished = MAX_FINISHED_TASKS
): string[] {
  let finishedCount = 0;
  const toRemove: string[] = [];
  for (const t of tasks) {
    if (t.kind !== 'layer' && (t.status === 'completed' || t.status === 'error')) {
      finishedCount += 1;
      if (finishedCount > maxFinished) {
        toRemove.push(t.id);
      }
    }
  }
  return toRemove;
}

export function computeTaskBadgeCount(
  tasks: Array<{ kind: string; status: string }>,
  externalBadgeCount: number
): number {
  const activeCount = tasks.filter(
    t => t.kind === 'layer' || t.status === 'running' || t.status === 'pending'
  ).length;
  return activeCount + Math.max(0, Number(externalBadgeCount || 0));
}

export function mergeTaskEventLog<T>(existing: T[] | undefined, entry: T, limit = MAX_TASK_EVENT_LOGS): T[] {
  const next = existing ? [...existing, entry] : [entry];
  return next.slice(-limit);
}

export function resolveTaskActionUrl(
  task: { cancelUrl?: string; retryUrl?: string; rollbackUrl?: string },
  action: 'cancel' | 'retry' | 'rollback'
): string | undefined {
  if (action === 'cancel') return task.cancelUrl;
  if (action === 'retry') return task.retryUrl;
  return task.rollbackUrl;
}
