<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import {
  NAlert,
  NButton,
  NEmpty,
  NInput,
  NModal,
  NSpace,
  NSpin,
  NTabPane,
  NTabs,
  NTag,
  useMessage
} from 'naive-ui';
import { ZanNaiveFormRenderer, type ZanFormSchema } from 'zan-admin-form/naive';
import 'zan-admin-form/style';
import { useEventListener } from '@vueuse/core';
import { isTopLayer } from 'zan-layer';
import { handleSaveShortcut, mergeLiveValues, patchTabValues } from './forms/form-interaction';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import {
  buildZanFormFields,
  cloneFormValue,
  normalizeFormConfig
} from './forms/schema-adapter';
import { applyDynamicFieldRules, collectAllSchemaFields } from './forms/general-form-schema';
import { getFormWidgetRegistry } from './forms/widgets';

interface PresetAction {
  label: string;
  values: Record<string, any>;
  link?: string;
}

interface ExtraAction {
  label: string;
  url: string;
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  promptField?: string;
  promptLabel?: string;
  promptPlaceholder?: string;
  confirm?: string;
}

interface FormTabSpec {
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

interface SummaryCard {
  label: string;
  value: string;
  tone?: string;
}

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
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

const title = computed(() => String(props.conf?.title || props.conf?.Title || '配置表单'));
const subtitle = computed(() => String(props.conf?.subtitle || props.conf?.description || ''));
const defaultSubmitUrl = computed(() => String(props.conf?.submitUrl || 'save'));
const dataUrl = computed(() => String(props.conf?.dataUrl || ''));
const summaryCards = computed<SummaryCard[]>(() =>
  Array.isArray(props.conf?.summary) ? props.conf.summary : Array.isArray(props.conf?.Summary) ? props.conf.Summary : []
);

const tabs = computed<FormTabSpec[]>(() => {
  const rawTabs = Array.isArray(props.conf?.tabs) ? props.conf.tabs : Array.isArray(props.conf?.Tabs) ? props.conf.Tabs : [];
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
  const flatItems = Array.isArray(props.conf?.formItems) ? props.conf.formItems
    : Array.isArray(props.conf?.FormItems) ? props.conf.FormItems : [];
  return [
    {
      key: 'default',
      label: title.value,
      submitUrl: defaultSubmitUrl.value,
      submitLabel: String(props.conf?.submitLabel || '保存'),
      hideSubmit: Boolean(props.conf?.hideSubmit),
      resetAfterSubmit: Boolean(props.conf?.resetAfterSubmit),
      presets: Array.isArray(props.conf?.presets) ? props.conf.presets : [],
      actions: Array.isArray(props.conf?.actions) ? props.conf.actions : [],
      formItems: flatItems
    }
  ];
});

const zanFormWidgets = getFormWidgetRegistry();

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

const tabModels = computed(() => tabs.value.map(tab => {
  const schema = buildTabSchema(tab);
  const keys = new Set<string>(collectAllSchemaFields(schema, true)
    .filter(field => field.field && field.component !== 'divider').map(field => field.field));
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
    ...tab, keys, fields: schema.sections?.[0].fields ?? [],
    get values() { return model.value; },
    get schema() { return resolved.value; }
  };
}));
type TabModel = typeof tabModels.value[number];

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
  const serverValues = props.conf?.values;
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
    const url = resolveCrudActionUrl(props.apiObj, dataUrl.value);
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
  [() => props.conf, () => props.apiObj],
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
  const all = Boolean(props.conf?.submitAllTabs);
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
    const url = resolveCrudActionUrl(props.apiObj, tab.submitUrl || defaultSubmitUrl.value);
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
    const url = resolveCrudActionUrl(props.apiObj, action.url);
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
    const url = resolveCrudActionUrl(props.apiObj, action.url);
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

function mapTagType(tone?: string): 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error' {
  if (tone === 'success' || tone === 'ok') return 'success';
  if (tone === 'warning' || tone === 'warn') return 'warning';
  if (tone === 'danger' || tone === 'error') return 'error';
  if (tone === 'info' || tone === 'primary') return 'info';
  return 'default';
}

const rootRef = ref<HTMLElement | null>(null);

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  if (!rootRef.value?.offsetParent || promptState.visible || !isTopLayer() || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;
  const current = tabModels.value.find(tab => tab.key === activeTab.value);
  if (current && !current.hideSubmit) handleSaveShortcut(event, () => submitTab(current));
});
</script>

