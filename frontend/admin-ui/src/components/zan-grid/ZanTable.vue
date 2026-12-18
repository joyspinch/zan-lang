<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  markRaw,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch
} from 'vue';
import {
  NButton,
  NCheckbox,
  NCheckboxGroup,
  NCollapse,
  NCollapseItem,
  NDropdown,
  NForm,
  NFormItem,
  NGi,
  NGrid,
  NPagination,
  NPopover,
  NRadioButton,
  NRadioGroup,
  NSpace,
  NTag
} from 'naive-ui';
import { LAYOUT_SCROLL_EL_ID } from '@sa/materials';
import type { CellRendererParams, ColumnDef, GridApi, GridContextMenuContext } from 'zan-grid';
import { Grid } from 'zan-grid';
import { fieldAsync, getListAsync, listConfAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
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
  buildNavigateParams,
  getServerMenuAction,
  getServerMenuChildren,
  getServerMenuName,
  isServerMenuSeparator,
  normalizeNavigateTarget,
  resolveServerMenuRowRequirement,
  useZanContextMenu
} from './composables/useZanContextMenu';
import {
  getFilterPlaceholder,
  getFormComponent,
  isInstantFilterType,
  useZanFilterBar
} from './composables/useZanFilterBar';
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

const dictStore = useDictStore();
const shellStore = useShellStore();
const { openNaiveLayer } = useLayerScope();

const LegacySelectEditor = markRaw(LegacySelectCellEditor);
const LegacyIconEditor = markRaw(LegacyIconCellEditor);

const gridRef = ref<GridApi | null>(null);
const formRef = ref<any>(null);
const tableMainRef = ref<HTMLElement | null>(null);
const paginationRef = ref<HTMLElement | null>(null);

const loading = ref(false);
const rows = shallowRef<any[]>([]);
const inferredColumnTypes = shallowRef<Record<string, ColumnDef['type']>>({});
const total = ref(0);
const currentPage = ref(1);
const searchExpanded = ref<string[]>(['1']);
const tabs = ref<any[]>([]);
const tabMode = ref<'pages' | 'tags'>('tags');
const activeApiObj = ref('');
const currentApiRoot = ref('');
const activePageTab = ref('');
const tools = ref<any[]>([]);
const menuItems = ref<any[] | Record<string, any[]>>([]);
const summaryCards = ref<SummaryCardItem[]>([]);
const columnPresets = ref<ColumnPresetItem[]>([]);
const activeColumnPreset = ref('');
const headerCharts = ref<HeaderChartSpec[]>([]);
const navigationStack = ref<Array<{ apiObj: string; title: string; params: Record<string, any> }>>([]);
const formItems = ref<any[]>([]);
const rightFormItems = ref<any[]>([]);
const columnConfigs = ref<any[]>([]);
const hiddenFields = ref<string[]>([]);
const leftPanel = ref<LeftPanelSpec | null>(null);
const leftPanelRef = ref<InstanceType<typeof LeftMasterPanel> | null>(null);
const leftPanelSelectedValue = ref<string | number | null>(null);
const columnPopoverVisible = ref(false);
const tableMainHeight = ref(0);

const params = reactive<Record<string, any>>({});
const conf = reactive({
  showPages: true,
  pageSize: 20,
  pageSizes: '10,20,50,100',
  rowHeight: 36,
  sharedFilterFields: [] as string[],
  TreeData: false,
  Local: false,
  import: false,
  export: false,
  innerKey: 'id',
  innerName: '标题',
  selectableWhen: null as RowSelectableRule | null
});

const lastRowsSnapshot = shallowRef<Record<string, Record<string, any>>>({});
const ignoredUpdates = new Set<string>();
let dataAbortController: AbortController | null = null;
let confAbortController: AbortController | null = null;
let dataRequestSeq = 0;
let navSeq = 0;
let isPageActive = true;
let pendingContextRefresh = false;

