import type { ColumnDef } from '@/components/zan-grid/grid';

const NUMERIC_COLUMN_TYPES = new Set(['number', 'int', 'integer', 'float', 'double', 'decimal']);
const DATE_COLUMN_TYPES = new Set([
  'date',
  'datetime',
  'daterange',
  'datetimerange',
  'month',
  'monthrange',
  'year',
  'yearrange',
  'quarter',
  'quarterrange',
  'week'
]);

export function getButtonType(type?: string): 'primary' | 'success' | 'warning' | 'error' | 'info' | 'default' {
  switch (type) {
    case 'primary':
      return 'primary';
    case 'success':
      return 'success';
    case 'warning':
      return 'warning';
    case 'danger':
      return 'error';
    case 'info':
      return 'info';
    default:
      return 'default';
  }
}

export function normalizeColumnTypeToken(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

type UnknownRecord = Record<string, unknown>;

export function resolveColumnComponentType(column: UnknownRecord): string {
  return normalizeColumnTypeToken(column.component || column.Component || column.type || column.Type || 'text');
}

export function isNumericRowValue(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim().replace(/,/g, '');
  if (!normalized) {
    return false;
  }
  return /^-?\d+(\.\d+)?$/.test(normalized);
}

export function isDateRowValue(value: unknown): boolean {
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime());
  }
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim();
  return Boolean(normalized) && !Number.isNaN(Date.parse(normalized));
}

export function inferColumnValueTypeFromSample(list: UnknownRecord[], field: string): ColumnDef['type'] | null {
  const sampleLimit = Math.min(list.length, 50);
  const values: unknown[] = [];
  for (let i = 0; i < sampleLimit; i += 1) {
    const v = list[i]?.[field];
    if (v !== null && v !== undefined && v !== '') {
      values.push(v);
    }
  }
  if (values.length === 0) return null;
  if (values.every(isNumericRowValue)) return 'number';
  if (values.every(isDateRowValue)) return 'date';
  return null;
}

export function resolveColumnValueType(
  column: UnknownRecord,
  field: string,
  inferredTypes: Record<string, ColumnDef['type']>
): ColumnDef['type'] {
  const explicitValueTypes = [
    column.valueType,
    column.ValueType,
    column.dataType,
    column.DataType,
    column.cellDataType,
    column.CellDataType,
    column.fieldType,
    column.FieldType,
    column.dbType,
    column.DbType
  ]
    .map(normalizeColumnTypeToken)
    .filter(Boolean);

  if (explicitValueTypes.some(type => NUMERIC_COLUMN_TYPES.has(type))) {
    return 'number';
  }
  if (explicitValueTypes.some(type => DATE_COLUMN_TYPES.has(type))) {
    return 'date';
  }

  const componentType = resolveColumnComponentType(column);
  if (NUMERIC_COLUMN_TYPES.has(componentType)) {
    return 'number';
  }
  if (DATE_COLUMN_TYPES.has(componentType)) {
    return 'date';
  }

  return inferredTypes[field] || 'text';
}

function formatEpochOrDateValue(rawValue: unknown, includeTime: boolean): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const formatDate = (d: Date) => {
    const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    if (!includeTime) return datePart;
    return `${datePart} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  };

  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    return formatDate(rawValue);
  }
  const num = typeof rawValue === 'number' ? rawValue : typeof rawValue === 'string' && /^\d{10,13}$/.test(rawValue.trim()) ? Number(rawValue.trim()) : Number.NaN;
  if (Number.isFinite(num) && num > 0) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return formatDate(d);
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed) return '-';
    if (!includeTime) return trimmed.split('T')[0] || trimmed;
    return trimmed.replace('T', ' ').replace(/\.\d+Z?$/, '');
  }
  return String(rawValue);
}

export function formatCellValue(
  column: UnknownRecord,
  row: UnknownRecord | null | undefined,
  options?: ReadonlyMap<string, { label: string }>
): string {
  const fieldKey = String(column.field || column.prop || '');
  const rawValue = fieldKey ? row?.[fieldKey] : undefined;
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return '-';
  }

  if (options) {
    const key = String(rawValue);
    return options.get(key)?.label ?? key;
  }

  switch (resolveColumnComponentType(column)) {
    case 'date':
      return formatEpochOrDateValue(rawValue, false);
    case 'datetime':
      return formatEpochOrDateValue(rawValue, true);
    case 'image':
    case 'icon':
      return String(rawValue);
    default:
      if (Array.isArray(rawValue)) return rawValue.join(', ');
      if (typeof rawValue === 'object') return JSON.stringify(rawValue);
      return String(rawValue);
  }
}

export function resolveColumnAggFunc(column: UnknownRecord): ColumnDef['aggFunc'] | undefined {
  const aggSource = String(column.aggFunc || column.AggFunc || column.pinnedBottom || column.PinnedBottom || '').trim();
  switch (aggSource.toLowerCase()) {
    case 'sum':
    case 'count':
    case 'avg':
    case 'min':
    case 'max':
    case 'custom':
      return aggSource.toLowerCase() as ColumnDef['aggFunc'];
    default:
      return undefined;
  }
}

export function resolveColumnAggFormula(column: UnknownRecord, aggFunc?: ColumnDef['aggFunc']): string | undefined {
  if (aggFunc !== 'custom') return undefined;
  const formula = column.aggFormula || column.AggFormula || column.pinnedBottomFunc || column.PinnedBottomFunc || '';
  return String(formula).trim();
}
