import type { WorkflowNode } from './workflow-types';

/** 计算节点确定性缓存签名（上游输出签名 + 自身类型/参数），供增量断点续跑跳过未变化节点。 */
export function computeNodeCacheKey(
  node: WorkflowNode,
  upstreamKeys: Record<string, string>
): string {
  const sortedParams = Object.keys(node.params || {})
    .sort()
    .map(k => `${k}=${JSON.stringify(node.params[k])}`)
    .join('&');
  const sortedUp = Object.keys(upstreamKeys)
    .sort()
    .map(k => `${k}:${upstreamKeys[k]}`)
    .join('|');
  const raw = `${node.type}|${sortedParams}|${sortedUp}`;
  // FNV-1a 32-bit hash (deterministic, zero deps)
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export interface WorkflowSseEvent {
  event: string;
  nodeId: string;
  status: 'idle' | 'running' | 'done' | 'error';
  progress: number;
  durationMs: number;
  cacheHit: boolean;
  preview: string;
  error: string;
}

/** 增量解析标准 SSE 帧（兼容 Zan.Workflow.WorkflowRunEvent.ToSseFrame() 输出）。 */
export function parseSseChunk(buffer: string): { events: WorkflowSseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: WorkflowSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;
    try {
      const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      events.push({
        event: String(payload.event || eventName),
        nodeId: String(payload.nodeId || ''),
        status: (payload.status || 'idle') as WorkflowSseEvent['status'],
        progress: Number(payload.progress) || 0,
        durationMs: Number(payload.durationMs) || 0,
        cacheHit: Boolean(payload.cacheHit),
        preview: String(payload.preview || ''),
        error: String(payload.error || '')
      });
    } catch {
      // Ignore malformed SSE data lines
    }
  }
  return { events, rest };
}
