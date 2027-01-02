import type { ColumnDef } from '@/components/zan-grid/grid';
import { inferColumnValueTypeFromSample } from '../../table-core/column-helpers';

const fallbackRowIds = new WeakMap<object, string>();
let nextFallbackRowId = 1;

type UnknownRecord = Record<string, unknown>;

export function resolveRowKey(row: unknown, key: string): string | number {
  const record = row && typeof row === 'object' ? (row as UnknownRecord) : null;
  const candidates = [record?.[key], record?.id, record?.ID];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '') return candidate;
    if (typeof candidate === 'number') return candidate;
    if (candidate !== undefined && candidate !== null && candidate !== '') {
      return String(candidate);
    }
  }
  if (row && typeof row === 'object') {
    let assigned = fallbackRowIds.get(row);
    if (!assigned) {
      assigned = `__row_${nextFallbackRowId++}`;
      fallbackRowIds.set(row, assigned);
    }
    return assigned;
  }
  return String(row ?? '');
}

export function collectInferredColumnTypes(
  list: UnknownRecord[],
  columnConfigs: UnknownRecord[],
  current: Record<string, ColumnDef['type']>
): Record<string, ColumnDef['type']> | null {
  if (!list.length || columnConfigs.length === 0) return null;
  let next: Record<string, ColumnDef['type']> | null = null;

  for (const col of columnConfigs) {
    const field = String(col?.field || col?.prop || '');
    if (!field || field in current) continue;
    const inferred = inferColumnValueTypeFromSample(list, field);
    if (inferred) {
      if (!next) next = { ...current };
      next[field] = inferred;
    }
  }

  return next;
}
