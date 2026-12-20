import { resolveColumnComponentType } from '../column-helpers';
import { indexDictColumn, type LegacySelectOption } from '../legacy-column-compat-core';

export interface DetailItem {
  label: string;
  value: any;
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
  rows: any[];
  emptyText?: string;
}

export interface DetailActionSpec {
  label: string;
  url: string;
  method?: 'get' | 'post';
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  confirm?: string;
  payload?: Record<string, any>;
  closeOnSuccess?: boolean;
}

export function formatJsonValue(value: any): string {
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

export function isJsonLike(value: any): boolean {
  if (value && typeof value === 'object') return true;
  if (typeof value !== 'string') return false;
  const t = value.trim();
  return (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'));
}

export function formatDateValue(value: any): string {
  if (value === undefined || value === null || value === '') return '-';
  const num = Number(value);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    return new Date(ms).toLocaleString();
  }
  return String(value);
}

export function buildDetailSections(payload: any, columns: any[] = []): DetailSection[] {
  if (!payload || typeof payload !== 'object') return [];

  if (Array.isArray(payload.sections)) {
    return payload.sections.map((sec: any) => ({
      title: sec.title || '',
      columns: Number(sec.columns) || 2,
      items: Array.isArray(sec.items) ? sec.items : []
    }));
  }

  const seen = new Set<string>();
  const items: DetailItem[] = [];

  (columns || []).forEach((col: any) => {
    const field = String(col?.field || col?.prop || '').trim();
    if (!field || seen.has(field)) return;
    const colType = resolveColumnComponentType(col);
    if (colType === 'button') return;
    if (!(field in payload)) return;
    seen.add(field);

    const raw = payload[field];
    const hasDict = col.context?.dict || col.dictKey || col.DictKey;
    const dict = colType === 'dict' || hasDict || col.options || col.Options ? indexDictColumn(col) : undefined;
    const option = dict?.byValue.get(String(raw));
    const dictKey = colType === 'dict' ? dict?.dictKey : hasDict;

    let type: DetailItem['type'] = 'text';
    let displayValue: any = raw;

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

export function normalizeDetailTables(payload: any): DetailTableSpec[] {
  if (!payload || typeof payload !== 'object') return [];
  const raw = Array.isArray(payload.tables) ? payload.tables : payload.table ? [payload.table] : [];
  return raw
    .filter((t: any) => t && typeof t === 'object')
    .map((t: any) => ({
      title: t.title ? String(t.title) : undefined,
      columns: Array.isArray(t.columns)
        ? t.columns.map((c: any) => ({
            title: String(c.title || c.headerName || c.label || c.key || c.field || ''),
            key: String(c.key || c.field || c.prop || ''),
            width: c.width ? Number(c.width) : undefined
          }))
        : [],
      rows: Array.isArray(t.rows) ? t.rows : Array.isArray(t.data) ? t.data : [],
      emptyText: t.emptyText ? String(t.emptyText) : '暂无数据'
    }));
}

export function buildDetailGetParams(row: Record<string, any>, argsTemplate?: unknown): Record<string, any> {
  const params: Record<string, any> = {};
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
