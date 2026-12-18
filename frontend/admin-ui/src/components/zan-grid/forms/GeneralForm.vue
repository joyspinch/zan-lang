<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isTopLayer, useLayerCloseGuard } from 'zan-layer';
import { handleSaveShortcut } from './form-interaction';
import { useEventListener } from '@vueuse/core';
import { NAlert, NButton, NEmpty, NResult, NSpace, NSpin } from 'naive-ui';
import { ZanNaiveFormRenderer, type ZanFormData, type ZanFormSchema, type ZanFormSubmitResult } from 'zan-admin-form/naive';
import 'zan-admin-form/style';
import type { FormConfig } from '@/typings/form';
import SvgIcon from '@/components/custom/svg-icon.vue';
import { editDataAsync, listConfAsync, postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useDictStore } from '@/store/modules/dict';
import { useShellStore } from '@/store/modules/shell';
import ShowDataAlert from './ShowDataAlert.vue';
import { getFormWidgetRegistry } from './widgets';
import {
  cloneFormValue,
  hasZanFormSchema,
  hydrateDictOptions,
  normalizeFieldValue,
  normalizeFormConfig,
  normalizeZanFormSchema
} from './schema-adapter';
import {
  type BatchRowsMeta,
  applyDynamicFieldRules,
  buildFallbackFormConfig as buildFallbackConfig,
  buildLegacySchema as buildLegacyFormSchema,
  collectAllSchemaFields,
  decorateSchemaLabels as decorateLabels,
  expandBatchRowsSchema as expandBatchSchema,
  normalizeFormSubmitData
} from './general-form-schema';

interface Props {
  apiObj: string;
  store: string;
  title?: string;
  local?: boolean;
  data?: Record<string, any>;
  params?: Record<string, any>;
  chooseRow?: any[];
  tab?: string;
  config?: FormConfig;
  columns?: any[];
  innerKey?: string;
  innerName?: string;
  showActions?: boolean;
  submitText?: string;
  resetText?: string;
  layerId?: string;
  onLayerResize?: (size: { width?: string; height?: string }) => void;
  onClose?: () => void;
  onRefresh?: () => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  local: false,
  data: () => ({}),
  params: () => ({}),
  chooseRow: () => [],
  tab: '',
  config: undefined,
  columns: () => [],
  innerKey: 'id',
  innerName: '名称',
  showActions: true,
  submitText: '提交',
  resetText: '重置',
  layerId: '',
  onLayerResize: () => {},
  onClose: () => {},
  onRefresh: () => {}
});

const dictStore = useDictStore();
const shellStore = useShellStore();
const customWidgets = getFormWidgetRegistry();
const loading = ref(true);
const submitting = ref(false);
const error = ref('');
const saveError = ref('');
const confirmDiscard = ref(false);
const continueButton = ref<InstanceType<typeof NButton>>();
const previewText = ref('');
const previewType = ref<'info' | 'warning' | 'success' | 'error'>('info');
let previewTimer: ReturnType<typeof setTimeout> | null = null;
const schemaFormRef = ref<InstanceType<typeof ZanNaiveFormRenderer> | null>(null);
const formModel = ref<ZanFormData>({});
const initialFormModel = ref<ZanFormData>({});
const baseSubmitData = ref<Record<string, any>>({});
const runtimeSaveUrl = ref('');
const batchRowsMetas = ref<BatchRowsMeta[]>([]);
const schemaConfig = ref<ZanFormSchema>({
  sections: []
});

const formConfig = ref<FormConfig>({
  title: props.title,
  formItems: [],
  width: '600px',
  labelWidth: 100,
  size: 'medium'
});

function hasSectionFields(schema: ZanFormSchema) {
  if (schema.sections?.some(section => section.fields?.length)) return true;
  if (schema.tabs?.some(tab => tab.sections?.some(section => section.fields?.length))) return true;
  return false;
}

const hasFormItems = computed(() => hasSectionFields(schemaConfig.value));

const submitBlocked = computed(() => loading.value || submitting.value || !!error.value || !hasFormItems.value || confirmDiscard.value);

const showSelectedBanner = computed(() => {
  if (props.chooseRow.length === 0) return false;
  if (batchRowsMetas.value.length > 0) return false;
  if (typeof props.data?.showSelectedRows === 'boolean') return props.data.showSelectedRows;
  return props.chooseRow.length > 1;
});

