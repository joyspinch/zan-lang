import type { ColumnDef, GridColumnLayout, SortModelItem } from '@/components/zan-grid/grid';

export const actionField = '__zan_inline_actions';

// Search and presets only determine data visibility. Preserve the action column and layout metadata.
export function showDataColumns(layout: GridColumnLayout[], fields: string[]) {
  const matches = new Set(fields);
  matches.delete(actionField);
  if (!layout.some(item => matches.has(item.field))) return layout;
  return layout.map(item => item.field === actionField ? item : { ...item, hide: !matches.has(item.field) });
}

export function tableScopeKey(scope: {
  userId: number;
  tenantId: number;
  companyCode: string;
  context: Record<string, string>;
  api: string;
  table: string;
  tab: string;
}) {
  return JSON.stringify([
    scope.userId, scope.tenantId, scope.companyCode, Object.entries(scope.context).sort(),
    scope.api.split(/[?#]/, 1)[0], scope.table, scope.tab
  ]);
}

type Override = { field: string; width?: number; pinned?: 'left' | 'right' | null; hide?: boolean };
export interface TablePreferences {
  order?: string[];
  overrides?: Override[];
  sort?: SortModelItem[];
}

// Keep server defaults live. An explicit null clears a server pin, an absent key inherits it.
export function tablePreferences(columns: ColumnDef[], layout: GridColumnLayout[], sort: SortModelItem[]) {
  const defaults = new Map(columns.map(column => [column.field, column]));
  const overrides: Override[] = [];
  const result: TablePreferences = {};
  for (const item of layout) {
    const base = defaults.get(item.field);
    if (!base) continue;
    const change: Override = { field: item.field };
    if (item.width !== base.width && item.width !== undefined) change.width = item.width;
    if (item.pinned !== base.pinned) change.pinned = item.pinned ?? null;
    if (!!item.hide !== !!base.hide) change.hide = !!item.hide;
    if (Object.keys(change).length > 1) overrides.push(change);
  }
  if (layout.some((item, i) => columns[i]?.field !== item.field)) result.order = layout.map(item => item.field);
  if (overrides.length) result.overrides = overrides;
  if (sort.length) result.sort = sort.map(({ field, sort }) => ({ field, sort }));
  return result;
}

export function restoreTablePreferences(columns: ColumnDef[], raw: unknown) {
  const data = raw as TablePreferences | null;
  const defaults = new Map(columns.map(column => [column.field, column]));
  const changes = new Map<string, Override>();
  if (Array.isArray(data?.overrides)) {
    for (const item of data.overrides) {
      if (defaults.has(item?.field)) changes.set(item.field, item);
    }
  }
  const order = new Set(Array.isArray(data?.order) ? data.order.filter(field => defaults.has(field)) : []);
  // Newly introduced fields keep their server positions even after a custom reorder.
  const fields = order.values();
  const layout = columns.map(column => {
    const field = order.has(column.field) ? fields.next().value ?? column.field : column.field;
    const base = defaults.get(field)!;
    const entry: GridColumnLayout = { field, width: base.width, pinned: base.pinned, hide: !!base.hide };
    const change = changes.get(field);
    if (!change) return entry;
    const { width, pinned, hide } = change;
    if (typeof width === 'number' && Number.isInteger(width) && width >= 60 && width <= 4096) entry.width = width;
    if (pinned === null || pinned === 'left' || pinned === 'right') entry.pinned = pinned ?? undefined;
    if (typeof hide === 'boolean') entry.hide = hide;
    return entry;
  });
  if (!layout.some(item => !item.hide && item.field !== actionField)) {
    const fallback = layout.find(item => item.field !== actionField && !defaults.get(item.field)?.hide);
    if (fallback) fallback.hide = false;
  }
  const sort: SortModelItem[] = [];
  const seen = new Set<string>();
  if (Array.isArray(data?.sort)) {
    for (const item of data.sort) {
      const column = defaults.get(item?.field);
      if (!column || column.sortable === false || seen.has(item.field)) continue;
      if (item.sort !== 'asc' && item.sort !== 'desc') continue;
      seen.add(item.field);
      sort.push({ field: item.field, sort: item.sort });
    }
  }
  return { layout, sort };
}
