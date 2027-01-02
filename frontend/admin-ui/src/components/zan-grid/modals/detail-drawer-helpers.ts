import { resolveColumnComponentType } from '../table-core/column-helpers';
import { indexDictColumn, type LegacySelectOption } from '../table-core/legacy-column-compat-core';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface DetailItem {
  label: string;
  value: unknown;
  type?: 'text' | 'dict' | 'json' | 'date' | 'code';
  dictKey?: string;
  option?: LegacySelectOption;
  tone?: string;
  span?: number;
}

export interface DetailSection {
  title?: string;
  columns?: number;
  items: DetailItem[];
}

export interface DetailTableSpec {
  title?: string;
  columns: Array<{ title: string; key: string; width?: number }>;
  rows: UnknownRecord[];
  emptyText?: string;
}

export interface DetailActionSpec {
  label: string;
  url: string;
  method?: 'get' | 'post';
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  confirm?: string;
  payload?: UnknownRecord;
  closeOnSuccess?: boolean;
}

export function formatJsonValue(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value ?? '');
  }
}

export function isJsonLike(value: unknown): boolean {
  if (value && typeof value === 'object') return true;
  if (typeof value !== 'string') return false;
  const t = value.trim();
  return (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'));
}

export function formatDateValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '-';
  const num = Number(value);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    return new Date(ms).toLocaleString();
  }
  return String(value);
}

export function buildDetailSections(payload: unknown, columns: UnknownRecord[] = []): DetailSection[] {
  if (!isRecord(payload)) return [];

  if (Array.isArray(payload.sections)) {
    return payload.sections.map(sec => {
      const rec = isRecord(sec) ? sec : {};
      return {
        title: String(rec.title || ''),
        columns: Number(rec.columns) || 2,
        items: Array.isArray(rec.items) ? (rec.items as DetailItem[]) : []
      };
    });
  }

  const seen = new Set<string>();
  const items: DetailItem[] = [];

  (columns || []).forEach(col => {
    const field = String(col?.field || col?.prop || '').trim();
    if (!field || seen.has(field)) return;
    const colType = resolveColumnComponentType(col);
    if (colType === 'button') return;
    if (!(field in payload)) return;
    seen.add(field);

    const raw = payload[field];
    const colContext = isRecord(col.context) ? col.context : null;
    const rawHasDict = colContext?.dict || col.dictKey || col.DictKey;
    const hasDict = rawHasDict ? String(rawHasDict) : undefined;
    const dict = colType === 'dict' || hasDict || col.options || col.Options ? indexDictColumn(col) : undefined;
    const option = dict?.byValue.get(String(raw));
    const dictKey = colType === 'dict' ? dict?.dictKey : hasDict;

    let type: DetailItem['type'] = 'text';
    let displayValue: unknown = raw;

    if (option || dictKey || colType === 'dict') {
      type = 'dict';
    } else if (colType === 'date' || colType === 'datetime') {
      type = 'date';
      displayValue = formatDateValue(raw);
    } else if (isJsonLike(raw)) {
      type = 'json';
      displayValue = formatJsonValue(raw);
    }

    items.push({
      label: String(col?.headerName || col?.label || field),
      value: displayValue,
      type,
      dictKey,
      option,
      span: type === 'json' || String(displayValue ?? '').length > 60 ? 2 : 1
    });
  });

  Object.entries(payload).forEach(([key, raw]) => {
    if (seen.has(key) || key.startsWith('__')) return;
    seen.add(key);
    const jsonLike = isJsonLike(raw);
    items.push({
      label: key,
      value: jsonLike ? formatJsonValue(raw) : raw,
      type: jsonLike ? 'json' : 'text',
      span: jsonLike || String(raw ?? '').length > 60 ? 2 : 1
    });
  });

  return [{ title: '', columns: 2, items }];
}

export function normalizeDetailTables(payload: unknown): DetailTableSpec[] {
  if (!isRecord(payload)) return [];
  const raw = Array.isArray(payload.tables) ? payload.tables : payload.table ? [payload.table] : [];
  return raw
    .filter((t): t is UnknownRecord => isRecord(t))
    .map(t => ({
      title: t.title ? String(t.title) : undefined,
      columns: Array.isArray(t.columns)
        ? t.columns.map(c => {
            const rec = isRecord(c) ? c : {};
            return {
              title: String(rec.title || rec.headerName || rec.label || rec.key || rec.field || ''),
              key: String(rec.key || rec.field || rec.prop || ''),
              width: rec.width ? Number(rec.width) : undefined
            };
          })
        : [],
      rows: Array.isArray(t.rows)
        ? (t.rows as UnknownRecord[])
        : Array.isArray(t.data)
          ? (t.data as UnknownRecord[])
          : [],
      emptyText: t.emptyText ? String(t.emptyText) : '暂无数据'
    }));
}

export function buildDetailGetParams(row: UnknownRecord, argsTemplate?: unknown): UnknownRecord {
  const params: UnknownRecord = {};
  if (row.id !== undefined) params.id = row.id;
  const tpl = String(argsTemplate || '').trim();
  if (tpl) {
    tpl.split('&').forEach(pair => {
      const idx = pair.indexOf('=');
      if (idx <= 0) return;
      const key = pair.slice(0, idx).trim();
      const rawVal = pair.slice(idx + 1).trim();
      if (!key) return;
      const interpolated = rawVal.replace(/\{([^}]+)\}/g, (_m, field) => {
        const v = row?.[String(field).trim()];
        return v === undefined || v === null ? '' : String(v);
      });
      if (interpolated !== '') params[key] = interpolated;
    });
  }
  return params;
}
