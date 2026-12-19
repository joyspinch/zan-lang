import { computed, onBeforeUnmount, reactive, ref, watch, type ComputedRef } from 'vue';
import type { ZanFormSchema, ZanNaiveFormRenderer } from 'zan-admin-form/naive';
import { useMessage } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { mergeLiveValues, patchTabValues } from './form-interaction';
import { applyDynamicFieldRules, collectAllSchemaFields } from './general-form-schema';
import { buildZanFormFields, cloneFormValue, normalizeFormConfig } from './schema-adapter';

export interface PresetAction {
  label: string;
  values: Record<string, any>;
  link?: string;
}

export interface ExtraAction {
  label: string;
  url: string;
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  promptField?: string;
  promptLabel?: string;
  promptPlaceholder?: string;
  confirm?: string;
}

export interface FormTabSpec {
  key: string;
  label: string;
  description?: string;
  submitUrl?: string;
  submitLabel?: string;
  hideSubmit?: boolean;
  resetAfterSubmit?: boolean;
  presets?: PresetAction[];
  actions?: ExtraAction[];
  formItems: any[];
}

export interface SummaryCard {
  label: string;
  value: string;
  tone?: string;
}

export function mapToneTagType(tone?: string): 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error' {
  if (tone === 'success' || tone === 'ok') return 'success';
  if (tone === 'warning' || tone === 'warn') return 'warning';
  if (tone === 'danger' || tone === 'error') return 'error';
  if (tone === 'info' || tone === 'primary') return 'info';
  return 'default';
}

export interface UseDynamicFormTabsOptions {
  apiObj: ComputedRef<string>;
  conf: ComputedRef<Record<string, any>>;
}

