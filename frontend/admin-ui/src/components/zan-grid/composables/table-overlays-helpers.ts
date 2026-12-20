export interface FilterStrategyTableKeyInput {
  isDefaultProvider: boolean;
  accountKey: string;
  memoryScope: string;
  layoutScope: string;
  activeTabKey: string;
  currentApiRoot: string;
  tableName: string;
  propTab: string;
}

export function buildFilterStrategyTableKey(input: FilterStrategyTableKeyInput): string {
  if (input.isDefaultProvider) {
    return JSON.stringify([input.accountKey || input.memoryScope, input.layoutScope, input.activeTabKey]);
  }
  // External providers own their namespace and retain the existing table key contract.
  return [
    String(input.currentApiRoot || 'unknown-api'),
    String(input.tableName || 'zan-table'),
    String(input.propTab || input.activeTabKey || 'default-tab')
  ].join('::');
}

export function resolveRowByDomMeta<T>(
  rows: T[],
  getRowId: (row: T) => string | number,
  rowId: string | null,
  sourceIdxRaw: string | null
): T | undefined {
  const sourceIdx = sourceIdxRaw !== null ? Number(sourceIdxRaw) : -1;
  const candidate = rows[sourceIdx];
  if (candidate && String(getRowId(candidate)) === rowId) {
    return candidate;
  }
  return rows.find(item => String(getRowId(item)) === rowId) ?? candidate;
}

export function toggleRowInSelection<T>(
  current: T[],
  row: T,
  getRowId: (item: T) => string | number
): T[] {
  const clickedKey = getRowId(row);
  const next = current.filter(item => getRowId(item) !== clickedKey);
  if (next.length === current.length) {
    next.push(row);
  }
  return next;
}