const previewUrl = computed(() =>
  String(props.data?.previewUrl || (schemaConfig.value as any)?.previewUrl || '').trim()
);

const dynamicOptionCache = new Map<string, string>();
let isUnmounted = false;
let formConfigController: AbortController | null = null;
let dependentOptionsController: AbortController | null = null;
let previewController: AbortController | null = null;
let dependentOptionsTimer: ReturnType<typeof setTimeout> | null = null;

const dependentSourceFields = computed<string[]>(() => {
  const keys = new Set<string>();
  const allFields = collectAllSchemaFields(schemaConfig.value);
  for (const field of allFields) {
    const optionsUrl = String(field?.props?.optionsUrl || field?.optionsUrl || '').trim();
    if (!optionsUrl) continue;
    const depends = Array.isArray(field?.props?.dependsOn)
      ? field.props.dependsOn
      : field?.props?.dependsOn
        ? [String(field.props.dependsOn)]
        : [];
    depends.forEach((dep: string) => {
      if (dep) keys.add(String(dep));
    });
  }
  return Array.from(keys);
});

async function refreshDependentOptions() {
  if (isUnmounted) return;
  dependentOptionsController?.abort();
  const controller = new AbortController();
  dependentOptionsController = controller;

  const allFields = collectAllSchemaFields(schemaConfig.value);
  let mutated = false;

  for (const field of allFields) {
    if (isUnmounted || controller.signal.aborted) return;
    const optionsUrl = String(field?.props?.optionsUrl || field?.optionsUrl || '').trim();
    if (!optionsUrl) continue;
    const depends = Array.isArray(field?.props?.dependsOn)
      ? field.props.dependsOn
      : field?.props?.dependsOn
        ? [String(field.props.dependsOn)]
        : [];
    const params: Record<string, any> = { ...shellStore.contextParams };
    depends.forEach((dep: string) => {
      if (formModel.value[dep] !== undefined) {
        params[dep] = formModel.value[dep];
      }
    });
    const sig = `${field.field}:${optionsUrl}:${JSON.stringify(params)}`;
    if (dynamicOptionCache.get(field.field) === sig) continue;

    try {
      const res = await request<any>({
        url: resolveCrudActionUrl(props.apiObj, optionsUrl),
        method: 'get',
        params,
        signal: controller.signal
      } as any);
      if (isUnmounted || controller.signal.aborted) return;
      if (res?.error) continue;
      const raw = Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : [];
      field.options = raw.map((opt: any) => ({
        label: String(opt?.label ?? opt?.Label ?? opt?.name ?? opt?.value ?? ''),
        value: opt?.value ?? opt?.Value ?? opt?.id ?? '',
        disabled: Boolean(opt?.disabled)
      }));
      dynamicOptionCache.set(field.field, sig);
      mutated = true;
    } catch {
      // keep previous options on transient error
    }
  }

  if (mutated && !isUnmounted && !controller.signal.aborted) {
    schemaConfig.value = { ...schemaConfig.value };
  }
}

function scheduleDependentOptionsRefresh() {
  if (dependentOptionsTimer) clearTimeout(dependentOptionsTimer);
  dependentOptionsTimer = setTimeout(() => {
    dependentOptionsTimer = null;
    refreshDependentOptions();
  }, 120);
}

function schedulePreview() {
  if (!previewUrl.value) {
    previewText.value = '';
    return;
  }
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    previewTimer = null;
    if (isUnmounted || !previewUrl.value) return;
    previewController?.abort();
    const controller = new AbortController();
    previewController = controller;
    try {
      const res = await request<any>({
        url: resolveCrudActionUrl(props.apiObj, previewUrl.value),
        method: 'post',
        data: {
          ...shellStore.contextParams,
          ...formModel.value,
          selectedRows: props.chooseRow
        },
        signal: controller.signal
      } as any);
      if (isUnmounted || controller.signal.aborted || res?.error || !res?.data) return;
      const d = res.data;
      if (typeof d === 'string') {
        previewText.value = d;
        previewType.value = 'info';
      } else {
        previewText.value = String(d.summary || d.message || d.text || '');
        const tone = String(d.type || d.tone || 'info').toLowerCase();
        previewType.value = (['info', 'warning', 'success', 'error'].includes(tone) ? tone : 'info') as any;
      }
    } catch {
      // non-fatal preview error
    }
  }, 300);
}

