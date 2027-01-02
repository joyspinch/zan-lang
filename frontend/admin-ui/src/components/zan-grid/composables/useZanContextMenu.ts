import type { ComputedRef, Ref } from 'vue';
import type { GridContextMenuContext, GridCustomContextMenuItem } from '@/components/zan-grid/grid';
import { hasFilterStrategyState, type ZanTableFilterStrategyState } from '../table-core/filter-strategy-storage';
import {
  NAVIGATE_ACTION_PREFIX,
  SERVER_MENU_ACTION_KEY_PREFIX,
  buildNavigateParams,
  buildServerMenuActionKey,
  collectRowFieldValues,
  compactContextMenuSeparators,
  findServerMenuItemByKeyInTab,
  getServerMenuAction,
  getServerMenuChildren,
  getServerMenuName,
  getServerMenuType,
  isServerMenuSeparator,
  normalizeNavigateTarget,
  resolveServerMenuItemsForTab,
  resolveServerMenuRowRequirement,
  shouldShowServerMenuItemForTab,
  type ServerContextMenuNode,
  type ServerMenuItem
} from './model/context-menu-helpers';

export {
  NAVIGATE_ACTION_PREFIX,
  SERVER_MENU_ACTION_KEY_PREFIX,
  buildNavigateParams,
  collectRowFieldValues,
  getServerMenuAction,
  getServerMenuChildren,
  getServerMenuName,
  getServerMenuType,
  isServerMenuSeparator,
  normalizeNavigateTarget,
  resolveServerMenuRowRequirement
};

type RowRecord = Record<string, unknown>;

interface ContextRowEnvelope {
  rowData?: RowRecord;
  data?: RowRecord;
  row?: RowRecord;
  record?: RowRecord;
}

export interface UseZanContextMenuOptions {
  menuItems: Ref<ServerMenuItem[] | Record<string, ServerMenuItem[]>>;
  activeTabKey: ComputedRef<string>;
  rows: Ref<RowRecord[]>;
  loading: Ref<boolean>;
  getRowId: (row: RowRecord) => string | number;
  getSelection: () => RowRecord[];
  getCurrentFilterStrategyState: () => ZanTableFilterStrategyState;
  resolveContextChartCandidate: (context?: GridContextMenuContext | null) => unknown;
}

export function useZanContextMenu(options: UseZanContextMenuOptions) {
  const getCurrentServerMenuItems = () =>
    resolveServerMenuItemsForTab(options.menuItems.value, options.activeTabKey.value);

  const getContextRow = (context?: GridContextMenuContext | null): RowRecord | null => {
    const raw = context as (GridContextMenuContext & ContextRowEnvelope) | null | undefined;
    return raw?.rowData ?? raw?.data ?? raw?.row ?? raw?.record ?? null;
  };

  const isSameRow = (left: RowRecord | null | undefined, right: RowRecord | null | undefined) => {
    if (!left || !right) return false;
    return String(options.getRowId(left)) === String(options.getRowId(right));
  };

  const getContextActionRows = (context?: GridContextMenuContext | null): RowRecord[] => {
    const selectedRows = options.getSelection();
    const contextRow = getContextRow(context);
    if (contextRow) {
      if (selectedRows.length === 0) return [contextRow];
      return selectedRows.some(row => isSameRow(row, contextRow)) ? selectedRows : [contextRow];
    }
    return selectedRows;
  };

  const resolveServerMenuDisabled = (item: ServerMenuItem, context?: GridContextMenuContext | null) => {
    if (item?.disabled === true || item?.Disabled === true) return true;
    if (!resolveServerMenuRowRequirement(item)) return false;
    return getContextActionRows(context).length === 0;
  };

  const buildServerContextMenuNodes = (
    items: ServerMenuItem[],
    context?: GridContextMenuContext | null,
    parentPath = 'root'
  ): GridCustomContextMenuItem[] => {
    const nodes: ServerContextMenuNode[] = [];

    items.forEach((item: ServerMenuItem, index: number) => {
      if (!item || !shouldShowServerMenuItemForTab(item, options.activeTabKey.value)) return;

      const path = `${parentPath}_${index}`;
      if (isServerMenuSeparator(item)) {
        nodes.push({ key: `server_sep_${path}`, type: 'separator' as const });
        return;
      }

      const label = getServerMenuName(item);
      const children = buildServerContextMenuNodes(getServerMenuChildren(item), context, path);
      if (children.length > 0) {
        nodes.push({
          key: `server_group_${path}`,
          label: label || '更多操作',
          children,
          disabled: resolveServerMenuDisabled(item, context)
        });
        return;
      }

      if (!label) return;

      nodes.push({
        key: buildServerMenuActionKey(path),
        label,
        disabled: resolveServerMenuDisabled(item, context)
      });
    });

    return compactContextMenuSeparators(nodes);
  };

  const findServerMenuItemByKey = (
    items: ServerMenuItem[],
    key: string,
    parentPath = 'root'
  ): ServerMenuItem | null => findServerMenuItemByKeyInTab(items, key, options.activeTabKey.value, parentPath);

  const buildContextMenuItems = (context: GridContextMenuContext): GridCustomContextMenuItem[] => {
    const hasCopyTarget = Boolean(context.selectedRangeData || (context.field && context.column));
    const hasCurrentFilter = hasFilterStrategyState(options.getCurrentFilterStrategyState());
    const serverItems = buildServerContextMenuNodes(getCurrentServerMenuItems(), context);

    if (serverItems.length > 0) {
      return serverItems;
    }

    return [
      { key: 'selectAll', label: '全选', disabled: options.rows.value.length === 0 },
      { key: 'refresh', label: '刷新', disabled: options.loading.value },
      { key: 'sep-context-main', type: 'separator' as const },
      { key: 'copy', label: '复制', action: 'copy', disabled: !hasCopyTarget },
      { key: 'copyWithHeaders', label: '复制并包含表头', action: 'copyWithHeaders', disabled: !hasCopyTarget },
      { key: 'copyWithGroupHeaders', label: '复制并包含分组表头', action: 'copyWithGroupHeaders', disabled: !hasCopyTarget },
      { key: 'sep-context-chart', type: 'separator' as const },
      { key: 'openChart', label: '打开图表', disabled: !options.resolveContextChartCandidate(context) },
      { key: 'sep-context-filter', type: 'separator' as const },
      { key: 'saveFilterStrategy', label: '保存筛选', disabled: !hasCurrentFilter },
      { key: 'applyFilterStrategy', label: '应用筛选' },
      { key: 'cancelFilterStrategy', label: '取消筛选', disabled: !hasCurrentFilter },
      { key: 'sep-context-export', type: 'separator' as const },
      {
        key: 'export',
        label: '导出',
        children: [
          { key: 'exportCsv', label: '导出 CSV', action: 'exportCsv' },
          { key: 'exportExcel', label: '导出 Excel', action: 'exportExcel' }
        ]
      }
    ];
  };

  return {
    getCurrentServerMenuItems,
    getContextActionRows,
    findServerMenuItemByKey,
    buildContextMenuItems
  };
}
