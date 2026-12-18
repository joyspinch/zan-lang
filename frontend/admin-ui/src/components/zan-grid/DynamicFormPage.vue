<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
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
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import {
  buildZanFormFields,
  cloneFormValue,
  normalizeFormConfig
} from './forms/schema-adapter';
import { applyDynamicFieldRules } from './forms/general-form-schema';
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
const formRefMap = reactive<Record<string, any>>({});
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
      formItems: Array.isArray(t.formItems) ? t.formItems : []
    }));
  }
  const flatItems = Array.isArray(props.conf?.formItems) ? props.conf.formItems : [];
  return [
    {
      key: 'default',
      label: title.value,
      submitUrl: defaultSubmitUrl.value,
      submitLabel: String(props.conf?.submitLabel || '保存'),
      presets: Array.isArray(props.conf?.presets) ? props.conf.presets : [],
      actions: Array.isArray(props.conf?.actions) ? props.conf.actions : [],
      formItems: flatItems
    }
  ];
});

const zanFormWidgets = getFormWidgetRegistry();

function buildTabSchema(tab: FormTabSpec): ZanFormSchema {
  const showInnerTitle = tabs.value.length === 1 && tab.label !== title.value;
  const normalized = normalizeFormConfig(
    {
      title: showInnerTitle ? tab.label : '',
      cols: 24,
      labelWidth: 140,
      labelPlacement: 'top',
      formItems: tab.formItems
    },
    showInnerTitle ? tab.label : '',
    false
  );
  const schema: ZanFormSchema = {
    title: showInnerTitle ? tab.label : '',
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
  return applyDynamicFieldRules(schema, formValues.value);
}

function hydrateInitialValues() {
  const next: Record<string, any> = {};
  for (const tab of tabs.value) {
    for (const item of tab.formItems) {
      if (item?.field && item.defaultValue !== undefined) {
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

async function fetchLiveData() {
  if (!dataUrl.value) return;
  loading.value = true;
  try {
    const url = resolveCrudActionUrl(props.apiObj, dataUrl.value);
    const { data, error } = await request({ url, method: 'GET' });
    if (!error && data && typeof data === 'object') {
      formValues.value = { ...formValues.value, ...cloneFormValue(data as Record<string, any>) };
    }
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.conf,
  async () => {
    hydrateInitialValues();
    if (!activeTab.value || !tabs.value.some(t => t.key === activeTab.value)) {
      activeTab.value = tabs.value[0]?.key || 'default';
    }
    await fetchLiveData();
  },
  { immediate: true }
);

function setTabFormRef(key: string, el: any) {
  if (el) formRefMap[key] = el;
  else delete formRefMap[key];
}

function applyPreset(preset: PresetAction) {
  formValues.value = {
    ...formValues.value,
    ...cloneFormValue(preset.values || {})
  };
  message.info(`已填充「${preset.label}」预设参数，请填写密钥后保存`);
}

async function submitTab(tab: FormTabSpec) {
  if (tab.hideSubmit || submitting.value) return;
  submitting.value = true;
  try {
    const form = formRefMap[tab.key];
    const valid = form?.submitForm ? await form.submitForm() : await form?.validate?.();
    if (valid === false) return;

    const fields = new Set(tab.formItems.map((it: any) => String(it?.field || '')).filter(Boolean));
    const payload: Record<string, any> = {};
    const allValues = formValues.value || {};
    if (props.conf?.submitAllTabs) {
      Object.assign(payload, allValues);
    } else {
      for (const k of fields) {
        if (k in allValues) payload[k] = allValues[k];
      }
    }
    lastResult.value = null;
    const url = resolveCrudActionUrl(props.apiObj, tab.submitUrl || defaultSubmitUrl.value);
    const { data, error, response } = await request({
      url,
      method: 'POST',
      data: payload
    });
    if (!error) {
      const msg = (response?.data as any)?.msg || '已保存';
      message.success(msg);
      let detail = '';
      if (data && typeof data === 'object' && Object.keys(data as Record<string, any>).length > 0) {
        detail = JSON.stringify(data, null, 2);
      }
      lastResult.value = { type: 'success', title: msg, detail };
      if (tab.resetAfterSubmit) {
        for (const k of fields) {
          formValues.value[k] = '';
        }
      } else {
        await fetchLiveData();
      }
    } else {
      const errMsg = (error as any)?.response?.data?.msg || (error as any)?.message || '执行失败';
      lastResult.value = { type: 'error', title: errMsg };
    }
  } finally {
    submitting.value = false;
  }
}

async function runExtraAction(action: ExtraAction) {
  if (action.promptField) {
    promptState.action = action;
    promptState.value = '';
    promptState.visible = true;
    return;
  }
  const url = resolveCrudActionUrl(props.apiObj, action.url);
  const { error, response } = await request({ url, method: 'POST', data: {} });
  if (!error) {
    message.success((response?.data as any)?.msg || '操作已完成');
  }
}

async function confirmPromptAction() {
  const action = promptState.action;
  if (!action || !action.promptField) return;
  if (!promptState.value.trim()) {
    message.warning(`请填写${action.promptLabel || '内容'}`);
    return;
  }
  promptState.busy = true;
  try {
    const url = resolveCrudActionUrl(props.apiObj, action.url);
    const { error, response } = await request({
      url,
      method: 'POST',
      data: { [action.promptField]: promptState.value.trim() }
    });
    if (!error) {
      message.success((response?.data as any)?.msg || '执行成功');
      promptState.visible = false;
    }
  } finally {
    promptState.busy = false;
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

function handleGlobalKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    if (!rootRef.value || rootRef.value.offsetParent === null) return;
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && activeEl.closest('.n-modal')) return;
    const currentTab = tabs.value.find(t => t.key === activeTab.value) || tabs.value[0];
    if (!currentTab || currentTab.hideSubmit || submitting.value || e.isComposing || e.repeat || promptState.visible) return;
    e.preventDefault();
    submitTab(currentTab);
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown);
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
          <NEmpty v-if="!tabs.length" description="暂无配置项" />
          <NTabs v-else v-model:value="activeTab" type="line" animated @update:value="lastResult = null">
            <NTabPane v-for="tab in tabs" :key="tab.key" :name="tab.key" :tab="tab.label">
              <div class="h-full flex flex-col">
                <div class="form-scroll flex flex-col gap-4 pt-2">
                  <NAlert v-if="tab.description" type="info" :show-icon="false">
                    {{ tab.description }}
                  </NAlert>

                  <div v-if="tab.presets?.length" class="flex flex-wrap items-center gap-2 rounded bg-black/3 p-2.5 dark:bg-white/5">
                    <span class="text-xs font-medium opacity-70">官方预设：</span>
                    <NButton
                      v-for="(preset, pIdx) in tab.presets"
                      :key="pIdx"
                      size="tiny"
                      secondary
                      type="primary"
                      @click="applyPreset(preset)"
                    >
                      {{ preset.label }}
                    </NButton>
                  </div>

                  <ZanNaiveFormRenderer
                    :ref="(el: any) => setTabFormRef(tab.key, el)"
                    v-model="formValues"
                    :schema="buildTabSchema(tab)"
                    :custom-components="zanFormWidgets"
                    :show-actions="false"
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
                      @click="runExtraAction(act)"
                    >
                      {{ act.label }}
                    </NButton>
                  </NSpace>
                  <div v-if="!tab.hideSubmit" class="ml-auto flex items-center gap-3">
                    <span class="zan-kbd lt-sm:hidden">Ctrl / ⌘ S</span>
                    <NButton type="primary" :loading="submitting" @click="submitTab(tab)">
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
      @positive-click="confirmPromptAction"
    >
      <div class="flex flex-col gap-2 py-2">
        <div class="text-xs opacity-75">{{ promptState.action?.promptLabel || '请输入参数' }}</div>
        <NInput
          v-model:value="promptState.value"
          :placeholder="promptState.action?.promptPlaceholder || ''"
          @keyup.enter="confirmPromptAction"
        />
      </div>
    </NModal>
  </div>
</template>

<style scoped>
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