watch(
  () => dependentSourceFields.value.map(key => formModel.value[key]),
  () => {
    if (!loading.value && dependentSourceFields.value.length > 0) {
      scheduleDependentOptionsRefresh();
    }
  }
);

watch(
  () => (previewUrl.value ? JSON.stringify(formModel.value) : ''),
  () => {
    if (!loading.value && previewUrl.value) {
      schedulePreview();
    }
  }
);

const formSchema = computed<ZanFormSchema>(() => {
  const decorated = applyDynamicFieldRules(decorateSchemaLabels(schemaConfig.value), formModel.value);
  if (props.layerId) {
    return {
      ...decorated,
      title: ''
    };
  }
  return decorated;
});

const submitContext = computed<ZanFormData>(() => ({
  action: props.data,
  apiObj: props.apiObj,
  store: props.store,
  tab: props.tab,
  innerKey: props.innerKey,
  selectedRow: props.chooseRow?.[0] || null,
  selectedRows: cloneFormValue(props.chooseRow || []),
  columns: cloneFormValue(props.columns || [])
}));

function decorateSchemaLabels(schema: ZanFormSchema) {
  return decorateLabels(schema, props.chooseRow?.length ?? 0);
}

function expandBatchRowsSchema(schema: ZanFormSchema): ZanFormSchema {
  const result = expandBatchSchema(schema, props.chooseRow || [], props.innerKey || 'id');
  batchRowsMetas.value = result.metas;
  return result.schema;
}

function buildFallbackFormConfig() {
  return buildFallbackConfig(props.columns || [], {
    title: props.title,
    width: formConfig.value.width,
    height: formConfig.value.height,
    labelWidth: formConfig.value.labelWidth,
    size: formConfig.value.size
  });
}

function buildLegacySchema(config: FormConfig): ZanFormSchema {
  return buildLegacyFormSchema(config, props.title);
}

function buildInitialVisibleValues() {
  const initialValues: ZanFormData = {};
  const firstRow = props.chooseRow?.[0] || {};
  const isSingleEdit = String(props.data?.Action || '').toLowerCase() === 'edit' && props.chooseRow.length <= 1;

  if (schemaConfig.value.sections?.length || schemaConfig.value.tabs?.length) {
    const collectFields = (sections: ZanFormSchema['sections'] = []) => {
      sections.forEach(section => {
        (section.fields || []).forEach((field: any) => {
          if (!field?.field || field.component === 'divider') return;

          if (isSingleEdit && firstRow[field.field] !== undefined) {
            initialValues[field.field] = firstRow[field.field];
            return;
          }

          if (field.defaultValue !== undefined) {
            initialValues[field.field] = cloneFormValue(field.defaultValue);
          }
        });
      });
    };

    collectFields(schemaConfig.value.sections);
    (schemaConfig.value.tabs || []).forEach(tab => collectFields(tab.sections));
    return initialValues;
  }

  (formConfig.value.formItems || []).forEach(item => {
    if (item.component === 'divider' || !item.field || item.show === false) return;

    if (isSingleEdit && firstRow[item.field] !== undefined) {
      initialValues[item.field] = normalizeFieldValue(item, firstRow[item.field]);
      return;
    }

    if (item.defaultValue !== undefined) {
      initialValues[item.field] = normalizeFieldValue(item, item.defaultValue);
    }
  });

  return initialValues;
}

function applyInitialModel(values: ZanFormData, submitBase?: Record<string, any>) {
  initialFormModel.value = cloneFormValue(values) || {};
  formModel.value = cloneFormValue(values) || {};
  baseSubmitData.value = cloneFormValue(submitBase || {}) || {};
}

function isSuccessfulResponse(result: any) {
  return Boolean(result && !result.error);
}

function interpolateArgsTemplate(template: string, row: Record<string, any> = {}) {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : String(val);
  });
}

