import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { SortModelItem } from 'zan-grid';
import { getListAsync, listConfAsync } from '@/service/api/common';
import { createPageQuery } from '../page-query';
import {
  normalizeHeaderCharts,
  normalizeSummaryCards,
  normalizeTableConfResponse,
  type ColumnPresetItem,
  type HeaderChartSpec,
  type LeftPanelSpec,
  type RowSelectableRule,
  type SummaryCardItem
} from '../protocol-normalizer';
import { appendApiPath, getTabField, getTabIndex, resolveTabMode } from './useZanTableTabs';

export interface ZanTableConfState {
  showPages: boolean;
  pageSize: number;
  pageSizes: string;
  rowHeight: number | undefined;
  sharedFilterFields: string[];
  TreeData: boolean;
  Local: boolean;
  import: boolean;
  export: boolean;
  innerKey: string;
  innerName: string;
  selectableWhen: RowSelectableRule | null;
}

export function syncServerSortParams(conf: Pick<ZanTableConfState, 'showPages'>, params: Record<string, any>, sortModel: SortModelItem[]) {
  if (!conf.showPages) return;
  if (sortModel.length > 0) {
    params.sortField = sortModel.map(item => item.field).join(',');
    params.sortOrder = sortModel.map(item => item.sort).join(',');
  } else {
    delete params.sortField;
    delete params.sortOrder;
  }
}

export interface UseZanTableDataOptions {
  getApiObjRoot: () => string;
  getPropTab: () => string;
  getTableParams: () => Record<string, any>;
  getPrefetchedConf: () => Record<string, any> | null;
  getContextParams: () => Record<string, any>;
  getContextRevision: () => number;
  isPageActive: Ref<boolean>;
  isUnmounted: Ref<boolean>;
  params: Record<string, any>;
  conf: ZanTableConfState;
  activeApiObj: Ref<string>;
  tabs: Ref<any[]>;
  tabMode: Ref<'tags' | 'pages'>;
  activePageTab: Ref<string>;
  isPageTabs: ComputedRef<boolean>;
  activeTabField: ComputedRef<string>;
  tools: Ref<any[]>;
  menuItems: Ref<any[] | Record<string, any[]>>;
  summaryCards: Ref<SummaryCardItem[]>;
  columnPresets: Ref<ColumnPresetItem[]>;
  headerCharts: Ref<HeaderChartSpec[]>;
  formItems: Ref<any[]>;
  rightFormItems: Ref<any[]>;
  columnConfigs: Ref<any[]>;
  defaultHiddenFields: Ref<Set<string>>;
  searchExpanded: Ref<boolean>;
  leftPanel: Ref<LeftPanelSpec | null>;
  leftPanelSelectedValue: Ref<string | number | null>;
  rows: Ref<any[]>;
  currentPage: Ref<number>;
  syncRows: (list: any[]) => void;
  clearOptionsCache: () => void;
  clearInferredColumnTypes: () => void;
  detachCellSaves: () => void;
  loadPreferences: (apiObj: string) => void;
  resetQueryParams: () => void;
  onDataChange: (res: any, data: any[]) => void;
  onDataReload: (data: any[]) => void;
}

