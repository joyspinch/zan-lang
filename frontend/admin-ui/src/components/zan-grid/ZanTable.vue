<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch
} from 'vue';
import {
  NAlert,
  NButton,
  NCheckbox,
  NCheckboxGroup,
  NDropdown,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NPagination,
  NPopover,
  NRadioButton,
  NRadioGroup,
  NSkeleton,
  NTag
} from 'naive-ui';
import { useElementSize } from '@vueuse/core';
import type { CellRendererParams, ColumnDef, GridApi, GridColumnLayout, GridContextMenuContext, SortModelItem } from 'zan-grid';
import { Grid } from 'zan-grid';
import '@/styles/css/zan-grid.css';
import { fieldAsync, getListAsync, listConfAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { useAuthStore } from '@/store/modules/auth';
import {
  getCurrentAccountKey, getScopedLocalStorageItem, removeScopedLocalStorageItem, setScopedLocalStorageItem
} from '@/utils/account';
import { actionField, restoreTablePreferences, showDataColumns, tablePreferences, tableScopeKey, type TablePreferences } from './table-preferences';
import { useThemeStore } from '@/store/modules/theme';
import { useDictStore } from '@/store/modules/dict';
import { useShellStore } from '@/store/modules/shell';
import { resolveContextChartCandidate as resolveGridContextChartCandidate } from './chart-adapter';
import { useLayerScope } from './layer-helper';
import {
  normalizeHeaderCharts,
  normalizeSummaryCards,
  normalizeTableConfResponse,
  type ColumnPresetItem,
  type HeaderChartSpec,
  type LeftPanelSpec,
  type RowSelectableRule,
  type SummaryCardItem
} from './protocol-normalizer';
import {
  LegacyIconCellEditor,
  LegacySelectCellEditor,
  normalizeLegacyOptions,
  resolveLegacyEditorConfig
} from './legacy-column-compat';
import {
  ActionButtonsCell,
  DictCell,
  IconCell,
  ImageCell,
  InlineRowActionsCell,
  MediaInfoCell,
  ProgressCell,
  SwitchCell,
  TagCell
} from './cells';
import {
  formatCellValue,
  getButtonType,
  inferColumnValueTypeFromSample,
  resolveColumnAggFormula,
  resolveColumnAggFunc,
  resolveColumnComponentType,
  resolveColumnValueType
} from './column-helpers';
import {
  SERVER_MENU_ACTION_KEY_PREFIX,
  getServerMenuAction,
  getServerMenuChildren,
  isServerMenuSeparator,
  resolveServerMenuRowRequirement,
  useZanContextMenu
} from './composables/useZanContextMenu';
import {
  getFilterPlaceholder,
  getFormComponent,
  isInstantFilterType,
  useZanFilterBar
} from './composables/useZanFilterBar';
import { changedFields, createPageQuery } from './page-query';
import { usePageActivity } from './composables/useVisiblePage';
import { useZanActionDispatcher } from './composables/useZanActionDispatcher';
import type { ZanTableFilterStrategyProvider } from './filter-strategy-storage';
import { cloneFilterStrategyState, defaultFilterStrategyProvider } from './filter-strategy-storage';

const HeaderChartStrip = defineAsyncComponent(() => import('./HeaderChartStrip.vue'));
const LeftMasterPanel = defineAsyncComponent(() => import('./LeftMasterPanel.vue'));
const FilterStrategyContent = defineAsyncComponent(() => import('./forms/FilterStrategyContent.vue'));
const GridChartContent = defineAsyncComponent(() => import('./forms/GridChartContent.vue'));

interface Props {
  tableName?: string;
  apiObj?: string;
  tab?: string;
  tableParams?: Record<string, any>;
  prefetchedConf?: Record<string, any> | null;
  filterStrategyProvider?: ZanTableFilterStrategyProvider;
  embedded?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  tableName: '',
  apiObj: '',
  tab: '',
  tableParams: () => ({}),
  prefetchedConf: null,
  filterStrategyProvider: undefined,
  embedded: false
});

const emit = defineEmits<{
  dataChange: [res: any, tableData: any[]];
  dataReload: [tableData: any[]];
}>();

const authStore = useAuthStore();
const dictStore = useDictStore();
const shellStore = useShellStore();
const { openNaiveLayer } = useLayerScope();

const LegacySelectEditor = markRaw(LegacySelectCellEditor);
const LegacyIconEditor = markRaw(LegacyIconCellEditor);

const gridRef = ref<GridApi | null>(null);
const formRef = ref<any>(null);
const tableMainRef = ref<HTMLElement | null>(null);
const pageRef = ref<HTMLElement | null>(null);
const { width: pageWidth } = useElementSize(pageRef);
const narrowPanel = computed(() => pageWidth.value < 840);

const loading = ref(false);
const rows = shallowRef<any[]>([]);
const inferredColumnTypes = shallowRef<Record<string, ColumnDef['type']>>({});
const total = ref(0);
const currentPage = ref(1);
const searchExpanded = ref(false);
const listError = ref('');
const filteredResult = ref(false);
const pending = ref(false);
const { width: tableWidth, height: tableHeight } = useElementSize(tableMainRef);
const compact = computed(() => tableWidth.value < 700);
const visibleFilterCount = computed(() => compact.value ? 1 : tableWidth.value < 1040 ? 2 : 3);
const tabs = ref<any[]>([]);
const tabMode = ref<'pages' | 'tags'>('tags');
const activeApiObj = ref('');
const activePageTab = ref('');
const tools = ref<any[]>([]);
const menuItems = ref<any[] | Record<string, any[]>>([]);
const summaryCards = ref<SummaryCardItem[]>([]);
const columnPresets = ref<ColumnPresetItem[]>([]);
const columnSearch = ref('');
const preferences = shallowRef<TablePreferences>({});
const layoutScope = ref('');
const layoutSaved = ref(true);
let accountKey = '';
const memoryScope = `temporary-${Date.now()}-${Math.random()}`;
const headerCharts = ref<HeaderChartSpec[]>([]);
let configuredSummary: SummaryCardItem[] = [];
let configuredCharts: HeaderChartSpec[] = [];
const formItems = ref<any[]>([]);
const rightFormItems = ref<any[]>([]);
const columnConfigs = ref<any[]>([]);
const defaultHiddenFields = shallowRef(new Set<string>());
const leftPanel = ref<LeftPanelSpec | null>(null);
const leftPanelRef = ref<InstanceType<typeof LeftMasterPanel> | null>(null);
const leftPanelSelectedValue = ref<string | number | null>(null);
const columnPopoverVisible = ref(false);

const params = reactive<Record<string, any>>({});
const conf = reactive({
  showPages: true,
  pageSize: 20,
  pageSizes: '10,20,50,100',
  rowHeight: undefined as number | undefined,
  sharedFilterFields: [] as string[],
  TreeData: false,
  Local: false,
  import: false,
  export: false,
  innerKey: 'id',
  innerName: '标题',
  selectableWhen: null as RowSelectableRule | null
});

type ListQuery = { apiObj: string; data: Record<string, any> };
const listQuery = createPageQuery<ListQuery>();
let interruptedQuery: ListQuery | undefined;
let displayedKey = '';
const refreshError = ref('');
const ignoredUpdates = new Set<string>();
let confAbortController: AbortController | null = null;
let navSeq = 0;
const isPageActive = usePageActivity();
let pendingContextRefresh = false;

const pageSizesArray = computed(() =>
  String(conf.pageSizes || '10,20,50,100')
    .split(',')
    .map(item => Number(item))
    .filter(item => !Number.isNaN(item))
);

const themeStore = useThemeStore();
const gridHeight = computed(() => tableHeight.value ? `${Math.floor(tableHeight.value)}px` : '100%');
const moreFilters = computed(() => formItems.value.slice(visibleFilterCount.value));
const hiddenFilterNames = computed(() => moreFilters.value.filter(item => {
  const value = params[item.Field || item.field];
  return Array.isArray(value) ? value.length > 0 : value != null && value !== '';
}).map(item => item.Name || item.label || item.Field || item.field));

const isPageTabs = computed(() => tabMode.value === 'pages');
const activeTabKey = computed(() => (isPageTabs.value ? activePageTab.value : String(params.tab || '')));