function parseArgsTemplate(template: unknown, row: Record<string, any> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = String(template || '').trim();
  if (!raw) return out;
  const resolved = interpolateArgsTemplate(raw, row).trim();
  if (!resolved) return out;
  new URLSearchParams(resolved).forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

async function loadEditData() {
  const customEditUrl = String(props.data?.editUrl || props.data?.EditUrl || '').trim();
  const isEditAction = String(props.data?.Action || '').toLowerCase() === 'edit';
  if (!isEditAction && !customEditUrl) return;
  const needsRow = isEditAction || Boolean(props.data?.needRow);
  if (props.chooseRow.length === 0 && needsRow) return;

  const selectedRow = props.chooseRow[0] || {};
  const templateArgs = parseArgsTemplate(props.data?.argsTemplate, selectedRow);
  const editPayload = { ...selectedRow, ...templateArgs };

  const response = customEditUrl
    ? await postDataAsync(props.local, resolveCrudActionUrl(props.apiObj, customEditUrl), editPayload)
    : await editDataAsync(props.local, props.apiObj, editPayload);
  if (isUnmounted) return;
  if (!isSuccessfulResponse(response) || !response?.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
    throw new Error(response?.error?.response?.data?.msg || '读取编辑数据失败');
  }

  const responseData = response.data as Record<string, any>;
  const mergedValues = { ...initialFormModel.value };

  if ((formConfig.value.formItems || []).length > 0) {
    (formConfig.value.formItems || []).forEach(item => {
      if (!item.field || item.component === 'divider') return;
      if (responseData[item.field] !== undefined && responseData[item.field] !== null) {
        mergedValues[item.field] = normalizeFieldValue(item, responseData[item.field]);
      }
    });
  } else {
    Object.assign(mergedValues, responseData);
  }

  applyInitialModel(mergedValues, {
    ...baseSubmitData.value,
    ...responseData,
    data: props.data
  });
}

function applyFormRuntimeConfig(rawConfig: unknown) {
  batchRowsMetas.value = [];
  const rawSave =
    rawConfig && typeof rawConfig === 'object'
      ? String((rawConfig as Record<string, any>).saveUrl || (rawConfig as Record<string, any>).submitUrl || '').trim()
      : '';
  runtimeSaveUrl.value = rawSave;

  if (hasZanFormSchema(rawConfig)) {
    const nextSchema = expandBatchRowsSchema(normalizeZanFormSchema(rawConfig, props.title));
    schemaConfig.value = nextSchema;
    formConfig.value = {
      title: nextSchema.title || props.title,
      formItems: [],
      width: nextSchema.width || '600px',
      labelWidth: nextSchema.layout?.labelWidth || 100,
      size: 'medium',
      labelPlacement: 'top',
      cols: nextSchema.layout?.columns || 24
    };
    return;
  }

  const nextConfig = normalizeFormConfig(rawConfig, props.title, true);

  formConfig.value = {
    ...nextConfig,
    formItems: hydrateDictOptions(nextConfig.formItems || [], dictKey => dictStore.getDictConfig(dictKey))
  };
  schemaConfig.value = expandBatchRowsSchema(buildLegacySchema(formConfig.value));
}

function syncLayerHeightFromFormConfig() {
  const height = String(formConfig.value.height || '').trim();
  if (!height) return;
  props.onLayerResize?.({ height });
}

async function loadFormConfig() {
  try {
    loading.value = true;
    error.value = '';

    const selectedRow = props.chooseRow?.[0];
    const presetPayload =
      props.data?.payload && typeof props.data.payload === 'object' ? cloneFormValue(props.data.payload) : {};
    const templateArgs = parseArgsTemplate(props.data?.argsTemplate, selectedRow || {});
    const confRequestParams: Record<string, any> = {
      ...shellStore.contextParams,
      ...(props.params || {}),
      ...presetPayload,
      ...templateArgs,
      ...(selectedRow?.id !== undefined ? { id: selectedRow.id } : {})
    };
    const inlineSchema = props.config ?? props.data?.schema ?? props.data?.config;
    const confAction = String(props.data?.confUrl || props.data?.ConfUrl || `${props.data.Action}conf`);
    formConfigController?.abort();
    const controller = new AbortController();
    formConfigController = controller;
    const initData = inlineSchema
      ? { data: inlineSchema }
      : await listConfAsync(resolveCrudActionUrl(props.apiObj, confAction), confRequestParams, controller.signal);
    if (isUnmounted || controller.signal.aborted) return;
    if (!isSuccessfulResponse(initData)) throw new Error('加载表单配置失败');
    dynamicOptionCache.clear();
    applyFormRuntimeConfig(initData?.data);

    if (!hasFormItems.value) {
      formConfig.value = buildFallbackFormConfig();
      schemaConfig.value = expandBatchRowsSchema(buildLegacySchema(formConfig.value));
    }

    const isEditAction = String(props.data?.Action || '').toLowerCase() === 'edit';
    const hasCustomEdit = Boolean(props.data?.editUrl || props.data?.EditUrl);
    const selectedIds = props.chooseRow
      .map(row => row?.id ?? row?.ID ?? row?.Id ?? row?.[props.innerKey])
      .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
      .map(v => String(v));

    const initialSubmitBase: Record<string, any> = {
      ...shellStore.contextParams,
      ...(props.params || {}),
      ...presetPayload,
      ...templateArgs,
      ...((isEditAction || hasCustomEdit || props.data?.needRow) && selectedRow?.id !== undefined
        ? { id: selectedRow.id }
        : {}),
      ...(selectedIds.length > 0 && !isEditAction && !hasCustomEdit ? { ids: selectedIds.join(',') } : {}),
      data: props.data
    };
    applyInitialModel(buildInitialVisibleValues(), initialSubmitBase);
    await loadEditData();
    if (isUnmounted) return;
    await refreshDependentOptions();
    if (isUnmounted) return;
    schedulePreview();
    await nextTick();
    syncLayerHeightFromFormConfig();
  } catch (err: any) {
    error.value = err.message || '加载表单配置失败';
  } finally {
    loading.value = false;
    await nextTick();
    if (isTopLayer(props.layerId)) void schemaFormRef.value?.focusField();
  }
}

function normalizeSubmitData(values: ZanFormData, options: { joinTopLevelArrays?: boolean } = { joinTopLevelArrays: true }) {
  return normalizeFormSubmitData(baseSubmitData.value, values, schemaConfig.value, batchRowsMetas.value, options);
}

function buildRequestData(result: ZanFormSubmitResult) {
  const hasMappedPayload = Object.keys(result.payload || {}).length > 0;
  const payload = hasMappedPayload ? result.payload : result.values;
  return normalizeSubmitData(
    {
      ...cloneFormValue(baseSubmitData.value),
      ...cloneFormValue(payload)
    },
    { joinTopLevelArrays: !hasMappedPayload }
  );
}

async function handleRendererSubmit(result: ZanFormSubmitResult) {
  if (submitBlocked.value || isUnmounted) return;
  submitting.value = true;
  saveError.value = '';
  try {
    const saveAction = String(
      runtimeSaveUrl.value ||
        props.data?.saveUrl ||
        props.data?.SaveUrl ||
        props.data?.actionUrl ||
        `${props.data.Action}Save`
    );
    const response = await postDataAsync(
      props.local,
      resolveCrudActionUrl(props.apiObj, saveAction),
      buildRequestData(result)
    );

    if (isUnmounted) return;
    if (isSuccessfulResponse(response)) {
      window.$message?.success('提交成功');
      props.onRefresh?.();
      props.onClose?.();
    } else {
      saveError.value = response?.error?.response?.data?.msg || response?.error?.message || '提交失败，请重试';
    }
  } catch (err: any) {
    saveError.value = err?.message || '提交失败，请重试';
  } finally {
    submitting.value = false;
  }
}

function handleSubmit() {
  if (submitBlocked.value) return;
  saveError.value = '';
  schemaFormRef.value?.submitForm();
}

function handleReset() {
  if (submitting.value) return;
  saveError.value = '';
  schemaFormRef.value?.resetForm(cloneFormValue(initialFormModel.value));
  void schemaFormRef.value?.focusField();
}

function resumeEditing() {
  confirmDiscard.value = false;
  void schemaFormRef.value?.focusField();
}

function canDismiss() {
  if (submitting.value) return false;
  if (confirmDiscard.value) {
    resumeEditing();
    return false;
  }
  if (!props.showActions || !schemaFormRef.value?.isChanged(initialFormModel.value)) return true;
  confirmDiscard.value = true;
  nextTick(() => continueButton.value?.$el.focus());
  return false;
}

useLayerCloseGuard(canDismiss);

function handleCancel() {
  if (canDismiss()) props.onClose();
}

async function validate() {
  return schemaFormRef.value?.submitForm() ?? false;
}

defineExpose({
  validate,
  reset: handleReset,
  formData: formModel
});

onMounted(() => {
  loadFormConfig();
});

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
const saveShortcutLabel = isMac ? '⌘S' : 'Ctrl+S';

useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
  if (!props.showActions || !(ev.ctrlKey || ev.metaKey)) return;
  if (!isTopLayer(props.layerId) || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;
  handleSaveShortcut(ev, handleSubmit, true);
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (dependentOptionsTimer) {
    clearTimeout(dependentOptionsTimer);
    dependentOptionsTimer = null;
  }
  formConfigController?.abort();
  formConfigController = null;
  dependentOptionsController?.abort();
  dependentOptionsController = null;
  previewController?.abort();
  previewController = null;
});
</script>

