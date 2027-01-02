import { computed, defineAsyncComponent, onBeforeUnmount, shallowReactive, type Ref } from 'vue';
import {
  NAutoComplete,
  NCascader,
  NCheckbox,
  NCheckboxGroup,
  NColorPicker,
  NInput,
  NInputNumber,
  NMention,
  NRadioGroup,
  NRate,
  NSelect,
  NSlider,
  NSwitch,
  NTransfer,
  NTreeSelect,
  NUpload
} from 'naive-ui';
import { cleanApiBasePath } from '@/service/protocol';
import { optionsAsync } from '@/service/api/common';
import { useDictStore } from '@/store/modules/dict';
import {
  buildFilterComponentProps,
  filterControlValue,
  getFilterPlaceholder,
  isInstantFilterType
} from './model/filter-bar-helpers';

export { filterControlValue, getFilterPlaceholder, isInstantFilterType };

// Import the two public components through a narrow entry so Rollup can tree-shake the rest of Naive UI.
const NDatePicker = defineAsyncComponent(() => import('./calendar-controls').then(m => m.NDatePicker));
const NTimePicker = defineAsyncComponent(() => import('./calendar-controls').then(m => m.NTimePicker));

type UnknownRecord = Record<string, unknown>;

export interface UseZanFilterBarOptions {
  items: Readonly<Ref<UnknownRecord[]>>;
  isLocal: () => boolean;
}

export function getFormComponent(type: string) {
  switch ((type || 'input').toLowerCase()) {
    case 'select':
    case 'dropdown':
      return NSelect;
    case 'date':
    case 'datepicker':
    case 'daterange':
    case 'datetime':
    case 'datetimerange':
    case 'month':
    case 'monthrange':
    case 'year':
    case 'yearrange':
    case 'quarter':
    case 'quarterrange':
    case 'week':
      return NDatePicker;
    case 'number':
    case 'int':
    case 'integer':
    case 'float':
    case 'double':
    case 'decimal':
      return NInputNumber;
    case 'textarea':
      return NInput;
    case 'radio':
      return NRadioGroup;
    case 'switch':
    case 'boolean':
    case 'bool':
      return NSwitch;
    case 'cascader':
      return NCascader;
    case 'treeselect':
      return NTreeSelect;
    case 'timepicker':
    case 'time':
    case 'timerange':
      return NTimePicker;
    case 'slider':
      return NSlider;
    case 'rate':
      return NRate;
    case 'colorpicker':
    case 'color':
      return NColorPicker;
    case 'upload':
      return NUpload;
    case 'autocomplete':
      return NAutoComplete;
    case 'mention':
      return NMention;
    case 'transfer':
      return NTransfer;
    case 'checkbox':
      return NCheckbox;
    case 'checkboxgroup':
      return NCheckboxGroup;
    default:
      return NInput;
  }
}

export function useZanFilterBar(options: UseZanFilterBarOptions) {
  const dictStore = useDictStore();
  // Share raw results only within this page configuration. Each field maps its own value and label.
  const sources = shallowReactive(new Map<string, UnknownRecord[]>());
  const pending = new Set<string>();
  let controller: AbortController | undefined;

  function inlineOptions(item: UnknownRecord) {
    return [item.options, item.Options].find(list =>
      Array.isArray(list) ? list.length : Boolean(list && typeof list === 'object' && Object.keys(list).length)
    );
  }

  function sourceUrl(item: UnknownRecord) {
    const type = String(item.Type || item.type).toLowerCase();
    if ((type !== 'select' && type !== 'dropdown') || item.DictKey || item.dictKey || inlineOptions(item)) return '';
    return cleanApiBasePath(String(item.OptionsUrl || item.optionsUrl || ''));
  }

  function getFormItemOptions(item: UnknownRecord) {
    const inline = inlineOptions(item);
    const dictKey = String(item.DictKey || item.dictKey || '');
    let opts: Array<{ label: unknown; value: unknown }>;
    if (inline) {
      opts = Array.isArray(inline)
        ? (inline as Array<{ label: unknown; value: unknown }>)
        : Object.entries(inline as UnknownRecord).map(([value, label]) => ({ label, value }));
    } else if (dictKey) {
      opts = dictStore.getDictConfig(dictKey).map(({ label, value }) => ({ label, value }));
    } else {
      const label = String(item.OptionsLabelField || item.optionsLabelField || 'label');
      const value = String(item.OptionsValueField || item.optionsValueField || 'value');
      opts = (sources.get(sourceUrl(item)) ?? []).map(option => ({
        label: option[label] ?? option.label ?? option.name ?? option.Name,
        value: option[value] ?? option.value ?? option.id ?? option.Id
      }));
    }
    return item.addEmptyOption !== false && item.AddEmptyOption !== false && opts.length
      ? [{ label: '全部', value: '' }, ...opts]
      : opts;
  }

  async function loadOptions(url: string) {
    if (!url || sources.has(url) || pending.has(url)) return;
    pending.add(url);
    controller ??= new AbortController();
    const { signal } = controller;
    try {
      const res = await optionsAsync(options.isLocal(), url, {}, signal);
      if (signal.aborted || res.error) return;
      const list = Array.isArray(res.data) ? res.data : res.data?.data;
      if (Array.isArray(list)) sources.set(url, list.filter(Boolean) as UnknownRecord[]);
    } finally {
      if (!signal.aborted) pending.delete(url);
    }
  }

  function initFormItemOptions() {
    for (const item of options.items.value) {
      const url = sourceUrl(item);
      if (url) void loadOptions(url);
    }
  }

  function clearOptionsCache() {
    controller?.abort();
    controller = undefined;
    pending.clear();
    sources.clear();
  }
  onBeforeUnmount(clearOptionsCache);

  // A keystroke or a row selection should not rebuild all select option arrays.
  const controls = computed(() =>
    new Map(options.items.value.map(item => [item, computed(() => buildFilterComponentProps(item, getFormItemOptions))]))
  );
  function getComponentProps(item: UnknownRecord) {
    return controls.value.get(item)?.value;
  }

  return { initFormItemOptions, clearOptionsCache, getComponentProps };
}
