import { computed, onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import { getToken } from '@/store/modules/auth/shared';
import { request } from '@/service/request';
import { useShellStore } from '../shell';
import { buildTaskStreamUrl, parseSseBuffer } from './sse-parser';

export interface TaskStepItem {
  seq?: number;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  message?: string;
  dependsOnSeq?: number;
}

export interface TaskLogEvent {
  seq: number;
  type: string;
  message: string;
  time: string;
}

export interface TaskItem {
  id: string;
  kind: 'layer' | 'sse';
  name: string;
  msg: string;
  progress: number;
  createDate: string;
  status: 'minimized' | 'pending' | 'running' | 'completed' | 'error';
  streamUrl?: string;
  cancelUrl?: string;
  retryUrl?: string;
  rollbackUrl?: string;
  steps?: TaskStepItem[];
  events?: TaskLogEvent[];
  lastSeq?: number;
}

export interface AttachTaskOptions {
  title?: string;
  streamUrl?: string;
  cancelUrl?: string;
  retryUrl?: string;
  rollbackUrl?: string;
  openDrawer?: boolean;
  onDone?: () => void;
}

export function normalizeTaskStatus(raw?: string): TaskItem['status'] {
  const s = String(raw || '').trim().toLowerCase();
  if (['done', 'completed', 'success', 'succeeded', 'finished'].includes(s)) return 'completed';
  if (['failed', 'error', 'cancelled', 'canceled'].includes(s)) return 'error';
  if (['running', 'processing', 'in_progress', 'active'].includes(s)) return 'running';
  return 'pending';
}

export function parseTaskPayload(value: any): {
  id: string;
  name: string;
  msg: string;
  progress: number;
  status: TaskItem['status'];
  streamUrl?: string;
  cancelUrl?: string;
  retryUrl?: string;
  rollbackUrl?: string;
  steps?: TaskStepItem[];
} | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value.task || value.data?.task || (value.taskId || value.data?.taskId ? (value.data || value) : null);
  if (!candidate || typeof candidate !== 'object') return null;

  const id = String(candidate.taskId ?? candidate.id ?? '').trim();
  if (!id) return null;

  const total = Number(candidate.totalCount ?? candidate.total ?? 0);
  const done = Number(candidate.doneCount ?? candidate.done ?? candidate.completedCount ?? 0);
  const status = normalizeTaskStatus(candidate.status);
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
    ? candidate.steps.map((s: any, idx: number) => ({
        seq: Number(s?.seq ?? idx + 1),
        label: String(s?.label || s?.title || s?.action || `步骤 ${idx + 1}`),
        status: normalizeTaskStatus(s?.status) === 'minimized' ? 'pending' : (normalizeTaskStatus(s?.status) as TaskStepItem['status']),
        message: s?.message || s?.error || undefined,
        dependsOnSeq: s?.dependsOnSeq == null ? undefined : Number(s.dependsOnSeq)
      }))
    : undefined;

  return {
    id,
    name: String(candidate.title || candidate.name || candidate.type || candidate.action || `后台任务 #${id}`).trim(),
    msg,
    progress: Math.max(0, Math.min(100, Math.round(progress))),
    status,
    streamUrl: candidate.streamUrl || value.streamUrl || value.data?.streamUrl || undefined,
    cancelUrl: candidate.cancelUrl || value.cancelUrl || value.data?.cancelUrl || undefined,
    retryUrl: candidate.retryUrl || value.retryUrl || value.data?.retryUrl || undefined,
    rollbackUrl: candidate.rollbackUrl || value.rollbackUrl || value.data?.rollbackUrl || undefined,
    steps
  };
}

