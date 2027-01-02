import { computed, type ComputedRef, type Ref } from 'vue';
import {
  collectAutoRowActions,
  isToolNeedRow,
  partitionToolbarTools,
  pickDefaultRowDblClickAction
} from './model/table-tools-helpers';

export { isToolNeedRow };

export type TableToolItem = Record<string, unknown> & {
  Action?: string;
  action?: string;
  Name?: string;
  name?: string;
  Type?: string;
};

export interface UseZanTableToolsOptions {
  tools: Ref<TableToolItem[]>;
  activeTabKey: ComputedRef<string>;
  selectedRowCount: Ref<number>;
  compact: ComputedRef<boolean>;
  getCurrentServerMenuItems: () => TableToolItem[];
  onAction: (action: string, item: TableToolItem) => void;
}

export function useZanTableTools(options: UseZanTableToolsOptions) {
  const isToolDisabled = (item: TableToolItem) => isToolNeedRow(item) && options.selectedRowCount.value === 0;

  const autoRowActions = computed<TableToolItem[]>(() =>
    collectAutoRowActions(
      options.tools.value || [],
      options.getCurrentServerMenuItems(),
      options.activeTabKey.value
    )
  );

  const defaultRowDblClickAction = computed<TableToolItem | null>(() =>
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

  const visibleToolbarTools = computed<TableToolItem[]>(() => toolbarPartition.value.visible);
  const primaryToolbarTools = computed<TableToolItem[]>(() => toolbarPartition.value.primary);
  const overflowToolbarTools = computed<TableToolItem[]>(() => toolbarPartition.value.overflow);

  const overflowToolbarDropdownOptions = computed(() =>
    overflowToolbarTools.value.map((item, idx) => ({
      key: String(idx),
      label: String(item.Name || item.Action || `操作${idx + 1}`),
      disabled: isToolDisabled(item)
    }))
  );

  const handleOverflowToolbarSelect = (key: string | number) => {
    const item = overflowToolbarTools.value[Number(key)];
    if (!item || isToolDisabled(item)) return;
    options.onAction(String(item.Action || ''), item);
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
