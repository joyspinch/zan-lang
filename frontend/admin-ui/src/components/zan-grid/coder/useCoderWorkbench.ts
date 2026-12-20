import { onMounted, reactive, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import type { ColModalState, GenColumnItem, GenTableItem, TableModalState } from './coder-types';
import {
  buildColModalState,
  buildColumnSavePayload,
  buildTableModalState,
  buildTableSavePayload,
  encodeInlinePatchValue,
  extractCheckedAiDrafts
} from './coder-helpers';

export interface UseCoderWorkbenchOptions {
  getApiObj: () => string;
  getConf: () => Record<string, any>;
}

export function useCoderWorkbench(options: UseCoderWorkbenchOptions) {
  const { getApiObj, getConf } = options;
  const message = useMessage();

  const loadingTables = ref(false);
  const loadingCols = ref(false);
  const busy = ref(false);
  const tables = ref<GenTableItem[]>([]);
  const activeTable = ref<GenTableItem | null>(null);
  const columns = ref<GenColumnItem[]>([]);

  const tableModal = reactive<TableModalState>({
    ...buildTableModalState(),
    visible: false
  });

  const colModal = reactive<ColModalState>({
    ...buildColModalState(0, 0),
    visible: false,
    sortOrder: 10
  });

  const previewDrawer = reactive({
    visible: false,
    loading: false,
    existsNote: '',
    files: [] as Array<{ name: string; content: string }>
  });

  const aiModal = reactive({
    visible: false,
    desc: '',
    generating: false,
    applying: false,
    drafts: [] as Array<Record<string, any>>
  });

  function apiUrl(key: string, fallback: string) {
    return resolveCrudActionUrl(getApiObj(), String(getConf()?.[key] || fallback));
  }

  async function loadTables() {
    loadingTables.value = true;
    try {
      const { data, error } = await request({ url: apiUrl('tablesUrl', 'tables'), method: 'POST', data: {} });
      if (!error && Array.isArray(data)) {
        tables.value = data;
        if (activeTable.value) {
          const refreshed = tables.value.find(t => t.id === activeTable.value?.id) || null;
          activeTable.value = refreshed;
        } else if (tables.value.length > 0) {
          activeTable.value = tables.value[0];
        }
        if (activeTable.value) await loadColumns(activeTable.value.id);
        else columns.value = [];
      }
    } finally {
      loadingTables.value = false;
    }
  }

  async function loadColumns(tableId: number) {
    loadingCols.value = true;
    try {
      const { data, error } = await request({
        url: apiUrl('columnsUrl', 'columns'),
        method: 'POST',
        data: { tableId }
      });
      if (!error && Array.isArray(data)) {
        columns.value = data;
      }
    } finally {
      loadingCols.value = false;
    }
  }

  async function selectTable(t: GenTableItem) {
    activeTable.value = t;
    await loadColumns(t.id);
  }

  function openTableModal(t?: GenTableItem) {
    Object.assign(tableModal, buildTableModalState(t));
  }

  async function saveTable() {
    const { error, response } = await request({
      url: apiUrl('tableSaveUrl', 'tablesave'),
      method: 'POST',
      data: buildTableSavePayload(tableModal)
    });
    if (!error) {
      message.success((response?.data as any)?.msg || '表信息已保存');
      tableModal.visible = false;
      await loadTables();
    }
  }

  async function deleteTable(id: number) {
    const { error } = await request({ url: apiUrl('tableDeleteUrl', 'tabledelete'), method: 'POST', data: { id } });
    if (!error) {
      message.success('设计已删除');
      if (activeTable.value?.id === id) activeTable.value = null;
      await loadTables();
    }
  }

  function openColModal(c?: GenColumnItem) {
    if (!activeTable.value) return;
    Object.assign(colModal, buildColModalState(activeTable.value.id, columns.value.length, c));
  }

  async function saveColumn() {
    const { error, response } = await request({
      url: apiUrl('columnSaveUrl', 'columnsave'),
      method: 'POST',
      data: buildColumnSavePayload(colModal)
    });
    if (!error) {
      message.success((response?.data as any)?.msg || '字段已保存');
      colModal.visible = false;
      if (activeTable.value) await loadColumns(activeTable.value.id);
    }
  }

  async function deleteColumn(id: number) {
    const { error } = await request({ url: apiUrl('columnDeleteUrl', 'columndelete'), method: 'POST', data: { id } });
    if (!error && activeTable.value) {
      message.success('字段已删除');
      await loadColumns(activeTable.value.id);
    }
  }

  async function inlinePatchColumn(col: GenColumnItem, field: string, value: any) {
    const { error } = await request({
      url: apiUrl('columnFieldUrl', 'columnfield'),
      method: 'POST',
      data: { id: col.id, field, value: encodeInlinePatchValue(value) }
    });
    if (!error) {
      (col as any)[field] = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    }
  }

  async function migrateTable() {
    if (!activeTable.value) return;
    busy.value = true;
    try {
      const { error, response } = await request({
        url: apiUrl('migrateUrl', 'migrate'),
        method: 'POST',
        data: { id: activeTable.value.id }
      });
      if (!error) {
        message.success((response?.data as any)?.msg || '已同步到数据库');
        await loadTables();
      }
    } finally {
      busy.value = false;
    }
  }

  async function buildCode(force = 0) {
    if (!activeTable.value) return;
    busy.value = true;
    try {
      const { error, response } = await request({
        url: apiUrl('buildUrl', 'build'),
        method: 'POST',
        data: { id: activeTable.value.id, force }
      });
      if (!error) {
        message.success((response?.data as any)?.msg || '代码已生成');
      }
    } finally {
      busy.value = false;
    }
  }

  async function toggleOwn() {
    if (!activeTable.value) return;
    const { error, response } = await request({
      url: apiUrl('ownUrl', 'own'),
      method: 'POST',
      data: { id: activeTable.value.id }
    });
    if (!error) {
      message.success((response?.data as any)?.msg || '状态已更新');
      await loadTables();
    }
  }

  async function openPreview() {
    if (!activeTable.value) return;
    previewDrawer.visible = true;
    previewDrawer.loading = true;
    previewDrawer.files = [];
    previewDrawer.existsNote = '';
    try {
      const { data, error } = await request({
        url: apiUrl('previewUrl', 'preview'),
        method: 'POST',
        data: { id: activeTable.value.id }
      });
      if (!error && data && typeof data === 'object') {
        previewDrawer.existsNote = String((data as any).existsNote || '');
        previewDrawer.files = Array.isArray((data as any).files) ? (data as any).files : [];
      }
    } finally {
      previewDrawer.loading = false;
    }
  }

  async function runAiDesign() {
    if (!activeTable.value || !aiModal.desc.trim()) return;
    aiModal.generating = true;
    try {
      const { data, error } = await request({
        url: apiUrl('aiDesignUrl', 'aidesign'),
        method: 'POST',
        data: { tableId: activeTable.value.id, desc: aiModal.desc.trim() }
      });
      if (!error && data && typeof data === 'object') {
        const list = Array.isArray((data as any).columns) ? (data as any).columns : [];
        aiModal.drafts = list.map((c: any) => ({ ...c, _checked: true }));
      }
    } finally {
      aiModal.generating = false;
    }
  }

  async function applyAiDrafts() {
    if (!activeTable.value) return;
    const picked = extractCheckedAiDrafts(aiModal.drafts);
    if (!picked.length) return;
    aiModal.applying = true;
    try {
      const { error, response } = await request({
        url: apiUrl('aiApplyUrl', 'aiapply'),
        method: 'POST',
        data: { tableId: activeTable.value.id, columns: JSON.stringify(picked) }
      });
      if (!error) {
        message.success((response?.data as any)?.msg || 'AI 字段已应用');
        aiModal.visible = false;
        aiModal.drafts = [];
        await loadColumns(activeTable.value.id);
      }
    } finally {
      aiModal.applying = false;
    }
  }

  onMounted(() => {
    loadTables();
  });

  return {
    loadingTables,
    loadingCols,
    busy,
    tables,
    activeTable,
    columns,
    tableModal,
    colModal,
    previewDrawer,
    aiModal,
    selectTable,
    openTableModal,
    saveTable,
    deleteTable,
    openColModal,
    saveColumn,
    deleteColumn,
    inlinePatchColumn,
    migrateTable,
    buildCode,
    toggleOwn,
    openPreview,
    runAiDesign,
    applyAiDrafts
  };
}
