<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  reactive,
  ref,
  shallowRef,
  watch
} from 'vue';
import {
  NAlert,
  NButton,
  NRadioButton,
  NRadioGroup
} from 'naive-ui';
import { useResizeObserver } from '@vueuse/core';
import type { GridApi, SortModelItem } from '@/components/zan-grid/grid';
import { Grid } from '@/components/zan-grid/grid';
import '@/styles/css/zan-grid.css';
import { useAuthStore } from '@/store/modules/auth';
import { tablePreferences } from './table-core/table-preferences';
import { useZanTableCellEdits } from './composables/useZanTableCellEdits';
import { syncServerSortParams, useZanTableData, type ZanTableConfState } from './composables/useZanTableData';
import { useZanTableOverlays } from './composables/useZanTableOverlays';
import { useZanTablePreferences } from './composables/useZanTablePreferences';
import {
  getTabField,
  getTabIndex,
  replaceApiController,
  useZanTableTabs
} from './composables/useZanTableTabs';
import { useZanTableTools } from './composables/useZanTableTools';
import ZanTableColumnChooser from './table/ZanTableColumnChooser.vue';
import ZanTableEmptyState from './table/ZanTableEmptyState.vue';
import ZanTableFilterBar from './table/ZanTableFilterBar.vue';
import ZanTablePagination from './table/ZanTablePagination.vue';
import ZanTableSummaryStrip from './table/ZanTableSummaryStrip.vue';
import ZanTableToolbar from './table/ZanTableToolbar.vue';
import { useThemeStore } from '@/store/modules/theme';
import { useShellStore } from '@/store/modules/shell';
import { useLayerScope } from './layer-helper';
import { useZanColumns } from './composables/useZanColumns';
import type {
  ColumnPresetItem,
  HeaderChartSpec,
  LeftPanelSpec,
  SummaryCardItem
} from './protocol/protocol-normalizer';
import type { ServerMenuItem } from './composables/model/context-menu-helpers';
import { useZanContextMenu } from './composables/useZanContextMenu';
import { isInstantFilterType, useZanFilterBar } from './composables/useZanFilterBar';
import { usePageActivity } from './composables/useVisiblePage';
import { useZanActionDispatcher } from './composables/useZanActionDispatcher';
import type { ZanTableFilterStrategyProvider } from './table-core/filter-strategy-storage';

type UnknownRecord = Record<string, unknown>;
type FilterFormItem = UnknownRecord & {
  Field?: string;
  field?: string;
  Name?: string;
  name?: string;
  label?: string;
  Type?: string;
  type?: string;
  placeholder?: string;
};
type ToolbarActionItem = UnknownRecord & {
  Action?: string;
  action?: string;
  Name?: string;
  name?: string;
  Type?: string;
};

const HeaderChartStrip = defineAsyncComponent(() => import('./panels/HeaderChartStrip.vue'));
const LeftMasterPanel = defineAsyncComponent(() => import('./panels/LeftMasterPanel.vue'));

interface Props {
  tableName?: string;
  apiObj?: string;
  tab?: string;
  tableParams?: UnknownRecord;
  prefetchedConf?: UnknownRecord | null;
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
  dataChange: [res: unknown, tableData: UnknownRecord[]];
  dataReload: [tableData: UnknownRecord[]];
}>();

const authStore = useAuthStore();
const shellStore = useShellStore();
const themeStore = useThemeStore();
const { openNaiveLayer } = useLayerScope();

const gridRef = ref<GridApi | null>(null);
const formRef = ref<InstanceType<typeof ZanTableFilterBar> | null>(null);
const tableMainRef = ref<HTMLElement | null>(null);
const pageRef = ref<HTMLElement | null>(null);
const isPageActive = usePageActivity();
const isUnmounted = ref(false);
const pageWidth = ref(0);
const tableWidth = ref(0);
const tableHeight = ref(0);
// Keep the last visible dimensions while KeepAlive detaches the page.
useResizeObserver(() => (isPageActive.value ? [pageRef.value, tableMainRef.value] : []), entries => {
  for (const { target, contentRect } of entries) {
    if (target === pageRef.value) pageWidth.value = contentRect.width;
    if (target === tableMainRef.value) {
      tableWidth.value = contentRect.width;
      tableHeight.value = contentRect.height;
    }
  }
});
const narrowPanel = computed(() => pageWidth.value < 840);
const compact = computed(() => tableWidth.value < 700);
const visibleFilterCount = computed(() => (compact.value ? 1 : tableWidth.value < 1040 ? 2 : 3));

