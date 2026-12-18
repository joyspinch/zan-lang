<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  NButton,
  NCard,
  NCheckbox,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NSpin,
  NSwitch,
  NTag,
  useMessage
} from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useLayerScope } from './layer-helper';
import SubTableModal from './forms/SubTableModal.vue';
import CoderPreviewDrawer from './coder/CoderPreviewDrawer.vue';
import CoderAiDesignModal from './coder/CoderAiDesignModal.vue';

interface GenTableItem {
  id: number;
  tableName: string;
  entityName: string;
  title: string;
  section: string;
  pageSize: number;
  orderColumn: string;
  orderDesc: number;
  labelColumn: string;
  menuIcon: string;
  tabColumn: string;
  exportEnabled: number;
  apiEnabled: number;
  hasCreate: number;
  hasEdit: number;
  hasDelete: number;
  menuEnabled: number;
  migrated: number;
  generatedAt: number;
  columns: number;
}

interface GenColumnItem {
  id: number;
  tableId: number;
  name: string;
  label: string;
  kind: string;
  size: number;
  widget: string;
  defValue: string;
  dictType: string;
  relTable: string;
  relValue: string;
  relLabel: string;
  filterOp: string;
  listWidth: string;
  tabGroup: string;
  sortOrder: number;
  nullable: number;
  inList: number;
  inFilter: number;
  inCreate: number;
  inEdit: number;
  inQuick: number;
  required: number;
}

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

const KIND_OPTIONS = ['string', 'text', 'int', 'long', 'decimal', 'bool', 'datetime'].map(v => ({ label: v, value: v }));
const WIDGET_OPTIONS = ['text', 'textarea', 'number', 'select', 'switch', 'date', 'richtext', 'upload'].map(v => ({ label: v, value: v }));
const FILTER_OP_OPTIONS = ['auto', 'like', 'eq', 'select', 'range'].map(v => ({ label: v, value: v }));

