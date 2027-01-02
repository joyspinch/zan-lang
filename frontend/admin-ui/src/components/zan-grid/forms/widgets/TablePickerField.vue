<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { NButton, NDataTable, NInput, NRadioButton, NRadioGroup, NSpace, NTag } from 'naive-ui';
import type { DataTableRowKey } from 'naive-ui';
import type { ZanFormData, ZanFormField } from '@/components/zan-grid/forms/engine';
import { useShellStore } from '@/store/modules/shell';
import { usePickerTable, type PickerTabItem } from '../../composables/usePickerTable';

type UnknownRecord = Record<string, unknown>;

interface Props {
  field: ZanFormField;
  modelValue?: unknown;
  formData?: ZanFormData;
  disabled?: boolean;
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: () => [],
  formData: () => ({}),
  disabled: false,
  readonly: false
});

const emit = defineEmits<{
  'update:modelValue': [value: unknown];
}>();

const shellStore = useShellStore();
const cfg = computed<UnknownRecord>(() => (props.field?.props || {}) as UnknownRecord);
const rowKeyField = computed(() => String(cfg.value.rowKey || cfg.value.idField || 'id'));
const valueMode = computed<'ids' | 'rows'>(() => (cfg.value.valueMode === 'rows' ? 'rows' : 'ids'));
const multiple = computed(() => cfg.value.multiple !== false);
const tabs = computed<PickerTabItem[]>(() => (Array.isArray(cfg.value.tabs) ? (cfg.value.tabs as PickerTabItem[]) : []));

function getDependsFields(): string[] {
  if (Array.isArray(cfg.value.dependsOn)) return cfg.value.dependsOn.map(String);
  return cfg.value.dependsOn ? [String(cfg.value.dependsOn)] : [];
}

const { activeTab, keyword, loading, rows, filteredRows, tableColumns, resolveRowKey, loadRows } = usePickerTable({
  cfg,
  tabs,
  rowKeyField,
  multiple,
  maxAutoColumns: 5,
  selectionDisabled: () => props.disabled || props.readonly,
  getStaticRows: () => (Array.isArray(cfg.value.rows) ? (cfg.value.rows as UnknownRecord[]) : undefined),
  resolveUrl: currentTab => String(currentTab?.url || cfg.value.url || cfg.value.optionsUrl || '').trim(),
  resolveMethod: () => String(cfg.value.method || 'post').trim().toLowerCase(),
  buildParams: (currentTab, kw) => {
    const cfgParams =
      cfg.value.params && typeof cfg.value.params === 'object' ? (cfg.value.params as UnknownRecord) : {};
    const extraParams: UnknownRecord = {
      ...shellStore.contextParams,
      ...cfgParams,
      ...(currentTab?.params || {})
    };
    if (kw && cfg.value.remoteSearch === true) {
      extraParams[String(cfg.value.searchParam || 'keyword')] = kw;
    }
    getDependsFields().forEach(depField => {
      if (props.formData && props.formData[depField] !== undefined) {
        extraParams[depField] = props.formData[depField];
      }
    });
    return extraParams;
  }
});

const checkedKeys = computed<DataTableRowKey[]>(() => {
  const val = props.modelValue;
  if (!Array.isArray(val)) return [];
  return val
    .map(item => (item && typeof item === 'object' ? (item as UnknownRecord)[rowKeyField.value] : item))
    .filter(v => v !== undefined && v !== null) as DataTableRowKey[];
});

function handleCheck(keys: DataTableRowKey[]) {
  if (props.disabled || props.readonly) return;
  const normalizedKeys = multiple.value ? keys : keys.slice(-1);
  if (valueMode.value === 'rows') {
    const keySet = new Set(normalizedKeys.map(k => String(k)));
    const prevRows = Array.isArray(props.modelValue) ? props.modelValue : [];
    const byKey = new Map<string, UnknownRecord>();
    prevRows.forEach(r => {
      if (r && typeof r === 'object') {
        const rec = r as UnknownRecord;
        byKey.set(String(resolveRowKey(rec)), rec);
      }
    });
    rows.value.forEach(r => {
      byKey.set(String(resolveRowKey(r)), r);
    });
    emit(
      'update:modelValue',
      Array.from(keySet)
        .map(k => byKey.get(k))
        .filter(Boolean)
    );
  } else {
    emit('update:modelValue', normalizedKeys);
  }
}

let dependsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const dependsSignature = computed(() => {
  const fields = getDependsFields();
  if (fields.length === 0) return '';
  return JSON.stringify(fields.map(k => props.formData?.[k]));
});

watch(dependsSignature, (nextSig, prevSig) => {
  if (!nextSig || nextSig === prevSig) return;
  if (dependsDebounceTimer) clearTimeout(dependsDebounceTimer);
  dependsDebounceTimer = setTimeout(() => {
    dependsDebounceTimer = null;
    loadRows();
  }, 180);
});

onBeforeUnmount(() => {
  if (dependsDebounceTimer) {
    clearTimeout(dependsDebounceTimer);
    dependsDebounceTimer = null;
  }
});
</script>

<template>
  <div class="w-full flex flex-col gap-2">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <NSpace align="center" :size="8">
        <NRadioGroup v-if="tabs.length > 0" v-model:value="activeTab" size="small">
          <NRadioButton v-for="t in tabs" :key="t.key" :value="t.key" :label="t.label" />
        </NRadioGroup>
        <NInput
          v-model:value="keyword"
          size="small"
          clearable
          placeholder="搜索过滤..."
          style="width: 200px"
          @keyup.enter="cfg.remoteSearch ? loadRows() : undefined"
        />
        <NButton size="small" :loading="loading" @click="loadRows">刷新</NButton>
      </NSpace>
      <NSpace align="center" :size="6">
        <NTag size="small" type="info" :bordered="false">已选 {{ checkedKeys.length }} 项</NTag>
        <NButton
          v-if="checkedKeys.length > 0 && !disabled && !readonly"
          size="tiny"
          quaternary
          @click="emit('update:modelValue', [])"
        >
          清空
        </NButton>
      </NSpace>
    </div>

    <NDataTable
      size="small"
      :columns="tableColumns"
      :data="filteredRows"
      :loading="loading"
      :row-key="resolveRowKey"
      :checked-row-keys="checkedKeys"
      :max-height="Number(cfg.maxHeight || 260)"
      :pagination="{ pageSize: Number(cfg.pageSize || 20) }"
      @update:checked-row-keys="handleCheck"
    />
  </div>
</template>
