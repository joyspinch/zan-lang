import type { ComputedRef, Ref } from 'vue';
import type { GridContextMenuContext, GridCustomContextMenuItem } from 'zan-grid';
import { hasFilterStrategyState } from '../filter-strategy-storage';

export const SERVER_MENU_ACTION_KEY_PREFIX = 'server_action_';
export const NAVIGATE_ACTION_PREFIX = 'navigate:';

type ServerContextMenuNode = {
  key: string;
  label?: string;
  disabled?: boolean;
  type?: 'item' | 'separator';
  children?: GridCustomContextMenuItem[];
};

export interface UseZanContextMenuOptions {
  menuItems: Ref<any[] | Record<string, any[]>>;
  activeTabKey: ComputedRef<string>;
  rows: Ref<any[]>;
  loading: Ref<boolean>;
  getRowId: (row: any) => any;
  getSelection: () => any[];
  getCurrentFilterStrategyState: () => any;
  resolveContextChartCandidate: (context?: GridContextMenuContext | null) => any;
}

export function getServerMenuName(item: any): string {
  return String(item?.name ?? item?.Name ?? '').trim();
}

export function getServerMenuAction(item: any): string {
  return String(item?.Action ?? item?.action ?? '').trim();
}

export function getServerMenuType(item: any): string {
  return String(item?.menuItem ?? item?.MenuItem ?? '').trim().toLowerCase();
}

export function getServerMenuChildren(item: any): any[] {
  const children = item?.children ?? item?.Children;
  return Array.isArray(children) ? children : [];
}

export function isServerMenuSeparator(item: any): boolean {
  return getServerMenuName(item) === '-' || getServerMenuType(item) === 'separator';
}

export function resolveServerMenuRowRequirement(item: any): boolean {
  const layerConfig = item?.LayerConfig || item?.layerConfig || {};
  return item?.Choose === true || item?.choose === true || layerConfig.NeedRow === true || layerConfig.needRow === true;
}

export function normalizeNavigateTarget(action: string): string {
  const normalizedAction = String(action || '').trim();
  if (!normalizedAction.toLowerCase().startsWith(NAVIGATE_ACTION_PREFIX)) {
    return '';
  }
  return normalizedAction.slice(NAVIGATE_ACTION_PREFIX.length).trim();
}

export function collectRowFieldValues(sourceRows: any[], ...fieldNames: string[]): string[] {
  const values = new Set<string>();
  sourceRows.forEach(row => {
    fieldNames.forEach(fieldName => {
      const rawValue = row?.[fieldName];
      if (rawValue === undefined || rawValue === null || rawValue === '') return;
      if (Array.isArray(rawValue)) {
        rawValue.forEach(item => {
          if (item !== undefined && item !== null && item !== '') {
            values.add(String(item));
          }
        });
        return;
      }
      values.add(String(rawValue));
    });
  });
  return [...values];
}

export function buildNavigateParams(itemOrTarget: any, sourceRows: any[]): Record<string, any> {
  const paramsMap =
    itemOrTarget && typeof itemOrTarget === 'object' && itemOrTarget.paramsMap && typeof itemOrTarget.paramsMap === 'object'
      ? (itemOrTarget.paramsMap as Record<string, string>)
      : null;

  if (paramsMap) {
    const mapped: Record<string, any> = {};
    Object.entries(paramsMap).forEach(([targetKey, sourceField]) => {
      const vals = collectRowFieldValues(sourceRows, String(sourceField));
      if (vals.length > 0) {
        mapped[targetKey] = vals.length === 1 ? vals[0] : vals.join(',');
      }
    });
    return mapped;
  }

  const argsTemplate =
    itemOrTarget && typeof itemOrTarget === 'object' && typeof itemOrTarget.argsTemplate === 'string'
      ? itemOrTarget.argsTemplate.trim()
      : '';
  if (argsTemplate) {
    const firstRow = sourceRows[0] || {};
    const resolved = argsTemplate.replace(/\{([^}]+)\}/g, (_: string, key: string) => {
      const val = firstRow[key.trim()];
      return val === undefined || val === null ? '' : String(val);
    });
    const mapped: Record<string, any> = {};
    new URLSearchParams(resolved).forEach((v, k) => {
      mapped[k] = v;
    });
    return mapped;
  }

  const ids = collectRowFieldValues(sourceRows, 'id', 'ID', 'Id');
  if (ids.length === 0) return {};
  return {
    id: ids[0],
    ids: ids.join(',')
  };
}

