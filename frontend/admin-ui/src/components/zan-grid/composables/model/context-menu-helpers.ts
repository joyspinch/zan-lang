import type { GridCustomContextMenuItem } from '@/components/zan-grid/grid';

export const SERVER_MENU_ACTION_KEY_PREFIX = 'server_action_';
export const NAVIGATE_ACTION_PREFIX = 'navigate:';

type UnknownRecord = Record<string, unknown>;
export type ServerMenuItem = UnknownRecord;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export type ServerContextMenuNode = {
  key: string;
  label?: string;
  disabled?: boolean;
  type?: 'item' | 'separator';
  children?: GridCustomContextMenuItem[];
};

export function getServerMenuName(item: unknown): string {
  if (!isRecord(item)) return '';
  return String(item.name ?? item.Name ?? '').trim();
}

export function getServerMenuAction(item: unknown): string {
  if (!isRecord(item)) return '';
  return String(item.Action ?? item.action ?? '').trim();
}

export function getServerMenuType(item: unknown): string {
  if (!isRecord(item)) return '';
  return String(item.menuItem ?? item.MenuItem ?? '').trim().toLowerCase();
}

export function getServerMenuChildren(item: unknown): UnknownRecord[] {
  if (!isRecord(item)) return [];
  const children = item.children ?? item.Children;
  return Array.isArray(children) ? (children as UnknownRecord[]) : [];
}

export function isServerMenuSeparator(item: unknown): boolean {
  return getServerMenuName(item) === '-' || getServerMenuType(item) === 'separator';
}

export function resolveServerMenuRowRequirement(item: unknown): boolean {
  if (!isRecord(item)) return false;
  const rawLayer = item.LayerConfig ?? item.layerConfig;
  const layerConfig = isRecord(rawLayer) ? rawLayer : {};
  return item.Choose === true || item.choose === true || layerConfig.NeedRow === true || layerConfig.needRow === true;
}

export function normalizeNavigateTarget(action: string): string {
  const normalizedAction = String(action || '').trim();
  if (!normalizedAction.toLowerCase().startsWith(NAVIGATE_ACTION_PREFIX)) {
    return '';
  }
  return normalizedAction.slice(NAVIGATE_ACTION_PREFIX.length).trim();
}

export function collectRowFieldValues(sourceRows: UnknownRecord[], ...fieldNames: string[]): string[] {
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

export function buildNavigateParams(itemOrTarget: unknown, sourceRows: UnknownRecord[]): Record<string, string> {
  const paramsMap =
    isRecord(itemOrTarget) && isRecord(itemOrTarget.paramsMap)
      ? (itemOrTarget.paramsMap as Record<string, unknown>)
      : null;

  if (paramsMap) {
    const mapped: Record<string, string> = {};
    Object.entries(paramsMap).forEach(([targetKey, sourceField]) => {
      const vals = collectRowFieldValues(sourceRows, String(sourceField));
      if (vals.length > 0) {
        mapped[targetKey] = vals.length === 1 ? vals[0] : vals.join(',');
      }
    });
    return mapped;
  }

  const argsTemplate =
    isRecord(itemOrTarget) && typeof itemOrTarget.argsTemplate === 'string'
      ? itemOrTarget.argsTemplate.trim()
      : '';
  if (argsTemplate) {
    const firstRow = sourceRows[0] || {};
    const resolved = argsTemplate.replace(/\{([^}]+)\}/g, (_: string, key: string) => {
      const val = firstRow[key.trim()];
      return val === undefined || val === null ? '' : String(val);
    });
    const mapped: Record<string, string> = {};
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

export function shouldShowServerMenuItemForTab(item: unknown, activeTabKey: string): boolean {
  if (!isRecord(item)) return true;
  const itemTabs = item.Tabs ?? item.tabs;
  if (!Array.isArray(itemTabs) || itemTabs.length === 0) return true;
  return itemTabs.map(tab => String(tab)).includes(activeTabKey);
}

export function resolveServerMenuItemsForTab(
  raw: UnknownRecord[] | Record<string, UnknownRecord[]>,
  activeTabKey: string
): UnknownRecord[] {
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
  items: UnknownRecord[],
  key: string,
  activeTabKey: string,
  parentPath = 'root'
): UnknownRecord | null {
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