export function useZanTableData(options: UseZanTableDataOptions) {
  const {
    getApiObjRoot,
    getPropTab,
    getTableParams,
    getPrefetchedConf,
    getContextParams,
    getContextRevision,
    isPageActive,
    isUnmounted,
    params,
    conf,
    activeApiObj,
    tabs,
    tabMode,
    activePageTab,
    isPageTabs,
    activeTabField,
    tools,
    menuItems,
    summaryCards,
    columnPresets,
    headerCharts,
    formItems,
    rightFormItems,
    columnConfigs,
    defaultHiddenFields,
    searchExpanded,
    leftPanel,
    leftPanelSelectedValue,
    currentPage,
    syncRows,
    clearOptionsCache,
    clearInferredColumnTypes,
    detachCellSaves,
    loadPreferences,
    resetQueryParams,
    onDataChange,
    onDataReload
  } = options;

  const loading = ref(false);
  const pending = ref(false);
  const total = ref(0);
  const listError = ref('');
  const refreshError = ref('');
  const filteredResult = ref(false);

  type ListQuery = { apiObj: string; data: Record<string, any> };
  const listQuery = createPageQuery<ListQuery>();
  let interruptedQuery: ListQuery | undefined;
  let displayedKey = '';
  let confAbortController: AbortController | null = null;
  let navSeq = 0;
  let pendingContextRefresh = false;
  let configuredSummary: SummaryCardItem[] = [];
  let configuredCharts: HeaderChartSpec[] = [];
  let loadingDelayTimer: ReturnType<typeof setTimeout> | null = null;

  const resettableFields = computed(() =>
    [...formItems.value, ...rightFormItems.value]
      .map(item => item.Field || item.field)
      .filter(
        field =>
          field &&
          !Object.prototype.hasOwnProperty.call(getTableParams(), field) &&
          field !== leftPanel.value?.paramField &&
          (!tabs.value.length || field !== activeTabField.value)
      )
  );

  function clearLoadingDelayTimer() {
    if (loadingDelayTimer !== null) {
      clearTimeout(loadingDelayTimer);
      loadingDelayTimer = null;
    }
  }

  function cancelListRead() {
    clearLoadingDelayTimer();
    pending.value = false;
    loading.value = false;
    return listQuery.cancel();
  }

  function clearLocalCaches() {
    displayedKey = '';
    filteredResult.value = false;
    listError.value = '';
    refreshError.value = '';
    interruptedQuery = undefined;
    clearOptionsCache();
    clearInferredColumnTypes();
    detachCellSaves();
  }

  function getData(force = false) {
    const apiObj = activeApiObj.value || getApiObjRoot();
    if (!apiObj || isUnmounted.value) return;
    if (leftPanel.value && leftPanelSelectedValue.value == null) return;
    const data: Record<string, any> = {
      ...getContextParams(),
      page: currentPage.value,
      pageSize: conf.pageSize,
      ...params,
      ...getTableParams()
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

      onDataChange(res, data);
      onDataReload(data);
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

  function refresh() {
    getData();
  }

  async function loadTableConf(
    apiObj: string,
    opts: { keepTabs?: boolean; rawConf?: Record<string, any> | null; confParams?: Record<string, any> } = {}
  ) {
    clearLocalCaches();
    confAbortController?.abort();
    const controller = new AbortController();
    confAbortController = controller;

    const rawConf =
      opts.rawConf ??
      (
        await listConfAsync(
          apiObj,
          { ...getContextParams(), ...getTableParams(), ...(opts.confParams || {}) },
          controller.signal
        )
      )?.data;
    if (isUnmounted.value || controller.signal.aborted) return;
    const normalized = normalizeTableConfResponse(rawConf);

    if (normalized.conf) Object.assign(conf, normalized.conf);
    else conf.rowHeight = undefined;

    if (!opts.keepTabs) {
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
    defaultHiddenFields.value = new Set(
      preset
        ? normalized.columns.map(column => column.field || column.prop).filter(field => !fields.has(field))
        : normalized.hiddenFields
    );

    if (!isPageTabs.value && tabs.value.length > 0) {
      const firstTab = tabs.value[0];
      const initialVal = getPropTab() || getTabIndex(firstTab);
      const field = getTabField(firstTab);
      params[field] = initialVal;
      params.tab = initialVal;
    }

    loadPreferences(apiObj);
  }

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

  function handleLeftPanelSelect(value: string | number | null) {
    if (!leftPanel.value) return;
    if (leftPanelSelectedValue.value !== value) resetPanelResult();
    leftPanelSelectedValue.value = value;
    if (value == null) {
      delete params[leftPanel.value.paramField];
      return;
    }
    params[leftPanel.value.paramField] = value;
    getData(true);
  }

  async function loadTable(initialRawConf?: Record<string, any> | null) {
    const rootApi = getApiObjRoot();
    if (!rootApi || isUnmounted.value) return;
    const currentNav = ++navSeq;
    cancelListRead();
    resetQueryParams();
    currentPage.value = 1;
    activePageTab.value = '';
    leftPanelSelectedValue.value = null;
    leftPanel.value = null;
    activeApiObj.value = rootApi;
    syncRows([]);
    total.value = 0;

    await loadTableConf(activeApiObj.value, { rawConf: initialRawConf });
    if (isUnmounted.value || currentNav !== navSeq) return;

    if (isPageTabs.value && tabs.value.length > 0) {
      const firstTabIndex = getTabIndex(tabs.value[0]);
      activePageTab.value = firstTabIndex;
      activeApiObj.value = appendApiPath(rootApi, firstTabIndex);
      await loadTableConf(activeApiObj.value, { keepTabs: true });
      if (isUnmounted.value || currentNav !== navSeq) return;
    }

    if (!leftPanel.value) {
      await getData();
    }
  }

  async function switchPageTab(tabIndex: string, overrideParams?: Record<string, any>) {
    if (!tabIndex || isUnmounted.value) return;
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
    activeApiObj.value = appendApiPath(getApiObjRoot(), tabIndex);
    await loadTableConf(activeApiObj.value, { keepTabs: true, confParams: { ...preserved, ...(overrideParams || {}) } });
    if (isUnmounted.value || currentNav !== navSeq) return;
    if (!leftPanel.value) await getData();
  }

  function handlePageSizeChange(size: number) {
    conf.pageSize = size;
    currentPage.value = 1;
    getData();
  }

  onMounted(() => loadTable(getPrefetchedConf()));

  watch(getContextRevision, () => {
    if (isUnmounted.value || !(activeApiObj.value || getApiObjRoot())) return;
    if (!isPageActive.value) {
      pendingContextRefresh = true;
      return;
    }
    loadTable();
  });

  watch(isPageActive, active => {
    if (!active) {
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
    isUnmounted.value = true;
    cancelListRead();
    confAbortController?.abort();
    clearLocalCaches();
  });

  return {
    loading,
    pending,
    total,
    listError,
    refreshError,
    filteredResult,
    resettableFields,
    getData,
    refresh,
    handleLeftPanelSelect,
    loadTable,
    switchPageTab,
    handlePageSizeChange
  };
}
