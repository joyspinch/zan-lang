import { computed, type ComputedRef, type Ref } from 'vue';
import {
  collectAutoRowActions,
  isToolNeedRow,
  partitionToolbarTools,
  pickDefaultRowDblClickAction
} from './model/table-tools-helpers';

export { isToolNeedRow };

export interface UseZanTableToolsOptions {
  tools: Ref<any[]>;
  activeTabKey: ComputedRef<string>;
  selectedRowCount: Ref<number>;
  compact: ComputedRef<boolean>;
  getCurrentServerMenuItems: () => any[];
  onAction: (action: string, item: any) => void;
}

export function useZanTableTools(options: UseZanTableToolsOptions) {
  const isToolDisabled = (item: any) => isToolNeedRow(item) && options.selectedRowCount.value === 0;

  const autoRowActions = computed<any[]>(() =>
    collectAutoRowActions(
      options.tools.value || [],
      options.getCurrentServerMenuItems(),
      options.activeTabKey.value
    )
  );

  const defaultRowDblClickAction = computed<any | null>(() =>
    pickDefaultRowDblClickAction(autoRowActions.value)
  );

  const toolbarPartition = computed(() =>
    partitionToolbarTools(
      options.tools.value || [],
      options.activeTabKey.value,
      options.selectedRowCount.value,
      options.compact.value
    )
  );

  const visibleToolbarTools = computed<any[]>(() => toolbarPartition.value.visible);
  const primaryToolbarTools = computed<any[]>(() => toolbarPartition.value.primary);
  const overflowToolbarTools = computed<any[]>(() => toolbarPartition.value.overflow);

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
