<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { NButton, NEmpty, NPopconfirm, NSpin, NTag, useMessage } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useLayerScope } from './layer-helper';
import SubTableModal from './forms/SubTableModal.vue';
import CoderPreviewDrawer from './coder/CoderPreviewDrawer.vue';
import CoderAiDesignModal from './coder/CoderAiDesignModal.vue';
import CoderColumnGrid from './coder/CoderColumnGrid.vue';
import CoderTableModal from './coder/CoderTableModal.vue';
import CoderColumnModal from './coder/CoderColumnModal.vue';
import type { ColModalState, GenColumnItem, GenTableItem, TableModalState } from './coder/coder-types';

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
const message = useMessage();
const { openNaiveLayer } = useLayerScope();

const loadingTables = ref(false);
const loadingCols = ref(false);
const busy = ref(false);
const tables = ref<GenTableItem[]>([]);
const activeTable = ref<GenTableItem | null>(null);
const columns = ref<GenColumnItem[]>([]);

const canCreate = computed(() => Boolean(props.conf?.canCreate));
const canUpdate = computed(() => Boolean(props.conf?.canUpdate));
const canDelete = computed(() => Boolean(props.conf?.canDelete));
const aiReady = computed(() => Boolean(props.conf?.aiReady));

const tableModal = reactive<TableModalState>({
  visible: false,
  id: 0,
  tableName: '',
  entityName: '',
  title: '',
  section: 'content',
  pageSize: 20,
  orderColumn: 'id',
  orderDesc: 1,
  menuIcon: '',
  apiEnabled: true,
  exportEnabled: true,
  hasCreate: true,
  hasEdit: true,
  hasDelete: true,
  menuEnabled: true
});

