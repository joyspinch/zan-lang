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
  NEmpty,
  NPagination,
  NRadioButton,
  NRadioGroup,
  NSkeleton
} from 'naive-ui';
import { useResizeObserver } from '@vueuse/core';
import type { GridApi, SortModelItem } from 'zan-grid';
import { Grid } from 'zan-grid';
import '@/styles/css/zan-grid.css';
import { useAuthStore } from '@/store/modules/auth';
import { tablePreferences } from './table-preferences';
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
import ZanTableFilterBar from './table/ZanTableFilterBar.vue';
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
} from './protocol-normalizer';
import { useZanContextMenu } from './composables/useZanContextMenu';
import { isInstantFilterType, useZanFilterBar } from './composables/useZanFilterBar';
import { usePageActivity } from './composables/useVisiblePage';
import { useZanActionDispatcher } from './composables/useZanActionDispatcher';
import type { ZanTableFilterStrategyProvider } from './filter-strategy-storage';

const HeaderChartStrip = defineAsyncComponent(() => import('./HeaderChartStrip.vue'));
const LeftMasterPanel = defineAsyncComponent(() => import('./LeftMasterPanel.vue'));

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
const themeStore = useThemeStore();
const { openNaiveLayer } = useLayerScope();

const gridRef = ref<GridApi | null>(null);
const formRef = ref<any>(null);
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

const rows = shallowRef<any[]>([]);
const currentPage = ref(1);
const searchExpanded = ref(false);
const activeApiObj = ref('');
const tools = ref<any[]>([]);
const menuItems = ref<any[] | Record<string, any[]>>([]);
const summaryCards = ref<SummaryCardItem[]>([]);
const columnPresets = ref<ColumnPresetItem[]>([]);
const memoryScope = `temporary-${Date.now()}-${Math.random()}`;
const headerCharts = ref<HeaderChartSpec[]>([]);
const formItems = ref<any[]>([]);
const rightFormItems = ref<any[]>([]);
const columnConfigs = ref<any[]>([]);
const defaultHiddenFields = shallowRef(new Set<string>());
const leftPanel = ref<LeftPanelSpec | null>(null);
const leftPanelRef = ref<InstanceType<typeof LeftMasterPanel> | null>(null);
const leftPanelSelectedValue = ref<string | number | null>(null);

const params = reactive<Record<string, any>>({});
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
      const value = params[item.Field || item.field];
      return Array.isArray(value) ? value.length > 0 : value != null && value !== '';
    })
    .map(item => item.Name || item.label || item.Field || item.field)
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

const syncRows = (list: any[]) => {
  detachCellSaves();
  if (selectedRowCount.value) clearSelection();
  const nextList = Array.isArray(list) ? list : [];
  rows.value = nextList;
  updateInferredColumnTypes(nextList);
};

const handleSelectionChange = (selectedRows: any[]) => {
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

function handleFilterFieldChange(item: any, value: unknown) {
  params[item.Field || item.field] = value;
  if (isInstantFilterType(item.Type || item.type)) queryList();
}

function handleFilterInputClear(item: any) {
  if (!isInstantFilterType(item.Type || item.type)) nextTick(() => queryList());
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

const handleLeftPanelAction = (actionItem: Record<string, any>, selectedItem?: Record<string, any>) => {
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
            <div class="table-feedback" :style="{ width: `${Math.max(0, tableWidth - 18)}px` }">
              <div v-if="pending && !rows.length" role="status" aria-label="正在加载列表">
                <NSkeleton v-if="loading" text :repeat="4" />
              </div>
              <template v-else-if="leftPanel && leftPanelSelectedValue == null">
                <NSkeleton v-if="!leftPanelRef || leftPanelRef.loading" text :repeat="4" />
                <NEmpty
                  v-else
                  size="small"
                  :description="
                    leftPanelRef.failed
                      ? `请重试加载${leftPanel.title || '分类'}`
                      : `暂无可用${leftPanel.title || '分类'}`
                  "
                />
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
