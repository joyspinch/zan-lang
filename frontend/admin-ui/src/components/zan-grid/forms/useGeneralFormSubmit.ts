import { computed, nextTick, onBeforeUnmount, ref, type ComputedRef, type Ref } from 'vue';
import { isTopLayer, useLayerCloseGuard } from '@/components/layer';
import { useEventListener } from '@vueuse/core';
import type { NButton } from 'naive-ui';
import type { ZanFormData, ZanFormSchema, ZanFormSubmitResult, ZanNaiveFormRenderer } from '@/components/zan-grid/forms/engine';
import { postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { handleSaveShortcut } from './form-interaction';
import { type BatchRowsMeta, normalizeFormSubmitData } from './general-form-schema';
import { cloneFormValue } from './schema-adapter';
import { isSuccessfulResponse } from './useGeneralFormLoader';

type UnknownRecord = Record<string, unknown>;

export interface UseGeneralFormSubmitOptions {
  getProps: () => {
    apiObj: string;
    local: boolean;
    data: UnknownRecord;
    showActions: boolean;
    layerId: string;
    onClose: () => void;
    onRefresh: () => void;
  };
  loading: Ref<boolean>;
  error: Ref<string>;
  hasFormItems: ComputedRef<boolean>;
  formModel: Ref<ZanFormData>;
  initialFormModel: Ref<ZanFormData>;
  baseSubmitData: Ref<UnknownRecord>;
  runtimeSaveUrl: Ref<string>;
  batchRowsMetas: Ref<BatchRowsMeta[]>;
  schemaConfig: Ref<ZanFormSchema>;
  previewUrl: ComputedRef<string>;
  schedulePreview: () => void;
  schemaFormRef: Ref<InstanceType<typeof ZanNaiveFormRenderer> | null>;
  continueButton: Ref<InstanceType<typeof NButton> | undefined>;
}

export function useGeneralFormSubmit(options: UseGeneralFormSubmitOptions) {
  const submitting = ref(false);
  const saveError = ref('');
  const confirmDiscard = ref(false);
  let isUnmounted = false;

  const submitBlocked = computed(
    () =>
      options.loading.value ||
      submitting.value ||
      Boolean(options.error.value) ||
      !options.hasFormItems.value ||
      confirmDiscard.value
  );

  // Preserve the reactive model so unrelated edits do not invalidate every rule and option source.
  function updateFormModel(values: ZanFormData) {
    const target = options.formModel.value;
    for (const key of Object.keys(target)) {
      if (!Object.prototype.hasOwnProperty.call(values, key)) delete target[key];
    }
    Object.assign(target, values);
    if (options.previewUrl.value && !options.loading.value) options.schedulePreview();
  }

  function buildRequestData(result: ZanFormSubmitResult) {
    const hasMappedPayload = Object.keys(result.payload || {}).length > 0;
    const payload = hasMappedPayload ? result.payload : result.values;
    return normalizeFormSubmitData(
      options.baseSubmitData.value,
      payload,
      options.schemaConfig.value,
      options.batchRowsMetas.value,
      {
        joinTopLevelArrays: !hasMappedPayload,
        activeValues: result.values
      }
    );
  }

  async function handleRendererSubmit(result: ZanFormSubmitResult) {
    if (submitBlocked.value || isUnmounted) return;
    const props = options.getProps();
    submitting.value = true;
    saveError.value = '';
    try {
      const saveAction = String(
        options.runtimeSaveUrl.value ||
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
    } catch (err: unknown) {
      saveError.value = err instanceof Error && err.message ? err.message : '提交失败，请重试';
    } finally {
      submitting.value = false;
    }
  }

  function handleSubmit() {
    if (submitBlocked.value) return;
    saveError.value = '';
    options.schemaFormRef.value?.submitForm();
  }

  function handleReset() {
    if (submitting.value) return;
    saveError.value = '';
    options.schemaFormRef.value?.resetForm(cloneFormValue(options.initialFormModel.value));
    void options.schemaFormRef.value?.focusField();
  }

  function resumeEditing() {
    confirmDiscard.value = false;
    void options.schemaFormRef.value?.focusField();
  }

  function canDismiss() {
    if (submitting.value) return false;
    if (confirmDiscard.value) {
      resumeEditing();
      return false;
    }
    const props = options.getProps();
    if (!props.showActions || !options.schemaFormRef.value?.isChanged(options.initialFormModel.value)) return true;
    confirmDiscard.value = true;
    nextTick(() => options.continueButton.value?.$el.focus());
    return false;
  }

  useLayerCloseGuard(canDismiss);

  function handleCancel() {
    if (canDismiss()) options.getProps().onClose();
  }

  async function validate() {
    return options.schemaFormRef.value?.submitForm() ?? false;
  }

  const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  const saveShortcutLabel = isMac ? '⌘S' : 'Ctrl+S';

  useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
    const props = options.getProps();
    if (!props.showActions || !(ev.ctrlKey || ev.metaKey)) return;
    if (!isTopLayer(props.layerId) || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;
    handleSaveShortcut(ev, handleSubmit, true);
  });

  onBeforeUnmount(() => {
    isUnmounted = true;
  });

  return {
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
  };
}
