import type { GridCustomContextMenuItem } from 'zan-grid';

export const SERVER_MENU_ACTION_KEY_PREFIX = 'server_action_';
export const NAVIGATE_ACTION_PREFIX = 'navigate:';

export type ServerContextMenuNode = {
  key: string;
  label?: string;
  disabled?: boolean;
  type?: 'item' | 'separator';
  children?: GridCustomContextMenuItem[];
};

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

export function shouldShowServerMenuItemForTab(item: any, activeTabKey: string): boolean {
  const itemTabs = item?.Tabs ?? item?.tabs;
  if (!Array.isArray(itemTabs) || itemTabs.length === 0) return true;
  return itemTabs.map((tab: any) => String(tab)).includes(activeTabKey);
}

export function resolveServerMenuItemsForTab(raw: any[] | Record<string, any[]>, activeTabKey: string): any[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];

  const currentItems = raw[activeTabKey];
  if (Array.isArray(currentItems) && currentItems.length > 0) {
    return currentItems;
  }
  const commonItems = raw['*'];
  return Array.isArray(commonItems) ? commonItems : [];
}

export function compactContextMenuSeparators(items: ServerContextMenuNode[]): ServerContextMenuNode[] {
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

export function buildServerMenuActionKey(path: string): string {
  return `${SERVER_MENU_ACTION_KEY_PREFIX}${path}`;
}

export function findServerMenuItemByKeyInTab(
  items: any[],
  key: string,
  activeTabKey: string,
  parentPath = 'root'
): any | null {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item || !shouldShowServerMenuItemForTab(item, activeTabKey) || isServerMenuSeparator(item)) {
      continue;
    }
    const path = `${parentPath}_${index}`;
    const children = getServerMenuChildren(item);
    if (children.length > 0) {
      const matched = findServerMenuItemByKeyInTab(children, key, activeTabKey, path);
      if (matched) return matched;
    } else if (buildServerMenuActionKey(path) === key) {
      return item;
    }
  }
  return null;
}
