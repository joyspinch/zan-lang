/**
 * Unwraps common list-response envelopes returned by Zan.Mvc / REST endpoints:
 * - bare array: `[...]`
 * - nested wrappers: `{ data: [...] }`, `{ items: [...] }`, `{ rows: [...] }`, `{ list: [...] }`
 */
export function unwrapListPayload<T = unknown>(payload: unknown): T[] {
  if (Array.isArray(payload)) {
    return payload as T[];
  }
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  const record = payload as Record<string, unknown>;
  if (Array.isArray(record.data)) return record.data as T[];
  if (Array.isArray(record.items)) return record.items as T[];
  if (Array.isArray(record.rows)) return record.rows as T[];
  if (Array.isArray(record.list)) return record.list as T[];
  return [];
}
