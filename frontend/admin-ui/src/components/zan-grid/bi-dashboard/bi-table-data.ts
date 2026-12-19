export function resolveBiTables(
  confTablesRaw: unknown,
  liveData: Record<string, any> | null | undefined
): Array<Record<string, any>> {
  const confTables = Array.isArray(confTablesRaw) ? confTablesRaw : [];
  const liveTables = Array.isArray(liveData?.tables) ? liveData.tables : [];
  if (liveTables.length > 0 && confTables.length === 0) return liveTables;
  if (confTables.length > 0) {
    return confTables.map((tbl: any, idx: number) => {
      const dataField = String(tbl?.dataField || '');
      const liveTbl = liveTables[idx];
      const resolvedRows =
        (dataField && Array.isArray(liveData?.[dataField]) ? liveData[dataField] : null) ??
        (Array.isArray(liveTbl?.rows) ? liveTbl.rows : null) ??
        (Array.isArray(tbl?.rows) ? tbl.rows : []);
      return {
        ...tbl,
        ...(liveTbl && typeof liveTbl === 'object' ? liveTbl : {}),
        rows: resolvedRows
      };
    });
  }
  return [];
}
