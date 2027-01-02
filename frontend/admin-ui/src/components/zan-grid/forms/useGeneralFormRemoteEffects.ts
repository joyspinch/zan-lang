import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { ZanFormData, ZanFormSchema } from '@/components/zan-grid/forms/engine';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { collectAllSchemaFields } from './general-form-schema';

type UnknownRecord = Record<string, unknown>;

interface RemoteOptionField {
  props?: UnknownRecord;
  optionsUrl?: unknown;
  options?: Array<{ label: string; value: unknown; disabled: boolean }>;
}

interface RemoteOptionItem {
  label?: unknown;
  Label?: unknown;
  name?: unknown;
  value?: unknown;
  Value?: unknown;
  id?: unknown;
  disabled?: unknown;
}

interface PreviewResponseBody {
  summary?: unknown;
  message?: unknown;
  text?: unknown;
  type?: unknown;
  tone?: unknown;
}

export interface UseGeneralFormRemoteEffectsOptions {
  apiObj: ComputedRef<string>;
  schemaConfig: Ref<ZanFormSchema>;
  formModel: Ref<ZanFormData>;
  loading: Ref<boolean>;
  getContextParams: () => UnknownRecord;
  getActionData: () => UnknownRecord;
  getChooseRow: () => UnknownRecord[];
}

export function useGeneralFormRemoteEffects(options: UseGeneralFormRemoteEffectsOptions) {
  const { apiObj, schemaConfig, formModel, loading, getContextParams, getActionData, getChooseRow } = options;

  const previewText = ref('');
  const previewType = ref<'info' | 'warning' | 'success' | 'error'>('info');

  const previewUrl = computed(() =>
    String(getActionData()?.previewUrl || (schemaConfig.value as UnknownRecord)?.previewUrl || '').trim()
  );

  const loadedOptions = new WeakMap<object, string>();
  let isUnmounted = false;
  let dependentOptionsController: AbortController | null = null;
  let previewController: AbortController | null = null;
  let dependentOptionsTimer: ReturnType<typeof setTimeout> | null = null;
  let previewTimer: ReturnType<typeof setTimeout> | null = null;

  const optionSources = computed(() =>
    collectAllSchemaFields(schemaConfig.value).flatMap(rawField => {
      const field = rawField as RemoteOptionField;
      const path = String(field?.props?.optionsUrl || field?.optionsUrl || '').trim();
      if (!path) return [];
      const raw = field.props?.dependsOn;
      const depends: string[] = (Array.isArray(raw) ? raw : [raw]).filter(Boolean).map(String).sort();
      return [{ field, url: resolveCrudActionUrl(apiObj.value, path), depends }];
    })
  );

  const dependentSourceFields = computed(() => [...new Set(optionSources.value.flatMap(source => source.depends))]);

  async function refreshDependentOptions() {
    if (isUnmounted) return;
    dependentOptionsController?.abort();
    const controller = new AbortController();
    dependentOptionsController = controller;
    const { signal } = controller;
    const requests = new Map<string, { url: string; params: ZanFormData; fields: RemoteOptionField[] }>();
    for (const { field, url, depends } of optionSources.value) {
      const params: ZanFormData = { ...getContextParams() };
      for (const dep of depends) {
        if (formModel.value[dep] !== undefined) params[dep] = formModel.value[dep];
      }
      const key = JSON.stringify([url, params]);
      if (loadedOptions.get(field) === key) continue;
      const group = requests.get(key);
      if (group) group.fields.push(field);
      else requests.set(key, { url, params, fields: [field] });
    }

    await Promise.all(
      Array.from(requests, async ([key, { url, params, fields }]) => {
        const res = await request<RemoteOptionItem[] | { data?: RemoteOptionItem[] }>({ url, method: 'get', params, signal });
        if (signal.aborted || res.error) return;
        const raw = Array.isArray(res.data) ? res.data : res.data?.data;
        if (!Array.isArray(raw)) return;
        const optionsList = raw.map(opt => ({
          label: String(opt?.label ?? opt?.Label ?? opt?.name ?? opt?.value ?? ''),
          value: opt?.value ?? opt?.Value ?? opt?.id ?? '',
          disabled: Boolean(opt?.disabled)
        }));
        for (const field of fields) {
          field.options = optionsList;
          loadedOptions.set(field, key);
        }
      })
    );
  }

  function scheduleDependentOptionsRefresh() {
    dependentOptionsController?.abort();
    if (dependentOptionsTimer) clearTimeout(dependentOptionsTimer);
    dependentOptionsTimer = setTimeout(() => {
      dependentOptionsTimer = null;
      refreshDependentOptions();
    }, 120);
  }

  function schedulePreview() {
    previewController?.abort();
    previewText.value = '';
    if (!previewUrl.value) return;
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      previewTimer = null;
      if (isUnmounted || !previewUrl.value) return;
      const controller = new AbortController();
      previewController = controller;
      try {
        const res = await request<string | PreviewResponseBody>({
          url: resolveCrudActionUrl(apiObj.value, previewUrl.value),
          method: 'post',
          data: {
            ...getContextParams(),
            ...formModel.value,
            selectedRows: getChooseRow()
          },
          signal: controller.signal
        });
        if (isUnmounted || controller.signal.aborted || res?.error || !res?.data) return;
        const d = res.data;
        if (typeof d === 'string') {
          previewText.value = d;
          previewType.value = 'info';
        } else {
          previewText.value = String(d.summary || d.message || d.text || '');
          const tone = String(d.type || d.tone || 'info').toLowerCase();
          previewType.value = (['info', 'warning', 'success', 'error'].includes(tone) ? tone : 'info') as
            | 'info'
            | 'warning'
            | 'success'
            | 'error';
        }
      } catch {
        // non-fatal preview error
      }
    }, 300);
  }

  watch(
    () => JSON.stringify(Object.fromEntries(dependentSourceFields.value.map(key => [key, formModel.value[key]]))),
    () => {
      if (!loading.value && dependentSourceFields.value.length > 0) {
        scheduleDependentOptionsRefresh();
      }
    }
  );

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
    dependentOptionsController?.abort();
    dependentOptionsController = null;
    previewController?.abort();
    previewController = null;
  });

  return {
    previewUrl,
    previewText,
    previewType,
    refreshDependentOptions,
    schedulePreview
  };
}
