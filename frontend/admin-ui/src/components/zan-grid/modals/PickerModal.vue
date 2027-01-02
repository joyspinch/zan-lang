<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton, NDataTable, NInput, NRadioButton, NRadioGroup, NSpace, NTag } from 'naive-ui';
import type { DataTableRowKey } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import { usePickerTable, type PickerTabItem } from '../composables/usePickerTable';
import ShowDataAlert from './ShowDataAlert.vue';

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : {};
}

interface Props {
  apiObj: string;
  title?: string;
  data?: UnknownRecord;
  chooseRow?: UnknownRecord[];
  innerKey?: string;
  innerName?: string;
  onClose?: () => void;
  onRefresh?: () => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '批量选择',
  data: () => ({}),
  chooseRow: () => [],
  innerKey: 'id',
  innerName: '名称',
  onClose: () => {},
  onRefresh: () => {}
});

const shellStore = useShellStore();
const cfg = computed<UnknownRecord>(() => props.data || {});
const tabs = computed<PickerTabItem[]>(() => (Array.isArray(cfg.value.tabs) ? (cfg.value.tabs as PickerTabItem[]) : []));
const rowKeyField = computed(() => String(cfg.value.rowKey || cfg.value.idField || 'id'));
const multiple = computed(() => cfg.value.multiple !== false);

const submitting = ref(false);
const checkedKeys = ref<DataTableRowKey[]>([]);
const selectedRowCache = new Map<string, UnknownRecord>();

const { activeTab, keyword, loading, rows, filteredRows, tableColumns, resolveRowKey, loadRows } = usePickerTable({
  cfg,
  tabs,
  rowKeyField,
  multiple,
  maxAutoColumns: 6,
  resolveUrl: currentTab => {
    const rawUrl = String(currentTab?.url || cfg.value.listUrl || cfg.value.url || cfg.value.optionsUrl || '').trim();
    return rawUrl ? resolveCrudActionUrl(props.apiObj, rawUrl) : '';
  },
  resolveMethod: () => String(cfg.value.listMethod || cfg.value.method || 'post').trim().toLowerCase(),
  buildParams: (currentTab, kw) => {
    const selectedIds = (props.chooseRow || [])
      .map(r => r?.id ?? r?.[props.innerKey])
      .filter(v => v !== undefined && v !== null)
      .map(String);
    const params: UnknownRecord = {
      ...shellStore.contextParams,
      ...toRecord(cfg.value.payload),
      ...toRecord(cfg.value.params),
      ...toRecord(currentTab?.params),
      ...(selectedIds.length > 0 ? { ids: selectedIds.join(','), parentRows: props.chooseRow } : {})
    };
    if (kw && cfg.value.remoteSearch === true) {
      params[String(cfg.value.searchParam || 'keyword')] = kw;
    }
    return params;
  }
});

function handleCheck(keys: DataTableRowKey[]) {
  const nextKeys = multiple.value ? keys : keys.slice(-1);
  checkedKeys.value = nextKeys;
  rows.value.forEach(r => {
    selectedRowCache.set(String(resolveRowKey(r)), r);
  });
}

async function handleSubmit() {
  if (checkedKeys.value.length === 0) {
    window.$message?.warning('请至少勾选一条记录');
    return;
  }
  const saveAction = String(cfg.value.saveUrl || cfg.value.actionUrl || '').trim();
  if (!saveAction) {
    window.$message?.warning('未配置提交接口');
    return;
  }

  try {
    submitting.value = true;
    const pickedRows = checkedKeys.value
      .map(k => selectedRowCache.get(String(k)) || rows.value.find(r => String(resolveRowKey(r)) === String(k)))
      .filter(Boolean);
    const parentIds = (props.chooseRow || [])
      .map(r => r?.id ?? r?.[props.innerKey])
      .filter(v => v !== undefined && v !== null)
      .map(String);

    const pickedIdList = checkedKeys.value.map(String);
    const payload: UnknownRecord = {
      ...shellStore.contextParams,
      ...toRecord(cfg.value.payload),
      ...(parentIds.length > 0 ? { parentIds: parentIds.join(','), targetRows: props.chooseRow } : {}),
      ids: pickedIdList.join(','),
      pickedIds: pickedIdList,
      pickedRows,
      items: pickedRows
    };

    const res = await request<unknown>({
      url: resolveCrudActionUrl(props.apiObj, saveAction),
      method: 'post',
      data: payload
    });
    if (res?.error) return;
    window.$message?.success(String(cfg.value.successText || `已提交 ${pickedRows.length} 项`));
    props.onRefresh?.();
    props.onClose?.();
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="picker-modal-container">
    <ShowDataAlert
      v-if="chooseRow.length > 0"
      :data-list="chooseRow"
      :inner-key="innerKey"
      :inner-name="innerName"
      :title="`目标记录（${chooseRow.length}）`"
      class="mb-2"
    />

    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
      <NSpace align="center" :size="8">
        <NRadioGroup v-if="tabs.length > 0" v-model:value="activeTab" size="small">
          <NRadioButton v-for="t in tabs" :key="t.key" :value="t.key" :label="t.label" />
        </NRadioGroup>
        <NInput
          v-model:value="keyword"
          size="small"
          clearable
          placeholder="搜索关键词..."
          style="width: 220px"
          @keyup.enter="cfg.remoteSearch ? loadRows() : undefined"
        />
        <NButton size="small" :loading="loading" @click="loadRows">刷新</NButton>
      </NSpace>
      <NTag size="small" type="info" :bordered="false">已勾选 {{ checkedKeys.length }} 项</NTag>
    </div>

    <div class="flex-1 min-h-0">
      <NDataTable
        size="small"
        :columns="tableColumns"
        :data="filteredRows"
        :loading="loading"
        :row-key="resolveRowKey"
        :checked-row-keys="checkedKeys"
        :max-height="380"
        :pagination="{ pageSize: Number(cfg.pageSize || 20) }"
        @update:checked-row-keys="handleCheck"
      />
    </div>

    <div class="picker-footer">
      <NSpace justify="end">
        <NButton size="small" @click="onClose?.()">取消</NButton>
        <NButton size="small" type="primary" :loading="submitting" :disabled="checkedKeys.length === 0" @click="handleSubmit">
          确认提交（{{ checkedKeys.length }}）
        </NButton>
      </NSpace>
    </div>
  </div>
</template>

<style scoped>
.picker-modal-container {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  height: 100%;
  box-sizing: border-box;
}
.picker-footer {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--n-border-color, #e5e7eb);
}
</style>
