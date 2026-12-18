/**
 * 服务端表格配置（ListConfData）单一归一化层（Shell Protocol v1.2）。
 * 统一解析 Zan.Mvc 壳协议表格配置、动作描述、KPI 摘要卡片、列预设、页头图表与条件可选规则。
 */

export interface RowSelectableRule {
  field: string;
  equals?: any;
  notEquals?: any;
  in?: any[];
  notIn?: any[];
}

export interface ColumnPresetItem {
  key: string;
  label: string;
  fields: string[];
}

export interface HeaderChartMetricOption {
  label: string;
  valueFields: string[];
  type?: 'bar' | 'line' | 'area' | 'combo';
}

export interface HeaderChartSpec {
  title: string;
  type: 'bar' | 'line' | 'area' | 'combo';
  categoryField: string;
  valueFields: string[];
  columns?: Array<{ field: string; header?: string }>;
  data?: any[];
  metrics?: HeaderChartMetricOption[];
  height?: number;
}

export interface NormalizedTableConf {
  showPages: boolean;
  pageSize: number;
  pageSizes: string;
  rowHeight: number | undefined;
  sharedFilterFields: string[];
  TreeData: boolean;
  import: boolean;
  export: boolean;
  Local: boolean;
  innerKey: string;
  innerName: string;
  selectableWhen?: RowSelectableRule | null;
}

export interface SummaryCardItem {
  label: string;
  value: string | number;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'error' | 'info';
  suffix?: string;
  subtitle?: string;
  trend?: string;
  route?: string;
}

export interface LeftPanelSpec {
  title?: string;
  dataUrl: string;
  mode?: 'tree' | 'list';
  width?: number;
  idField?: string;
  valueField?: string;
  labelField?: string;
  parentField?: string;
  badgeField?: string;
  subtitleField?: string;
  paramField: string;
  defaultPayloadField?: string;
  searchable?: boolean;
  tools?: Record<string, any>[];
  itemActions?: Record<string, any>[];
}

export interface NormalizedTableSchema {
  pageType: string;
  conf: NormalizedTableConf | null;
  columns: any[];
  filters: any[];
  filterRight: any[];
  tools: any[];
  menuItems: any[] | Record<string, any[]>;
  tabs: any[];
  summary: SummaryCardItem[];
  columnPresets: ColumnPresetItem[];
  charts: HeaderChartSpec[];
  leftPanel: LeftPanelSpec | null;
  hiddenFields: string[];
  raw: Record<string, any>;
}

export function normalizeSummaryCards(raw: unknown): SummaryCardItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item === 'object' && (item.label || item.Label || item.title))
    .map((item: any) => ({
      label: String(item.label ?? item.Label ?? item.title ?? ''),
      value: item.value ?? item.Value ?? 0,
      tone: (item.tone ?? item.Tone ?? 'default') as SummaryCardItem['tone'],
      suffix: item.suffix ?? item.Suffix ? String(item.suffix ?? item.Suffix) : undefined,
      subtitle: item.subtitle ? String(item.subtitle) : undefined,
      trend: item.trend ? String(item.trend) : undefined,
      route: item.route ? String(item.route) : undefined
    }));
}

export function normalizeColumnPresets(raw: unknown): ColumnPresetItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item === 'object' && Array.isArray(item.fields))
    .map((item: any, idx: number) => ({
      key: String(item.key || item.name || item.label || `preset_${idx}`),
      label: String(item.label || item.name || item.title || `视图 ${idx + 1}`),
      fields: item.fields.map((f: any) => String(f)).filter(Boolean)
    }));
}

export function normalizeHeaderCharts(raw: unknown): HeaderChartSpec[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item === 'object' && (item.categoryField || item.xField))
    .map((item: any, idx: number) => {
      const rawType = String(item.type || 'line').toLowerCase();
      const type = (['bar', 'line', 'area', 'combo'].includes(rawType) ? rawType : 'line') as HeaderChartSpec['type'];
      const valueFields = Array.isArray(item.valueFields)
        ? item.valueFields.map(String)
        : Array.isArray(item.series)
          ? item.series.map((s: any) => String(typeof s === 'string' ? s : s?.field || '')).filter(Boolean)
          : [];
      return {
        title: String(item.title || `图表 ${idx + 1}`),
        type,
        categoryField: String(item.categoryField || item.xField),
        valueFields,
        columns: Array.isArray(item.columns) ? item.columns : undefined,
        data: Array.isArray(item.data) ? item.data : undefined,
        metrics: Array.isArray(item.metrics) ? item.metrics : undefined,
        height: item.height ? Number(item.height) : 220
      };
    });
}

export interface ConditionRule {
  field: string;
  equals?: any;
  notEquals?: any;
  in?: any[];
  notIn?: any[];
  exists?: boolean;
}

export function matchesRowSelectableRule(row: Record<string, any> | null | undefined, rule?: RowSelectableRule | null): boolean {
  if (!rule || !rule.field) return true;
  if (!row || typeof row !== 'object') return false;
  const val = row[rule.field];
  if (rule.equals !== undefined && String(val) !== String(rule.equals)) return false;
  if (rule.notEquals !== undefined && String(val) === String(rule.notEquals)) return false;
  if (Array.isArray(rule.in) && !rule.in.some(item => String(item) === String(val))) return false;
  if (Array.isArray(rule.notIn) && rule.notIn.some(item => String(item) === String(val))) return false;
  return true;
}

