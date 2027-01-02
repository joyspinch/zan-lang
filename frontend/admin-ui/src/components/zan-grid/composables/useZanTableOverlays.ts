import { computed, defineAsyncComponent, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { ColumnDef, GridApi, GridContextMenuContext } from '@/components/zan-grid/grid';
import type { OpenNaiveLayerOptions } from '../layer-helper';
import { resolveContextChartCandidate as resolveGridContextChartCandidate } from '../panels/chart-adapter';
import {
  cloneFilterStrategyState,
  defaultFilterStrategyProvider,
  type ZanTableFilterStrategyProvider,
  type ZanTableFilterStrategyState
} from '../table-core/filter-strategy-storage';
import { getServerMenuAction, SERVER_MENU_ACTION_KEY_PREFIX } from './useZanContextMenu';
import type { ServerMenuItem } from './model/context-menu-helpers';
import {
  buildFilterStrategyTableKey,
  resolveRowByDomMeta,
  toggleRowInSelection
} from './model/table-overlays-helpers';

const FilterStrategyContent = defineAsyncComponent(() => import('../modals/FilterStrategyContent.vue'));
const GridChartContent = defineAsyncComponent(() => import('../modals/GridChartContent.vue'));

type RowRecord = Record<string, unknown>;

export interface UseZanTableOverlaysOptions {
  gridRef: Ref<GridApi | null>;
  rows: ShallowRef<RowRecord[]>;
  columnConfigs: Ref<RowRecord[]>;
  getRowId: (row: RowRecord) => string | number;
  getSelection: () => RowRecord[];
  getCurrentApiRoot: () => string;
  getTableName: () => string;
  getPropTab: () => string;
  getFilterStrategyProvider: () => ZanTableFilterStrategyProvider | undefined;
  accountKey: Ref<string>;
  layoutScope: Ref<string>;
  activeTabKey: ComputedRef<string>;
  memoryScope: string;
  defaultRowDblClickAction: ComputedRef<RowRecord | null>;
  openNaiveLayer: (options: OpenNaiveLayerOptions) => Promise<string | undefined>;
  getCurrentServerMenuItems: () => ServerMenuItem[];
  findServerMenuItemByKey: (items: ServerMenuItem[], key: string) => ServerMenuItem | null;
  getContextActionRows: (context: GridContextMenuContext) => RowRecord[];
  openActionLayer: (action: string, item?: RowRecord, explicitRows?: RowRecord[]) => void;
  refresh: () => void;
  clearColumnFilters: () => void;
}

export function useZanTableOverlays(options: UseZanTableOverlaysOptions) {
  const resolvedFilterStrategyProvider = computed(
    () => options.getFilterStrategyProvider() || defaultFilterStrategyProvider
  );

  const filterStrategyTableKey = computed(() =>
    buildFilterStrategyTableKey({
      isDefaultProvider: resolvedFilterStrategyProvider.value === defaultFilterStrategyProvider,
      accountKey: options.accountKey.value,
      memoryScope: options.memoryScope,
      layoutScope: options.layoutScope.value,
      activeTabKey: options.activeTabKey.value,
      currentApiRoot: options.getCurrentApiRoot(),
      tableName: options.getTableName(),
      propTab: options.getPropTab()
    })
  );

  const getCurrentFilterStrategyState = () => {
    const gridState = options.gridRef.value?.getState();
    return cloneFilterStrategyState({
      filterModel: gridState?.filterModel || [],
      advancedFilterModel: gridState?.advancedFilterModel || null
    });
  };

  const resolveContextChartCandidate = (context?: GridContextMenuContext | null) =>
    resolveGridContextChartCandidate(options.gridRef.value, context);

  const openFilterStrategyLayer = () => {
    const tableKey = filterStrategyTableKey.value;
    options.openNaiveLayer({
      title: '过滤策略',
      component: FilterStrategyContent,
      componentProps: {
        provider: resolvedFilterStrategyProvider.value,
        tableKey,
        currentState: getCurrentFilterStrategyState(),
        onApplyState: (state?: ZanTableFilterStrategyState | null) => {
          if (tableKey !== filterStrategyTableKey.value) return;
          options.gridRef.value?.setFilterModel(state?.filterModel || []);
          options.gridRef.value?.setAdvancedFilterModel(state?.advancedFilterModel || null);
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

    options.openNaiveLayer({
      title: '数据图表',
      component: GridChartContent,
      componentProps: {
        candidate,
        title: `${options.getTableName() || '列表'} 图表`
      },
      area: ['980px', '720px'],
      maxmin: true,
      resize: true,
      shade: true,
      closeBtn: true,
      onErrorContext: { action: 'ContextChart' }
    });
  };

  const handleCellClick = (matchedRow: RowRecord, column: ColumnDef, event: MouseEvent) => {
    // Grid has already applied the row-number range on mousedown.
    if (column.kind === 'rowNumber' || column.kind === 'selection') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, .n-switch, .n-checkbox, .is-editing-cell')) return;
    if (event.ctrlKey || event.metaKey) {
      options.gridRef.value?.setSelectedRows(
        toggleRowInSelection(options.getSelection(), matchedRow, options.getRowId)
      );
      return;
    }
    options.gridRef.value?.setSelectedRows([matchedRow]);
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
      const colCfg = options.columnConfigs.value.find(c => (c.field || c.prop) === fieldName);
      if (colCfg?.editable) return;
    }
    const defaultAction = options.defaultRowDblClickAction.value;
    if (!defaultAction) return;
    const matchedRow = resolveRowByDomMeta(
      options.rows.value,
      options.getRowId,
      td.getAttribute('data-row-id'),
      td.getAttribute('data-source-index')
    );
    if (!matchedRow) return;
    options.openActionLayer(String(defaultAction.Action || defaultAction.action || ''), defaultAction, [matchedRow]);
  };

  const handleCustomContextMenuItemClick = async (key: string, context: GridContextMenuContext) => {
    if (key.startsWith(SERVER_MENU_ACTION_KEY_PREFIX)) {
      const serverItem = options.findServerMenuItemByKey(options.getCurrentServerMenuItems(), key);
      if (!serverItem) return;

      const action = getServerMenuAction(serverItem);
      const normalizedAction = action.toLowerCase();
      const contextRows = options.getContextActionRows(context);

      if (normalizedAction === 'refresh') {
        options.refresh();
        return;
      }

      if (normalizedAction === 'selectall') {
        options.gridRef.value?.setSelectedRows(options.rows.value);
        return;
      }

      options.openActionLayer(action, serverItem, contextRows);
      return;
    }

    if (key === 'selectAll') {
      options.gridRef.value?.setSelectedRows(options.rows.value);
      return;
    }

    if (key === 'refresh') {
      options.refresh();
      return;
    }

    if (key === 'saveFilterStrategy' || key === 'applyFilterStrategy') {
      openFilterStrategyLayer();
      return;
    }

    if (key === 'cancelFilterStrategy') {
      options.clearColumnFilters();
      return;
    }

    if (key === 'openChart') {
      openContextChartLayer(context);
    }
  };

  return {
    getCurrentFilterStrategyState,
    resolveContextChartCandidate,
    openFilterStrategyLayer,
    openContextChartLayer,
    handleCellClick,
    handleGridCaptureDblClick,
    handleCustomContextMenuItemClick
  };
}