export const useTaskStore = defineStore('task', () => {
  const tasks = ref<TaskItem[]>([]);
  const drawerVisible = ref(false);
  const externalBadgeCount = ref(0);

  function setExternalBadgeCount(count: number) {
    externalBadgeCount.value = Math.max(0, Number(count || 0));
  }

  const streams = new Map<string, AbortController>();
  const doneCallbacks = new Map<string, () => void>();
  const reconnectTimers = new Map<string, number>();
  const reconnectAttempts = new Map<string, number>();
  const MAX_SSE_RETRIES = 6;
  const BASE_SSE_RETRY_MS = 1500;
  const MAX_SSE_RETRY_MS = 30000;
  const MAX_FINISHED_TASKS = 50;

  function trimFinishedTasks() {
    let finishedCount = 0;
    const toRemove: string[] = [];
    for (const t of tasks.value) {
      if (t.kind !== 'layer' && (t.status === 'completed' || t.status === 'error')) {
        finishedCount += 1;
        if (finishedCount > MAX_FINISHED_TASKS) {
          toRemove.push(t.id);
        }
      }
    }
    for (const id of toRemove) {
      removeTask(id);
    }
  }

  const minimizedLayers = computed(() => tasks.value.filter(t => t.kind === 'layer'));
  const backgroundTasks = computed(() => tasks.value.filter(t => t.kind === 'sse'));
  const badgeCount = computed(
    () =>
      tasks.value.filter(t => t.kind === 'layer' || t.status === 'running' || t.status === 'pending').length +
      externalBadgeCount.value
  );

  function upsertTask(item: TaskItem) {
    const idx = tasks.value.findIndex(t => t.id === item.id);
    if (idx === -1) {
      tasks.value.unshift(item);
      trimFinishedTasks();
      return;
    }
    const existing = tasks.value[idx];
    tasks.value[idx] = {
      ...existing,
      ...item,
      events: item.events ?? existing.events,
      steps: item.steps ?? existing.steps
    };
    trimFinishedTasks();
  }

  function closeStream(taskId: string) {
    const timer = reconnectTimers.get(taskId);
    if (timer) {
      window.clearTimeout(timer);
      reconnectTimers.delete(taskId);
    }
    const controller = streams.get(taskId);
    if (controller) {
      controller.abort();
      streams.delete(taskId);
    }
  }

  function removeTask(id: string) {
    closeStream(id);
    doneCallbacks.delete(id);
    reconnectAttempts.delete(id);
    const idx = tasks.value.findIndex(t => t.id === id);
    if (idx !== -1) {
      tasks.value.splice(idx, 1);
    }
  }

  /** 注册最小化的 zan-layer 窗口到右上角任务抽屉 */
  function registerMinimizedLayer(layerId: string, title: string) {
    if (!layerId) return;
    const el = document.getElementById(layerId);
    if (el) {
      el.style.display = 'none';
    }
    upsertTask({
      id: layerId,
      kind: 'layer',
      name: title || '窗口',
      msg: '已最小化，点击还原',
      progress: 0,
      createDate: new Date().toLocaleTimeString(),
      status: 'minimized'
    });
  }

  /** 从右上角任务抽屉还原最小化的 zan-layer 窗口 */
  async function restoreMinimizedLayer(layerId: string) {
    if (!layerId) return;
    const el = document.getElementById(layerId);
    if (el) {
      el.style.display = 'block';
    }
    try {
      const { layer } = await import('@/plugins/layer');
      layer.revert(layerId);
    } catch {
      // ignore if already reverted
    }
    removeTask(layerId);
  }

  /** 关闭最小化的 zan-layer 窗口 */
  async function closeMinimizedLayer(layerId: string) {
    if (!layerId) return;
    try {
      const { layer } = await import('@/plugins/layer');
      layer.requestClose(layerId);
    } catch {
      // ignore already closed
    }
    removeTask(layerId);
  }

  /** 当层在外部恢复或销毁时清理抽屉记录 */
  function unregisterLayer(layerId: string) {
    if (!layerId) return;
    const idx = tasks.value.findIndex(t => t.id === layerId && t.kind === 'layer');
    if (idx !== -1) {
      tasks.value.splice(idx, 1);
    }
  }

  function applySseEvent(taskId: string, eventType: string, rawData: string) {
    const task = tasks.value.find(t => t.id === taskId);
    if (!task) return;

    let payload: any = {};
    try {
      payload = rawData ? JSON.parse(rawData) : {};
    } catch {
      payload = { msg: rawData };
    }

    const seq = Number(payload?.seq ?? (task.lastSeq || 0) + 1);
    task.lastSeq = seq;

    const events = task.events ? [...task.events] : [];
    const message = String(payload?.msg || payload?.message || payload?.error || eventType || '状态更新');
    events.push({
      seq,
      type: eventType || String(payload?.type || 'message'),
      message,
      time: new Date().toLocaleTimeString()
    });
    task.events = events.slice(-60);

    const parsed = parseTaskPayload(payload?.task ? { task: payload.task } : { task: { ...payload, id: taskId } });
    if (parsed) {
      task.msg = parsed.msg;
      if (parsed.progress > 0 || parsed.status === 'completed') {
        task.progress = parsed.progress;
      }
      if (parsed.steps) {
        task.steps = parsed.steps;
      }
      task.status = parsed.status;
    }

    if (eventType === 'task_done' || eventType === 'done' || task.status === 'completed') {
      task.status = payload?.failed ? 'error' : 'completed';
      task.progress = task.status === 'completed' ? 100 : task.progress;
      closeStream(taskId);
      reconnectAttempts.delete(taskId);
      trimFinishedTasks();
      const cb = doneCallbacks.get(taskId);
      if (cb) {
        doneCallbacks.delete(taskId);
        cb();
      }
    } else if (eventType === 'batch_failed' && payload?.fatal) {
      task.status = 'error';
      closeStream(taskId);
      doneCallbacks.delete(taskId);
      reconnectAttempts.delete(taskId);
      trimFinishedTasks();
    } else if (eventType === 'batch_started' || eventType === 'plan_created' || eventType === 'batch_done') {
      task.status = 'running';
    }
  }

  function scheduleReconnect(taskId: string) {
    const current = tasks.value.find(t => t.id === taskId);
    if (!current || current.status === 'completed' || current.status === 'error') {
      closeStream(taskId);
      reconnectAttempts.delete(taskId);
      return;
    }
    closeStream(taskId);
    const attempt = (reconnectAttempts.get(taskId) || 0) + 1;
    if (attempt > MAX_SSE_RETRIES) {
      reconnectAttempts.delete(taskId);
      doneCallbacks.delete(taskId);
      current.status = 'error';
      current.msg = '实时日志流连接中断，已停止自动重连';
      return;
    }
    reconnectAttempts.set(taskId, attempt);
    const delay = Math.min(MAX_SSE_RETRY_MS, BASE_SSE_RETRY_MS * 2 ** (attempt - 1));
    const timer = window.setTimeout(() => {
      reconnectTimers.delete(taskId);
      const stillRunning = tasks.value.find(t => t.id === taskId && (t.status === 'running' || t.status === 'pending'));
      if (stillRunning && stillRunning.streamUrl) {
        openTaskStream(taskId, stillRunning.streamUrl);
      }
    }, delay);
    reconnectTimers.set(taskId, timer);
  }

  function openTaskStream(taskId: string, streamUrl: string) {
    if (typeof fetch === 'undefined' || !streamUrl) return;
    closeStream(taskId);

    const task = tasks.value.find(t => t.id === taskId);
    const afterSeq = task?.lastSeq || 0;
    const token = getToken();
    const fullUrl = buildTaskStreamUrl(streamUrl, taskId, afterSeq);
    const controller = new AbortController();
    streams.set(taskId, controller);

    const headers: Record<string, string> = {
      Accept: 'text/event-stream'
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    void (async () => {
      try {
        const resp = await fetch(fullUrl, {
          method: 'GET',
          headers,
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal
        });
        if (!resp.ok || !resp.body) {
          throw new Error(`SSE stream HTTP ${resp.status}`);
        }
        reconnectAttempts.delete(taskId);
        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseBuffer(buffer);
          buffer = parsed.rest;
          for (const msg of parsed.messages) {
            if (controller.signal.aborted) break;
            applySseEvent(taskId, msg.event, msg.data);
          }
        }
        if (buffer.trim() && !controller.signal.aborted) {
          const flushed = parseSseBuffer(`${buffer}\n\n`);
          for (const msg of flushed.messages) {
            if (controller.signal.aborted) break;
            applySseEvent(taskId, msg.event, msg.data);
          }
        }
        if (!controller.signal.aborted && streams.get(taskId) === controller) {
          scheduleReconnect(taskId);
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (streams.get(taskId) === controller) {
          scheduleReconnect(taskId);
        }
      }
    })();
  }

  /** 从任意后端接口响应自动挂接异步任务并订阅 SSE */
  function attachTaskFromResponse(value: any, options: AttachTaskOptions = {}): TaskItem | null {
    const parsed = parseTaskPayload(value);
    if (!parsed) return null;

    const shellStore = useShellStore();
    const defaults = shellStore.taskStreamConfig || {};
    const streamUrl = options.streamUrl || parsed.streamUrl || defaults.streamUrl;
    const cancelUrl = options.cancelUrl || parsed.cancelUrl || defaults.cancelUrl;
    const retryUrl = options.retryUrl || parsed.retryUrl || defaults.retryUrl;
    const rollbackUrl = options.rollbackUrl || parsed.rollbackUrl || defaults.rollbackUrl;

    const item: TaskItem = {
      id: parsed.id,
      kind: 'sse',
      name: options.title || parsed.name,
      msg: parsed.msg,
      progress: parsed.progress,
      createDate: new Date().toLocaleTimeString(),
      status: parsed.status,
      streamUrl,
      cancelUrl,
      retryUrl,
      rollbackUrl,
      steps: parsed.steps,
      events: []
    };

    upsertTask(item);
    if (options.onDone) {
      doneCallbacks.set(parsed.id, options.onDone);
    }
    if (options.openDrawer !== false) {
      drawerVisible.value = true;
    }
    if (streamUrl && (item.status === 'pending' || item.status === 'running')) {
      openTaskStream(parsed.id, streamUrl);
    }
    return item;
  }

  async function runTaskAction(taskId: string, action: 'cancel' | 'retry' | 'rollback') {
    const task = tasks.value.find(t => t.id === taskId);
    if (!task) return;
    const url = action === 'cancel' ? task.cancelUrl : action === 'retry' ? task.retryUrl : task.rollbackUrl;
    if (!url) return;

    const res = await request<any>({
      url,
      method: 'post',
      data: { taskId, id: taskId }
    });
    if (res?.error) return;
    window.$message?.success(action === 'cancel' ? '已请求取消任务' : action === 'retry' ? '已触发重试' : '已触发回滚');
    if (action === 'retry' && task.streamUrl) {
      task.status = 'running';
      reconnectAttempts.delete(taskId);
      openTaskStream(taskId, task.streamUrl);
    } else if (action === 'cancel') {
      task.status = 'error';
      task.msg = '已取消';
      closeStream(taskId);
      doneCallbacks.delete(taskId);
      reconnectAttempts.delete(taskId);
    }
  }

  function clearFinishedTasks() {
    const removableIds = tasks.value
      .filter(t => !(t.kind === 'layer' || t.status === 'running' || t.status === 'pending'))
      .map(t => t.id);
    for (const id of removableIds) {
      removeTask(id);
    }
  }

  onScopeDispose(() => {
    for (const id of Array.from(streams.keys())) {
      closeStream(id);
    }
    for (const timer of reconnectTimers.values()) {
      window.clearTimeout(timer);
    }
    reconnectTimers.clear();
    doneCallbacks.clear();
    reconnectAttempts.clear();
  });

  return {
    tasks,
    drawerVisible,
    minimizedLayers,
    backgroundTasks,
    badgeCount,
    setExternalBadgeCount,
    registerMinimizedLayer,
    restoreMinimizedLayer,
    closeMinimizedLayer,
    unregisterLayer,
    attachTaskFromResponse,
    applySseEvent,
    runTaskAction,
    removeTask,
    clearFinishedTasks
  };
});