<template>
  <div class="form-renderer-container">
    <div v-if="loading" class="loading-container">
      <NSpin size="large" />
    </div>
    <div v-else-if="error" class="error-container">
      <NResult status="error" :title="error">
        <template #footer><NButton @click="loadFormConfig">重新加载</NButton></template>
      </NResult>
    </div>
    <div v-else-if="!hasFormItems" class="empty-container">
      <NEmpty description="当前操作未配置表单项" />
    </div>
    <div v-else class="form-content">
      <ShowDataAlert
        v-if="showSelectedBanner"
        :data-list="chooseRow"
        :inner-key="innerKey"
        :inner-name="innerName || '数据'"
        :title="title"
        class="mb-12px"
      />
      <ZanNaiveFormRenderer
        ref="schemaFormRef"
        v-model="formModel"
        :schema="formSchema"
        :custom-components="customWidgets"
        :submit-context="submitContext"
        :show-actions="false"
        :size="formConfig.size || 'medium'"
        :label-placement="formConfig.labelPlacement || 'left'"
        :show-feedback="false"
        validation-locale="zh-CN"
        :disabled="submitting || confirmDiscard"
        @submit="handleRendererSubmit"
        @field-change="saveError = ''"
      />
      <NAlert v-if="previewText" :type="previewType" :bordered="false" class="mt-10px">
        {{ previewText }}
      </NAlert>
    </div>
    <div v-if="showActions" class="form-actions-fixed">
      <NAlert v-if="saveError" type="error" role="alert" class="save-error">{{ saveError }}</NAlert>
      <template v-if="confirmDiscard">
        <span role="alert" class="draft-warning">有未保存的修改</span>
        <NSpace>
          <NButton ref="continueButton" type="primary" @click="resumeEditing">继续编辑</NButton>
          <NButton type="error" secondary @click="onClose()">放弃修改</NButton>
        </NSpace>
      </template>
      <NSpace v-else>
        <NButton type="primary" :loading="submitting" :disabled="submitBlocked" @click="handleSubmit">
          <template #icon>
            <SvgIcon icon="material-symbols:save" />
          </template>
          <span>{{ submitText }}</span>
          <span class="ml-6px text-11px opacity-70 font-mono lt-sm:hidden">{{ saveShortcutLabel }}</span>
        </NButton>
        <NButton :disabled="submitBlocked" @click="handleReset">
          {{ resetText }}
        </NButton>
        <NButton :disabled="submitting" @click="handleCancel">
          取消
        </NButton>
      </NSpace>
    </div>
  </div>
</template>

<style scoped>
.form-renderer-container {
  width: 100%;
  padding: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
}

.loading-container,
.error-container,
.empty-container {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
}

.form-content {
  width: 100%;
  flex: 1;
  padding: 12px 16px 8px;
  overflow-y: auto;
  box-sizing: border-box;
}

.form-actions-fixed {
  flex-shrink: 0;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 16px;
  border-top: 1px solid var(--zan-line);
  background: var(--zan-surface);
  box-sizing: border-box;
}

.save-error { flex-basis: 100%; max-height: 7em; overflow: auto; }
.draft-warning { margin-inline-end: auto; color: var(--zan-ink); font-weight: 500; }
</style>