const rows = shallowRef<UnknownRecord[]>([]);
const currentPage = ref(1);
const searchExpanded = ref(false);
const activeApiObj = ref('');
const tools = ref<ToolbarActionItem[]>([]);
const menuItems = ref<ServerMenuItem[] | Record<string, ServerMenuItem[]>>([]);
const summaryCards = ref<SummaryCardItem[]>([]);
const columnPresets = ref<ColumnPresetItem[]>([]);
const memoryScope = `temporary-${Date.now()}-${Math.random()}`;
const headerCharts = ref<HeaderChartSpec[]>([]);
const formItems = ref<FilterFormItem[]>([]);
const rightFormItems = ref<FilterFormItem[]>([]);
const columnConfigs = ref<UnknownRecord[]>([]);
const defaultHiddenFields = shallowRef(new Set<string>());
const leftPanel = ref<LeftPanelSpec | null>(null);
const leftPanelRef = ref<InstanceType<typeof LeftMasterPanel> | null>(null);
const leftPanelSelectedValue = ref<string | number | null>(null);

const params = reactive<UnknownRecord>({});
const conf = reactive<ZanTableConfState>({
  showPages: true,
  pageSize: 20,
  pageSizes: '10,20,50,100',
  rowHeight: undefined,
  sharedFilterFields: [],
  TreeData: false,
  Local: false,
  import: false,
  export: false,
  innerKey: 'id',
  innerName: '标题',
  selectableWhen: null
});

const pageSizesArray = computed(() =>
  String(conf.pageSizes || '10,20,50,100')
    .split(',')
    .map(item => Number(item))
    .filter(item => !Number.isNaN(item))
);

const gridHeight = computed(() => (tableHeight.value ? `${Math.floor(tableHeight.value)}px` : '100%'));
const visibleFilters = computed(() =>
  searchExpanded.value ? formItems.value : formItems.value.slice(0, visibleFilterCount.value)
);
const moreFilters = computed(() => formItems.value.slice(visibleFilterCount.value));
const hiddenFilterNames = computed(() =>
  moreFilters.value
    .filter(item => {
      const key = String(item.Field || item.field || '');
      const value = key ? params[key] : undefined;
      return Array.isArray(value) ? value.length > 0 : value != null && value !== '';
    })
    .map(item => String(item.Name || item.label || item.Field || item.field || ''))
);

const getCurrentApiRoot = () => props.apiObj;

const {
  tabs,
  tabMode,
  activePageTab,
  isPageTabs,
  activeTabKey,
  activeTabField,
  activeFilterTabValue,
  handleFilterTabChange
} = useZanTableTabs({
  params,
  currentPage,
  onRefresh: () => refresh()
});

const {
  inferredColumnTypes,
  gridRowId,
  getRowId,
  updateInferredColumnTypes,
  handleSwitchChange,
  handleRowsUpdate,
  detachCellSaves,
  clearInferredColumnTypes
} = useZanTableCellEdits({
  gridRef,
  rows,
  columnConfigs,
  conf,
  params,
  getApiObj: () => activeApiObj.value || props.apiObj,
  getUserId: () => authStore.userInfo.UserID,
  getTenantId: () => shellStore.tenantId,
  getContextRevision: () => shellStore.contextRevision,
  isUnmounted: () => isUnmounted.value
});

const selectedRowCount = ref(0);

const syncRows = (list: UnknownRecord[]) => {
  detachCellSaves();
  if (selectedRowCount.value) clearSelection();
  const nextList = Array.isArray(list) ? list : [];
  rows.value = nextList;
  updateInferredColumnTypes(nextList);
};