function compactContextMenuSeparators(items: ServerContextMenuNode[]): ServerContextMenuNode[] {
  const normalized = items.flatMap(item => {
    if (!item) return [];
    if (Array.isArray(item.children)) {
      const children = compactContextMenuSeparators(item.children);
      if (children.length === 0) return [];
      return [{ ...item, children }];
    }
    return [item];
  });

  return normalized.filter((item, index) => {
    if (item?.type !== 'separator') return true;
    if (index === 0 || index === normalized.length - 1) return false;
    return normalized[index - 1]?.type !== 'separator';
  });
}

function buildServerMenuActionKey(path: string): string {
  return `${SERVER_MENU_ACTION_KEY_PREFIX}${path}`;
}

export function useZanContextMenu(options: UseZanContextMenuOptions) {
  const getCurrentServerMenuItems = () => {
    const raw = options.menuItems.value;
    if (Array.isArray(raw)) return raw;
    if (!raw || typeof raw !== 'object') return [];

    const currentItems = raw[options.activeTabKey.value];
    if (Array.isArray(currentItems) && currentItems.length > 0) {
      return currentItems;
    }
    const commonItems = raw['*'];
    return Array.isArray(commonItems) ? commonItems : [];
  };

  const shouldShowServerMenuItemForTab = (item: any) => {
    const itemTabs = item?.Tabs ?? item?.tabs;
    if (!Array.isArray(itemTabs) || itemTabs.length === 0) return true;
    return itemTabs.map((tab: any) => String(tab)).includes(options.activeTabKey.value);
  };

  const getContextRow = (context?: GridContextMenuContext | null) =>
    (context as any)?.rowData ??
    (context as any)?.data ??
    (context as any)?.row ??
    (context as any)?.record ??
    null;

  const isSameRow = (left: any, right: any) => {
    if (!left || !right) return false;
    return String(options.getRowId(left)) === String(options.getRowId(right));
  };

  const getContextActionRows = (context?: GridContextMenuContext | null) => {
    const selectedRows = options.getSelection();
    const contextRow = getContextRow(context);
    if (contextRow) {
      if (selectedRows.length === 0) return [contextRow];
      return selectedRows.some(row => isSameRow(row, contextRow)) ? selectedRows : [contextRow];
    }
    return selectedRows;
  };

  const resolveServerMenuDisabled = (item: any, context?: GridContextMenuContext | null) => {
    if (item?.disabled === true || item?.Disabled === true) return true;
    if (!resolveServerMenuRowRequirement(item)) return false;
    return getContextActionRows(context).length === 0;
  };

  const buildServerContextMenuNodes = (
    items: any[],
    context?: GridContextMenuContext | null,
    parentPath = 'root'
  ): GridCustomContextMenuItem[] => {
    const nodes: ServerContextMenuNode[] = [];

    items.forEach((item: any, index: number) => {
      if (!item || !shouldShowServerMenuItemForTab(item)) return;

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

  const findServerMenuItemByKey = (items: any[], key: string, parentPath = 'root'): any | null => {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item || !shouldShowServerMenuItemForTab(item) || isServerMenuSeparator(item)) {
        continue;
      }
      const path = `${parentPath}_${index}`;
      const children = getServerMenuChildren(item);
      if (children.length > 0) {
        const matched = findServerMenuItemByKey(children, key, path);
        if (matched) return matched;
      } else if (buildServerMenuActionKey(path) === key) {
        return item;
      }
    }
    return null;
  };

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
