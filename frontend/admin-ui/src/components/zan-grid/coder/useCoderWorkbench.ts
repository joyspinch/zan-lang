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

type UnknownRecord = Record<string, unknown>;

interface PreviewResponseShape {
  existsNote?: unknown;
  files?: Array<{ name: string; content: string }>;
}

interface AiDesignResponseShape {
  columns?: UnknownRecord[];
}

function readResponseMsg(response: { data?: unknown } | undefined, fallback: string): string {
  const payload = response?.data as { msg?: unknown } | null | undefined;
  return typeof payload?.msg === 'string' && payload.msg ? payload.msg : fallback;
}

export interface UseCoderWorkbenchOptions {
  getApiObj: () => string;
  getConf: () => UnknownRecord;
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
    drafts: [] as UnknownRecord[]
  });

  function apiUrl(key: string, fallback: string) {
    return resolveCrudActionUrl(getApiObj(), String(getConf()?.[key] || fallback));
  }

  async function loadTables() {
    loadingTables.value = true;
    try {
      const { data, error } = await request<GenTableItem[]>({ url: apiUrl('tablesUrl', 'tables'), method: 'POST', data: {} });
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
      const { data, error } = await request<GenColumnItem[]>({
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
      message.success(readResponseMsg(response, '表信息已保存'));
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
      message.success(readResponseMsg(response, '字段已保存'));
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

  async function inlinePatchColumn(col: GenColumnItem, field: string, value: unknown) {
    const { error } = await request({
      url: apiUrl('columnFieldUrl', 'columnfield'),
      method: 'POST',
      data: { id: col.id, field, value: encodeInlinePatchValue(value) }
    });
    if (!error) {
      (col as unknown as UnknownRecord)[field] = typeof value === 'boolean' ? (value ? 1 : 0) : value;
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
        message.success(readResponseMsg(response, '已同步到数据库'));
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
        message.success(readResponseMsg(response, '代码已生成'));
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
      message.success(readResponseMsg(response, '状态已更新'));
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
      const { data, error } = await request<PreviewResponseShape>({
        url: apiUrl('previewUrl', 'preview'),
        method: 'POST',
        data: { id: activeTable.value.id }
      });
      if (!error && data && typeof data === 'object') {
        previewDrawer.existsNote = String(data.existsNote || '');
        previewDrawer.files = Array.isArray(data.files) ? data.files : [];
      }
    } finally {
      previewDrawer.loading = false;
    }
  }

  async function runAiDesign() {
    if (!activeTable.value || !aiModal.desc.trim()) return;
    aiModal.generating = true;
    try {
      const { data, error } = await request<AiDesignResponseShape>({
        url: apiUrl('aiDesignUrl', 'aidesign'),
        method: 'POST',
        data: { tableId: activeTable.value.id, desc: aiModal.desc.trim() }
      });
      if (!error && data && typeof data === 'object') {
        const list = Array.isArray(data.columns) ? data.columns : [];
        aiModal.drafts = list.map(c => ({ ...c, _checked: true }));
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
        message.success(readResponseMsg(response, 'AI 字段已应用'));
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
