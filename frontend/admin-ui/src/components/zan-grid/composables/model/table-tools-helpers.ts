import {
  getServerMenuChildren,
  isServerMenuSeparator,
  resolveServerMenuRowRequirement
} from '../useZanContextMenu';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getLayerConfig(item: UnknownRecord): UnknownRecord {
  const raw = item.LayerConfig ?? item.layerConfig;
  return isRecord(raw) ? raw : {};
}

export function isToolNeedRow(item: unknown): boolean {
  if (!isRecord(item)) return false;
  const layerConfig = getLayerConfig(item);
  return (
    item.needRow === true ||
    item.NeedRow === true ||
    resolveServerMenuRowRequirement(item) ||
    layerConfig.NeedRow === true ||
    layerConfig.needRow === true
  );
}

export function rankRowAction(item: unknown): number {
  if (!isRecord(item)) return 50;
  const name = String(item.Name || item.name || '');
  const mode = String(getLayerConfig(item).mode || '').toLowerCase();
  if (/^编辑|修改/.test(name)) return 10;
  if (mode === 'detail' || /详情/.test(name)) return 20;
  if (/权限|角色|执行|日志|历史|范围/.test(name)) return 30;
  if (/启用|禁用|重置|下线/.test(name)) return 40;
  if (/移出|删除|移除/.test(name)) return 90;
  return 50;
}

export function collectAutoRowActions(
  tools: UnknownRecord[],
  serverMenuItems: UnknownRecord[],
  activeTabKey: string
): UnknownRecord[] {
  const seen = new Set<string>();
  const collected: UnknownRecord[] = [];
  const skipNames = new Set(['刷新', '全选', '-']);
  const skipActions = new Set(['refresh', 'selectall']);

  const pushCandidate = (item: unknown) => {
    if (!isRecord(item)) return;
    const name = String(item.Name || item.name || '').trim();
    const action = String(item.Action || item.action || '').trim();
    if (!name || skipNames.has(name) || skipActions.has(action.toLowerCase())) return;
    if (
      Array.isArray(item.Tabs) &&
      item.Tabs.length > 0 &&
      !item.Tabs.includes(activeTabKey)
    ) {
      return;
    }
    const mode = String(getLayerConfig(item).mode || '').toLowerCase();
    if (mode === 'download') return;
    const dedupeKey = `${action.toLowerCase()}::${name}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    collected.push(item);
  };

  for (const t of tools || []) {
    if (isToolNeedRow(t)) pushCandidate(t);
  }
  for (const m of serverMenuItems || []) {
    if (m && !isServerMenuSeparator(m) && getServerMenuChildren(m).length === 0) {
      pushCandidate(m);
    }
  }

  return collected.sort((a, b) => rankRowAction(a) - rankRowAction(b));
}

export function pickDefaultRowDblClickAction(actions: UnknownRecord[]): UnknownRecord | null {
  if (!Array.isArray(actions) || actions.length === 0) return null;
  const editAct = actions.find(it => /^编辑|修改/.test(String(it.Name || it.name || '')));
  if (editAct) return editAct;
  const detailAct = actions.find(
    it =>
      String(getLayerConfig(it).mode || '').toLowerCase() === 'detail' ||
      /详情/.test(String(it.Name || it.name || ''))
  );
  return detailAct || null;
}

export function partitionToolbarTools(
  tools: UnknownRecord[],
  activeTabKey: string,
  selectedRowCount: number,
  compact: boolean
): { visible: UnknownRecord[]; primary: UnknownRecord[]; overflow: UnknownRecord[] } {
  const visible = (tools || []).filter(
    item => !Array.isArray(item.Tabs) || item.Tabs.length === 0 || item.Tabs.includes(activeTabKey)
  );
  const general = visible.filter(item => !isToolNeedRow(item));
  const selected = selectedRowCount ? visible.filter(isToolNeedRow) : [];
  const primary = [...selected, ...general].slice(0, compact ? 2 : 4);
  const primarySet = new Set(primary);
  const overflow = visible.filter(it => !primarySet.has(it));
  return { visible, primary, overflow };
}
