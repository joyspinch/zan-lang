import { nextTick, onBeforeUnmount, type Ref } from 'vue';
import type { ZanFormData, ZanFormSchema } from 'zan-admin-form/naive';
import { isTopLayer } from 'zan-layer';
import type { FormConfig } from '@/typings/form';
import { editDataAsync, listConfAsync, postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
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
  buildFallbackFormConfig as buildFallbackConfig,
  buildLegacySchema as buildLegacyFormSchema,
  expandBatchRowsSchema as expandBatchSchema
} from './general-form-schema';

export function hasSectionFields(schema: ZanFormSchema): boolean {
  if (schema.sections?.some(section => section.fields?.length)) return true;
  if (schema.tabs?.some(tab => tab.sections?.some(section => section.fields?.length))) return true;
  return false;
}

export function isSuccessfulResponse(result: any): boolean {
  return Boolean(result && !result.error);
}

export function interpolateArgsTemplate(template: string, row: Record<string, any> = {}): string {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function parseArgsTemplate(template: unknown, row: Record<string, any> = {}): Record<string, string> {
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

export interface UseGeneralFormLoaderOptions {
  getProps: () => {
    apiObj: string;
    title: string;
    local: boolean;
    data: Record<string, any>;
    params: Record<string, any>;
    chooseRow: any[];
    config?: FormConfig;
    columns: any[];
    innerKey: string;
    layerId: string;
    onLayerResize?: (size: { width?: string; height?: string }) => void;
  };
  getContextParams: () => Record<string, any>;
  getDictConfig: (dictKey: string) => any;
  loading: Ref<boolean>;
  error: Ref<string>;
  formModel: Ref<ZanFormData>;
  initialFormModel: Ref<ZanFormData>;
  baseSubmitData: Ref<Record<string, any>>;
  runtimeSaveUrl: Ref<string>;
  batchRowsMetas: Ref<BatchRowsMeta[]>;
  schemaConfig: Ref<ZanFormSchema>;
  formConfig: Ref<FormConfig>;
  hasFormItems: Ref<boolean>;
  refreshDependentOptions: () => Promise<void>;
  schedulePreview: () => void;
  focusFirstField: () => void;
}

export function useGeneralFormLoader(options: UseGeneralFormLoaderOptions) {
  const {
    getProps,
    getContextParams,
    getDictConfig,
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
    focusFirstField
  } = options;

  let isUnmounted = false;
  let formConfigController: AbortController | null = null;

  function expandBatchRowsSchema(schema: ZanFormSchema): ZanFormSchema {
    const props = getProps();
    const result = expandBatchSchema(schema, props.chooseRow || [], props.innerKey || 'id');
    batchRowsMetas.value = result.metas;
    return result.schema;
  }

  function buildFallbackFormConfig() {
    const props = getProps();
    return buildFallbackConfig(props.columns || [], {
      title: props.title,
      width: formConfig.value.width,
      height: formConfig.value.height,
      labelWidth: formConfig.value.labelWidth,
      size: formConfig.value.size
    });
  }

  function buildLegacySchema(config: FormConfig): ZanFormSchema {
    return buildLegacyFormSchema(config, getProps().title);
  }

  function buildInitialVisibleValues() {
    const props = getProps();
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

  async function loadEditData() {
    const props = getProps();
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
    const props = getProps();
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
      formItems: hydrateDictOptions(nextConfig.formItems || [], getDictConfig)
    };
    schemaConfig.value = expandBatchRowsSchema(buildLegacySchema(formConfig.value));
  }

  function syncLayerHeightFromFormConfig() {
    const height = String(formConfig.value.height || '').trim();
    if (!height) return;
    getProps().onLayerResize?.({ height });
  }

  async function loadFormConfig() {
    const props = getProps();
    try {
      loading.value = true;
      error.value = '';

      const selectedRow = props.chooseRow?.[0];
      const presetPayload =
        props.data?.payload && typeof props.data.payload === 'object' ? cloneFormValue(props.data.payload) : {};
      const templateArgs = parseArgsTemplate(props.data?.argsTemplate, selectedRow || {});
      const confRequestParams: Record<string, any> = {
        ...getContextParams(),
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
        ...getContextParams(),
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
      if (isTopLayer(props.layerId)) focusFirstField();
    }
  }

  onBeforeUnmount(() => {
    isUnmounted = true;
    formConfigController?.abort();
    formConfigController = null;
  });

  return {
    loadFormConfig
  };
}