const colModal = reactive<ColModalState>({
  visible: false,
  id: 0,
  tableId: 0,
  name: '',
  label: '',
  kind: 'string',
  size: 255,
  widget: 'text',
  defValue: '',
  dictType: '',
  relTable: '',
  relValue: 'id',
  relLabel: 'name',
  filterOp: 'auto',
  sortOrder: 10,
  inList: true,
  inFilter: false,
  inCreate: true,
  inEdit: true,
  required: false,
  nullable: false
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
  return resolveCrudActionUrl(props.apiObj, String(props.conf?.[key] || fallback));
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
  tableModal.id = t?.id || 0;
  tableModal.tableName = t?.tableName || '';
  tableModal.entityName = t?.entityName || '';
  tableModal.title = t?.title || '';
  tableModal.section = t?.section || 'content';
  tableModal.pageSize = t?.pageSize || 20;
  tableModal.orderColumn = t?.orderColumn || 'id';
  tableModal.orderDesc = t?.orderDesc ?? 1;
  tableModal.menuIcon = t?.menuIcon || '';
  tableModal.apiEnabled = t ? t.apiEnabled === 1 : true;
  tableModal.exportEnabled = t ? t.exportEnabled === 1 : true;
  tableModal.hasCreate = t ? t.hasCreate === 1 : true;
  tableModal.hasEdit = t ? t.hasEdit === 1 : true;
  tableModal.hasDelete = t ? t.hasDelete === 1 : true;
  tableModal.menuEnabled = t ? t.menuEnabled === 1 : true;
  tableModal.visible = true;
}

async function saveTable() {
  const { error, response } = await request({
    url: apiUrl('tableSaveUrl', 'tablesave'),
    method: 'POST',
    data: {
      ...tableModal,
      apiEnabled: tableModal.apiEnabled ? 1 : 0,
      exportEnabled: tableModal.exportEnabled ? 1 : 0,
      hasCreate: tableModal.hasCreate ? 1 : 0,
      hasEdit: tableModal.hasEdit ? 1 : 0,
      hasDelete: tableModal.hasDelete ? 1 : 0,
      menuEnabled: tableModal.menuEnabled ? 1 : 0
    }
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
  colModal.id = c?.id || 0;
  colModal.tableId = activeTable.value.id;
  colModal.name = c?.name || '';
  colModal.label = c?.label || '';
  colModal.kind = c?.kind || 'string';
  colModal.size = c?.size ?? 255;
  colModal.widget = c?.widget || 'text';
  colModal.defValue = c?.defValue || '';
  colModal.dictType = c?.dictType || '';
  colModal.relTable = c?.relTable || '';
  colModal.relValue = c?.relValue || 'id';
  colModal.relLabel = c?.relLabel || 'name';
  colModal.filterOp = c?.filterOp || 'auto';
  colModal.sortOrder = c?.sortOrder ?? (columns.value.length + 1) * 10;
  colModal.inList = c ? c.inList === 1 : true;
  colModal.inFilter = c ? c.inFilter === 1 : false;
  colModal.inCreate = c ? c.inCreate === 1 : true;
  colModal.inEdit = c ? c.inEdit === 1 : true;
  colModal.required = c ? c.required === 1 : false;
  colModal.nullable = c ? c.nullable === 1 : false;
  colModal.visible = true;
}

async function saveColumn() {
  const { error, response } = await request({
    url: apiUrl('columnSaveUrl', 'columnsave'),
    method: 'POST',
    data: {
      ...colModal,
      inList: colModal.inList ? 1 : 0,
      inFilter: colModal.inFilter ? 1 : 0,
      inCreate: colModal.inCreate ? 1 : 0,
      inEdit: colModal.inEdit ? 1 : 0,
      inQuick: 1,
      required: colModal.required ? 1 : 0,
      nullable: colModal.nullable ? 1 : 0
    }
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
    data: { id: col.id, field, value: typeof value === 'boolean' ? (value ? '1' : '0') : String(value) }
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
  const picked = aiModal.drafts.filter(d => d._checked).map(({ _checked, ...rest }) => rest);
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

function openDataScreen() {
  if (!activeTable.value) return;
  const base = String(props.conf?.dataBaseUrl || '/admin/monitor/data');
  openNaiveLayer({
    title: `${activeTable.value.title} (${activeTable.value.tableName}) · 数据管理`,
    component: SubTableModal,
    componentProps: {
      apiObj: base,
      tableName: activeTable.value.title,
      tableParams: { t: activeTable.value.tableName }
    },
    area: ['1120px', '680px'],
    maxmin: true,
    resize: true,
    shade: true,
    shadeClose: false,
    closeBtn: true,
    onErrorContext: { action: 'OpenDataModal', tableName: activeTable.value.tableName }
  });
}

onMounted(() => {
  loadTables();
});
</script>

<template>
  <div class="coder-workbench-page h-full min-h-560px flex gap-3 overflow-hidden p-2">
    <!-- Left: Tables -->
    <div class="w-260px flex shrink-0 flex-col gap-2 border-r border-black/8 pr-2 dark:border-white/10">
      <div class="flex items-center justify-between">
        <span class="text-sm font-semibold">业务表设计</span>
        <NButton v-if="canCreate" size="tiny" type="primary" @click="openTableModal()">新建表</NButton>
      </div>
      <NSpin :show="loadingTables" class="min-h-0 flex-1 overflow-auto">
        <NEmpty v-if="!tables.length" description="暂无业务表设计" size="small" />
        <div v-else class="flex flex-col gap-1.5">
          <div
            v-for="t in tables"
            :key="t.id"
            class="cursor-pointer rounded border p-2.5 text-xs transition-colors"
            :class="activeTable?.id === t.id ? 'border-primary bg-primary/8' : 'border-black/8 hover:border-primary/40 dark:border-white/10'"
            @click="selectTable(t)"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="truncate font-semibold">{{ t.title }}</span>
              <NTag size="tiny" :type="t.migrated === 1 ? 'success' : 'default'">
                {{ t.migrated === 1 ? '已同步' : '草稿' }}
              </NTag>
            </div>
            <div class="mt-0.5 truncate font-mono text-[11px] opacity-65">{{ t.tableName }} · {{ t.columns }} 列</div>
            <div class="mt-1.5 flex items-center justify-end gap-1">
              <NButton v-if="canUpdate" size="tiny" quaternary @click.stop="openTableModal(t)">设置</NButton>
              <NPopconfirm v-if="canDelete" @positive-click="deleteTable(t.id)">
                <template #trigger>
                  <NButton size="tiny" quaternary type="error" @click.stop>删</NButton>
                </template>
                仅删除设计记录，保留物理表，确定？
              </NPopconfirm>
            </div>
          </div>
        </div>
      </NSpin>
    </div>

    <!-- Right: Column Designer -->
    <div class="min-w-0 flex flex-1 flex-col gap-3 overflow-auto">
      <CoderColumnGrid
        v-if="activeTable"
        :table="activeTable"
        :columns="columns"
        :loading="loadingCols"
        :busy="busy"
        :can-create="canCreate"
        :can-update="canUpdate"
        :can-delete="canDelete"
        :ai-ready="aiReady"
        @add-column="openColModal()"
        @edit-column="openColModal"
        @delete-column="deleteColumn"
        @inline-patch="inlinePatchColumn"
        @open-ai="aiModal.visible = true"
        @migrate="migrateTable"
        @open-data="openDataScreen"
        @preview="openPreview"
        @build-code="buildCode(0)"
        @toggle-own="toggleOwn"
      />
      <NEmpty v-else class="py-24" description="选择或新建一张业务表开始设计" />
    </div>

    <CoderTableModal :form="tableModal" @save="saveTable" />
    <CoderColumnModal :form="colModal" @save="saveColumn" />

    <CoderPreviewDrawer
      v-model:show="previewDrawer.visible"
      :loading="previewDrawer.loading"
      :exists-note="previewDrawer.existsNote"
      :files="previewDrawer.files"
      :can-update="canUpdate"
      @force-rebuild="buildCode(1)"
    />

    <CoderAiDesignModal
      v-model:show="aiModal.visible"
      v-model:desc="aiModal.desc"
      :generating="aiModal.generating"
      :applying="aiModal.applying"
      :drafts="aiModal.drafts"
      @generate="runAiDesign"
      @apply="applyAiDrafts"
    />
  </div>
</template>
