export type TaskStatus = 'minimized' | 'pending' | 'running' | 'completed' | 'error';

export interface TaskStepItem {
  seq?: number;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  message?: string;
  dependsOnSeq?: number;
}

export interface ParsedTaskPayload {
  id: string;
  name: string;
  msg: string;
  progress: number;
  status: TaskStatus;
  streamUrl?: string;
  cancelUrl?: string;
  retryUrl?: string;
  rollbackUrl?: string;
  steps?: TaskStepItem[];
}

export interface ParsedSseMessage {
  event: string;
  data: string;
  id?: string;
}

export function normalizeTaskStatus(raw?: string): TaskStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (['done', 'completed', 'success', 'succeeded', 'finished'].includes(s)) return 'completed';
  if (['failed', 'error', 'cancelled', 'canceled'].includes(s)) return 'error';
  if (['running', 'processing', 'in_progress', 'active'].includes(s)) return 'running';
  return 'pending';
}

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export function parseTaskPayload(value: unknown): ParsedTaskPayload | null {
  if (!value || typeof value !== 'object') return null;
  const root = value as UnknownRecord;
  const rootData = root.data && typeof root.data === 'object' ? (root.data as UnknownRecord) : null;
  const rawCandidate =
    root.task || rootData?.task || (root.taskId || rootData?.taskId ? rootData || root : null);
  if (!rawCandidate || typeof rawCandidate !== 'object') return null;
  const candidate = rawCandidate as UnknownRecord;

  const id = String(candidate.taskId ?? candidate.id ?? '').trim();
  if (!id) return null;

  const total = Number(candidate.totalCount ?? candidate.total ?? 0);
  const done = Number(candidate.doneCount ?? candidate.done ?? candidate.completedCount ?? 0);
  const status = normalizeTaskStatus(typeof candidate.status === 'string' ? candidate.status : undefined);
  const explicitProgress = Number(candidate.progress);
  let progress = Number.isFinite(explicitProgress) ? explicitProgress : 0;
  if (!Number.isFinite(explicitProgress)) {
    if (total > 0) progress = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    else if (status === 'completed') progress = 100;
  }

  const msg = String(
    candidate.errorMessage ||
      candidate.msg ||
      candidate.message ||
      (total > 0 ? `${done}/${total}` : status === 'completed' ? '任务完成' : status === 'error' ? '任务失败' : '执行中')
  );

  const steps: TaskStepItem[] | undefined = Array.isArray(candidate.steps)
    ? candidate.steps.map((rawStep, idx: number) => {
        const s = toRecord(rawStep);
        const stepStatus = normalizeTaskStatus(typeof s.status === 'string' ? s.status : undefined);
        const rawMsg = s.message || s.error;
        return {
          seq: Number(s.seq ?? idx + 1),
          label: String(s.label || s.title || s.action || `步骤 ${idx + 1}`),
          status: stepStatus === 'minimized' ? 'pending' : stepStatus,
          message: rawMsg ? String(rawMsg) : undefined,
          dependsOnSeq: s.dependsOnSeq == null ? undefined : Number(s.dependsOnSeq)
        };
      })
    : undefined;

  const pickUrl = (key: string): string | undefined => {
    const val = candidate[key] || root[key] || rootData?.[key];
    return typeof val === 'string' && val ? val : undefined;
  };

  return {
    id,
    name: String(candidate.title || candidate.name || candidate.type || candidate.action || `后台任务 #${id}`).trim(),
    msg,
    progress: Math.max(0, Math.min(100, Math.round(progress))),
    status,
    streamUrl: pickUrl('streamUrl'),
    cancelUrl: pickUrl('cancelUrl'),
    retryUrl: pickUrl('retryUrl'),
    rollbackUrl: pickUrl('rollbackUrl'),
    steps
  };
}

/**
 * Incrementally parse text/event-stream chunks without exposing credentials in URLs.
 * Returns parsed complete messages and the trailing incomplete buffer fragment.
 */
export function parseSseBuffer(buffer: string): { messages: ParsedSseMessage[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const messages: ParsedSseMessage[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = 'message';
    let id: string | undefined;
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      const colonIdx = rawLine.indexOf(':');
      const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
      let value = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
      if (value.startsWith(' ')) value = value.slice(1);

      if (field === 'event') {
        event = value || 'message';
      } else if (field === 'data') {
        dataLines.push(value);
      } else if (field === 'id') {
        id = value;
      }
    }

    if (dataLines.length > 0 || event !== 'message') {
      messages.push({
        event,
        data: dataLines.join('\n'),
        id
      });
    }
  }

  return { messages, rest };
}

/**
 * Build SSE stream URL without placing auth tokens in the query string.
 */
export function buildTaskStreamUrl(streamUrl: string, taskId: string, afterSeq = 0): string {
  const sep = streamUrl.includes('?') ? '&' : '?';
  const query = new URLSearchParams();
  query.set('taskId', taskId);
  if (afterSeq > 0) query.set('after_seq', String(afterSeq));
  return `${streamUrl}${sep}${query.toString()}`;
}
