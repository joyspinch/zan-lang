import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { SortModelItem } from '@/components/zan-grid/grid';
import { getListAsync, listConfAsync } from '@/service/api/common';
import { createPageQuery } from '../protocol/page-query';
import {
  normalizeHeaderCharts,
  normalizeSummaryCards,
  normalizeTableConfResponse,
  type ColumnPresetItem,
  type HeaderChartSpec,
  type LeftPanelSpec,
  type RowSelectableRule,
  type SummaryCardItem
} from '../protocol/protocol-normalizer';
import { appendApiPath, getTabField, getTabIndex, resolveTabMode } from './useZanTableTabs';
import {
  buildListRequestParams,
  computeDefaultHiddenFields,
  extractListResponseData,
  extractSharedFilterParams,
  resolveListErrorMessage
} from './model/table-data-helpers';

type UnknownRecord = Record<string, unknown>;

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

export function syncServerSortParams(
  conf: Pick<ZanTableConfState, 'showPages'>,
  params: UnknownRecord,
  sortModel: SortModelItem[]
) {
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
  getTableParams: () => UnknownRecord;
  getPrefetchedConf: () => UnknownRecord | null;
  getContextParams: () => UnknownRecord;
  getContextRevision: () => number;
  isPageActive: Ref<boolean>;
  isUnmounted: Ref<boolean>;
  params: UnknownRecord;
  conf: ZanTableConfState;
  activeApiObj: Ref<string>;
  tabs: Ref<UnknownRecord[]>;
  tabMode: Ref<'tags' | 'pages'>;
  activePageTab: Ref<string>;
  isPageTabs: ComputedRef<boolean>;
  activeTabField: ComputedRef<string>;
  tools: Ref<UnknownRecord[]>;
  menuItems: Ref<UnknownRecord[] | Record<string, UnknownRecord[]>>;
  summaryCards: Ref<SummaryCardItem[]>;
  columnPresets: Ref<ColumnPresetItem[]>;
  headerCharts: Ref<HeaderChartSpec[]>;
  formItems: Ref<UnknownRecord[]>;
  rightFormItems: Ref<UnknownRecord[]>;
  columnConfigs: Ref<UnknownRecord[]>;
  defaultHiddenFields: Ref<Set<string>>;
  searchExpanded: Ref<boolean>;
  leftPanel: Ref<LeftPanelSpec | null>;
  leftPanelSelectedValue: Ref<string | number | null>;
  rows: Ref<UnknownRecord[]>;
  currentPage: Ref<number>;
  syncRows: (list: UnknownRecord[]) => void;
  clearOptionsCache: () => void;
  clearInferredColumnTypes: () => void;
  detachCellSaves: () => void;
  loadPreferences: (apiObj: string) => void;
  resetQueryParams: () => void;
  onDataChange: (res: unknown, data: UnknownRecord[]) => void;
  onDataReload: (data: UnknownRecord[]) => void;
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

  type ListQuery = { apiObj: string; data: UnknownRecord };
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
      .map(item => String(item.Field || item.field || ''))
      .filter(
        field =>
          Boolean(field) &&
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
    const data = buildListRequestParams(
      getContextParams(),
      currentPage.value,
      conf.pageSize,
      params,
      getTableParams()
    );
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
      const res = (await getListAsync(conf.Local, input.apiObj, input.data, read.signal)) as {
        error?: unknown;
        data?: unknown;
      };
      if (read.signal.aborted) return;
      if (res?.error) throw res.error;
      const responseData = (res?.data ?? {}) as UnknownRecord;
      const { rows: data, total: nextTotal } = extractListResponseData(responseData);

      listError.value = '';
      refreshError.value = '';
      displayedKey = read.key;
      filteredResult.value = resettableFields.value.some(field => input.data[field] != null && input.data[field] !== '');
      syncRows(data);
      total.value = nextTotal;
      if (Array.isArray(responseData.summary) || Array.isArray(responseData.Summary)) {
        summaryCards.value = normalizeSummaryCards(responseData.summary ?? responseData.Summary);
      }
      if (Array.isArray(responseData.charts) || Array.isArray(responseData.Charts)) {
        headerCharts.value = normalizeHeaderCharts(responseData.charts ?? responseData.Charts);
      }

      onDataChange(res, data);
      onDataReload(data);
    } catch (error: unknown) {
      const errCode = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
      if (read.signal.aborted || errCode === 'ERR_CANCELED') return;
      const reason = resolveListErrorMessage(error);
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
    opts: { keepTabs?: boolean; rawConf?: UnknownRecord | null; confParams?: UnknownRecord } = {}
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
    defaultHiddenFields.value = computeDefaultHiddenFields(
      normalized.columns,
      columnPresets.value,
      normalized.hiddenFields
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

  async function loadTable(initialRawConf?: UnknownRecord | null) {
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

  async function switchPageTab(tabIndex: string, overrideParams?: UnknownRecord) {
    if (!tabIndex || isUnmounted.value) return;
    const currentNav = ++navSeq;
    cancelListRead();
    leftPanel.value = null;
    leftPanelSelectedValue.value = null;
    syncRows([]);
    total.value = 0;

    const preserved = extractSharedFilterParams(params, conf.sharedFilterFields);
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