const appendApiPath = (base: string, path: string) => resolveCrudActionUrl(base, path);

const splitApiObj = (apiObj: string) => {
  const source = String(apiObj || '').trim();
  const hashIndex = source.indexOf('#');
  const beforeHash = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hash = hashIndex >= 0 ? source.slice(hashIndex) : '';
  const queryIndex = beforeHash.indexOf('?');

  return {
    path: queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash,
    query: queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '',
    hash
  };
};

const getCurrentApiRoot = () => props.apiObj;

const replaceApiController = (apiObj: string, controllerName: string) => {
  const { path, query, hash } = splitApiObj(apiObj);
  const segments = path
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean);

  if (segments.length === 0) return '';

  segments[segments.length - 1] = String(controllerName || '').trim();
  const nextPath = `/${segments.join('/')}`;
  return `${nextPath}${query ? `?${query}` : ''}${hash}`;
};

const getTabIndex = (tab: any) =>
  String(tab?.Index ?? tab?.index ?? tab?.Value ?? tab?.value ?? '').trim();

const getTabField = (tab: any) =>
  String(tab?.Field ?? tab?.field ?? '').trim() || 'tab';

const activeTabField = computed(() => {
  if (tabs.value.length === 0) return 'tab';
  return getTabField(tabs.value[0]);
});

const activeFilterTabValue = computed(() => String(params[activeTabField.value] ?? params.tab ?? ''));

const handleFilterTabChange = (val: string) => {
  const matched = tabs.value.find(item => getTabIndex(item) === val);
  const field = matched ? getTabField(matched) : activeTabField.value;
  params[field] = val;
  if (field !== 'tab') {
    params.tab = val;
  }
  currentPage.value = 1;
  refresh();
};

const resolveTabMode = (data: any): 'pages' | 'tags' => {
  const mode = String(
    data?.Conf?.tabMode ||
      data?.Conf?.TabMode ||
      data?.Conf?.tabsMode ||
      data?.Conf?.TabsMode ||
      data?.tabMode ||
      data?.TabMode ||
      ''
  ).toLowerCase();

  if (['1', 'page', 'pages', 'tab', 'tabs', 'view', 'views'].includes(mode)) {
    return 'pages';
  }

  if (['0', 'tag', 'tags', 'param', 'params', 'query', 'filter'].includes(mode)) {
    return 'tags';
  }

  return Array.isArray(data?.Tabs) && data.Tabs.length > 0 && (!Array.isArray(data?.Columns) || data.Columns.length === 0)
    ? 'pages'
    : 'tags';
};

const fallbackRowIds = new WeakMap<object, string>();
let nextFallbackRowId = 1;

const resolveRowKey = (row: any, key: string) => {
  const rowId = row?.[key] ?? row?.id ?? row?.ID;
  if (rowId !== undefined && rowId !== null && rowId !== '') return rowId;
  if (row && typeof row === 'object') {
    let assigned = fallbackRowIds.get(row);
    if (!assigned) {
      assigned = `__row_${nextFallbackRowId++}`;
      fallbackRowIds.set(row, assigned);
    }
    return assigned;
  }
  return String(row ?? '');
};
const gridRowId = computed(() => {
  const key = conf.innerKey;
  return (row: any) => resolveRowKey(row, key);
});
const getRowId = (row: any) => gridRowId.value(row);

const selectedRowCount = ref(0);

const syncRows = (list: any[]) => {
  const nextList = Array.isArray(list) ? list : [];
  rows.value = nextList;
  updateInferredColumnTypes(nextList);
  selectedRowCount.value = 0;
};

const handleSelectionChange = (selectedRows: any[]) => {
  selectedRowCount.value = Array.isArray(selectedRows) ? selectedRows.length : 0;
};

const handleCellClick = (matchedRow: any, _column: ColumnDef, event: MouseEvent) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest('button, a, input, select, textarea, .n-switch, .n-checkbox, .is-editing-cell')) return;
  if (event.ctrlKey || event.metaKey) {
    const current = getSelection();
    const clickedKey = String(getRowId(matchedRow));
    const exists = current.some(item => String(getRowId(item)) === clickedKey);
    const next = exists
      ? current.filter(item => String(getRowId(item)) !== clickedKey)
      : [...current, matchedRow];
    gridRef.value?.setSelectedRows(next);
    return;
  }
  gridRef.value?.setSelectedRows([matchedRow]);
};

const handleGridCaptureDblClick = (event: MouseEvent) => {
  const target = event?.target as HTMLElement | null;
  if (!target) return;
  if (target.closest('button, a, input, select, textarea, .n-switch, .n-checkbox')) {
    return;
  }
  const td = target.closest('tbody td[data-row-id]') as HTMLElement | null;
  if (!td) return;
  if (td.classList.contains('is-selection-cell') || td.classList.contains('is-editing-cell')) {
    return;
  }
  // Do not hijack inline-editable cells
  const fieldName = td.getAttribute('data-field') || '';
  if (fieldName) {
    const colCfg = columnConfigs.value.find((c: any) => (c.field || c.prop) === fieldName);
    if (colCfg?.editable) return;
  }
  const defaultAction = defaultRowDblClickAction.value;
  if (!defaultAction) return;
  const rowId = td.getAttribute('data-row-id');
  const sourceIdxRaw = td.getAttribute('data-source-index');
  const sourceIdx = sourceIdxRaw !== null ? Number(sourceIdxRaw) : -1;
  const candidate = rows.value[sourceIdx];
  const matchedRow = candidate && String(getRowId(candidate)) === rowId
    ? candidate
    : rows.value.find(item => String(getRowId(item)) === rowId) ?? candidate;
  if (!matchedRow) return;
  openActionLayer(String(defaultAction.Action || defaultAction.action || ''), defaultAction, [matchedRow]);
};

const isToolNeedRow = (item: any) => {
  const layerConfig = item?.LayerConfig || item?.layerConfig || {};
  return (
    item?.needRow === true ||
    item?.NeedRow === true ||
    resolveServerMenuRowRequirement(item) ||
    layerConfig.NeedRow === true ||
    layerConfig.needRow === true
  );
};

const isToolDisabled = (item: any) => isToolNeedRow(item) && selectedRowCount.value === 0;