const tableModal = reactive({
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

const colModal = reactive({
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
      <template v-if="activeTable">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5 dark:border-white/10">
          <div>
            <div class="flex items-center gap-2">
              <h2 class="text-base font-semibold">{{ activeTable.title }}</h2>
              <NTag size="small" class="font-mono">{{ activeTable.tableName }}</NTag>
              <NTag size="small" type="info">{{ activeTable.entityName }}</NTag>
            </div>
          </div>
          <NSpace>
            <NButton v-if="canCreate" size="small" type="primary" @click="openColModal()">新增字段</NButton>
            <NButton v-if="aiReady && canUpdate" size="small" secondary type="info" @click="aiModal.visible = true">
              AI 生成字段
            </NButton>
            <NButton v-if="canUpdate" size="small" secondary type="success" :loading="busy" @click="migrateTable">
              同步数据库
            </NButton>
            <NButton v-if="activeTable.migrated === 1" size="small" secondary @click="openDataScreen">管理数据</NButton>
            <NButton size="small" secondary @click="openPreview">预览源码</NButton>
            <NButton v-if="canUpdate" size="small" secondary type="warning" :loading="busy" @click="buildCode(0)">
              生成代码
            </NButton>
            <NButton v-if="canUpdate" size="small" quaternary @click="toggleOwn">
              {{ activeTable.generatedAt > 0 ? '取消接管' : '标记接管' }}
            </NButton>
          </NSpace>
        </div>

        <NSpin :show="loadingCols" class="min-h-0 flex-1">
          <NEmpty v-if="!columns.length" class="py-16" description="暂无字段，点击「新增字段」或「AI 生成字段」开始设计" />
          <div v-else class="overflow-x-auto">
            <table class="w-full border-collapse text-xs">
              <thead>
                <tr class="border-b border-black/10 text-left opacity-70 dark:border-white/10">
                  <th class="p-2">字段名</th>
                  <th class="p-2">显示名</th>
                  <th class="p-2">类型</th>
                  <th class="p-2">控件</th>
                  <th class="p-2">列表</th>
                  <th class="p-2">筛选</th>
                  <th class="p-2">新增</th>
                  <th class="p-2">编辑</th>
                  <th class="p-2">必填</th>
                  <th class="p-2">排序</th>
                  <th class="p-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="col in columns" :key="col.id" class="border-b border-black/6 dark:border-white/8">
                  <td class="p-2 font-mono font-medium">{{ col.name }}</td>
                  <td class="p-2" style="min-width: 110px">
                    <NInput
                      :value="col.label"
                      size="tiny"
                      :disabled="!canUpdate"
                      @update:value="v => (col.label = v)"
                      @blur="inlinePatchColumn(col, 'label', col.label)"
                    />
                  </td>
                  <td class="p-2" style="min-width: 100px">
                    <NSelect
                      :value="col.kind"
                      size="tiny"
                      :disabled="!canUpdate"
                      :options="KIND_OPTIONS"
                      @update:value="v => inlinePatchColumn(col, 'kind', v)"
                    />
                  </td>
                  <td class="p-2" style="min-width: 105px">
                    <NSelect
                      :value="col.widget"
                      size="tiny"
                      :disabled="!canUpdate"
                      :options="WIDGET_OPTIONS"
                      @update:value="v => inlinePatchColumn(col, 'widget', v)"
                    />
                  </td>
                  <td class="p-2"><NCheckbox :checked="col.inList === 1" :disabled="!canUpdate" @update:checked="v => inlinePatchColumn(col, 'inList', v)" /></td>
                  <td class="p-2"><NCheckbox :checked="col.inFilter === 1" :disabled="!canUpdate" @update:checked="v => inlinePatchColumn(col, 'inFilter', v)" /></td>
                  <td class="p-2"><NCheckbox :checked="col.inCreate === 1" :disabled="!canUpdate" @update:checked="v => inlinePatchColumn(col, 'inCreate', v)" /></td>
                  <td class="p-2"><NCheckbox :checked="col.inEdit === 1" :disabled="!canUpdate" @update:checked="v => inlinePatchColumn(col, 'inEdit', v)" /></td>
                  <td class="p-2"><NCheckbox :checked="col.required === 1" :disabled="!canUpdate" @update:checked="v => inlinePatchColumn(col, 'required', v)" /></td>
                  <td class="p-2" style="width: 72px">
                    <NInputNumber
                      :value="col.sortOrder"
                      size="tiny"
                      :show-button="false"
                      :disabled="!canUpdate"
                      @update:value="v => inlinePatchColumn(col, 'sortOrder', v ?? 0)"
                    />
                  </td>
                  <td class="p-2 text-right">
                    <NSpace justify="end" :size="4">
                      <NButton v-if="canUpdate" size="tiny" quaternary @click="openColModal(col)">详情</NButton>
                      <NPopconfirm v-if="canDelete" @positive-click="deleteColumn(col.id)">
                        <template #trigger>
                          <NButton size="tiny" quaternary type="error">删</NButton>
                        </template>
                        确定从设计中移除字段「{{ col.name }}」？
                      </NPopconfirm>
                    </NSpace>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </NSpin>
      </template>

      <NEmpty v-else class="py-24" description="选择或新建一张业务表开始设计" />
    </div>

    <!-- Table Modal -->
    <NModal v-model:show="tableModal.visible" preset="dialog" :title="tableModal.id ? '编辑表信息' : '新建业务表'" style="width: 520px">
      <NForm label-placement="left" :label-width="90" size="small" class="pt-2">
        <NFormItem label="物理表名"><NInput v-model:value="tableModal.tableName" placeholder="如 biz_orders" /></NFormItem>
        <NFormItem label="中文名称"><NInput v-model:value="tableModal.title" placeholder="如 订单管理" /></NFormItem>
        <NFormItem label="实体类名"><NInput v-model:value="tableModal.entityName" placeholder="留空自动 Pascal 化" /></NFormItem>
        <NFormItem label="路由分区"><NInput v-model:value="tableModal.section" placeholder="如 content" /></NFormItem>
        <NFormItem label="每页条数"><NInputNumber v-model:value="tableModal.pageSize" :min="5" :max="200" class="w-full" /></NFormItem>
        <NFormItem label="开放能力">
          <NSpace>
            <NCheckbox v-model:checked="tableModal.hasCreate">新增</NCheckbox>
            <NCheckbox v-model:checked="tableModal.hasEdit">编辑</NCheckbox>
            <NCheckbox v-model:checked="tableModal.hasDelete">删除</NCheckbox>
            <NCheckbox v-model:checked="tableModal.exportEnabled">导出</NCheckbox>
            <NCheckbox v-model:checked="tableModal.apiEnabled">开放 API</NCheckbox>
            <NCheckbox v-model:checked="tableModal.menuEnabled">显示菜单</NCheckbox>
          </NSpace>
        </NFormItem>
      </NForm>
      <template #action>
        <NButton size="small" @click="tableModal.visible = false">取消</NButton>
        <NButton size="small" type="primary" @click="saveTable">保存</NButton>
      </template>
    </NModal>

    <!-- Column Modal -->
    <NModal v-model:show="colModal.visible" preset="dialog" :title="colModal.id ? '编辑字段详情' : '新增字段'" style="width: 540px">
      <NForm label-placement="left" :label-width="90" size="small" class="pt-2">
        <NFormItem label="字段名"><NInput v-model:value="colModal.name" placeholder="小写下划线，如 order_no" /></NFormItem>
        <NFormItem label="中文标签"><NInput v-model:value="colModal.label" placeholder="如 订单号" /></NFormItem>
        <NFormItem label="存储类型"><NSelect v-model:value="colModal.kind" :options="KIND_OPTIONS" /></NFormItem>
        <NFormItem label="字段长度"><NInputNumber v-model:value="colModal.size" :min="0" :max="4000" class="w-full" /></NFormItem>
        <NFormItem label="表单控件"><NSelect v-model:value="colModal.widget" :options="WIDGET_OPTIONS" /></NFormItem>
        <NFormItem label="筛选算子"><NSelect v-model:value="colModal.filterOp" :options="FILTER_OP_OPTIONS" /></NFormItem>
        <NFormItem label="字典类型"><NInput v-model:value="colModal.dictType" placeholder="可选，如 order_status" /></NFormItem>
        <NFormItem label="关联表"><NInput v-model:value="colModal.relTable" placeholder="可选，如 biz_customer" /></NFormItem>
        <NFormItem label="默认值"><NInput v-model:value="colModal.defValue" /></NFormItem>
        <NFormItem label="行为开关">
          <NSpace>
            <NCheckbox v-model:checked="colModal.inList">列表</NCheckbox>
            <NCheckbox v-model:checked="colModal.inFilter">筛选</NCheckbox>
            <NCheckbox v-model:checked="colModal.inCreate">新增</NCheckbox>
            <NCheckbox v-model:checked="colModal.inEdit">编辑</NCheckbox>
            <NCheckbox v-model:checked="colModal.required">必填</NCheckbox>
            <NSwitch v-model:value="colModal.nullable" size="small"><template #checked>可空</template><template #unchecked>非空</template></NSwitch>
          </NSpace>
        </NFormItem>
      </NForm>
      <template #action>
        <NButton size="small" @click="colModal.visible = false">取消</NButton>
        <NButton size="small" type="primary" @click="saveColumn">保存</NButton>
      </template>
    </NModal>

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
