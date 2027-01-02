import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { DataTableColumn, DataTableColumns, DataTableRowKey } from 'naive-ui';
import { request } from '@/service/request';
import { unwrapListPayload } from '@/utils/payload';
import {
  buildPickerDataColumns,
  filterPickerRows,
  resolvePickerRowKey
} from './model/picker-table-helpers';

type RowRecord = Record<string, unknown>;

export interface PickerTabItem {
  key: string;
  label: string;
  url?: string;
  params?: RowRecord;
}

export interface UsePickerTableOptions {
  cfg: ComputedRef<RowRecord>;
  tabs: ComputedRef<PickerTabItem[]>;
  rowKeyField: ComputedRef<string>;
  multiple: ComputedRef<boolean>;
  maxAutoColumns?: number;
  selectionDisabled?: () => boolean;
  resolveUrl: (currentTab?: PickerTabItem) => string;
  resolveMethod: () => string;
  buildParams: (currentTab?: PickerTabItem, keyword?: string) => RowRecord;
  getStaticRows?: () => RowRecord[] | undefined;
}

export interface UsePickerTableReturn {
  activeTab: Ref<string>;
  keyword: Ref<string>;
  loading: Ref<boolean>;
  rows: Ref<RowRecord[]>;
  filteredRows: ComputedRef<RowRecord[]>;
  tableColumns: ComputedRef<DataTableColumns<RowRecord>>;
  resolveRowKey: (row: RowRecord) => DataTableRowKey;
  loadRows: () => Promise<void>;
}

export function usePickerTable(options: UsePickerTableOptions): UsePickerTableReturn {
  const activeTab = ref('');
  const keyword = ref('');
  const loading = ref(false);
  const rows = shallowRef<RowRecord[]>([]);
  let fetchController: AbortController | null = null;
  let fetchSeq = 0;

  const filteredRows = computed(() => filterPickerRows(rows.value, keyword.value));

  const tableColumns = computed<DataTableColumns<RowRecord>>(() => {
    const selectionCol: DataTableColumn<RowRecord> = {
      type: 'selection',
      multiple: options.multiple.value,
      ...(options.selectionDisabled ? { disabled: options.selectionDisabled } : {})
    };
    return [
      selectionCol,
      ...(buildPickerDataColumns(
        Array.isArray(options.cfg.value.columns) ? options.cfg.value.columns : [],
        rows.value,
        options.maxAutoColumns
      ) as DataTableColumns<RowRecord>)
    ];
  });

  function resolveRowKey(row: RowRecord): DataTableRowKey {
    return resolvePickerRowKey(row, options.rowKeyField.value);
  }

  async function loadRows() {
    const staticRows = options.getStaticRows?.();
    if (Array.isArray(staticRows)) {
      rows.value = staticRows;
      return;
    }
    const currentTab = options.tabs.value.find(t => t.key === activeTab.value);
    const url = options.resolveUrl(currentTab);
    if (!url) return;

    fetchController?.abort();
    const controller = new AbortController();
    fetchController = controller;
    const seq = ++fetchSeq;

    try {
      loading.value = true;
      const method = options.resolveMethod();
      const params = options.buildParams(currentTab, keyword.value.trim());
      const res =
        method === 'get'
          ? await request<unknown>({ url, method: 'get', params, signal: controller.signal })
          : await request<unknown>({ url, method: 'post', data: params, signal: controller.signal });
      if (seq !== fetchSeq || controller.signal.aborted || res?.error) return;
      rows.value = unwrapListPayload<RowRecord>(res?.data);
    } finally {
      if (seq === fetchSeq) {
        loading.value = false;
      }
    }
  }

  watch(activeTab, () => {
    if (options.tabs.value.length > 0) {
      loadRows();
    }
  });

  onMounted(() => {
    if (options.tabs.value.length > 0) {
      activeTab.value = options.tabs.value[0].key;
    }
    loadRows();
  });

  onBeforeUnmount(() => {
    fetchController?.abort();
    fetchController = null;
  });

  return {
    activeTab,
    keyword,
    loading,
    rows,
    filteredRows,
    tableColumns,
    resolveRowKey,
    loadRows
  };
}