const handleSelectionChange = (selectedRows: UnknownRecord[]) => {
  selectedRowCount.value = Array.isArray(selectedRows) ? selectedRows.length : 0;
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

function handleFilterFieldChange(item: FilterFormItem, value: unknown) {
  const key = String(item.Field || item.field || '');
  if (key) params[key] = value;
  if (isInstantFilterType(String(item.Type || item.type || ''))) queryList();
}

function handleFilterInputClear(item: FilterFormItem) {
  if (!isInstantFilterType(String(item.Type || item.type || ''))) nextTick(() => queryList());
}

const getSelection = () => gridRef.value?.getSelectedRows() || [];

const resetQueryParams = () => {
  formRef.value?.restoreValidation?.();
  Object.keys(params).forEach(key => {
    params[key] = undefined;
  });
};

const { initFormItemOptions, clearOptionsCache, getComponentProps } = useZanFilterBar({
  items: computed(() => [...visibleFilters.value, ...rightFormItems.value]),
  isLocal: () => conf.Local
});

watch([visibleFilters, rightFormItems], initFormItemOptions, { flush: 'post' });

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
  onSwitchTab: (targetTab: string, nextParams: UnknownRecord) => {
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

const handleToolAction = (button: ToolbarActionItem, row: UnknownRecord) => {
  openActionLayer(String(button.Action || ''), button, [row]);
};

const currentPageOffset = computed(() => {
  if (!conf.showPages) return 0;
  return Math.max(0, (currentPage.value - 1) * conf.pageSize);
});

const buildColumns = useZanColumns({
  columnConfigs,
  inferredColumnTypes,
  defaultHiddenFields,
  autoRowActions,
  handleToolAction,
  handleSwitchChange
});

const syncServerSort = (sortModel: SortModelItem[]) => syncServerSortParams(conf, params, sortModel);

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

const {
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
  switchPageTab,
  handlePageSizeChange
} = useZanTableData({
  getApiObjRoot: () => props.apiObj,
  getPropTab: () => props.tab,
  getTableParams: () => props.tableParams,
  getPrefetchedConf: () => props.prefetchedConf,
  getContextParams: () => shellStore.contextParams,
  getContextRevision: () => shellStore.contextRevision,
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
  rows,
  currentPage,
  syncRows,
  clearOptionsCache,
  clearInferredColumnTypes,
  detachCellSaves,
  loadPreferences,
  resetQueryParams,
  onDataChange: (res, data) => emit('dataChange', res, data),
  onDataReload: data => emit('dataReload', data)
});

const { getCurrentServerMenuItems, getContextActionRows, findServerMenuItemByKey, buildContextMenuItems } =
  useZanContextMenu({
    menuItems,
    activeTabKey,
    rows,
    loading,
    getRowId,
    getSelection,
    getCurrentFilterStrategyState: () => getCurrentFilterStrategyState(),
    resolveContextChartCandidate: context => resolveContextChartCandidate(context)
  });

const {
  getCurrentFilterStrategyState,
  resolveContextChartCandidate,
  handleCellClick,
  handleGridCaptureDblClick,
  handleCustomContextMenuItemClick
} = useZanTableOverlays({
  gridRef,
  rows,
  columnConfigs,
  getRowId,
  getSelection,
  getCurrentApiRoot,
  getTableName: () => props.tableName,
  getPropTab: () => props.tab,
  getFilterStrategyProvider: () => props.filterStrategyProvider,
  accountKey,
  layoutScope,
  activeTabKey,
  memoryScope,
  defaultRowDblClickAction,
  openNaiveLayer,
  getCurrentServerMenuItems: () => getCurrentServerMenuItems(),
  findServerMenuItemByKey,
  getContextActionRows,
  openActionLayer,
  refresh: () => refresh(),
  clearColumnFilters
});

const handleLeftPanelAction = (actionItem: UnknownRecord, selectedItem?: UnknownRecord) => {
  const rowsToPass = selectedItem ? [selectedItem] : [];
  openActionLayer(String(actionItem.Action || 'Edit'), actionItem, rowsToPass, 'panel');
};

function clearColumnFilters() {
  gridRef.value?.setFilterModel([]);
  gridRef.value?.setAdvancedFilterModel(null);
}

const reset = () => {
  formRef.value?.restoreValidation?.();
  for (const field of resettableFields.value) delete params[field];
  queryList();
};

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
            :label="String(item.Name || item.name || '')"
          />
        </NRadioGroup>
        <NRadioGroup v-else :value="activeFilterTabValue" size="small" @update:value="handleFilterTabChange">
          <NRadioButton
            v-for="(item, idx) in tabs"
            :key="`${getTabField(item)}:${getTabIndex(item)}:${idx}`"
            :value="getTabIndex(item)"
            :label="String(item.Name || item.name || '')"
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
        @tool-click="item => openActionLayer(String(item.Action || ''), item)"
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
          @column-layout-change="handleLayoutChange"
          @cell-click="handleCellClick"
          @selection-change="handleSelectionChange"
          @sort-change="handleSortChange"
          @update-rows="handleRowsUpdate"
        >
          <template #empty>
            <ZanTableEmptyState
              :table-width="tableWidth"
              :pending="pending"
              :loading="loading"
              :rows-length="rows.length"
              :left-panel="leftPanel"
              :left-panel-selected-value="leftPanelSelectedValue"
              :left-panel-ready="Boolean(leftPanelRef)"
              :left-panel-loading="Boolean(leftPanelRef?.loading)"
              :left-panel-failed="Boolean(leftPanelRef?.failed)"
              :filtered-result="filteredResult"
              @reset="reset"
              @clear-column-filters="clearColumnFilters"
            />
          </template>
        </Grid>
      </div>

      <ZanTablePagination
        v-if="conf.showPages && !listError"
        v-model:page="currentPage"
        :page-size="conf.pageSize"
        :page-sizes="pageSizesArray"
        :total="total"
        :compact="compact"
        @update:page="getData()"
        @update:page-size="handlePageSizeChange"
      />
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

</style>
