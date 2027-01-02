type UnknownRecord = Record<string, unknown>;

export function filterPickerRows<T extends UnknownRecord = UnknownRecord>(rows: T[], keyword: string): T[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return rows;
  return rows.filter(row =>
    Object.values(row || {}).some(v => String(v ?? '').toLowerCase().includes(kw))
  );
}

export interface PickerDataColumnSpec {
  title: string;
  key: string;
  width?: number;
  ellipsis: { tooltip: true };
}

export function buildPickerDataColumns(
  rawCols: UnknownRecord[],
  rows: UnknownRecord[],
  maxAutoColumns = 6
): PickerDataColumnSpec[] {
  if (Array.isArray(rawCols) && rawCols.length > 0) {
    return rawCols.map(c => ({
      title: String(c.title || c.headerName || c.label || c.key || c.field || ''),
      key: String(c.key || c.field || ''),
      width: c.width ? Number(c.width) : undefined,
      ellipsis: { tooltip: true }
    }));
  }
  if (rows.length > 0) {
    return Object.keys(rows[0])
      .slice(0, maxAutoColumns)
      .map(key => ({ title: key, key, ellipsis: { tooltip: true } }));
  }
  return [];
}

export function resolvePickerRowKey(row: UnknownRecord, rowKeyField: string): string | number {
  const raw = row?.[rowKeyField] ?? row?.id;
  if (typeof raw === 'string' || typeof raw === 'number') return raw;
  return JSON.stringify(row);
}