export function useDynamicFormTabs(options: UseDynamicFormTabsOptions) {
  const { apiObj, conf } = options;
  const message = useMessage();

  const loading = ref(false);
  const submitting = ref(false);
  const activeTab = ref('');
  const formValues = ref<Record<string, any>>({});
  const formRefMap = new Map<string, InstanceType<typeof ZanNaiveFormRenderer>>();
  const readFailed = ref(false);
  const blocked = computed(() => loading.value || submitting.value || readFailed.value);
  let revision = 0;
  let readController: AbortController | undefined;
  const lastResult = ref<{ type: 'success' | 'error'; title: string; detail?: string } | null>(null);

  const promptState = reactive<{
    visible: boolean;
    action: ExtraAction | null;
    value: string;
    busy: boolean;
  }>({
    visible: false,
    action: null,
    value: '',
    busy: false
  });

  const title = computed(() => String(conf.value?.title || conf.value?.Title || '配置表单'));
  const subtitle = computed(() => String(conf.value?.subtitle || conf.value?.description || ''));
  const defaultSubmitUrl = computed(() => String(conf.value?.submitUrl || 'save'));
  const dataUrl = computed(() => String(conf.value?.dataUrl || ''));
  const summaryCards = computed<SummaryCard[]>(() =>
    Array.isArray(conf.value?.summary)
      ? conf.value.summary
      : Array.isArray(conf.value?.Summary)
        ? conf.value.Summary
        : []
  );

  const tabs = computed<FormTabSpec[]>(() => {
    const rawTabs = Array.isArray(conf.value?.tabs)
      ? conf.value.tabs
      : Array.isArray(conf.value?.Tabs)
        ? conf.value.Tabs
        : [];
    if (rawTabs.length > 0) {
      return rawTabs.map((t: any, idx: number) => ({
        key: String(t.key || t.label || `tab-${idx}`),
        label: String(t.label || t.key || `分组 ${idx + 1}`),
        description: t.description ? String(t.description) : undefined,
        submitUrl: t.submitUrl ? String(t.submitUrl) : undefined,
        submitLabel: t.submitLabel ? String(t.submitLabel) : '保存',
        hideSubmit: Boolean(t.hideSubmit),
        resetAfterSubmit: Boolean(t.resetAfterSubmit),
        presets: Array.isArray(t.presets) ? t.presets : [],
        actions: Array.isArray(t.actions) ? t.actions : [],
        formItems: Array.isArray(t.formItems) ? t.formItems : Array.isArray(t.FormItems) ? t.FormItems : []
      }));
    }
    const flatItems = Array.isArray(conf.value?.formItems)
      ? conf.value.formItems
      : Array.isArray(conf.value?.FormItems)
        ? conf.value.FormItems
        : [];
    return [
      {
        key: 'default',
        label: title.value,
        submitUrl: defaultSubmitUrl.value,
        submitLabel: String(conf.value?.submitLabel || '保存'),
        hideSubmit: Boolean(conf.value?.hideSubmit),
        resetAfterSubmit: Boolean(conf.value?.resetAfterSubmit),
        presets: Array.isArray(conf.value?.presets) ? conf.value.presets : [],
        actions: Array.isArray(conf.value?.actions) ? conf.value.actions : [],
        formItems: flatItems
      }
    ];
  });

  function buildTabSchema(tab: FormTabSpec): ZanFormSchema {
    const innerTitle = tabs.value.length === 1 && tab.label !== title.value ? tab.label : '';
    const normalized = normalizeFormConfig({ formItems: tab.formItems }, innerTitle, false);
    return {
      title: innerTitle,
      layout: {
        labelWidth: 140,
        labelPlacement: 'top',
        columns: 24
      },
      sections: [
        {
          id: tab.key || 'main',
          columns: 24,
          fields: buildZanFormFields(normalized.formItems)
        }
      ]
    };
  }

  const tabModels = computed(() =>
    tabs.value.map(tab => {
      const schema = buildTabSchema(tab);
      const keys = new Set<string>(
        collectAllSchemaFields(schema, true)
          .filter(field => field.field && field.component !== 'divider')
          .map(field => field.field)
      );
      // Each renderer deep-watches its input. Subscribe only to this group's fields.
      // Rule evaluation still sees the complete model for cross-group dependencies.
      const model = computed(() => {
        const values: Record<string, unknown> = {};
        for (const key of keys) {
          const value = formValues.value[key];
          if (value !== undefined) values[key] = value;
        }
        return values;
      });
      const resolved = computed(() => applyDynamicFieldRules(schema, formValues.value));
      return {
        ...tab,
        keys,
        fields: schema.sections?.[0].fields ?? [],
        get values() {
          return model.value;
        },
        get schema() {
          return resolved.value;
        }
      };
    })
  );

  type TabModel = (typeof tabModels.value)[number];

  function updateTab(tab: TabModel, values: Record<string, unknown>) {
    patchTabValues(formValues.value, tab.keys, values);
    lastResult.value = null;
  }

  function hydrateInitialValues() {
    const next: Record<string, any> = {};
    for (const tab of tabModels.value) {
      for (const item of tab.fields) {
        if (item.field && item.component !== 'divider' && item.defaultValue !== undefined) {
          next[item.field] = cloneFormValue(item.defaultValue);
        }
      }
    }
    const serverValues = conf.value?.values;
    if (serverValues && typeof serverValues === 'object') {
      Object.assign(next, cloneFormValue(serverValues));
    }
    formValues.value = next;
  }

  async function fetchLiveData(afterSave = false, submitted?: Set<string>) {
    if (!dataUrl.value) return;
    readController?.abort();
    const controller = new AbortController();
    readController = controller;
    loading.value = true;
    try {
      const url = resolveCrudActionUrl(apiObj.value, dataUrl.value);
      const { data, error } = await request({ url, method: 'GET', signal: controller.signal });
      if (controller.signal.aborted) return;
      if (error || !data || typeof data !== 'object') throw new Error('读取配置失败');
      formValues.value = mergeLiveValues(formValues.value, data as Record<string, unknown>, submitted);
      readFailed.value = false;
    } catch {
      if (controller.signal.aborted) return;
      if (afterSave) message.warning('保存成功，未能刷新数据，已保留当前输入');
      else readFailed.value = true;
    } finally {
      if (!controller.signal.aborted) loading.value = false;
    }
  }

  watch(
    [conf, apiObj],
    () => {
      revision++;
      readController?.abort();
      loading.value = false;
      submitting.value = false;
      readFailed.value = false;
      promptState.visible = false;
      promptState.busy = false;
      promptState.action = null;
      promptState.value = '';
      lastResult.value = null;
      hydrateInitialValues();
      if (!tabs.value.some(t => t.key === activeTab.value)) activeTab.value = tabs.value[0]?.key || 'default';
      void fetchLiveData();
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    revision++;
    readController?.abort();
  });

  function setTabFormRef(key: string, el: InstanceType<typeof ZanNaiveFormRenderer> | null) {
    if (el) formRefMap.set(key, el);
    else formRefMap.delete(key);
  }

  function applyPreset(preset: PresetAction) {
    formValues.value = {
      ...formValues.value,
      ...cloneFormValue(preset.values || {})
    };
    message.info(`已填充「${preset.label}」预设参数，请填写密钥后保存`);
  }

  async function submitTab(tab: TabModel) {
    if (tab.hideSubmit || blocked.value || promptState.visible) return;
    const currentRevision = revision;
    const all = Boolean(conf.value?.submitAllTabs);
    const payload = all ? { ...formValues.value } : {};
    lastResult.value = null;
    for (const group of all ? tabModels.value : [tab]) {
      const values = formRefMap.get(group.key)?.validate();
      if (!values) {
        activeTab.value = group.key;
        return;
      }
      patchTabValues(payload, group.keys, values);
    }
    submitting.value = true;
    try {
      const url = resolveCrudActionUrl(apiObj.value, tab.submitUrl || defaultSubmitUrl.value);
      const { data, error, response } = await request({
        url,
        method: 'POST',
        data: payload
      });
      if (revision !== currentRevision) return;
      if (!error) {
        const msg = (response?.data as any)?.msg || '已保存';
        message.success(msg);
        let detail = '';
        if (data && typeof data === 'object' && Object.keys(data as Record<string, any>).length > 0) {
          detail = JSON.stringify(data, null, 2);
        }
        lastResult.value = { type: 'success', title: msg, detail };
        if (tab.resetAfterSubmit) {
          for (const k of tab.keys) {
            formValues.value[k] = '';
          }
        } else {
          await fetchLiveData(true, all ? undefined : tab.keys);
        }
      } else {
        const errMsg = (error as any)?.response?.data?.msg || (error as any)?.message || '执行失败';
        lastResult.value = { type: 'error', title: errMsg };
      }
    } catch {
      if (revision === currentRevision) lastResult.value = { type: 'error', title: '保存失败，请重试' };
    } finally {
      if (revision === currentRevision) submitting.value = false;
    }
  }

  async function runExtraAction(action: ExtraAction) {
    if (blocked.value) return;
    if (action.promptField) {
      promptState.action = action;
      promptState.value = '';
      promptState.visible = true;
      return;
    }
    const currentRevision = revision;
    submitting.value = true;
    try {
      const url = resolveCrudActionUrl(apiObj.value, action.url);
      const { error, response } = await request({ url, method: 'POST', data: {} });
      if (currentRevision === revision && !error) message.success((response?.data as any)?.msg || '操作已完成');
    } finally {
      if (currentRevision === revision) submitting.value = false;
    }
  }

  async function confirmPromptAction() {
    const action = promptState.action;
    if (blocked.value || promptState.busy || !action?.promptField) return false;
    if (!promptState.value.trim()) {
      message.warning(`请填写${action.promptLabel || '内容'}`);
      return false;
    }
    const currentRevision = revision;
    promptState.busy = true;
    try {
      const url = resolveCrudActionUrl(apiObj.value, action.url);
      const { error, response } = await request({
        url,
        method: 'POST',
        data: { [action.promptField]: promptState.value.trim() }
      });
      if (!error && revision === currentRevision) {
        message.success((response?.data as any)?.msg || '执行成功');
        promptState.visible = false;
      }
      return false;
    } finally {
      if (revision === currentRevision) promptState.busy = false;
    }
  }

  return {
    loading,
    submitting,
    activeTab,
    readFailed,
    blocked,
    lastResult,
    promptState,
    title,
    subtitle,
    summaryCards,
    tabs,
    tabModels,
    updateTab,
    fetchLiveData,
    setTabFormRef,
    applyPreset,
    submitTab,
    runExtraAction,
    confirmPromptAction
  };
}