const pageSizesArray = computed(() =>
  String(conf.pageSizes || '10,20,50,100')
    .split(',')
    .map(item => Number(item))
    .filter(item => !Number.isNaN(item))
);

const gridHeight = computed(() => {
  if (tableMainHeight.value > 0) {
    return `${tableMainHeight.value}px`;
  }

  return '100%';
});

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

const getCurrentApiRoot = () => currentApiRoot.value || props.apiObj;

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

const activeFilterTabValue = computed({
  get: () => String(params[activeTabField.value] ?? params.tab ?? ''),
  set: (val: string) => {
    const field = activeTabField.value;
    params[field] = val;
    if (field !== 'tab') {
      params.tab = val;
    }
  }
});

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

let tableMainResizeObserver: ResizeObserver | null = null;
let resizeRafId: number | null = null;

const cancelScheduledResize = () => {
  if (resizeRafId !== null) {
    window.cancelAnimationFrame(resizeRafId);
    resizeRafId = null;
  }
};

const syncTableMainHeight = () => {
  if (isUnmounted || !isPageActive) return;
  const tableMainRect = tableMainRef.value?.getBoundingClientRect();
  if (!tableMainRect || (tableMainRect.width === 0 && tableMainRect.height === 0)) return;

  const modalBodyEl = props.embedded
    ? (tableMainRef.value?.closest('.zan-subtable-modal-body') as HTMLElement | null)
    : null;
  const layoutScrollEl = modalBodyEl ? null : document.querySelector<HTMLElement>(`#${LAYOUT_SCROLL_EL_ID}`);
  const viewportBottom =
    modalBodyEl?.getBoundingClientRect().bottom || layoutScrollEl?.getBoundingClientRect().bottom || window.innerHeight;
  const layoutContentEl = modalBodyEl
    ? null
    : (tableMainRef.value?.closest('.flex-grow.bg-layout.transition-300') as HTMLElement | null) || null;
  const layoutContentBottomInset = modalBodyEl
    ? 14
    : layoutContentEl
      ? Math.ceil(parseFloat(getComputedStyle(layoutContentEl).paddingBottom || '0'))
      : 8;
  const paginationHeight = conf.showPages ? Math.ceil(paginationRef.value?.getBoundingClientRect().height || 0) : 0;
  const nextHeight = Math.max(180, Math.floor(viewportBottom - tableMainRect.top - paginationHeight - layoutContentBottomInset));

  if (nextHeight !== tableMainHeight.value) {
    tableMainHeight.value = nextHeight;
  }
};

const scheduleSyncTableMainHeight = () => {
  if (isUnmounted || !isPageActive) return;
  if (resizeRafId !== null) return;
  resizeRafId = window.requestAnimationFrame(() => {
    resizeRafId = null;
    syncTableMainHeight();
  });
};

const fallbackRowIds = new WeakMap<object, string>();
let nextFallbackRowId = 1;