export function matchesConditionRules(
  data: Record<string, any> | null | undefined,
  rules?: ConditionRule | ConditionRule[] | null
): boolean {
  if (!rules) return true;
  const list = Array.isArray(rules) ? rules : [rules];
  if (list.length === 0) return true;
  const record = data && typeof data === 'object' ? data : {};
  return list.every(rule => {
    if (!rule || !rule.field) return true;
    const val = record[rule.field];
    if (typeof rule.exists === 'boolean') {
      const exists = val !== undefined && val !== null && val !== '';
      if (exists !== rule.exists) return false;
    }
    if ('equals' in rule && rule.equals !== undefined && String(val) !== String(rule.equals)) return false;
    if ('notEquals' in rule && rule.notEquals !== undefined && String(val) === String(rule.notEquals)) return false;
    if (Array.isArray(rule.in) && !rule.in.some(item => String(item) === String(val))) return false;
    if (Array.isArray(rule.notIn) && rule.notIn.some(item => String(item) === String(val))) return false;
    return true;
  });
}

export function normalizeTableConfResponse(rawData: any): NormalizedTableSchema {
  const data = (rawData && typeof rawData === 'object' ? rawData : {}) as Record<string, any>;
  const confData = data.Conf ?? data.conf;
  const rowHeight = Number(confData?.rowHeight ?? confData?.RowHeight);
  const rawShared = confData?.sharedFilterFields ?? confData?.SharedFilterFields ?? data.sharedFilterFields ?? data.SharedFilterFields;

  const conf: NormalizedTableConf | null = confData
    ? {
        showPages: confData.showPages !== false,
        pageSize: Number(confData.pageSize) || 20,
        pageSizes: Array.isArray(confData.pageSizes)
          ? confData.pageSizes.join(',')
          : String(confData.pageSizes || '10,20,50,100'),
        rowHeight: Number.isFinite(rowHeight) && rowHeight > 0 ? Math.max(28, rowHeight) : undefined,
        sharedFilterFields: Array.isArray(rawShared) ? rawShared.map((f: any) => String(f)).filter(Boolean) : [],
        TreeData: Boolean(confData.TreeData === 1 || confData.TreeData === true || confData.treeData === true),
        import: Boolean(confData.import),
        export: Boolean(confData.export),
        Local: Boolean(confData.Local ?? confData.local),
        innerKey: String(confData.innerKey || 'id'),
        innerName: String(confData.innerName || '名称'),
        selectableWhen: (confData.selectableWhen ?? confData.SelectableWhen ?? null) as RowSelectableRule | null
      }
    : null;

  const columns = Array.isArray(data.Columns)
    ? data.Columns
    : Array.isArray(data.columns)
      ? data.columns
      : [];

  const filters = Array.isArray(data.Filters)
    ? data.Filters
    : Array.isArray(data.filters)
      ? data.filters
      : [];

  const filterRight = Array.isArray(data.FilterRight)
    ? data.FilterRight
    : Array.isArray(data.filterRight)
      ? data.filterRight
      : [];

  const tools = Array.isArray(data.Tools)
    ? data.Tools
    : Array.isArray(data.tools)
      ? data.tools
      : [];

  const menuItems = data.MenuItems ?? data.menuItems ?? [];
  const tabs = Array.isArray(data.Tabs) ? data.Tabs : Array.isArray(data.tabs) ? data.tabs : [];
  const summary = normalizeSummaryCards(data.Summary ?? data.summary);
  const columnPresets = normalizeColumnPresets(data.ColumnPresets ?? data.columnPresets);
  const charts = normalizeHeaderCharts(data.Charts ?? data.charts);
  const rawLeft = data.LeftPanel ?? data.leftPanel;
  const leftPanel: LeftPanelSpec | null =
    rawLeft && typeof rawLeft === 'object' && rawLeft.dataUrl
      ? {
          title: rawLeft.title ? String(rawLeft.title) : undefined,
          dataUrl: String(rawLeft.dataUrl),
          mode: rawLeft.mode === 'tree' ? 'tree' : 'list',
          width: rawLeft.width ? Number(rawLeft.width) : 248,
          idField: rawLeft.idField ? String(rawLeft.idField) : 'id',
          valueField: rawLeft.valueField ? String(rawLeft.valueField) : undefined,
          labelField: rawLeft.labelField ? String(rawLeft.labelField) : 'name',
          parentField: rawLeft.parentField ? String(rawLeft.parentField) : 'parentId',
          badgeField: rawLeft.badgeField ? String(rawLeft.badgeField) : undefined,
          subtitleField: rawLeft.subtitleField ? String(rawLeft.subtitleField) : undefined,
          paramField: String(rawLeft.paramField || 'parentId'),
          defaultPayloadField: rawLeft.defaultPayloadField ? String(rawLeft.defaultPayloadField) : undefined,
          searchable: rawLeft.searchable !== false,
          tools: Array.isArray(rawLeft.tools) ? rawLeft.tools : [],
          itemActions: Array.isArray(rawLeft.itemActions) ? rawLeft.itemActions : []
        }
      : null;

  const pageType = String(data.PageType ?? data.pageType ?? 'table').trim().toLowerCase() || 'table';

  const hiddenFields = columns
    .filter((column: any) => Boolean(column?.hidden || column?.hide))
    .map((column: any) => String(column.field || column.prop || ''))
    .filter(Boolean);

  return {
    pageType,
    conf,
    columns,
    filters,
    filterRight,
    tools,
    menuItems,
    tabs,
    summary,
    columnPresets,
    charts,
    leftPanel,
    hiddenFields,
    raw: data
  };
}
