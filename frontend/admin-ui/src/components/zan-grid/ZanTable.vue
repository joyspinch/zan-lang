<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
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
  NEmpty,
  NPagination,
  NRadioButton,
  NRadioGroup,
  NSkeleton
} from 'naive-ui';
import { useResizeObserver } from '@vueuse/core';
import type { ColumnDef, GridApi, GridContextMenuContext, SortModelItem } from 'zan-grid';
import { Grid } from 'zan-grid';
import '@/styles/css/zan-grid.css';
import { fieldAsync, getListAsync, listConfAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { useAuthStore } from '@/store/modules/auth';
import { tablePreferences } from './table-preferences';
import { useZanTablePreferences } from './composables/useZanTablePreferences';
import { useZanTableTools } from './composables/useZanTableTools';
import ZanTableColumnChooser from './table/ZanTableColumnChooser.vue';
import ZanTableFilterBar from './table/ZanTableFilterBar.vue';
import ZanTableSummaryStrip from './table/ZanTableSummaryStrip.vue';
import ZanTableToolbar from './table/ZanTableToolbar.vue';
import { useThemeStore } from '@/store/modules/theme';
import { useShellStore } from '@/store/modules/shell';
import { resolveContextChartCandidate as resolveGridContextChartCandidate } from './chart-adapter';
import { useLayerScope } from './layer-helper';
import { useZanColumns } from './composables/useZanColumns';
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
import { inferColumnValueTypeFromSample } from './column-helpers';
import {
  SERVER_MENU_ACTION_KEY_PREFIX,
  getServerMenuAction,
  useZanContextMenu
} from './composables/useZanContextMenu';
import { isInstantFilterType, useZanFilterBar } from './composables/useZanFilterBar';
import { changedFields, createCellSaves } from './cell-edits';
import { createPageQuery } from './page-query';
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
const shellStore = useShellStore();
const { openNaiveLayer } = useLayerScope();

const gridRef = ref<GridApi | null>(null);
const formRef = ref<any>(null);
const tableMainRef = ref<HTMLElement | null>(null);
const pageRef = ref<HTMLElement | null>(null);
const isPageActive = usePageActivity();
const pageWidth = ref(0);
const tableWidth = ref(0);
const tableHeight = ref(0);
// Keep the last visible dimensions while KeepAlive detaches the page.
useResizeObserver(() => isPageActive.value ? [pageRef.value, tableMainRef.value] : [], entries => {
  for (const { target, contentRect } of entries) {
    if (target === pageRef.value) pageWidth.value = contentRect.width;
    if (target === tableMainRef.value) {
      tableWidth.value = contentRect.width;
      tableHeight.value = contentRect.height;
    }
  }
});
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
let confAbortController: AbortController | null = null;
let navSeq = 0;
let pendingContextRefresh = false;

const pageSizesArray = computed(() =>
  String(conf.pageSizes || '10,20,50,100')
    .split(',')
    .map(item => Number(item))
    .filter(item => !Number.isNaN(item))
);

const themeStore = useThemeStore();
const gridHeight = computed(() => tableHeight.value ? `${Math.floor(tableHeight.value)}px` : '100%');
const visibleFilters = computed(() => searchExpanded.value ? formItems.value : formItems.value.slice(0, visibleFilterCount.value));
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
  cellSaves.detach();
  if (selectedRowCount.value) clearSelection();
  const nextList = Array.isArray(list) ? list : [];
  rows.value = nextList;
  updateInferredColumnTypes(nextList);
};

const handleSelectionChange = (selectedRows: any[]) => {
  selectedRowCount.value = Array.isArray(selectedRows) ? selectedRows.length : 0;
};

const handleCellClick = (matchedRow: any, column: ColumnDef, event: MouseEvent) => {
  // Grid has already applied the row-number range on mousedown.
  if (column.kind === 'rowNumber' || column.kind === 'selection') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('button, a, input, select, textarea, .n-switch, .n-checkbox, .is-editing-cell')) return;
  if (event.ctrlKey || event.metaKey) {
    const current = getSelection();
    const clickedKey = getRowId(matchedRow);
    const next = current.filter(item => getRowId(item) !== clickedKey);
    if (next.length === current.length) next.push(matchedRow);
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

const {
  isToolDisabled,
  autoRowActions,
  defaultRowDblClickAction,
  primaryToolbarTools,
  overflowToolbarTools,
  overflowToolbarDropdownOptions,
  handleOverflowToolbarSelect
} = useZanTableTools({
  tools,
  activeTabKey,
  selectedRowCount,
  compact,
  getCurrentServerMenuItems: () => getCurrentServerMenuItems(),
  onAction: (action, item) => openActionLayer(action, item)
});

function clearSelection() {
  gridRef.value?.setSelectedRows([]);
  selectedRowCount.value = 0;
}

function queryList(event?: KeyboardEvent) {
  if (event?.isComposing || event?.keyCode === 229) return;
  currentPage.value = 1;
  getData();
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
    return JSON.stringify([accountKey.value || memoryScope, layoutScope.value, activeTabKey.value]);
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
  items: computed(() => [...visibleFilters.value, ...rightFormItems.value]),
  isLocal: () => conf.Local
});

watch([visibleFilters, rightFormItems], initFormItemOptions, { flush: 'post' });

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

// updateRow synchronously emits a new snapshot. A local patch must never submit that snapshot again.
let patchingCell = false;
function patchCell(id: string | number, field: string, value: unknown) {
  patchingCell = true;
  try {
    gridRef.value?.updateRow(id, { [field]: value });
  } finally {
    patchingCell = false;
  }
}

