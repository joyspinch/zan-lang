import type { ZanFormField, ZanFormOption } from '@/components/zan-grid/forms/engine';
import type { FormItem } from '@/typings/form';
import { SYSTEM_FIELD_NAMES } from './schema-adapter-types';
import type { LegacyFormConfig, LegacyFormItem } from './schema-adapter-types';
import {
  cloneFormValue,
  hasZanFormSchema,
  hydrateDictOptions,
  normalizeComponentName,
  normalizeFieldValue,
  normalizeFormConfig,
  normalizeLegacyFormItem,
  normalizeZanFormSchema,
  parseJsonSafely
} from './schema-adapter-normalize';

export type { LegacyFormConfig, LegacyFormItem };
export {
  cloneFormValue,
  hasZanFormSchema,
  hydrateDictOptions,
  normalizeFieldValue,
  normalizeFormConfig,
  normalizeLegacyFormItem,
  normalizeZanFormSchema,
  parseJsonSafely,
  SYSTEM_FIELD_NAMES
};

function shouldRenderLegacyItem(item: FormItem) {
  if (item.show === false) return false;
  if (item.component !== 'divider' && !item.field) return false;
  return true;
}

function buildSelectOptions(item: FormItem): ZanFormOption[] {
  const dictOptions = item.dataSource?.type === 'dict' ? item.dataSource.dictOptions : undefined;
  const manualOptions = item.dataSource?.type === 'manual' ? item.dataSource.manualOptions : undefined;
  const options = dictOptions || manualOptions || item.options || [];

  return options.map((option: any) => ({
    label: String(option.label ?? option.value ?? ''),
    value: option.value ?? '',
    disabled: option.disabled,
    children: 'children' in option && Array.isArray(option.children)
      ? option.children.map((child: any) => ({
          label: String(child.label ?? child.value ?? ''),
          value: child.value ?? '',
          disabled: child.disabled
        }))
      : undefined,
    fields: Array.isArray(option.fields) ? cloneFormValue(option.fields) : undefined,
    sections: Array.isArray(option.sections) ? cloneFormValue(option.sections) : undefined
  }));
}

const BUILTIN_CUSTOM_WIDGET_COMPONENTS = new Set(['table-picker', 'matrix-7x24', 'region-grid', 'perm-matrix']);

function mapLegacyComponentToSchema(item: FormItem): ZanFormField['component'] {
  const normalized = normalizeComponentName(item.component);
  if (BUILTIN_CUSTOM_WIDGET_COMPONENTS.has(normalized) || item.customType) {
    return 'custom';
  }
  switch (normalized) {
    case 'text':
    case 'input':
    case 'password':
    case 'color-picker':
    case 'rate':
    case 'slider':
    case 'mention':
    case 'dynamic-tags':
      return 'input';
    case 'textarea':
      return 'textarea';
    case 'input-number':
      return 'input-number';
    case 'radio-group':
      return 'radio-group';
    case 'checkbox-group':
      return 'checkbox-group';
    case 'switch':
      return 'switch';
    case 'date-picker':
    case 'datetime-picker':
      return 'date';
    case 'time-picker':
      return 'time';
    case 'divider':
      return 'divider';
    case 'select':
    case 'tree-select':
    case 'cascader':
    case 'transfer':
    case 'auto-complete':
    case 'tree':
      return 'select';
    case 'custom':
      return 'custom';
    case 'upload':
    default:
      return 'input';
  }
}

function buildFieldProps(item: FormItem, schemaComponent: ZanFormField['component']) {
  const props = cloneFormValue(item.props || {});
  const legacyComponent = normalizeComponentName(item.component);

  if (legacyComponent === 'password') {
    props.type = 'password';
    props.showPasswordOn = 'click';
  }

  if (legacyComponent === 'date-picker') {
    props.valueFormat ??= 'yyyy-MM-dd';
  }

  if (legacyComponent === 'datetime-picker') {
    props.type ??= 'datetime';
    props.valueFormat ??= 'yyyy-MM-dd HH:mm:ss';
    props.clearable ??= true;
    props.filterable ??= true;
  }

  if (legacyComponent === 'time-picker') {
    props.valueFormat ??= 'HH:mm:ss';
  }

  if (schemaComponent === 'select') {
    props.filterable ??= true;
    if (legacyComponent === 'transfer' || legacyComponent === 'tree') {
      props.multiple ??= true;
    }
  }

  return props;
}

export function buildZanFormFields(
  items: FormItem[],
  options?: {
    forceDisabled?: boolean;
    forceReadonly?: boolean;
  }
) {
  const forceDisabled = options?.forceDisabled === true;
  const forceReadonly = options?.forceReadonly === true;

  return items.filter(shouldRenderLegacyItem).map((item, index) => {
    const schemaComponent = mapLegacyComponentToSchema(item);
    const required = Boolean(item.required || item.rules?.some(rule => rule.required));
    const fallbackField = item.component === 'divider' ? `__divider_${index}` : item.field;
    const defaultPlaceholder = (() => {
      if (item.placeholder) return item.placeholder;
      if (
        schemaComponent === 'switch' ||
        schemaComponent === 'divider' ||
        schemaComponent === 'radio-group' ||
        schemaComponent === 'checkbox-group' ||
        schemaComponent === 'custom'
      ) {
        return undefined;
      }
      const prefix =
        schemaComponent === 'select' || schemaComponent === 'date' || schemaComponent === 'time' ? '请选择' : '请输入';
      return item.label ? `${prefix}${item.label}` : undefined;
    })();

    return {
      field: fallbackField,
      label: item.label,
      component: schemaComponent,
      span: item.span || 12,
      defaultValue: normalizeFieldValue(item, item.defaultValue) as ZanFormField['defaultValue'],
      placeholder: defaultPlaceholder,
      help: (item as any).help,
      required,
      disabled: forceDisabled || item.disabled,
      readonly: forceReadonly || item.readonly,
      visibleWhen: typeof item.show === 'object' ? (item.show as ZanFormField['visibleWhen']) : item.visibleWhen,
      disabledWhen: item.disabledWhen,
      readonlyWhen: item.readonlyWhen,
      requiredWhen: item.requiredWhen,
      optionsWhen: cloneFormValue((item as any).optionsWhen),
      propsWhen: cloneFormValue((item as any).propsWhen),
      rules: item.rules?.map(rule => ({
        required: rule.required,
        message: rule.message,
        min: rule.min,
        max: rule.max,
        pattern: rule.pattern instanceof RegExp ? rule.pattern.source : typeof rule.pattern === 'string' ? rule.pattern : undefined
      })),
      options: buildSelectOptions(item),
      props: buildFieldProps(item, schemaComponent),
      customType:
        item.customType ||
        (BUILTIN_CUSTOM_WIDGET_COMPONENTS.has(normalizeComponentName(item.component))
          ? normalizeComponentName(item.component)
          : undefined),
      children: Array.isArray((item as any).children) ? cloneFormValue((item as any).children) : undefined
    } as ZanFormField;
  });
}