const getRowId = (row: any) => {
  const rowId = row?.[conf.innerKey] ?? row?.id ?? row?.ID;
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

const normalizeSnapshot = (list: any[]) => {
  const snapshot: Record<string, Record<string, any>> = {};
  list.forEach(item => {
    snapshot[String(getRowId(item))] = { ...item };
  });
  return snapshot;
};

const selectedRowCount = ref(0);

const syncRows = (list: any[]) => {
  const nextList = Array.isArray(list) ? list : [];
  rows.value = nextList;
  updateInferredColumnTypes(nextList);
  lastRowsSnapshot.value = normalizeSnapshot(nextList);
  selectedRowCount.value = 0;
};

const handleSelectionChange = (selectedRows: any[]) => {
  selectedRowCount.value = Array.isArray(selectedRows) ? selectedRows.length : 0;
};

const handleGridCaptureClick = (event: MouseEvent) => {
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
  const rowId = td.getAttribute('data-row-id');
  const sourceIdxRaw = td.getAttribute('data-source-index');
  const sourceIdx = sourceIdxRaw !== null ? Number(sourceIdxRaw) : -1;
  const matchedRow =
    rows.value.find(item => String(getRowId(item)) === String(rowId)) ??
    (Number.isInteger(sourceIdx) && sourceIdx >= 0 ? rows.value[sourceIdx] : undefined);
  if (!matchedRow) return;

  const current = getSelection();
  const clickedKey = String(getRowId(matchedRow));
  if (event.ctrlKey || event.metaKey) {
    const exists = current.some(item => String(getRowId(item)) === clickedKey);
    const next = exists
      ? current.filter(item => String(getRowId(item)) !== clickedKey)
      : [...current, matchedRow];
    gridRef.value?.setSelectedRows(next);
    selectedRowCount.value = next.length;
    return;
  }
  gridRef.value?.setSelectedRows([matchedRow]);
  selectedRowCount.value = 1;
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
  const rowId = td.getAttribute('data-row-id');
  const sourceIdxRaw = td.getAttribute('data-source-index');
  const sourceIdx = sourceIdxRaw !== null ? Number(sourceIdxRaw) : -1;
  const matchedRow =
    rows.value.find(item => String(getRowId(item)) === String(rowId)) ??
    (Number.isInteger(sourceIdx) && sourceIdx >= 0 ? rows.value[sourceIdx] : undefined);
  if (!matchedRow) return;

  const defaultAction = defaultRowDblClickAction.value;
  if (!defaultAction) return;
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

// Keep toolbar clean: always show primary non-row buttons + up to 2 key row buttons; collapse extra row actions into "更多操作"
const primaryToolbarTools = computed<any[]>(() => {
  const all = visibleToolbarTools.value;
  if (all.length <= 4) return all;
  const nonRow = all.filter(it => !isToolNeedRow(it));
  const rowOnly = all.filter(it => isToolNeedRow(it));
  const prioritizedRow = [...rowOnly].sort((a, b) => {
    const score = (x: any) => {
      const n = String(x.Name || '');
      if (/^编辑/.test(n)) return 1;
      if (/^删除|^移出/.test(n)) return 2;
      return 10;
    };
    return score(a) - score(b);
  });
  return [...nonRow, ...prioritizedRow.slice(0, 2)];
});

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

const handleFilterFieldChange = (item: any) => {
  if (isInstantFilterType(item?.Type || item?.type)) {
    currentPage.value = 1;
    refresh();
  }
};

const handleFilterInputClear = () => {
  currentPage.value = 1;
  refresh();
};

const getSelection = () => gridRef.value?.getSelectedRows() || [];
const resolvedFilterStrategyProvider = computed(() => props.filterStrategyProvider || defaultFilterStrategyProvider);
const filterStrategyTableKey = computed(() => {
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
  openNaiveLayer({
    title: '过滤策略',
    component: FilterStrategyContent,
    componentProps: {
      provider: resolvedFilterStrategyProvider.value,
      tableKey: filterStrategyTableKey.value,
      currentState: getCurrentFilterStrategyState(),
      onApplyState: (state: any) => {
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

const applyQueryParams = (nextParams: Record<string, any>) => {
  Object.entries(nextParams).forEach(([key, value]) => {
    params[key] = value;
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
  refreshLeftPanel: () => leftPanelRef.value?.refresh(),
  refreshTable: () => refresh(),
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
    .filter(column => !hiddenFields.value.includes(column.field || column.prop))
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
        sortable: column.sortable !== false,
        filterable: column.filter !== '' && column.filter !== false,
        editable: Boolean(column.editable) && !['button', 'image', 'media-info', 'media', 'tag', 'tags', 'progress', 'switch', 'boolean', 'bool'].includes(type),
        type: valueType,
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
      field: '__zan_inline_actions',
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

const visibleColumnOptions = computed(() =>
  columnConfigs.value.map(column => ({
    label: column.headerName || column.label || column.field || column.prop,
    value: column.field || column.prop
  }))
);

const visibleColumnValues = computed({
  get: () =>
    visibleColumnOptions.value
      .filter(option => !hiddenFields.value.includes(option.value))
      .map(option => option.value),
  set: (values: string[]) => {
    hiddenFields.value = visibleColumnOptions.value
      .map(option => option.value)
      .filter(value => !values.includes(value));
  }
});

let loadingDelayTimer: ReturnType<typeof setTimeout> | null = null;
const clearLoadingDelayTimer = () => {
  if (loadingDelayTimer !== null) {
    clearTimeout(loadingDelayTimer);
    loadingDelayTimer = null;
  }
};

const getData = async () => {
  const apiObj = activeApiObj.value || props.apiObj;
  if (!apiObj || isUnmounted) return;

  dataAbortController?.abort();
  const controller = new AbortController();
  dataAbortController = controller;
  const seq = ++dataRequestSeq;
  clearLoadingDelayTimer();
  loadingDelayTimer = setTimeout(() => {
    if (!isUnmounted && seq === dataRequestSeq) {
      loading.value = true;
    }
  }, 120);

  try {
    const requestData: Record<string, any> = {
      ...shellStore.contextParams,
      page: currentPage.value,
      pageSize: conf.pageSize,
      ...params,
      ...props.tableParams
    };

    Object.keys(requestData).forEach(key => {
      const value = requestData[key];
      if (value === undefined || value === 'NaN') {
        requestData[key] = undefined;
      } else if (Array.isArray(value)) {
        requestData[key] = value.join(',');
      }
    });

    const res: any = await getListAsync(conf.Local, apiObj, requestData, controller.signal);
    if (isUnmounted || seq !== dataRequestSeq || controller.signal.aborted) return;

    const responseData = res?.data ?? {};
    const data = Array.isArray(responseData)
      ? responseData
      : responseData.data ?? responseData.Data ?? responseData.rows ?? responseData.items ?? [];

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
    if (error?.code === 'ERR_CANCELED' || controller.signal.aborted) return;
    console.error('获取数据失败:', error);
  } finally {
    if (seq === dataRequestSeq) {
      clearLoadingDelayTimer();
      loading.value = false;
    }
  }
};

const refresh = () => {
  getData();
};

const clearLocalCaches = () => {
  clearOptionsCache();
  inferredColumnTypes.value = {};
  ignoredUpdates.clear();
};

const applyColumnPreset = (presetKey: string) => {
  activeColumnPreset.value = presetKey;
  const preset = columnPresets.value.find(p => p.key === presetKey);
  if (!preset) return;
  const visibleSet = new Set(preset.fields);
  hiddenFields.value = columnConfigs.value
    .map((c: any) => String(c.field || c.prop || ''))
    .filter(f => f && !visibleSet.has(f));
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

  if (normalized.conf) {
    Object.assign(conf, normalized.conf);
  }

  if (!options.keepTabs) {
    tabs.value = normalized.tabs;
    tabMode.value = resolveTabMode(normalized.raw);
  }

  tools.value = normalized.tools;
  menuItems.value = normalized.menuItems;
  summaryCards.value = normalized.summary;
  columnPresets.value = normalized.columnPresets;
  headerCharts.value = normalized.charts;
  leftPanel.value = normalized.leftPanel;
  formItems.value = normalized.filters;
  rightFormItems.value = normalized.filterRight;
  columnConfigs.value = normalized.columns;
  hiddenFields.value = normalized.hiddenFields;
  if (columnPresets.value.length > 0) {
    applyColumnPreset(columnPresets.value[0].key);
  } else {
    activeColumnPreset.value = '';
  }

  if (!isPageTabs.value && tabs.value.length > 0) {
    const firstTab = tabs.value[0];
    const initialVal = props.tab || getTabIndex(firstTab);
    const field = getTabField(firstTab);
    params[field] = initialVal;
    params.tab = initialVal;
  }

  await initFormItemOptions();
};

const handleLeftPanelSelect = (value: string | number) => {
  if (!leftPanel.value) return;
  leftPanelSelectedValue.value = value;
  params[leftPanel.value.paramField] = value;
  currentPage.value = 1;
  getData();
};

const handleLeftPanelAction = (actionItem: Record<string, any>, selectedItem?: Record<string, any>) => {
  const rowsToPass = selectedItem ? [selectedItem] : [];
  openActionLayer(String(actionItem.Action || 'Edit'), actionItem, rowsToPass, () => {
    leftPanelRef.value?.refresh();
    refresh();
  });
};

const navigateBack = async () => {
  const previous = navigationStack.value.pop();
  if (!previous) return;
  await navigateToApiObj(previous.apiObj, previous.params);
};

const navigateToApiObj = async (
  nextApiObj: string,
  nextParams: Record<string, any> = {},
  initialRawConf?: Record<string, any> | null
) => {
  if (!nextApiObj || isUnmounted) return;
  const currentNav = ++navSeq;
  dataAbortController?.abort();

  resetQueryParams();
  currentPage.value = 1;
  activePageTab.value = '';
  leftPanelSelectedValue.value = null;
  currentApiRoot.value = nextApiObj;
  activeApiObj.value = nextApiObj;

  await loadTableConf(activeApiObj.value, { rawConf: initialRawConf });
  if (isUnmounted || currentNav !== navSeq) return;

  if (isPageTabs.value && tabs.value.length > 0) {
    const firstTabIndex = getTabIndex(tabs.value[0]);
    activePageTab.value = firstTabIndex;
    activeApiObj.value = appendApiPath(getCurrentApiRoot(), firstTabIndex);
    await loadTableConf(activeApiObj.value, { keepTabs: true });
    if (isUnmounted || currentNav !== navSeq) return;
  }

  applyQueryParams(nextParams);
  if (!leftPanel.value) {
    await getData();
  }
  if (isUnmounted || currentNav !== navSeq) return;
  await nextTick();
  syncTableMainHeight();
};

const handleCustomContextMenuItemClick = async (key: string, context: GridContextMenuContext) => {
  if (key.startsWith(SERVER_MENU_ACTION_KEY_PREFIX)) {
    const serverItem = findServerMenuItemByKey(getCurrentServerMenuItems(), key);
    if (!serverItem) return;

    const action = getServerMenuAction(serverItem);
    const normalizedAction = action.toLowerCase();
    const navigateTarget = normalizeNavigateTarget(action);
    const contextRows = getContextActionRows(context);

    if (normalizedAction === 'refresh') {
      refresh();
      return;
    }

    if (normalizedAction === 'selectall') {
      gridRef.value?.setSelectedRows(rows.value);
      return;
    }

    if (navigateTarget) {
      openActionLayer(action, serverItem, contextRows);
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
    gridRef.value?.setFilterModel([]);
    gridRef.value?.setAdvancedFilterModel(null);
    return;
  }

  if (key === 'openChart') {
    openContextChartLayer(context);
  }
};

const switchPageTab = async (tabIndex: string, overrideParams?: Record<string, any>) => {
  if (!tabIndex || isUnmounted) return;
  const currentNav = ++navSeq;
  dataAbortController?.abort();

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
  await getData();
};

const reset = () => {
  formRef.value?.restoreValidation?.();
  Object.keys(params).forEach(key => {
    params[key] = undefined;
  });
  if (tabs.value.length > 0) {
    const firstTab = tabs.value[0];
    const initialVal = getTabIndex(firstTab);
    const field = getTabField(firstTab);
    params[field] = initialVal;
    params.tab = initialVal;
  }
  currentPage.value = 1;
  getData();
};

const handleSortChange = (sortModel: Array<{ field: string; sort: string }>) => {
  if (!conf.showPages) return;

  if (sortModel.length > 0) {
    params.sortField = sortModel.map(item => item.field).join(',');
    params.sortOrder = sortModel.map(item => item.sort).join(',');
  } else {
    delete params.sortField;
    delete params.sortOrder;
  }

  currentPage.value = 1;
  getData();
};

const handleRowsUpdate = async (nextRows: any[]) => {
  const changes: Array<{ row: any; field: string; value: any }> = [];

  nextRows.forEach(row => {
    const rowId = String(getRowId(row));
    const previous = lastRowsSnapshot.value[rowId];

    if (!previous) return;

    Object.keys(row).forEach(field => {
      if (row[field] !== previous[field]) {
        changes.push({ row, field, value: row[field] });
      }
    });
  });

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

const init = async () => {
  if (!props.apiObj) return;

  try {
    await navigateToApiObj(props.apiObj, {}, props.prefetchedConf);
  } catch (error) {
    console.error('初始化列表失败:', error);
  }
};

let isUnmounted = false;

onMounted(() => {
  isUnmounted = false;
  nextTick(() => {
    if (isUnmounted) return;
    syncTableMainHeight();

    if (typeof ResizeObserver !== 'undefined' && tableMainRef.value) {
      tableMainResizeObserver = new ResizeObserver(() => {
        scheduleSyncTableMainHeight();
      });

      tableMainResizeObserver.observe(tableMainRef.value);

      const modalBodyEl = props.embedded
        ? (tableMainRef.value?.closest('.zan-subtable-modal-body') as HTMLElement | null)
        : null;
      const layoutScrollEl = modalBodyEl ? null : document.querySelector<HTMLElement>(`#${LAYOUT_SCROLL_EL_ID}`);
      if (paginationRef.value) {
        tableMainResizeObserver.observe(paginationRef.value);
      }
      if (modalBodyEl) {
        tableMainResizeObserver.observe(modalBodyEl);
      } else if (layoutScrollEl) {
        tableMainResizeObserver.observe(layoutScrollEl);
      }
    }
  });

  window.addEventListener('resize', scheduleSyncTableMainHeight);
  init();
});

watch(
  () => shellStore.contextRevision,
  () => {
    if (isUnmounted || !(activeApiObj.value || props.apiObj)) return;
    if (!isPageActive) {
      pendingContextRefresh = true;
      return;
    }
    currentPage.value = 1;
    navigateToApiObj(activeApiObj.value || props.apiObj);
  }
);

onActivated(() => {
  isPageActive = true;
  scheduleSyncTableMainHeight();
  if (pendingContextRefresh && !isUnmounted && (activeApiObj.value || props.apiObj)) {
    pendingContextRefresh = false;
    currentPage.value = 1;
    navigateToApiObj(activeApiObj.value || props.apiObj);
  }
});

onDeactivated(() => {
  isPageActive = false;
  cancelScheduledResize();
  clearLoadingDelayTimer();
  dataAbortController?.abort();
  confAbortController?.abort();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  isPageActive = false;
  clearLoadingDelayTimer();
  cancelScheduledResize();
  dataAbortController?.abort();
  confAbortController?.abort();
  dataAbortController = null;
  confAbortController = null;
  tableMainResizeObserver?.disconnect();
  tableMainResizeObserver = null;
  window.removeEventListener('resize', scheduleSyncTableMainHeight);
  clearLocalCaches();
});
</script>

<template>
  <div class="h-full flex min-h-0">
    <LeftMasterPanel
      v-if="leftPanel"
      ref="leftPanelRef"
      :spec="leftPanel"
      :api-obj="activeApiObj || apiObj"
      :selected-value="leftPanelSelectedValue"
      @select="handleLeftPanelSelect"
      @action="handleLeftPanelAction"
    />
    <div class="zan-table-container flex-1 min-w-0">
    <div v-if="navigationStack.length > 0" class="flex items-center gap-8px mb-8px">
      <NButton size="small" quaternary type="primary" @click="navigateBack">
        ← 返回上一级
      </NButton>
      <span class="text-12px text-#888">{{ activeApiObj }}</span>
    </div>

    <div
      v-if="summaryCards.length > 0"
      class="grid gap-10px mb-10px"
      :class="
        summaryCards.length >= 6
          ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6'
          : summaryCards.length === 5
            ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5'
            : summaryCards.length === 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : 'grid-cols-2 sm:grid-cols-4'
      "
    >
      <div
        v-for="(card, idx) in summaryCards"
        :key="idx"
        class="summary-kpi-card"
        :style="{ '--kpi-accent': ['rgb(var(--primary-color))', '#0ea5e9', '#7c3aed', '#16a34a'][idx % 4] }"
      >
        <div class="summary-kpi-label">{{ card.label }}</div>
        <div class="summary-kpi-value tabular-nums">
          {{ card.value }}<span v-if="card.suffix" class="summary-kpi-suffix">{{ card.suffix }}</span>
        </div>
      </div>
    </div>

    <HeaderChartStrip
      v-if="headerCharts.length > 0"
      :charts="headerCharts"
      :rows="rows"
      :columns="columnConfigs"
    />

    <div v-if="formItems.length > 0 && formItems.length <= 3" class="zan-table-header zan-table-inline-filter">
      <NForm ref="formRef" :model="params" inline label-placement="left" label-width="auto" :show-feedback="false" size="small" class="inline-filter-form">
        <NFormItem
          v-for="item in formItems"
          :key="item.Field || item.field"
          :label="item.Name || item.label"
          :path="item.Field || item.field"
          class="inline-filter-item"
        >
          <component
            :is="getFormComponent(item.Type)"
            v-model:value="params[item.Field]"
            v-bind="getComponentProps(item)"
            size="small"
            :placeholder="getFilterPlaceholder(item)"
            style="min-width: 170px; width: 190px"
            @update:value="handleFilterFieldChange(item)"
            @clear="handleFilterInputClear"
            @keyup.enter="refresh"
          />
        </NFormItem>
        <div class="inline-filter-actions">
          <NButton size="small" type="primary" @click="refresh">查询</NButton>
          <NButton size="small" @click="reset">重置</NButton>
        </div>
      </NForm>
    </div>

    <NCollapse v-else-if="formItems.length > 3" v-model:expanded-names="searchExpanded" class="zan-table-header">
      <NCollapseItem name="1">
        <template #header>
          <div class="search-header">
            <span class="search-title">搜索</span>
          </div>
        </template>

        <div class="search-form-wrapper">
          <NForm ref="formRef" :model="params" label-placement="left" label-width="auto" :show-feedback="false" size="small">
            <NGrid :cols="4" :x-gap="12" :y-gap="8" responsive="screen" class="search-form-items">
              <NGi v-for="item in formItems" :key="item.Field || item.field">
                <NFormItem :label="item.Name || item.label" :path="item.Field || item.field">
                  <component
                    :is="getFormComponent(item.Type)"
                    v-model:value="params[item.Field]"
                    v-bind="getComponentProps(item)"
                    size="small"
                    :placeholder="getFilterPlaceholder(item)"
                    style="width: 100%"
                    @update:value="handleFilterFieldChange(item)"
                    @clear="handleFilterInputClear"
                    @keyup.enter="refresh"
                  />
                </NFormItem>
              </NGi>
            </NGrid>
            <div class="search-actions">
              <NButton size="small" @click="reset">重置</NButton>
              <NButton size="small" type="primary" @click="refresh">查询</NButton>
            </div>
          </NForm>
        </div>
      </NCollapseItem>
    </NCollapse>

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

    <div class="zan-table-toolbar">
      <div class="left-panel">
        <NButton
          v-for="(item, index) in primaryToolbarTools"
          :key="`${item.Action || item.Name || index}`"
          size="small"
          :type="getButtonType(item.Type)"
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
        <NTag v-if="selectedRowCount > 0" size="small" :bordered="false" type="info" round>
          已选 {{ selectedRowCount }} 项
        </NTag>
      </div>

      <div class="right-panel">
        <div v-if="rightFormItems.length > 0" class="right-form">
          <div v-for="item in rightFormItems" :key="item.Field" class="right-form-item">
            <component
              :is="getFormComponent(item.Type)"
              v-model:value="params[item.Field]"
              v-bind="getComponentProps(item)"
              :placeholder="item.Name || item.placeholder"
              class="right-form-component"
              @update:value="handleFilterFieldChange(item)"
              @clear="handleFilterInputClear"
              @keyup.enter="refresh"
            />
          </div>
        </div>

        <NButton v-if="rightFormItems.length > 0" type="primary" size="small" @click="refresh">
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
            <SvgIcon icon="material-symbols:file-upload" />
          </template>
          导出
        </NButton>

        <NButton size="small" title="刷新列表" @click="refresh">
          <template #icon>
            <SvgIcon icon="mdi:refresh" />
          </template>
          刷新
        </NButton>

        <NPopover v-model:show="columnPopoverVisible" trigger="click" placement="bottom-end">
          <template #trigger>
            <NButton size="small" title="显示/隐藏列">
              <template #icon>
                <SvgIcon icon="mdi:view-column-outline" />
              </template>
              列
            </NButton>
          </template>
          <div class="column-chooser">
            <NCheckboxGroup v-model:value="visibleColumnValues">
              <NSpace vertical size="small">
                <NCheckbox v-for="option in visibleColumnOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </NCheckbox>
              </NSpace>
            </NCheckboxGroup>
          </div>
        </NPopover>
      </div>
    </div>

    <div
      ref="tableMainRef"
      class="zan-table-main"
      @click.capture="handleGridCaptureClick"
      @dblclick.capture="handleGridCaptureDblClick"
    >
      <Grid
        ref="gridRef"
        :columns="buildColumns"
        :rows="rows"
        :height="gridHeight"
        :row-height="conf.rowHeight || 36"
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
      />
    </div>

    <div v-if="conf.showPages" ref="paginationRef" class="zan-table-pagination">
      <NPagination
        v-model:page="currentPage"
        :page-size="conf.pageSize"
        :page-sizes="pageSizesArray"
        :item-count="total"
        size="small"
        show-size-picker
        show-quick-jumper
        @update:page="getData"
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
  overflow: hidden;
}

.zan-table-header,
.zan-table-tabs,
.zan-table-toolbar {
  flex-shrink: 0;
  padding: 8px 10px;
  background: var(--n-color);
  border-bottom: 1px solid var(--n-border-color);
}

.summary-kpi-card {
  position: relative;
  overflow: hidden;
  border-radius: 10px;
  padding: 10px 14px;
  border: 1px solid var(--n-border-color, rgba(148, 163, 184, 0.24));
  border-left: 3px solid var(--kpi-accent, rgb(var(--primary-color)));
  background: var(--n-color, rgb(var(--container-bg-color)));
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.summary-kpi-card:hover {
  border-color: color-mix(in srgb, var(--kpi-accent, rgb(var(--primary-color))) 35%, var(--n-border-color, rgba(148, 163, 184, 0.24)));
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
}

.summary-kpi-label {
  font-size: 12px;
  opacity: 0.68;
}

.summary-kpi-value {
  margin-top: 4px;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.summary-kpi-suffix {
  font-size: 12px;
  font-weight: 400;
  margin-left: 4px;
  opacity: 0.65;
}

.zan-table-inline-filter {
  padding: 8px 12px;
}

.inline-filter-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

.inline-filter-item {
  margin-right: 0 !important;
}

.inline-filter-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search-form-wrapper {
  padding-top: 8px;
}

.search-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.search-title {
  font-weight: 600;
}

.zan-table-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: nowrap;
}

.left-panel {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}

.right-panel {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: nowrap;
  margin-left: auto;
  min-width: 0;
}

.right-form {
  display: flex;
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

.zan-table-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.zan-table-main :deep(.zan-grid) {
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

.zan-table-pagination {
  flex-shrink: 0;
  padding: 10px;
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--n-border-color);
  background: var(--n-color);
}

.column-chooser {
  min-width: 180px;
  max-height: 260px;
  overflow: auto;
}
</style>
