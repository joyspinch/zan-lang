<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { NAlert, NButton, NEmpty, NResult, NSpace, NSpin } from 'naive-ui';
import { ZanNaiveFormRenderer, type ZanFormData, type ZanFormSchema } from '@/components/zan-grid/forms/engine';
import '@/components/zan-grid/forms/engine/styles/index.css';
import type { FormConfig } from '@/typings/form';
import SvgIcon from '@/components/custom/svg-icon.vue';
import { useDictStore } from '@/store/modules/dict';
import { useShellStore } from '@/store/modules/shell';
import ShowDataAlert from '../modals/ShowDataAlert.vue';
import { getFormWidgetRegistry } from './widgets';
import { cloneFormValue } from './schema-adapter';
import {
  type BatchRowsMeta,
  applyDynamicFieldRules,
  decorateSchemaLabels as decorateLabels
} from './general-form-schema';
import { useGeneralFormRemoteEffects } from './useGeneralFormRemoteEffects';
import { hasSectionFields, useGeneralFormLoader } from './useGeneralFormLoader';
import { useGeneralFormSubmit } from './useGeneralFormSubmit';

type UnknownRecord = Record<string, unknown>;

interface Props {
  apiObj: string;
  store: string;
  title?: string;
  local?: boolean;
  data?: UnknownRecord;
  params?: UnknownRecord;
  chooseRow?: UnknownRecord[];
  tab?: string;
  config?: FormConfig;
  columns?: UnknownRecord[];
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
const error = ref('');
const continueButton = ref<InstanceType<typeof NButton>>();
const schemaFormRef = ref<InstanceType<typeof ZanNaiveFormRenderer> | null>(null);
const formModel = ref<ZanFormData>({});
const initialFormModel = ref<ZanFormData>({});
const baseSubmitData = ref<UnknownRecord>({});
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

const hasFormItems = computed(() => hasSectionFields(schemaConfig.value));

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

const {
  submitting,
  saveError,
  confirmDiscard,
  submitBlocked,
  saveShortcutLabel,
  updateFormModel,
  handleRendererSubmit,
  handleSubmit,
  handleReset,
  resumeEditing,
  handleCancel,
  validate
} = useGeneralFormSubmit({
  getProps: () => props,
  loading,
  error,
  hasFormItems,
  formModel,
  initialFormModel,
  baseSubmitData,
  runtimeSaveUrl,
  batchRowsMetas,
  schemaConfig,
  previewUrl,
  schedulePreview,
  schemaFormRef,
  continueButton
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

defineExpose({
  validate,
  reset: handleReset,
  formData: formModel
});

onMounted(() => {
  loadFormConfig();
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
