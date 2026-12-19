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

// Import the two public components through a narrow entry so Rollup can tree-shake the rest of Naive UI.
const NDatePicker = defineAsyncComponent(() => import('./calendar-controls').then(m => m.NDatePicker));
const NTimePicker = defineAsyncComponent(() => import('./calendar-controls').then(m => m.NTimePicker));

export function filterControlValue(item: any, params: Record<string, unknown>) {
  const value = params[item.Field || item.field];
  if (value != null) return value;
  // Keep cleared controls controlled without adding empty values to the submitted query.
  switch (String(item.Type || item.type).toLowerCase()) {
    case 'transfer':
    case 'checkboxgroup': return [];
    case 'slider': return item.props?.range ? [item.min ?? 0, item.max ?? 100] : item.min ?? 0;
    case 'rate': return 0;
    case 'switch':
    case 'bool':
    case 'boolean': return item.uncheckedValue ?? false;
    default: return null;
  }
}

export interface UseZanFilterBarOptions {
  items: Readonly<Ref<any[]>>;
  isLocal: () => boolean;
}

const INSTANT_FILTER_TYPES = new Set([
  'select',
  'dropdown',
  'treeselect',
  'cascader',
  'date',
  'datepicker',
  'daterange',
  'datetime',
  'datetimerange',
  'time',
  'timepicker'
]);

export function isInstantFilterType(type?: string): boolean {
  return INSTANT_FILTER_TYPES.has(String(type || 'input').toLowerCase());
}

export function getFilterPlaceholder(item: any): string {
  const explicit = String(item?.Placeholder || item?.placeholder || '').trim();
  if (explicit) return explicit;
  const type = String(item?.Type || item?.type || 'input').toLowerCase();
  const prefix = INSTANT_FILTER_TYPES.has(type) ? '请选择' : '请输入';
  return `${prefix}${item?.Name || item?.label || ''}`;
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
  const sources = shallowReactive(new Map<string, any[]>());
  const pending = new Set<string>();
  let controller: AbortController | undefined;

  function inlineOptions(item: any) {
    return [item.options, item.Options].find(list => Array.isArray(list) ? list.length : list && Object.keys(list).length);
  }

  function sourceUrl(item: any) {
    const type = String(item.Type || item.type).toLowerCase();
    if ((type !== 'select' && type !== 'dropdown') || item.DictKey || item.dictKey || inlineOptions(item)) return '';
    return cleanApiBasePath(item.OptionsUrl || item.optionsUrl);
  }

  function getFormItemOptions(item: any) {
    const inline = inlineOptions(item);
    const dictKey = item.DictKey || item.dictKey;
    let opts: any[];
    if (inline) {
      opts = Array.isArray(inline) ? inline : Object.entries(inline).map(([value, label]) => ({ label, value }));
    } else if (dictKey) {
      opts = dictStore.getDictConfig(dictKey).map(({ label, value }) => ({ label, value }));
    } else {
      const label = item.OptionsLabelField || item.optionsLabelField || 'label';
      const value = item.OptionsValueField || item.optionsValueField || 'value';
      opts = (sources.get(sourceUrl(item)) ?? []).map(option => ({
        label: option[label] ?? option.label ?? option.name ?? option.Name,
        value: option[value] ?? option.value ?? option.id ?? option.Id
      }));
    }
    return item.addEmptyOption !== false && item.AddEmptyOption !== false && opts.length
      ? [{ label: '全部', value: '' }, ...opts] : opts;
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
      if (Array.isArray(list)) sources.set(url, list.filter(Boolean));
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

  const buildComponentProps = (item: any) => {
    const componentProps: Record<string, any> = { ...(item.props || {}) };
    const type = (item.Type || item.type || 'input').toLowerCase();

    switch (type) {
      case 'textarea':
        componentProps.type = 'textarea';
        componentProps.rows = item.rows || 3;
        break;
      case 'select':
      case 'dropdown':
        componentProps.options = getFormItemOptions(item);
        componentProps.clearable = item.clearable !== false;
        componentProps.filterable = item.filterable !== false;
        componentProps.multiple = item.multiple === true || item.Multiple === true;
        break;
      case 'date':
      case 'datepicker':
      case 'daterange':
      case 'datetime':
      case 'datetimerange': {
        const pickerType = type === 'date' || type === 'datepicker' ? item.dateType || 'date' : type;
        const format = pickerType.startsWith('datetime') ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd';
        componentProps.type = pickerType;
        componentProps.clearable = item.clearable !== false;
        componentProps.format = item.format || format;
        componentProps.valueFormat = item.valueFormat || format;
        break;
      }
      case 'switch':
      case 'boolean':
      case 'bool':
        componentProps.checkedValue = item.checkedValue ?? true;
        componentProps.uncheckedValue = item.uncheckedValue ?? false;
        break;
      case 'slider':
        componentProps.min = item.min || 0;
        componentProps.max = item.max || 100;
        componentProps.step = item.step || 1;
        break;
      case 'upload':
        componentProps.action = item.action || '';
        componentProps.multiple = item.multiple || false;
        break;
      case 'input':
      case 'text':
      case 'search':
        componentProps.clearable = item.clearable !== false;
        break;
      default:
        if (!item.Type && !item.type) {
          componentProps.clearable = item.clearable !== false;
        }
        break;
    }

    if (item.disabled !== undefined) componentProps.disabled = item.disabled;
    if (item.readonly !== undefined) componentProps.readonly = item.readonly;
    if (item.size) componentProps.size = item.size;
    if (item.style) componentProps.style = item.style;
    if (item.class) componentProps.class = item.class;

    return componentProps;
  };

  // A keystroke or a row selection should not rebuild all select option arrays.
  const controls = computed(() => new Map(options.items.value.map(item => [item, computed(() => buildComponentProps(item))])));
  function getComponentProps(item: any) {
    return controls.value.get(item)?.value;
  }

  return { initFormItemOptions, clearOptionsCache, getComponentProps };
}