<template>
  <div ref="rootRef" class="dynamic-form-page h-full w-full overflow-hidden">
    <NSpin :show="loading">
      <div class="h-full w-full flex flex-col gap-16px">
        <div class="zan-page-heading flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold">{{ title }}</h2>
            <p v-if="subtitle" class="mt-0.5 text-xs opacity-70">{{ subtitle }}</p>
          </div>
          <NSpace v-if="summaryCards.length" :size="8">
            <NTag
              v-for="(item, idx) in summaryCards"
              :key="idx"
              :type="mapTagType(item.tone)"
              size="medium"
              round
            >
              <span class="opacity-75">{{ item.label }}：</span>
              <span class="font-medium">{{ item.value }}</span>
            </NTag>
          </NSpace>
        </div>

        <div class="form-page-body">
          <NAlert v-if="readFailed" type="error" title="读取配置失败">
            <NButton :loading="loading" @click="fetchLiveData()">重新加载</NButton>
          </NAlert>
          <NEmpty v-else-if="!tabs.length" description="暂无配置项" />
          <NTabs v-else v-model:value="activeTab" type="line" animated @update:value="lastResult = null">
            <NTabPane v-for="tab in tabModels" :key="tab.key" :name="tab.key" :tab="tab.label"
              :display-directive="conf.submitAllTabs ? 'show' : 'if'">
              <div class="h-full flex flex-col">
                <div class="form-scroll flex flex-col gap-4 pt-2">
                  <NAlert v-if="tab.description" type="info" :show-icon="false">
                    {{ tab.description }}
                  </NAlert>

                  <div v-if="tab.presets?.length" class="flex flex-wrap items-center gap-2 rounded p-2.5 preset-bar">
                    <span class="text-xs font-medium opacity-70">官方预设：</span>
                    <NButton
                      v-for="(preset, pIdx) in tab.presets"
                      :key="pIdx"
                      size="tiny"
                      secondary
                      type="primary"
                      :disabled="blocked"
                      @click="applyPreset(preset)"
                    >
                      {{ preset.label }}
                    </NButton>
                  </div>

                  <ZanNaiveFormRenderer
                    :ref="(el: any) => setTabFormRef(tab.key, el)"
                    :model-value="tab.values"
                    :schema="tab.schema"
                    :disabled="blocked"
                    validation-locale="zh-CN"
                    :custom-components="zanFormWidgets"
                    :show-actions="false"
                    @update:model-value="updateTab(tab, $event)"
                  />

                  <NAlert
                    v-if="lastResult"
                    :type="lastResult.type"
                    :title="lastResult.title"
                    closable
                    @close="lastResult = null"
                  >
                    <pre v-if="lastResult.detail" class="mt-1 whitespace-pre-wrap text-xs opacity-85">{{ lastResult.detail }}</pre>
                  </NAlert>
                </div>
                <div class="form-actions flex flex-wrap items-center justify-between gap-2">
                  <NSpace>
                    <NButton
                      v-for="(act, aIdx) in tab.actions || []"
                      :key="aIdx"
                      size="small"
                      secondary
                      :type="act.type || 'info'"
                      :disabled="blocked"
                      @click="runExtraAction(act)"
                    >
                      {{ act.label }}
                    </NButton>
                  </NSpace>
                  <div v-if="!tab.hideSubmit" class="ml-auto flex items-center gap-3">
                    <span class="zan-kbd lt-sm:hidden">Ctrl / ⌘ S</span>
                    <NButton type="primary" :loading="submitting" :disabled="blocked" @click="submitTab(tab)">
                      {{ tab.submitLabel || '保存' }}
                    </NButton>
                  </div>
                </div>
              </div>
            </NTabPane>
          </NTabs>
        </div>
      </div>
    </NSpin>

    <NModal
      v-model:show="promptState.visible"
      preset="dialog"
      :title="promptState.action?.label || '操作'"
      :positive-text="'确定'"
      :negative-text="'取消'"
      :loading="promptState.busy"
      :close-on-esc="!promptState.busy"
      :mask-closable="!promptState.busy"
      :closable="!promptState.busy"
      :negative-button-props="{ disabled: promptState.busy }"
      @positive-click="confirmPromptAction"
    >
      <div class="flex flex-col gap-2 py-2">
        <div class="text-xs opacity-75">{{ promptState.action?.promptLabel || '请输入参数' }}</div>
        <NInput
          v-model:value="promptState.value"
          :placeholder="promptState.action?.promptPlaceholder || ''"
          :disabled="promptState.busy"
          @keydown.enter="!$event.isComposing && !$event.repeat && confirmPromptAction()"
        />
      </div>
    </NModal>
  </div>
</template>

<style scoped>
.preset-bar { background: color-mix(in srgb, var(--zan-ink) 4%, var(--zan-surface)); }
.form-actions {
  background: var(--zan-surface);
  padding-block: 12px;
  border-top: 1px solid var(--zan-line);
}
.form-page-body :deep(.n-tabs) { display: flex; flex-direction: column; }
.form-page-body {
  min-height: 0;
  flex: 1;
}
.dynamic-form-page :deep(.n-spin-container),
.dynamic-form-page :deep(.n-spin-content),
.form-page-body :deep(.n-tabs) { height: 100%; }
.form-page-body :deep(.n-tabs-pane-wrapper) { flex: 1; min-height: 0; }
.form-scroll { flex: 1; overflow: auto; padding-inline: 3px 10px; }
@media (max-height: 560px) {
  .dynamic-form-page { overflow: auto; }
  .dynamic-form-page :deep(.n-spin-container) { min-height: 460px; }
}
</style>
