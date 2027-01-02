export function filterPickerRows(rows: any[], keyword: string): any[] {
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
  rawCols: any[],
  rows: any[],
  maxAutoColumns = 6
): PickerDataColumnSpec[] {
  if (Array.isArray(rawCols) && rawCols.length > 0) {
    return rawCols.map((c: any) => ({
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

export function resolvePickerRowKey(row: any, rowKeyField: string): string | number {
  return row?.[rowKeyField] ?? row?.id ?? JSON.stringify(row);
}
