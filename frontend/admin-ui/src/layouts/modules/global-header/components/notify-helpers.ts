type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export interface NotifyItem {
  id: number;
  kind: string;
  content: string;
  link: string;
  createdAt: string;
}

export interface UnreadPayloadResult {
  count: number;
  items: NotifyItem[];
}

export type NotifyNavigationTarget =
  | { mode: 'route'; target: string }
  | { mode: 'external'; target: string }
  | { mode: 'none'; target: '' };

export function notifyKindLabel(kind: string): string {
  if (kind === 'assign') return '派工';
  if (kind === 'mention') return '提及';
  if (kind === 'done') return '流程';
  if (kind === 'alert') return '告警';
  if (kind === 'message') return '私信';
  return '通知';
}

export function parseUnreadPayload(raw: unknown): UnreadPayloadResult {
  const root = toRecord(raw);
  const body = root.data && typeof root.data === 'object' ? toRecord(root.data) : root;
  const count = Math.max(0, Number(body.count ?? 0) || 0);
  const list = Array.isArray(body.items) ? body.items : [];
  const items: NotifyItem[] = list.map((rawItem, idx: number) => {
    const it = toRecord(rawItem);
    return {
      id: Number(it.id ?? idx + 1) || 0,
      kind: String(it.kind || ''),
      content: String(it.content || '').trim(),
      link: String(it.link || '').trim(),
      createdAt: String(it.createdAt || '').trim()
    };
  });
  return { count, items };
}

export function parseSseUnreadCount(rawData: unknown): number | null {
  try {
    const parsed = toRecord(JSON.parse(String(rawData || '{}')));
    const nextCount = Number(parsed.count);
    if (Number.isFinite(nextCount)) {
      return Math.max(0, nextCount);
    }
  } catch {
    // ignore malformed event payload
  }
  return null;
}

export function resolveNotifyNavigation(link: string, fallbackPagePath = ''): NotifyNavigationTarget {
  const target = String(link || fallbackPagePath || '').trim();
  if (!target) return { mode: 'none', target: '' };
  if (/^\/(?!\/)/.test(target)) {
    return { mode: 'route', target };
  }
  if (/^https?:\/\//i.test(target)) {
    return { mode: 'external', target };
  }
  return { mode: 'none', target: '' };
}
