import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { ColumnDef, GridApi, GridColumnLayout, SortModelItem } from 'zan-grid';
import {
  getCurrentAccountKey,
  getScopedLocalStorageItem,
  removeScopedLocalStorageItem,
  setScopedLocalStorageItem
} from '@/utils/account';
import {
  actionField,
  restoreTablePreferences,
  showDataColumns,
  tablePreferences,
  tableScopeKey,
  type TablePreferences
} from '../table-preferences';
import type { ColumnPresetItem } from '../protocol-normalizer';

export interface ColumnChooserOption {
  field: string;
  pinned?: 'left' | 'right';
  label: string;
}

export interface UseZanTablePreferencesOptions {
  buildColumns: ComputedRef<ColumnDef[]>;
  columnPresets: Ref<ColumnPresetItem[]>;
  gridRef: Ref<GridApi | null>;
  getUserId: () => string | number | undefined;
  getTenantId: () => string | number | undefined;
  getCompanyCode: () => string | undefined;
  getContextParams: () => Record<string, any>;
  getTableName: () => string;
  getTab: () => string;
  isShowPages: () => boolean;
  syncServerSort: (sortModel: SortModelItem[]) => void;
  onResetSortReload: () => void;
}

export function useZanTablePreferences(options: UseZanTablePreferencesOptions) {
  const columnSearch = ref('');
  const columnPopoverVisible = ref(false);
  const preferences = shallowRef<TablePreferences>({});
  const layoutScope = ref('');
  const layoutSaved = ref(true);
  const accountKey = ref('');

  const view = computed(() => restoreTablePreferences(options.buildColumns.value, preferences.value));
  const columnLabels = computed(
    () => new Map(options.buildColumns.value.map(column => [column.field, column.header || column.field]))
  );
  const columnOptions = computed<ColumnChooserOption[]>(() => {
    const search = columnSearch.value.trim().toLowerCase();
    return view.value.layout
      .map(({ field, pinned }) => ({
        field,
        pinned,
        label: columnLabels.value.get(field) || field
      }))
      .filter(item => !search || `${item.label} ${item.field}`.toLowerCase().includes(search));
  });
  const matchingDataFields = computed(() =>
    columnOptions.value.map(item => item.field).filter(field => field !== actionField)
  );
  const visibleFields = computed(() => view.value.layout.filter(item => !item.hide).map(item => item.field));
  const visibleDataFields = computed(() => visibleFields.value.filter(field => field !== actionField));
  const lastVisibleField = computed(() =>
    visibleDataFields.value.length === 1 ? visibleDataFields.value[0] : undefined
  );
  const activeColumnPreset = computed(() => {
    const visible = new Set(visibleDataFields.value);
    return options.columnPresets.value.find(
      preset => preset.fields.length === visible.size && preset.fields.every(f => visible.has(f))
    )?.key;
  });

  function loadPreferences(api: string) {
    accountKey.value = '';
    const userId = options.getUserId();
    layoutScope.value = `grid:v1:${tableScopeKey({
      userId,
      tenantId: options.getTenantId(),
      companyCode: options.getCompanyCode(),
      context: options.getContextParams(),
      api,
      table: options.getTableName(),
      tab: options.getTab()
    })}`;
    preferences.value = {};
    try {
      if (userId) accountKey.value = getCurrentAccountKey();
      if (accountKey.value) {
        const stored = getScopedLocalStorageItem(layoutScope.value, accountKey.value);
        const restored = restoreTablePreferences(options.buildColumns.value, stored);
        preferences.value = tablePreferences(options.buildColumns.value, restored.layout, restored.sort);
      }
      layoutSaved.value = !!accountKey.value;
    } catch {
      layoutSaved.value = false;
    }
    options.syncServerSort(view.value.sort);
    columnPopoverVisible.value = false;
  }

  function savePreferences(next: TablePreferences) {
    preferences.value = next;
    if (!accountKey.value) return;
    try {
      if (Object.keys(next).length) setScopedLocalStorageItem(layoutScope.value, next, accountKey.value);
      else removeScopedLocalStorageItem(layoutScope.value, accountKey.value);
      layoutSaved.value = true;
    } catch {
      layoutSaved.value = false;
    }
  }

  function handleLayoutChange(layout: GridColumnLayout[]) {
    savePreferences(tablePreferences(options.buildColumns.value, layout, view.value.sort));
  }

  function setVisibleColumns(values: (string | number)[]) {
    const visible = new Set(values);
    handleLayoutChange(view.value.layout.map(item => ({ ...item, hide: !visible.has(item.field) })));
  }

  function showMatchingColumns() {
    handleLayoutChange(showDataColumns(view.value.layout, matchingDataFields.value));
  }

  function showAllColumns() {
    setVisibleColumns(view.value.layout.map(item => item.field));
  }

  function pinColumn(field: string, value: string) {
    const pinned = value === 'left' || value === 'right' ? value : undefined;
    handleLayoutChange(view.value.layout.map(item => (item.field === field ? { ...item, pinned } : item)));
  }

  function applyColumnPreset(presetKey: string) {
    const preset = options.columnPresets.value.find(p => p.key === presetKey);
    if (!preset) return;
    handleLayoutChange(showDataColumns(view.value.layout, preset.fields));
  }

  function resetLayout() {
    const sorted = view.value.sort.length > 0;
    savePreferences({});
    columnSearch.value = '';
    if (!sorted) return;
    options.gridRef.value?.applyState({ sortModel: [] });
    options.syncServerSort([]);
    if (options.isShowPages()) {
      options.onResetSortReload();
    }
  }

  watch(columnPopoverVisible, open => {
    if (!open) columnSearch.value = '';
  });
  watch(
    options.gridRef,
    grid => {
      if (grid && view.value.sort.length) grid.applyState({ sortModel: view.value.sort });
    },
    { flush: 'post' }
  );

  return {
    accountKey,
    columnSearch,
    columnPopoverVisible,
    preferences,
    layoutScope,
    layoutSaved,
    view,
    columnOptions,
    matchingDataFields,
    visibleFields,
    lastVisibleField,
    activeColumnPreset,
    loadPreferences,
    savePreferences,
    handleLayoutChange,
    setVisibleColumns,
    showMatchingColumns,
    showAllColumns,
    pinColumn,
    applyColumnPreset,
    resetLayout
  };
}
