type UnknownRecord = Record<string, unknown>;

export interface BiTableSpec extends UnknownRecord {
  title?: string;
  route?: string;
  routeLabel?: string;
  rows?: UnknownRecord[];
  maxHeight?: number;
  scrollX?: number;
  emptyText?: string;
}

export function resolveBiTables(
  confTablesRaw: unknown,
  liveData: UnknownRecord | null | undefined
): BiTableSpec[] {
  const confTables = Array.isArray(confTablesRaw) ? confTablesRaw : [];
  const liveTables = Array.isArray(liveData?.tables) ? (liveData.tables as BiTableSpec[]) : [];
  if (liveTables.length > 0 && confTables.length === 0) return liveTables;
  if (confTables.length > 0) {
    return confTables.map((rawTbl, idx: number) => {
      const tbl = rawTbl && typeof rawTbl === 'object' ? (rawTbl as UnknownRecord) : {};
      const dataField = String(tbl.dataField || '');
      const liveTbl = liveTables[idx];
      const fieldRows = dataField && liveData && Array.isArray(liveData[dataField]) ? (liveData[dataField] as UnknownRecord[]) : null;
      const resolvedRows =
        fieldRows ??
        (Array.isArray(liveTbl?.rows) ? liveTbl.rows : null) ??
        (Array.isArray(tbl.rows) ? (tbl.rows as UnknownRecord[]) : []);
      return {
        ...tbl,
        ...(liveTbl && typeof liveTbl === 'object' ? liveTbl : {}),
        rows: resolvedRows
      };
    });
  }
  return [];
}