const cellSaves = createCellSaves(patchCell);
function saveCell(row: any, field: string, previous: unknown, value: unknown, notify = false) {
  const api = activeApiObj.value || props.apiObj;
  const revision = shellStore.contextRevision;
  const tenant = shellStore.tenantId;
  const user = authStore.userInfo.UserID;
  const sameContext = () => revision === shellStore.contextRevision && tenant === shellStore.tenantId && user === authStore.userInfo.UserID;
  const local = conf.Local;
  const payload = { data: row, field, value, tab: params.tab };
  return cellSaves.save(getRowId(row), field, previous, value, async () => {
    if (!sameContext()) return false;
    const res = await fieldAsync(local, api, payload);
    // The request service already displays the server error.
    if (!res.error && notify && !isUnmounted && sameContext()) window.$message?.success('修改成功');
    return !res.error;
  });
}

function handleSwitchChange(row: any, field: string, value: number) {
  const previous = row[field];
  patchCell(getRowId(row), field, value);
  return saveCell(row, field, previous, value, true);
}

function handleRowsUpdate(nextRows: any[]) {
  const before = rows.value;
  rows.value = nextRows;
  if (patchingCell) return;
  updateInferredColumnTypes(nextRows);
  for (const change of changedFields(before, nextRows, getRowId)) {
    void saveCell(change.row, change.field, change.previous, change.value);
  }
}

const currentPageOffset = computed(() => {
  if (!conf.showPages) return 0;
  return Math.max(0, (currentPage.value - 1) * conf.pageSize);
});

const buildColumns = useZanColumns({
  columnConfigs, inferredColumnTypes, defaultHiddenFields, autoRowActions, handleToolAction, handleSwitchChange
});

const {
  accountKey,
  columnSearch,
  columnPopoverVisible,
  layoutScope,
  layoutSaved,
  view,
  columnOptions,
  matchingDataFields,
  visibleFields,
  lastVisibleField,
  activeColumnPreset,
  loadPreferences,
  savePreferences,
  handleLayoutChange,
  setVisibleColumns,
  showMatchingColumns,
  showAllColumns,
  pinColumn,
  applyColumnPreset,
  resetLayout
} = useZanTablePreferences({
  buildColumns,
  columnPresets,
  gridRef,
  getUserId: () => authStore.userInfo.UserID,
  getTenantId: () => shellStore.tenantId,
  getCompanyCode: () => shellStore.companyCode,
  getContextParams: () => shellStore.contextParams,
  getTableName: () => props.tableName,
  getTab: () => props.tab,
  isShowPages: () => conf.showPages,
  syncServerSort,
  onResetSortReload: () => {
    currentPage.value = 1;
    getData();
  }
});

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
  cellSaves.detach();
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
    <ZanTableSummaryStrip v-if="summaryCards.length && !listError" :cards="summaryCards" />

    <HeaderChartStrip
      v-if="headerCharts.length > 0 && !listError"
      :charts="headerCharts"
      :rows="rows"
      :columns="columnConfigs"
    />

    <ZanTableFilterBar
      v-if="formItems.length"
      ref="formRef"
      v-model:expanded="searchExpanded"
      :params="params"
      :visible-filters="visibleFilters"
      :more-filters-count="moreFilters.length"
      :hidden-filter-names="hiddenFilterNames"
      :loading="loading"
      :get-component-props="getComponentProps"
      @field-change="handleFilterFieldChange"
      @field-clear="handleFilterInputClear"
      @query="queryList"
      @reset="reset"
    />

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

    <ZanTableToolbar
      :primary-tools="primaryToolbarTools"
      :overflow-tools-count="overflowToolbarTools.length"
      :overflow-dropdown-options="overflowToolbarDropdownOptions"
      :selected-row-count="selectedRowCount"
      :is-tool-disabled="isToolDisabled"
      :right-form-items="rightFormItems"
      :show-right-query-button="Boolean(rightFormItems.length && !formItems.length)"
      :params="params"
      :get-component-props="getComponentProps"
      :column-presets="columnPresets"
      :active-column-preset="activeColumnPreset"
      :show-export="conf.export"
      :loading="loading"
      @tool-click="item => openActionLayer(item.Action, item)"
      @overflow-select="handleOverflowToolbarSelect"
      @clear-selection="clearSelection"
      @field-change="handleFilterFieldChange"
      @field-clear="handleFilterInputClear"
      @query="queryList"
      @apply-preset="applyColumnPreset"
      @export-csv="exportCurrentPage"
      @refresh="refresh"
    >
      <ZanTableColumnChooser
        v-model:show="columnPopoverVisible"
        v-model:search="columnSearch"
        :total-columns="view.layout.length"
        :visible-fields="visibleFields"
        :column-options="columnOptions"
        :matching-count="matchingDataFields.length"
        :last-visible-field="lastVisibleField"
        :layout-saved="layoutSaved"
        @reset-layout="resetLayout"
        @show-matching="showMatchingColumns"
        @show-all="showAllColumns"
        @set-visible="setVisibleColumns"
        @pin-column="pinColumn"
      />
    </ZanTableToolbar>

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
.zan-table-tabs {
  flex: none;
  padding: 12px var(--zan-gutter);
  border-bottom: 1px solid var(--zan-line);
  overflow-x: auto;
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
</style>
