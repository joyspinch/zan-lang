import { computed, type ComputedRef, type Ref } from 'vue';
import {
  getServerMenuChildren,
  isServerMenuSeparator,
  resolveServerMenuRowRequirement
} from './useZanContextMenu';

export interface UseZanTableToolsOptions {
  tools: Ref<any[]>;
  activeTabKey: ComputedRef<string>;
  selectedRowCount: Ref<number>;
  compact: ComputedRef<boolean>;
  getCurrentServerMenuItems: () => any[];
  onAction: (action: string, item: any) => void;
}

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

export function useZanTableTools(options: UseZanTableToolsOptions) {
  const isToolDisabled = (item: any) => isToolNeedRow(item) && options.selectedRowCount.value === 0;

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
      if (
        item.Tabs &&
        Array.isArray(item.Tabs) &&
        item.Tabs.length > 0 &&
        !item.Tabs.includes(options.activeTabKey.value)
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

    // 1) Row-level tools (NeedRow=true)
    for (const t of options.tools.value || []) {
      if (isToolNeedRow(t)) pushCandidate(t);
    }
    // 2) Server context menu items (e.g. 查看详情, 编辑, 删除)
    for (const m of options.getCurrentServerMenuItems()) {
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
    (options.tools.value || []).filter(
      item => !item.Tabs || item.Tabs.length === 0 || item.Tabs.includes(options.activeTabKey.value)
    )
  );

  // Keep row commands reachable in the overflow menu until a selection makes them relevant.
  const primaryToolbarTools = computed(() => {
    const list = visibleToolbarTools.value;
    const general = list.filter(item => !isToolNeedRow(item));
    const selected = options.selectedRowCount.value ? list.filter(isToolNeedRow) : [];
    return [...selected, ...general].slice(0, options.compact.value ? 2 : 4);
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
    options.onAction(item.Action, item);
  };

  return {
    isToolNeedRow,
    isToolDisabled,
    autoRowActions,
    defaultRowDblClickAction,
    visibleToolbarTools,
    primaryToolbarTools,
    overflowToolbarTools,
    overflowToolbarDropdownOptions,
    handleOverflowToolbarSelect
  };
}