// Collect unique row-level actions for the auto-synthesized right pinned "操作" column
const autoRowActions = computed<any[]>(() => {
  const seen = new Set<string>();
  const collected: any[] = [];
  const skipNames = new Set(['刷新', '全选', '-']);
  const skipActions = new Set(['refresh', 'selectall']);

  const pushCandidate = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const name = String(item.Name || item.name || '').trim();
    const action = String(item.Action || item.action || '').trim();
    if (!name || skipNames.has(name) || skipActions.has(action.toLowerCase())) return;
    if (item.Tabs && Array.isArray(item.Tabs) && item.Tabs.length > 0 && !item.Tabs.includes(activeTabKey.value)) {
      return;
    }
    const mode = String(item.LayerConfig?.mode || item.layerConfig?.mode || '').toLowerCase();
    if (mode === 'download') return;
    const dedupeKey = `${action.toLowerCase()}::${name}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    collected.push(item);
  };

  // 1) Row-level tools (NeedRow=true)
  for (const t of tools.value || []) {
    if (isToolNeedRow(t)) pushCandidate(t);
  }
  // 2) Server context menu items (e.g. 查看详情, 编辑, 删除)
  for (const m of getCurrentServerMenuItems()) {
    if (m && !isServerMenuSeparator(m) && getServerMenuChildren(m).length === 0) {
      pushCandidate(m);
    }
  }

  const rankOf = (item: any) => {
    const name = String(item.Name || item.name || '');
    const mode = String(item.LayerConfig?.mode || item.layerConfig?.mode || '').toLowerCase();
    if (/^编辑|修改/.test(name)) return 10;
    if (mode === 'detail' || /详情/.test(name)) return 20;
    if (/权限|角色|执行|日志|历史|范围/.test(name)) return 30;
    if (/启用|禁用|重置|下线/.test(name)) return 40;
    if (/移出|删除|移除/.test(name)) return 90;
    return 50;
  };

  return collected.sort((a, b) => rankOf(a) - rankOf(b));
});

const defaultRowDblClickAction = computed<any | null>(() => {
  const list = autoRowActions.value;
  if (list.length === 0) return null;
  const editAct = list.find(it => /^编辑|修改/.test(String(it.Name || it.name || '')));
  if (editAct) return editAct;
  const detailAct = list.find(
    it =>
      String(it.LayerConfig?.mode || it.layerConfig?.mode || '').toLowerCase() === 'detail' ||
      /详情/.test(String(it.Name || it.name || ''))
  );
  return detailAct || null;
});

const visibleToolbarTools = computed<any[]>(() =>
  (tools.value || []).filter(item => !item.Tabs || item.Tabs.length === 0 || item.Tabs.includes(activeTabKey.value))
);

// Keep row commands reachable in the overflow menu until a selection makes them relevant.
const primaryToolbarTools = computed(() => {
  const tools = visibleToolbarTools.value;
  const general = tools.filter(item => !isToolNeedRow(item));
  const selected = selectedRowCount.value ? tools.filter(isToolNeedRow) : [];
  return [...selected, ...general].slice(0, compact.value ? 2 : 4);
});

function clearSelection() {
  gridRef.value?.setSelectedRows([]);
  selectedRowCount.value = 0;
}

const overflowToolbarTools = computed<any[]>(() => {
  const primarySet = new Set(primaryToolbarTools.value);
  return visibleToolbarTools.value.filter(it => !primarySet.has(it));
});

const overflowToolbarDropdownOptions = computed(() =>
  overflowToolbarTools.value.map((item, idx) => ({
    key: String(idx),
    label: item.Name || item.Action || `操作${idx + 1}`,
    disabled: isToolDisabled(item)
  }))
);

const handleOverflowToolbarSelect = (key: string | number) => {
  const item = overflowToolbarTools.value[Number(key)];
  if (!item || isToolDisabled(item)) return;
  openActionLayer(item.Action, item);
};

function queryList(event?: KeyboardEvent) {
  if (event?.isComposing || event?.keyCode === 229) return;
  currentPage.value = 1;
  getData();
}

function filterControlValue(item: any) {
  const value = params[item.Field || item.field];
  if (value != null) return value;
  // Keep cleared controls controlled without adding empty values to the submitted query.
  switch (String(item.Type || item.type).toLowerCase()) {
    case 'transfer':
    case 'checkboxgroup': return [];
    case 'slider': return item.props?.range ? [item.min ?? 0, item.max ?? 100] : item.min ?? 0;
    case 'rate': return 0;
    case 'switch':
    case 'bool':
    case 'boolean': return item.uncheckedValue ?? false;
    default: return null;
  }
}

function handleFilterFieldChange(item: any, value: unknown) {
  params[item.Field || item.field] = value;
  if (isInstantFilterType(item.Type || item.type)) queryList();
}

function handleFilterInputClear(item: any) {
  if (!isInstantFilterType(item.Type || item.type)) nextTick(() => queryList());
}

const getSelection = () => gridRef.value?.getSelectedRows() || [];
const resolvedFilterStrategyProvider = computed(() => props.filterStrategyProvider || defaultFilterStrategyProvider);
const filterStrategyTableKey = computed(() => {
  if (resolvedFilterStrategyProvider.value === defaultFilterStrategyProvider) {
    return JSON.stringify([accountKey || memoryScope, layoutScope.value, activeTabKey.value]);
  }
  // External providers own their namespace and retain the existing table key contract.
  return [
    String(getCurrentApiRoot() || 'unknown-api'),
    String(props.tableName || 'zan-table'),
    String(props.tab || activeTabKey.value || 'default-tab')
  ].join('::');
});

const getCurrentFilterStrategyState = () => {
  const gridState = gridRef.value?.getState();
  return cloneFilterStrategyState({
    filterModel: gridState?.filterModel || [],
    advancedFilterModel: gridState?.advancedFilterModel || null
  });
};

const resolveContextChartCandidate = (context?: GridContextMenuContext | null) =>
  resolveGridContextChartCandidate(gridRef.value, context);

const openFilterStrategyLayer = () => {
  const tableKey = filterStrategyTableKey.value;
  openNaiveLayer({
    title: '过滤策略',
    component: FilterStrategyContent,
    componentProps: {
      provider: resolvedFilterStrategyProvider.value,
      tableKey,
      currentState: getCurrentFilterStrategyState(),
      onApplyState: (state: any) => {
        if (tableKey !== filterStrategyTableKey.value) return;
        gridRef.value?.setFilterModel(state?.filterModel || []);
        gridRef.value?.setAdvancedFilterModel(state?.advancedFilterModel || null);
      }
    },
    area: ['880px', '620px'],
    maxmin: true,
    resize: true,
    shade: true,
    closeBtn: true,
    onErrorContext: { action: 'FilterStrategy' }
  });
};

const openContextChartLayer = (context?: GridContextMenuContext | null) => {
  const candidate = resolveContextChartCandidate(context);
  if (!candidate) {
    window.$message?.warning('当前上下文没有可用图表数据');
    return;
  }

  openNaiveLayer({
    title: '数据图表',
    component: GridChartContent,
    componentProps: {
      candidate,
      title: `${props.tableName || '列表'} 图表`
    },
    area: ['980px', '720px'],
    maxmin: true,
    resize: true,
    shade: true,
    closeBtn: true,
    onErrorContext: { action: 'ContextChart' }
  });
};

const resetQueryParams = () => {
  formRef.value?.restoreValidation?.();
  Object.keys(params).forEach(key => {
    params[key] = undefined;
  });
};

const { getCurrentServerMenuItems, getContextActionRows, findServerMenuItemByKey, buildContextMenuItems } =
  useZanContextMenu({
    menuItems,
    activeTabKey,
    rows,
    loading,
    getRowId,
    getSelection,
    getCurrentFilterStrategyState,
    resolveContextChartCandidate
  });

const { initFormItemOptions, clearOptionsCache, getComponentProps } = useZanFilterBar({
  formItems,
  rightFormItems,
  isLocal: () => conf.Local
});

const updateInferredColumnTypes = (list: any[]) => {
  if (!list.length || columnConfigs.value.length === 0) return;
  const current = inferredColumnTypes.value;
  let next: Record<string, ColumnDef['type']> | null = null;

  for (const col of columnConfigs.value) {
    const field = String(col?.field || col?.prop || '');
    if (!field || field in current) continue;
    const inferred = inferColumnValueTypeFromSample(list, field);
    if (inferred) {
      if (!next) next = { ...current };
      next[field] = inferred;
    }
  }

  if (next) {
    inferredColumnTypes.value = next;
  }
};

const { openActionLayer } = useZanActionDispatcher({
  openNaiveLayer,
  getSelection,
  getActiveApiObj: () => activeApiObj.value || props.apiObj,
  getCurrentApiRoot,
  replaceApiController,
  getContextParams: () => shellStore.contextParams,
  params,
  getPropTab: () => props.tab,
  conf,
  columnConfigs,
  leftPanel,
  leftPanelSelectedValue,
  async refreshAfterAction() {
    const panel = leftPanelRef.value;
    if (!panel) return getData(true);
    // A successful panel reload selects the current category and requests its rows once.
    await panel.refresh();
    if (panel === leftPanelRef.value && panel.failed) return getData(true);
  },
  onSwitchTab: (targetTab: string, nextParams: Record<string, any>) => {
    if (isPageTabs.value) {
      void switchPageTab(targetTab, nextParams);
    } else {
      Object.entries(nextParams || {}).forEach(([k, v]) => {
        params[k] = v;
      });
      handleFilterTabChange(targetTab);
    }
  }
});

const handleToolAction = (button: any, row: any) => {
  openActionLayer(button.Action, button, [row]);
};

const handleSwitchChange = async (row: any, field: string, value: number) => {
  const rowId = String(getRowId(row));
  const updateKey = `${rowId}:${field}`;
  ignoredUpdates.add(updateKey);
  gridRef.value?.updateRow(rowId, { [field]: value });

  try {
    const res = await fieldAsync(conf.Local, activeApiObj.value || props.apiObj, {
      data: row,
      field,
      value,
      tab: params.tab
    });
    if (res?.error) {
      throw res.error;
    }
    window.$message?.success('修改成功');
  } catch (error) {
    ignoredUpdates.delete(updateKey);
    console.error('字段更新失败:', error);
    window.$message?.error('修改失败');
    gridRef.value?.updateRow(rowId, { [field]: row[field] });
  }
};

const currentPageOffset = computed(() => {
  if (!conf.showPages) return 0;
  return Math.max(0, (currentPage.value - 1) * conf.pageSize);
});

const buildColumns = computed<ColumnDef[]>(() => {
  const dynamicColumns = columnConfigs.value
    .map((column: any) => {
      const field = column.field || column.prop;
      const type = resolveColumnComponentType(column);
      const valueType = resolveColumnValueType(column, field, inferredColumnTypes.value);
      const aggFunc = resolveColumnAggFunc(column);
      const dictKey = column.context?.dict || column.DictKey || column.dictKey;
      const dictOptions = dictKey ? dictStore.getDictConfig(dictKey) : [];
      const legacyEditor = resolveLegacyEditorConfig(
        column,
        dictOptions.map(option => ({
          label: option.label,
          value: option.value
        }))
      );
      const columnDef: ColumnDef = {
        field,
        header: column.headerName || column.label || field,
        width: column.width || (column.flex ? Math.max(120, Number(column.flex) * 120) : 140),
        pinned: column.pinned,
        hide: defaultHiddenFields.value.has(field),
        sortable: column.sortable !== false,
        filterable: column.filter !== '' && column.filter !== false,
        editable: Boolean(column.editable) && !['button', 'image', 'media-info', 'media', 'tag', 'tags', 'progress', 'switch', 'boolean', 'bool'].includes(type),
        type: valueType,
        sparkline: column.sparkline,
        conditionalFormat: column.conditionalFormat,
        aggFunc,
        aggFormula: resolveColumnAggFormula(column, aggFunc),
        formatter: (_value: any, row: any) => formatCellValue(column, row)
      };

      if (type === 'button') {
        columnDef.pinned = 'left';
        columnDef.sortable = false;
        columnDef.filterable = false;
        columnDef.cellRenderer = ActionButtonsCell;
        columnDef.cellRendererProps = ({ row }: CellRendererParams) => ({
          buttons: column.context?.data || [],
          row,
          onAction: handleToolAction
        });
      } else if (type === 'dict') {
        const inlineOptions = normalizeLegacyOptions(
          column.options || column.Options || column.context?.options || column.context?.data
        );
        columnDef.cellRenderer = DictCell;
        columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({
          value,
          dictKey: dictKey || (inlineOptions.length === 0 ? 'Status' : ''),
          options: inlineOptions
        });
      } else if (type === 'media-info' || type === 'media') {
        const imageField = String(column.imageField || column.context?.imageField || 'imageUrl');
        const subtitleField = String(column.subtitleField || column.context?.subtitleField || '');
        const badgeField = String(column.badgeField || column.context?.badgeField || '');
        const badgeTypeField = String(column.badgeTypeField || column.context?.badgeTypeField || '');
        columnDef.sortable = false;
        columnDef.cellRenderer = MediaInfoCell;
        columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
          row,
          title: String(value ?? row?.[field] ?? '-'),
          subtitle: subtitleField ? String(row?.[subtitleField] ?? '') : '',
          image: imageField ? String(row?.[imageField] ?? '') : '',
          badge: badgeField ? String(row?.[badgeField] ?? '') : '',
          badgeType: (badgeTypeField && row?.[badgeTypeField]) || column.badgeType || 'info'
        });
      } else if (type === 'tag' || type === 'tags') {
        const extraField = String(column.extraField || column.context?.extraField || '');
        const typeField = String(column.typeField || column.context?.typeField || '');
        const typeMap = (column.typeMap || column.context?.typeMap || {}) as Record<string, any>;
        columnDef.cellRenderer = TagCell;
        columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => {
          const text = value === undefined || value === null ? '-' : String(value);
          const mappedType = typeField && row?.[typeField] ? row[typeField] : typeMap[text] || column.tagType || 'default';
          return {
            text,
            type: mappedType,
            extraText: extraField && row?.[extraField] !== undefined ? String(row[extraField]) : ''
          };
        };
      } else if (type === 'progress') {
        const statusField = String(column.statusField || column.context?.statusField || '');
        columnDef.cellRenderer = ProgressCell;
        columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
          value,
          status: (statusField && row?.[statusField]) || column.progressStatus || 'info'
        });
      } else if (['switch', 'boolean', 'bool'].includes(type)) {
        const disabledField = String(column.disabledField || column.DisabledField || '').trim();
        columnDef.sortable = false;
        columnDef.filterable = false;
        columnDef.cellRenderer = SwitchCell;
        columnDef.cellRendererProps = ({ value, row }: CellRendererParams) => ({
          value,
          row,
          field,
          disabled: Boolean(column.disabled || (disabledField && row?.[disabledField])),
          onChange: handleSwitchChange
        });
      } else if (type === 'image') {
        columnDef.sortable = false;
        columnDef.filterable = false;
        columnDef.cellRenderer = ImageCell;
        columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({ value });
      } else if (type === 'icon' || String(field || '').toLowerCase() === 'icon') {
        columnDef.sortable = false;
        columnDef.filterable = false;
        columnDef.width = Math.max(Number(column.width || 0), 168);
        columnDef.cellRenderer = IconCell;
        columnDef.cellRendererProps = ({ value }: CellRendererParams) => ({ value });
      }

      if (legacyEditor?.kind === 'icon') {
        columnDef.cellEditor = LegacyIconEditor;
      } else if (legacyEditor?.kind === 'select') {
        columnDef.cellEditor = LegacySelectEditor;
        columnDef.cellEditorProps = {
          options:
            legacyEditor.options && legacyEditor.options.length > 0
              ? legacyEditor.options
              : normalizeLegacyOptions(column.options || column.Options || column.context?.options || column.context?.data),
          multiple: legacyEditor.multiple === true
        };
      }

      return columnDef;
    });

  const hasExplicitActionCol = dynamicColumns.some(col => col.cellRenderer === ActionButtonsCell);
  if (!hasExplicitActionCol && autoRowActions.value.length > 0) {
    const actionList = autoRowActions.value;
    const primaryButtons = actionList.slice(0, 2);
    const estimateLabelPx = (label: string) => {
      let px = 8;
      for (const ch of label) {
        px += /[\u4e00-\u9fa5]/.test(ch) ? 12.5 : 7.2;
      }
      return px;
    };
    const primaryWidth = primaryButtons.reduce(
      (sum, btn) => sum + estimateLabelPx(String(btn?.Name || btn?.name || btn?.Action || '操作')),
      0
    );
    const overflowWidth = actionList.length > 2 ? 52 : 0;
    const gapsWidth = Math.max(0, primaryButtons.length + (actionList.length > 2 ? 1 : 0) - 1) * 8;
    const actionColWidth = Math.max(92, Math.min(280, Math.ceil(primaryWidth + overflowWidth + gapsWidth + 28)));
    dynamicColumns.push({
      field: actionField,
      header: '操作',
      width: actionColWidth,
      pinned: 'right',
      sortable: false,
      filterable: false,
      editable: false,
      cellRenderer: InlineRowActionsCell,
      cellRendererProps: ({ row }: CellRendererParams) => ({
        actions: actionList,
        row,
        onAction: handleToolAction
      })
    });
  }

  return dynamicColumns;
});

const view = computed(() => restoreTablePreferences(buildColumns.value, preferences.value));
const columnLabels = computed(() => new Map(buildColumns.value.map(column => [column.field, column.header || column.field])));
const columnOptions = computed(() => {
  const search = columnSearch.value.trim().toLowerCase();
  return view.value.layout.map(({ field, pinned }) => ({ field, pinned, label: columnLabels.value.get(field) || field }))
    .filter(item => !search || `${item.label} ${item.field}`.toLowerCase().includes(search));
});
const matchingDataFields = computed(() => columnOptions.value.map(item => item.field).filter(field => field !== actionField));
const visibleFields = computed(() => view.value.layout.filter(item => !item.hide).map(item => item.field));
const visibleDataFields = computed(() => visibleFields.value.filter(field => field !== actionField));
const lastVisibleField = computed(() => visibleDataFields.value.length === 1 ? visibleDataFields.value[0] : undefined);
const activeColumnPreset = computed(() => {
  const visible = new Set(visibleDataFields.value);
  return columnPresets.value.find(preset => preset.fields.length === visible.size && preset.fields.every(f => visible.has(f)))?.key;
});

function loadPreferences(api: string) {
  accountKey = '';
  const userId = authStore.userInfo.UserID;
  layoutScope.value = `grid:v1:${tableScopeKey({
    userId, tenantId: shellStore.tenantId, companyCode: shellStore.companyCode,
    context: shellStore.contextParams, api, table: props.tableName, tab: props.tab
  })}`;
  preferences.value = {};
  try {
    if (userId) accountKey = getCurrentAccountKey();
    if (accountKey) {
      const stored = getScopedLocalStorageItem(layoutScope.value, accountKey);
      const restored = restoreTablePreferences(buildColumns.value, stored);
      preferences.value = tablePreferences(buildColumns.value, restored.layout, restored.sort);
    }
    layoutSaved.value = !!accountKey;
  } catch {
    layoutSaved.value = false;
  }
  syncServerSort(view.value.sort);
  columnPopoverVisible.value = false;
}

function savePreferences(next: TablePreferences) {
  preferences.value = next;
  if (!accountKey) return;
  try {
    if (Object.keys(next).length) setScopedLocalStorageItem(layoutScope.value, next, accountKey);
    else removeScopedLocalStorageItem(layoutScope.value, accountKey);
    layoutSaved.value = true;
  } catch {
    layoutSaved.value = false;
  }
}

function handleLayoutChange(layout: GridColumnLayout[]) {
  savePreferences(tablePreferences(buildColumns.value, layout, view.value.sort));
}

function setVisibleColumns(values: (string | number)[]) {
  const visible = new Set(values);
  handleLayoutChange(view.value.layout.map(item => ({ ...item, hide: !visible.has(item.field) })));
}

function pinColumn(field: string, event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const pinned = value === 'left' || value === 'right' ? value : undefined;
  handleLayoutChange(view.value.layout.map(item => item.field === field ? { ...item, pinned } : item));
}

function resetLayout() {
  const sorted = view.value.sort.length > 0;
  savePreferences({});
  columnSearch.value = '';
  if (!sorted) return;
  gridRef.value?.applyState({ sortModel: [] });
  syncServerSort([]);
  if (conf.showPages) {
    currentPage.value = 1;
    getData();
  }
}

watch(columnPopoverVisible, open => { if (!open) columnSearch.value = ''; });
watch(gridRef, grid => {
  if (grid && view.value.sort.length) grid.applyState({ sortModel: view.value.sort });
}, { flush: 'post' });

let loadingDelayTimer: ReturnType<typeof setTimeout> | null = null;
const clearLoadingDelayTimer = () => {
  if (loadingDelayTimer !== null) {
    clearTimeout(loadingDelayTimer);
    loadingDelayTimer = null;
  }
};

function cancelListRead() {
  clearLoadingDelayTimer();
  pending.value = false;
  loading.value = false;
  return listQuery.cancel();
}

function getData(force = false) {
  const apiObj = activeApiObj.value || props.apiObj;
  if (!apiObj || isUnmounted) return;
  if (leftPanel.value && leftPanelSelectedValue.value == null) return;
  const data: Record<string, any> = {
    ...shellStore.contextParams,
    page: currentPage.value,
    pageSize: conf.pageSize,
    ...params,
    ...props.tableParams
  };
  for (const [key, value] of Object.entries(data)) {
    if (value === 'NaN') data[key] = undefined;
    else if (Array.isArray(value)) data[key] = value.join(',');
  }
  return readPage({ apiObj, data }, force);
}

async function readPage(input: ListQuery, force = false) {
  if (!isPageActive.value) {
    interruptedQuery = input;
    return;
  }
  const read = listQuery.start(input, force);
  if (!read) return;
  pending.value = true;
  clearLoadingDelayTimer();
  loadingDelayTimer = setTimeout(() => {
    loading.value = true;
  }, 120);

  try {
    const res: any = await getListAsync(conf.Local, input.apiObj, input.data, read.signal);
    if (read.signal.aborted) return;
    if (res?.error) throw res.error;
    const responseData = res?.data ?? {};
    const data = Array.isArray(responseData)
      ? responseData
      : responseData.data ?? responseData.Data ?? responseData.rows ?? responseData.items ?? [];

    listError.value = '';
    refreshError.value = '';
    displayedKey = read.key;
    filteredResult.value = resettableFields.value.some(field => input.data[field] != null && input.data[field] !== '');
    syncRows(data);
    total.value = responseData.total ?? responseData.Count ?? responseData.count ?? data.length;
    if (Array.isArray(responseData.summary) || Array.isArray(responseData.Summary)) {
      summaryCards.value = normalizeSummaryCards(responseData.summary ?? responseData.Summary);
    }
    if (Array.isArray(responseData.charts) || Array.isArray(responseData.Charts)) {
      headerCharts.value = normalizeHeaderCharts(responseData.charts ?? responseData.Charts);
    }

    emit('dataChange', res, data);
    emit('dataReload', data);
  } catch (error: any) {
    if (read.signal.aborted || error?.code === 'ERR_CANCELED') return;
    const reason = error?.response?.data?.msg || error?.message || '请检查网络后重试';
    if (displayedKey === read.key) {
      refreshError.value = reason;
    } else {
      listError.value = reason;
      refreshError.value = '';
      displayedKey = '';
      syncRows([]);
      total.value = 0;
    }
  } finally {
    if (read.finish()) {
      clearLoadingDelayTimer();
      pending.value = false;
      loading.value = false;
    }
  }
}

const refresh = () => {
  getData();
};

const clearLocalCaches = () => {
  displayedKey = '';
  filteredResult.value = false;
  listError.value = '';
  refreshError.value = '';
  interruptedQuery = undefined;
  clearOptionsCache();
  inferredColumnTypes.value = {};
  ignoredUpdates.clear();
};

const applyColumnPreset = (presetKey: string) => {
  const preset = columnPresets.value.find(p => p.key === presetKey);
  if (!preset) return;
  handleLayoutChange(showDataColumns(view.value.layout, preset.fields));
};

const loadTableConf = async (
  apiObj: string,
  options: { keepTabs?: boolean; rawConf?: Record<string, any> | null; confParams?: Record<string, any> } = {}
) => {
  clearLocalCaches();
  confAbortController?.abort();
  const controller = new AbortController();
  confAbortController = controller;

  const rawConf =
    options.rawConf ??
    (
      await listConfAsync(
        apiObj,
        { ...shellStore.contextParams, ...props.tableParams, ...(options.confParams || {}) },
        controller.signal
      )
    )?.data;
  if (isUnmounted || controller.signal.aborted) return;
  const normalized = normalizeTableConfResponse(rawConf);

  if (normalized.conf) Object.assign(conf, normalized.conf);
  else conf.rowHeight = undefined;

  if (!options.keepTabs) {
    tabs.value = normalized.tabs;
    tabMode.value = resolveTabMode(normalized.raw);
  }

  tools.value = normalized.tools;
  menuItems.value = normalized.menuItems;
  configuredSummary = normalized.summary;
  summaryCards.value = configuredSummary;
  columnPresets.value = normalized.columnPresets;
  configuredCharts = normalized.charts;
  headerCharts.value = configuredCharts;
  leftPanel.value = normalized.leftPanel;
  searchExpanded.value = false;
  formItems.value = normalized.filters;
  rightFormItems.value = normalized.filterRight;
  columnConfigs.value = normalized.columns;
  const preset = columnPresets.value[0];
  const fields = new Set(preset?.fields);
  defaultHiddenFields.value = new Set(preset
    ? normalized.columns.map(column => column.field || column.prop).filter(field => !fields.has(field))
    : normalized.hiddenFields);

  if (!isPageTabs.value && tabs.value.length > 0) {
    const firstTab = tabs.value[0];
    const initialVal = props.tab || getTabIndex(firstTab);
    const field = getTabField(firstTab);
    params[field] = initialVal;
    params.tab = initialVal;
  }

  loadPreferences(apiObj);

  // Options only populate the controls. The row request does not depend on them.
  void initFormItemOptions();
};

function resetPanelResult() {
  cancelListRead();
  interruptedQuery = undefined;
  displayedKey = '';
  currentPage.value = 1;
  filteredResult.value = false;
  listError.value = '';
  refreshError.value = '';
  summaryCards.value = configuredSummary;
  headerCharts.value = configuredCharts;
  syncRows([]);
  total.value = 0;
}

const handleLeftPanelSelect = (value: string | number | null) => {
  if (!leftPanel.value) return;
  if (leftPanelSelectedValue.value !== value) resetPanelResult();
  leftPanelSelectedValue.value = value;
  if (value == null) {
    delete params[leftPanel.value.paramField];
    return;
  }
  params[leftPanel.value.paramField] = value;
  getData(true);
};

const handleLeftPanelAction = (actionItem: Record<string, any>, selectedItem?: Record<string, any>) => {
  const rowsToPass = selectedItem ? [selectedItem] : [];
  openActionLayer(String(actionItem.Action || 'Edit'), actionItem, rowsToPass, 'panel');
};

const loadTable = async (initialRawConf?: Record<string, any> | null) => {
  if (!props.apiObj || isUnmounted) return;
  const currentNav = ++navSeq;
  cancelListRead();
  resetQueryParams();
  currentPage.value = 1;
  activePageTab.value = '';
  leftPanelSelectedValue.value = null;
  leftPanel.value = null;
  activeApiObj.value = props.apiObj;
  syncRows([]);
  total.value = 0;

  await loadTableConf(activeApiObj.value, { rawConf: initialRawConf });
  if (isUnmounted || currentNav !== navSeq) return;

  if (isPageTabs.value && tabs.value.length > 0) {
    const firstTabIndex = getTabIndex(tabs.value[0]);
    activePageTab.value = firstTabIndex;
    activeApiObj.value = appendApiPath(getCurrentApiRoot(), firstTabIndex);
    await loadTableConf(activeApiObj.value, { keepTabs: true });
    if (isUnmounted || currentNav !== navSeq) return;
  }

  if (!leftPanel.value) {
    await getData();
  }
};

function clearColumnFilters() {
  gridRef.value?.setFilterModel([]);
  gridRef.value?.setAdvancedFilterModel(null);
}

const handleCustomContextMenuItemClick = async (key: string, context: GridContextMenuContext) => {
  if (key.startsWith(SERVER_MENU_ACTION_KEY_PREFIX)) {
    const serverItem = findServerMenuItemByKey(getCurrentServerMenuItems(), key);
    if (!serverItem) return;

    const action = getServerMenuAction(serverItem);
    const normalizedAction = action.toLowerCase();
    const contextRows = getContextActionRows(context);

    if (normalizedAction === 'refresh') {
      refresh();
      return;
    }

    if (normalizedAction === 'selectall') {
      gridRef.value?.setSelectedRows(rows.value);
      return;
    }

    openActionLayer(action, serverItem, contextRows);
    return;
  }

  if (key === 'selectAll') {
    gridRef.value?.setSelectedRows(rows.value);
    return;
  }

  if (key === 'refresh') {
    refresh();
    return;
  }

  if (key === 'saveFilterStrategy' || key === 'applyFilterStrategy') {
    openFilterStrategyLayer();
    return;
  }

  if (key === 'cancelFilterStrategy') {
    clearColumnFilters();
    return;
  }

  if (key === 'openChart') {
    openContextChartLayer(context);
  }
};

const switchPageTab = async (tabIndex: string, overrideParams?: Record<string, any>) => {
  if (!tabIndex || isUnmounted) return;
  const currentNav = ++navSeq;
  cancelListRead();
  leftPanel.value = null;
  leftPanelSelectedValue.value = null;
  syncRows([]);
  total.value = 0;

  const sharedSet = new Set(conf.sharedFilterFields || []);
  const preserved: Record<string, any> = {};
  sharedSet.forEach(k => {
    if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
      preserved[k] = params[k];
    }
  });
  Object.keys(params).forEach(key => {
    params[key] = undefined;
  });
  Object.assign(params, preserved, overrideParams || {});

  currentPage.value = 1;
  activePageTab.value = tabIndex;
  activeApiObj.value = appendApiPath(getCurrentApiRoot(), tabIndex);
  await loadTableConf(activeApiObj.value, { keepTabs: true, confParams: { ...preserved, ...(overrideParams || {}) } });
  if (isUnmounted || currentNav !== navSeq) return;
  if (!leftPanel.value) await getData();
};

const resettableFields = computed(() => [...formItems.value, ...rightFormItems.value]
  .map(item => item.Field || item.field)
  .filter(field => field && !Object.prototype.hasOwnProperty.call(props.tableParams, field)
    && field !== leftPanel.value?.paramField && (!tabs.value.length || field !== activeTabField.value)));

const reset = () => {
  formRef.value?.restoreValidation?.();
  for (const field of resettableFields.value) delete params[field];
  queryList();
};

function syncServerSort(sortModel: SortModelItem[]) {
  if (!conf.showPages) return;

  if (sortModel.length > 0) {
    params.sortField = sortModel.map(item => item.field).join(',');
    params.sortOrder = sortModel.map(item => item.sort).join(',');
  } else {
    delete params.sortField;
    delete params.sortOrder;
  }
}

const handleSortChange = (sortModel: SortModelItem[]) => {
  savePreferences(tablePreferences(buildColumns.value, view.value.layout, sortModel));
  if (!conf.showPages) return;
  syncServerSort(sortModel);
  currentPage.value = 1;
  getData();
};

const handleRowsUpdate = async (nextRows: any[]) => {
  const changes = changedFields(rows.value, nextRows, row => String(getRowId(row)));
  syncRows(nextRows);

  for (const change of changes) {
    const rowId = String(getRowId(change.row));
    const updateKey = `${rowId}:${change.field}`;

    if (ignoredUpdates.has(updateKey)) {
      ignoredUpdates.delete(updateKey);
      continue;
    }

    try {
      const res = await fieldAsync(conf.Local, activeApiObj.value || props.apiObj, {
        data: change.row,
        field: change.field,
        value: change.value,
        tab: params.tab
      });
      if (res?.error) {
        throw res.error;
      }
    } catch (error) {
      console.error('保存字段失败:', error);
      window.$message?.error(`字段 ${change.field} 保存失败`);
    }
  }
};

const exportCurrentPage = () => {
  if (!rows.value.length) {
    window.$message?.warning('当前没有可导出的数据');
    return;
  }

  gridRef.value?.exportCsv(`${props.tableName || 'zan-table'}.csv`);
};

const handlePageSizeChange = (size: number) => {
  conf.pageSize = size;
  currentPage.value = 1;
  getData();
};

let isUnmounted = false;

onMounted(() => loadTable(props.prefetchedConf));

watch(
  () => shellStore.contextRevision,
  () => {
    if (isUnmounted || !(activeApiObj.value || props.apiObj)) return;
    if (!isPageActive.value) {
      pendingContextRefresh = true;
      return;
    }
    loadTable();
  }
);

watch(isPageActive, active => {
  if (!active) {
    // Replay only the submitted read, never a filter draft.
    interruptedQuery = cancelListRead() ?? interruptedQuery;
    return;
  }
  if (pendingContextRefresh) {
    pendingContextRefresh = false;
    loadTable();
  } else if (interruptedQuery) {
    const input = interruptedQuery;
    interruptedQuery = undefined;
    readPage(input);
  }
});

onBeforeUnmount(() => {
  isUnmounted = true;
  cancelListRead();
  confAbortController?.abort();
  clearLocalCaches();
});
</script>

<template>
  <div ref="pageRef" class="zan-table-page h-full flex min-h-0" :class="{ 'flex-col': narrowPanel }">
    <LeftMasterPanel
      v-if="leftPanel"
      ref="leftPanelRef"
      :spec="leftPanel"
      :narrow="narrowPanel"
      :api-obj="activeApiObj || apiObj"
      :selected-value="leftPanelSelectedValue"
      @select="handleLeftPanelSelect"
      @empty="handleLeftPanelSelect(null)"
      @action="handleLeftPanelAction"
    />
    <div class="zan-table-container flex-1 min-w-0">
    <div v-if="summaryCards.length && !listError" class="zan-summary">
      <div v-for="(card, idx) in summaryCards" :key="idx" class="summary-kpi-card" :data-tone="card.tone">
        <div class="summary-kpi-label">{{ card.label }}</div>
        <div class="summary-kpi-value tabular-nums">
          {{ card.value }}<span v-if="card.suffix" class="summary-kpi-suffix">{{ card.suffix }}</span>
        </div>
      </div>
    </div>

    <HeaderChartStrip
      v-if="headerCharts.length > 0 && !listError"
      :charts="headerCharts"
      :rows="rows"
      :columns="columnConfigs"
    />

    <div v-if="formItems.length" class="zan-table-header">
      <NForm ref="formRef" :model="params" label-placement="left" label-width="auto" :show-feedback="false" size="small" class="inline-filter-form" @submit.prevent>
        <NFormItem
          v-for="(item, idx) in formItems"
          v-show="searchExpanded || idx < visibleFilterCount"
          :key="item.Field || item.field"
          :label="item.Name || item.label"
          :path="item.Field || item.field"
          class="inline-filter-item"
        >
          <component
            :is="getFormComponent(item.Type || item.type)"
            :value="filterControlValue(item)"
            v-bind="getComponentProps(item)"
            size="small"
            :placeholder="getFilterPlaceholder(item)"
            class="w-full min-w-0"
            @update:value="handleFilterFieldChange(item, $event)"
            @clear="handleFilterInputClear(item)"
            @keydown.enter="!isInstantFilterType(item.Type || item.type) && queryList($event)"
          />
        </NFormItem>
        <div class="inline-filter-actions">
          <NButton size="small" type="primary" secondary :loading="loading" @click="queryList()">查询</NButton>
          <NButton size="small" quaternary @click="reset">重置</NButton>
          <NButton v-if="moreFilters.length" size="small" text :aria-expanded="searchExpanded" @click="searchExpanded = !searchExpanded">
            {{ searchExpanded ? '收起筛选' : '更多筛选' }}
            <span v-if="!searchExpanded && hiddenFilterNames.length">（{{ hiddenFilterNames.length }}）</span>
            <icon-lucide-chevron-down class="ml-4px" :class="{ 'rotate-180': searchExpanded }" />
          </NButton>
        </div>
      </NForm>
      <div v-if="!searchExpanded && hiddenFilterNames.length" class="active-filters">
        已填写的其他条件 · {{ hiddenFilterNames.join('、') }}
      </div>
    </div>

    <div v-if="tabs.length > 0" class="zan-table-tabs">
      <NRadioGroup v-if="isPageTabs" v-model:value="activePageTab" size="small" @update:value="switchPageTab">
        <NRadioButton
          v-for="item in tabs"
          :key="getTabIndex(item)"
          :value="getTabIndex(item)"
          :label="item.Name || item.name"
        />
      </NRadioGroup>
      <NRadioGroup v-else :value="activeFilterTabValue" size="small" @update:value="handleFilterTabChange">
        <NRadioButton
          v-for="(item, idx) in tabs"
          :key="`${getTabField(item)}:${getTabIndex(item)}:${idx}`"
          :value="getTabIndex(item)"
          :label="item.Name || item.name"
        />
      </NRadioGroup>
    </div>

    <div class="zan-table-toolbar" :class="{ selecting: selectedRowCount }">
      <div class="left-panel">
        <NButton
          v-for="(item, index) in primaryToolbarTools"
          :key="`${item.Action || item.Name || index}`"
          size="small"
          :type="getButtonType(item.Type)"
          :secondary="(index > 0 && item.Type === 'primary') || item.Type === 'danger'"
          :disabled="isToolDisabled(item)"
          :title="isToolDisabled(item) ? '请先点击或勾选至少一条记录' : undefined"
          @click="openActionLayer(item.Action, item)"
        >
          {{ item.Name }}
        </NButton>
        <NDropdown
          v-if="overflowToolbarTools.length > 0"
          trigger="click"
          :options="overflowToolbarDropdownOptions"
          @select="handleOverflowToolbarSelect"
        >
          <NButton size="small" secondary>
            更多操作 ▾
          </NButton>
        </NDropdown>
        <NTag v-if="selectedRowCount > 0" size="small" :bordered="false" type="info" closable @close="clearSelection">
          已选 {{ selectedRowCount }} 项
        </NTag>
      </div>

      <div class="right-panel">
        <div v-if="rightFormItems.length > 0" class="right-form">
          <div v-for="item in rightFormItems" :key="item.Field || item.field" class="right-form-item">
            <component
              :is="getFormComponent(item.Type || item.type)"
              :value="filterControlValue(item)"
              v-bind="getComponentProps(item)"
              :placeholder="item.Name || item.placeholder"
              class="right-form-component"
              @update:value="handleFilterFieldChange(item, $event)"
              @clear="handleFilterInputClear(item)"
              @keydown.enter="!isInstantFilterType(item.Type || item.type) && queryList($event)"
            />
          </div>
        </div>

        <NButton v-if="rightFormItems.length && !formItems.length" type="primary" secondary size="small" @click="queryList()">
          <template #icon>
            <SvgIcon icon="carbon:search" />
          </template>
          查询
        </NButton>

        <NRadioGroup
          v-if="columnPresets.length > 0"
          :value="activeColumnPreset"
          size="small"
          @update:value="val => applyColumnPreset(String(val))"
        >
          <NRadioButton v-for="preset in columnPresets" :key="preset.key" :value="preset.key" :label="preset.label" />
        </NRadioGroup>

        <NButton v-if="conf.export" size="small" @click="exportCurrentPage">
          <template #icon>
            <SvgIcon icon="mdi:download-outline" />
          </template>
          导出
        </NButton>

        <NButton size="small" quaternary aria-label="刷新列表" title="刷新列表" :loading="loading" @click="refresh">
          <template #icon>
            <SvgIcon icon="mdi:refresh" />
          </template>
        </NButton>

        <NPopover v-model:show="columnPopoverVisible" trigger="click" placement="bottom-end">
          <template #trigger>
            <NButton size="small" quaternary aria-label="显示列" title="显示/隐藏列">
              <template #icon>
                <SvgIcon icon="mdi:view-column-outline" />
              </template>
            </NButton>
          </template>
          <div class="column-chooser" @keydown.esc.stop="columnPopoverVisible = false">
            <div class="column-heading">
              <strong>显示列 · {{ visibleFields.length }}/{{ view.layout.length }}</strong>
              <NButton text size="small" type="primary" title="重置列宽、顺序、固定、显示列及排序" @click="resetLayout">
                恢复默认布局
              </NButton>
            </div>
            <NInput v-model:value="columnSearch" clearable size="small" placeholder="搜索列名或字段" />
            <div class="column-heading">
              <span class="column-note">{{ columnSearch.trim() ? `匹配 ${columnOptions.length} 列` : '列名与固定位置' }}</span>
              <NButton v-if="columnSearch.trim()" text size="small" type="primary" :disabled="!matchingDataFields.length"
                @click="handleLayoutChange(showDataColumns(view.layout, matchingDataFields))">仅显示匹配列</NButton>
              <NButton v-else text size="small" type="primary" :disabled="visibleFields.length === view.layout.length"
                @click="setVisibleColumns(view.layout.map(item => item.field))">显示全部</NButton>
            </div>
            <NCheckboxGroup class="column-options" :value="visibleFields" @update:value="setVisibleColumns">
              <div v-for="option in columnOptions" :key="option.field" class="column-option">
                <NCheckbox :value="option.field" :title="option.label"
                  :disabled="lastVisibleField === option.field" :aria-disabled="lastVisibleField === option.field">
                  {{ option.label }}
                </NCheckbox>
                <select :aria-label="`${option.label}固定位置`" :value="option.pinned || ''" :class="{ pinned: option.pinned }"
                  @change="pinColumn(option.field, $event)">
                  <option value="">不固定</option>
                  <option value="left">左固定</option>
                  <option value="right">右固定</option>
                </select>
              </div>
              <span v-if="!columnOptions.length" class="column-note">没有匹配的列</span>
            </NCheckboxGroup>
            <div class="column-note" role="status">{{ layoutSaved ? '列布局与排序自动保存在此浏览器' : '无法保存，改动仅本次有效' }}</div>
          </div>
        </NPopover>
      </div>
    </div>

    <NAlert v-if="refreshError" type="warning" :bordered="false" class="refresh-warning" role="alert">
      <span>刷新失败，仍显示上次结果。{{ refreshError }}</span>
      <NButton size="small" text type="warning" :loading="loading" @click="refresh">重新加载</NButton>
    </NAlert>
    <div
      ref="tableMainRef"
      class="zan-table-main"
      :aria-busy="pending"
      @dblclick.capture="handleGridCaptureDblClick"
    >
      <div v-if="listError" class="h-full flex-center flex-col gap-10px" role="alert">
        <strong>列表加载失败</strong>
        <span>{{ listError }}</span>
        <NButton size="small" :loading="loading" @click="refresh">重新加载</NButton>
      </div>
      <Grid
        v-else
        :key="layoutScope"
        ref="gridRef"
        :column-layout="view.layout"
        :get-row-id="gridRowId"
        @column-layout-change="handleLayoutChange"
        @cell-click="handleCellClick"
        :columns="buildColumns"
        :rows="rows"
        :height="gridHeight"
        :row-height="conf.rowHeight ?? themeStore.gridRowHeight"
        :show-row-numbers="true"
        :row-number-offset="currentPageOffset"
        row-selection="multiple"
        :toolbar="false"
        :status-bar="false"
        :pagination="{ enabled: false }"
        :quick-filter-text="''"
        :custom-context-menu-items="buildContextMenuItems"
        custom-context-menu-mode="replace"
        :on-custom-context-menu-item-click="handleCustomContextMenuItemClick"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        @update-rows="handleRowsUpdate"
      >
        <template #empty>
          <div class="table-feedback" :style="{ width: `${Math.max(0, tableWidth - 18)}px` }">
            <div v-if="pending && !rows.length" role="status" aria-label="正在加载列表">
              <NSkeleton v-if="loading" text :repeat="4" />
            </div>
            <template v-else-if="leftPanel && leftPanelSelectedValue == null">
              <NSkeleton v-if="!leftPanelRef || leftPanelRef.loading" text :repeat="4" />
              <NEmpty v-else size="small" :description="leftPanelRef.failed
                ? `请重试加载${leftPanel.title || '分类'}` : `暂无可用${leftPanel.title || '分类'}`" />
            </template>
            <NEmpty v-else-if="!rows.length && filteredResult" size="small" description="没有符合查询条件的记录">
              <template #extra><NButton text type="primary" @click="reset">重置查询条件</NButton></template>
            </NEmpty>
            <NEmpty v-else-if="rows.length" size="small" description="没有符合表头筛选的记录">
              <template #extra><NButton text type="primary" @click="clearColumnFilters">清除列筛选</NButton></template>
            </NEmpty>
            <NEmpty v-else size="small" description="暂无记录" />
          </div>
        </template>
      </Grid>
    </div>

    <div v-if="conf.showPages && !listError" class="zan-table-pagination">
      <span class="tabular-nums">共 {{ total }} 条</span>
      <NPagination
        v-model:page="currentPage"
        :simple="compact"
        :page-size="conf.pageSize"
        :page-sizes="pageSizesArray"
        :item-count="total"
        size="small"
        :show-size-picker="!compact"
        :show-quick-jumper="!compact"
        @update:page="getData()"
        @update:page-size="handlePageSizeChange"
      />
    </div>
  </div>
  </div>
</template>

<style scoped>
.zan-table-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: auto;
}
.zan-table-header, .zan-table-tabs, .zan-table-toolbar, .zan-summary {
  flex: none;
  padding: 12px var(--zan-gutter);
  border-bottom: 1px solid var(--zan-line);
}
.zan-table-tabs { overflow-x: auto; }
.zan-summary { display: flex; overflow-x: auto; padding-block: 16px; }
.summary-kpi-card { flex: 1 0 120px; padding-inline: var(--zan-gutter); }
.summary-kpi-card:first-child { padding-left: 0; }
.summary-kpi-card + .summary-kpi-card { border-left: 1px solid var(--zan-line); }
.summary-kpi-label, .summary-kpi-suffix, .active-filters { font-size: 13px; color: var(--zan-muted); }
.summary-kpi-suffix { margin-left: 4px; font-weight: 400; }
.summary-kpi-value { font-size: 23px; font-weight: 650; line-height: 1.35; margin-top: 4px; }
.summary-kpi-card:first-child, .summary-kpi-card[data-tone='primary'] { color: var(--zan-accent); }
.summary-kpi-card[data-tone='warning'] { color: rgb(var(--warning-color)); }
.summary-kpi-card[data-tone='error'] { color: rgb(var(--error-color)); }
.summary-kpi-card[data-tone='success'] { color: rgb(var(--success-color)); }
.inline-filter-form, .inline-filter-actions, .zan-table-toolbar, .left-panel, .right-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.inline-filter-form { column-gap: 16px; }
.inline-filter-item { flex: 1 1 205px; max-width: 340px; min-width: 0; }
.inline-filter-actions { flex: none; }
.active-filters { margin-top: 8px; }
.zan-table-header { max-height: 38vh; overflow-y: auto; }
.zan-table-toolbar { padding-block: 10px; }
.zan-table-toolbar.selecting { background: var(--zan-active); }
.left-panel, .right-panel { min-width: 0; }
.right-panel { margin-left: auto; gap: 4px; }
.right-panel :deep(.n-radio-group) { overflow-x: auto; max-width: 100%; }
.right-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-right: 4px;
}

.right-form-item {
  display: flex;
  align-items: center;
}

.right-form-component {
  width: 180px;
}

.refresh-warning { flex: none; }
.refresh-warning .n-button { margin-inline-start: 12px; }
.zan-table-main {
  flex: 1;
  min-height: 200px;
  overflow: hidden;
}

.zan-table-main :deep(.zan-grid) {
  border: 0;
  border-radius: 0;
  font-variant-numeric: tabular-nums;
  min-height: 0;
}

.zan-table-main :deep(.zan-grid-content) {
  min-height: 0;
}

.zan-table-main :deep(.zan-grid-main) {
  min-height: 0;
}

.zan-table-main :deep(.zan-grid-body) {
  min-height: 0;
}
.table-feedback {
  position: sticky;
  left: 0;
  box-sizing: border-box;
  padding: 24px 12px;
  white-space: normal;
  line-height: 1.5;
}

.zan-table-pagination {
  flex: none;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  white-space: nowrap;
  padding: 12px var(--zan-gutter);
  color: var(--zan-muted);
  font-size: 13px;
  border-top: 1px solid var(--zan-line);
}
@media (max-width: 700px) {
  .zan-summary { padding-block: 10px; }
  .summary-kpi-card { flex-basis: 96px; }
  .summary-kpi-value { font-size: 19px; }
  .inline-filter-item { max-width: none; flex-basis: 100%; }
}

.column-chooser {
  width: min(310px, calc(100vw - 64px));
  max-height: calc(100dvh - 100px);
  overflow-y: auto;
  display: grid;
  gap: 12px;
}
.column-heading { display: flex; align-items: center; justify-content: space-between; }
.column-options {
  display: grid;
  gap: 2px;
  max-height: min(320px, 40vh);
  overflow: auto;
  padding: 2px;
}
.column-note { font-size: 12px; color: var(--zan-muted); }
.column-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border-radius: var(--zan-control-radius);
}
.column-option:hover, .column-option:focus-within { background: var(--zan-subtle); }
.column-option :deep(.n-checkbox__label) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.column-option select {
  background: var(--zan-surface);
  border: 1px solid var(--zan-line);
  border-radius: var(--zan-control-radius);
  color: var(--zan-muted);
  font-size: 12px;
  padding: 3px 5px;
  cursor: pointer;
}
.column-option select.pinned { color: var(--zan-accent); }
.column-option select:focus-visible { outline: 2px solid var(--zan-accent); }
.column-chooser > .column-note {
  border-top: 1px solid var(--zan-line);
  padding-top: 10px;
}
</style>
