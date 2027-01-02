import {
  getServerMenuChildren,
  isServerMenuSeparator,
  resolveServerMenuRowRequirement
} from '../useZanContextMenu';

export function isToolNeedRow(item: any): boolean {
  const layerConfig = item?.LayerConfig || item?.layerConfig || {};
  return (
    item?.needRow === true ||
    item?.NeedRow === true ||
    resolveServerMenuRowRequirement(item) ||
    layerConfig.NeedRow === true ||
    layerConfig.needRow === true
  );
}

export function rankRowAction(item: any): number {
  const name = String(item?.Name || item?.name || '');
  const mode = String(item?.LayerConfig?.mode || item?.layerConfig?.mode || '').toLowerCase();
  if (/^编辑|修改/.test(name)) return 10;
  if (mode === 'detail' || /详情/.test(name)) return 20;
  if (/权限|角色|执行|日志|历史|范围/.test(name)) return 30;
  if (/启用|禁用|重置|下线/.test(name)) return 40;
  if (/移出|删除|移除/.test(name)) return 90;
  return 50;
}

export function collectAutoRowActions(
  tools: any[],
  serverMenuItems: any[],
  activeTabKey: string
): any[] {
  const seen = new Set<string>();
  const collected: any[] = [];
  const skipNames = new Set(['刷新', '全选', '-']);
  const skipActions = new Set(['refresh', 'selectall']);

  const pushCandidate = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const name = String(item.Name || item.name || '').trim();
    const action = String(item.Action || item.action || '').trim();
    if (!name || skipNames.has(name) || skipActions.has(action.toLowerCase())) return;
    if (
      item.Tabs &&
      Array.isArray(item.Tabs) &&
      item.Tabs.length > 0 &&
      !item.Tabs.includes(activeTabKey)
    ) {
      return;
    }
    const mode = String(item.LayerConfig?.mode || item.layerConfig?.mode || '').toLowerCase();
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

export function pickDefaultRowDblClickAction(actions: any[]): any | null {
  if (!Array.isArray(actions) || actions.length === 0) return null;
  const editAct = actions.find(it => /^编辑|修改/.test(String(it.Name || it.name || '')));
  if (editAct) return editAct;
  const detailAct = actions.find(
    it =>
      String(it.LayerConfig?.mode || it.layerConfig?.mode || '').toLowerCase() === 'detail' ||
      /详情/.test(String(it.Name || it.name || ''))
  );
  return detailAct || null;
}

export function partitionToolbarTools(
  tools: any[],
  activeTabKey: string,
  selectedRowCount: number,
  compact: boolean
): { visible: any[]; primary: any[]; overflow: any[] } {
  const visible = (tools || []).filter(
    item => !item.Tabs || item.Tabs.length === 0 || item.Tabs.includes(activeTabKey)
  );
  const general = visible.filter(item => !isToolNeedRow(item));
  const selected = selectedRowCount ? visible.filter(isToolNeedRow) : [];
  const primary = [...selected, ...general].slice(0, compact ? 2 : 4);
  const primarySet = new Set(primary);
  const overflow = visible.filter(it => !primarySet.has(it));
  return { visible, primary, overflow };
}
