import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { DataTableColumns, DataTableRowKey } from 'naive-ui';
import { request } from '@/service/request';
import { unwrapListPayload } from '@/utils/payload';

export interface PickerTabItem {
  key: string;
  label: string;
  url?: string;
  params?: Record<string, any>;
}

export interface UsePickerTableOptions {
  cfg: ComputedRef<Record<string, any>>;
  tabs: ComputedRef<PickerTabItem[]>;
  rowKeyField: ComputedRef<string>;
  multiple: ComputedRef<boolean>;
  maxAutoColumns?: number;
  selectionDisabled?: () => boolean;
  resolveUrl: (currentTab?: PickerTabItem) => string;
  resolveMethod: () => string;
  buildParams: (currentTab?: PickerTabItem, keyword?: string) => Record<string, any>;
  getStaticRows?: () => any[] | undefined;
}

export interface UsePickerTableReturn {
  activeTab: Ref<string>;
  keyword: Ref<string>;
  loading: Ref<boolean>;
  rows: Ref<any[]>;
  filteredRows: ComputedRef<any[]>;
  tableColumns: ComputedRef<DataTableColumns<any>>;
  resolveRowKey: (row: any) => DataTableRowKey;
  loadRows: () => Promise<void>;
}

export function usePickerTable(options: UsePickerTableOptions): UsePickerTableReturn {
  const activeTab = ref('');
  const keyword = ref('');
  const loading = ref(false);
  const rows = shallowRef<any[]>([]);
  let fetchController: AbortController | null = null;
  let fetchSeq = 0;

  const filteredRows = computed(() => {
    const kw = keyword.value.trim().toLowerCase();
    if (!kw) return rows.value;
    return rows.value.filter(row =>
      Object.values(row || {}).some(v => String(v ?? '').toLowerCase().includes(kw))
    );
  });

  const tableColumns = computed<DataTableColumns<any>>(() => {
    const selectionCol: any = { type: 'selection', multiple: options.multiple.value };
    if (options.selectionDisabled) {
      selectionCol.disabled = options.selectionDisabled;
    }
    const cols: DataTableColumns<any> = [selectionCol];
    const rawCols = Array.isArray(options.cfg.value.columns) ? options.cfg.value.columns : [];
    if (rawCols.length > 0) {
      rawCols.forEach((c: any) => {
        cols.push({
          title: String(c.title || c.headerName || c.label || c.key || c.field || ''),
          key: String(c.key || c.field || ''),
          width: c.width ? Number(c.width) : undefined,
          ellipsis: { tooltip: true }
        });
      });
    } else if (rows.value.length > 0) {
      Object.keys(rows.value[0])
        .slice(0, options.maxAutoColumns ?? 6)
        .forEach(key => {
          cols.push({ title: key, key, ellipsis: { tooltip: true } });
        });
    }
    return cols;
  });

  function resolveRowKey(row: any): DataTableRowKey {
    return row?.[options.rowKeyField.value] ?? row?.id ?? JSON.stringify(row);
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
          ? await request<any>({ url, method: 'get', params, signal: controller.signal } as any)
          : await request<any>({ url, method: 'post', data: params, signal: controller.signal } as any);
      if (seq !== fetchSeq || controller.signal.aborted || res?.error) return;
      rows.value = unwrapListPayload(res?.data);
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
