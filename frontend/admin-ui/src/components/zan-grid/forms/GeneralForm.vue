<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { isTopLayer, useLayerCloseGuard } from 'zan-layer';
import { handleSaveShortcut } from './form-interaction';
import { useEventListener } from '@vueuse/core';
import { NAlert, NButton, NEmpty, NResult, NSpace, NSpin } from 'naive-ui';
import { ZanNaiveFormRenderer, type ZanFormData, type ZanFormSchema, type ZanFormSubmitResult } from 'zan-admin-form/naive';
import 'zan-admin-form/style';
import type { FormConfig } from '@/typings/form';
import SvgIcon from '@/components/custom/svg-icon.vue';
import { postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { useDictStore } from '@/store/modules/dict';
import { useShellStore } from '@/store/modules/shell';
import ShowDataAlert from './ShowDataAlert.vue';
import { getFormWidgetRegistry } from './widgets';
import { cloneFormValue } from './schema-adapter';
import {
  type BatchRowsMeta,
  applyDynamicFieldRules,
  decorateSchemaLabels as decorateLabels,
  normalizeFormSubmitData
} from './general-form-schema';
import { useGeneralFormRemoteEffects } from './useGeneralFormRemoteEffects';
import { hasSectionFields, isSuccessfulResponse, useGeneralFormLoader } from './useGeneralFormLoader';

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

let isUnmounted = false;

const hasFormItems = computed(() => hasSectionFields(schemaConfig.value));

const submitBlocked = computed(
  () => loading.value || submitting.value || !!error.value || !hasFormItems.value || confirmDiscard.value
);

const showSelectedBanner = computed(() => {
  if (props.chooseRow.length === 0) return false;
  if (batchRowsMetas.value.length > 0) return false;
  if (typeof props.data?.showSelectedRows === 'boolean') return props.data.showSelectedRows;
  return props.chooseRow.length > 1;
});

const { previewUrl, previewText, previewType, refreshDependentOptions, schedulePreview } =
  useGeneralFormRemoteEffects({
    apiObj: computed(() => props.apiObj),
    schemaConfig,
    formModel,
    loading,
    getContextParams: () => shellStore.contextParams,
    getActionData: () => props.data,
    getChooseRow: () => props.chooseRow
  });

const { loadFormConfig } = useGeneralFormLoader({
  getProps: () => props,
  getContextParams: () => shellStore.contextParams,
  getDictConfig: dictKey => dictStore.getDictConfig(dictKey),
  loading,
  error,
  formModel,
  initialFormModel,
  baseSubmitData,
  runtimeSaveUrl,
  batchRowsMetas,
  schemaConfig,
  formConfig,
  hasFormItems,
  refreshDependentOptions,
  schedulePreview,
  focusFirstField: () => {
    void schemaFormRef.value?.focusField();
  }
});

const labeledSchema = computed(() => decorateLabels(schemaConfig.value, props.chooseRow?.length ?? 0));
const formSchema = computed<ZanFormSchema>(() => {
  const decorated = applyDynamicFieldRules(labeledSchema.value, formModel.value);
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

// Preserve the reactive model so unrelated edits do not invalidate every rule and option source.
function updateFormModel(values: ZanFormData) {
  const target = formModel.value;
  for (const key of Object.keys(target)) {
    if (!Object.prototype.hasOwnProperty.call(values, key)) delete target[key];
  }
  Object.assign(target, values);
  if (previewUrl.value && !loading.value) schedulePreview();
}

function buildRequestData(result: ZanFormSubmitResult) {
  const hasMappedPayload = Object.keys(result.payload || {}).length > 0;
  const payload = hasMappedPayload ? result.payload : result.values;
  return normalizeFormSubmitData(baseSubmitData.value, payload, schemaConfig.value, batchRowsMetas.value, {
    joinTopLevelArrays: !hasMappedPayload,
    activeValues: result.values
  });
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
        :model-value="formModel"
        @update:model-value="updateFormModel"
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

.form-content :deep(.zan-naive-form__section > .n-grid > .n-form-item) {
  margin-block-end: 8px;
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
