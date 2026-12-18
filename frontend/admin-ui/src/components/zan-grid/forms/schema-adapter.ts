import type { ZanFormField, ZanFormOption, ZanFormSchema } from 'zan-admin-form/naive';
import type { DataSourceConfig, FormConfig, FormItem, FormRule, SelectOption } from '@/typings/form';

export type LegacyFormItem = Omit<FormItem, 'children'> & {
  Dict?: string;
  dict?: string;
  Field?: string;
  Label?: string;
  Component?: string;
  Span?: number | string;
  Required?: boolean;
  Disabled?: boolean;
  Readonly?: boolean;
  Placeholder?: string;
  DefaultValue?: unknown;
  Props?: Record<string, unknown>;
  Rules?: FormRule[];
  Options?: SelectOption[];
  DataSource?: DataSourceConfig;
  Show?: boolean | string | ((formData: Record<string, any>) => boolean);
  VisibleWhen?: ZanFormField['visibleWhen'];
  DisabledWhen?: ZanFormField['disabledWhen'];
  ReadonlyWhen?: ZanFormField['readonlyWhen'];
  RequiredWhen?: ZanFormField['requiredWhen'];
  OptionsWhen?: Array<{ when: ZanFormField['visibleWhen']; options: SelectOption[] }>;
  optionsWhen?: Array<{ when: ZanFormField['visibleWhen']; options: SelectOption[] }>;
  PropsWhen?: Array<{
    when: ZanFormField['visibleWhen'];
    props?: Record<string, unknown>;
    label?: string;
    placeholder?: string;
    help?: string;
  }>;
  propsWhen?: Array<{
    when: ZanFormField['visibleWhen'];
    props?: Record<string, unknown>;
    label?: string;
    placeholder?: string;
    help?: string;
  }>;
  CustomType?: string;
  Help?: string;
  help?: string;
  Children?: ZanFormField['children'];
  children?: ZanFormField['children'] | FormItem[];
};

export type LegacyFormConfig = Partial<FormConfig> & {
  Title?: string;
  Width?: string;
  Height?: string;
  LabelWidth?: number | string;
  Size?: 'small' | 'medium' | 'large';
  LabelPlacement?: 'left' | 'top';
  FormItems?: LegacyFormItem[];
  Cols?: number | string;
  Schema?: ZanFormSchema;
  schema?: ZanFormSchema;
  Sections?: ZanFormSchema['sections'];
  sections?: ZanFormSchema['sections'];
  Tabs?: ZanFormSchema['tabs'];
  tabs?: ZanFormSchema['tabs'];
  Submit?: ZanFormSchema['submit'];
  submit?: ZanFormSchema['submit'];
  Description?: string;
  description?: string;
};

export const SYSTEM_FIELD_NAMES = new Set([
  'createat',
  'updateat',
  'deleteat',
  'lastloginat',
  'lastlogintime',
  'loginnum',
  'sort',
  'sortno',
  'orderno'
]);

export function cloneFormValue<T>(value: T): T {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function pickDefined<T>(...values: (T | null | undefined)[]): T | undefined {
  return values.find(value => value !== undefined && value !== null);
}

function toBoolean(value: unknown, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n'].includes(normalized)) return false;
  return fallback;
}

function toNumber(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function parseJsonSafely(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function normalizeComponentName(value: unknown) {
  return String(value || 'input').trim().toLowerCase();
}

function normalizeFormRule(rule: FormRule | Record<string, unknown>): FormRule {
  const source = (rule || {}) as Record<string, unknown>;
  const pattern = source.pattern;

  return {
    required: toBoolean(source.required),
    message: source.message ? String(source.message) : undefined,
    min: source.min == null ? undefined : Number(source.min),
    max: source.max == null ? undefined : Number(source.max),
    pattern: pattern instanceof RegExp ? pattern : typeof pattern === 'string' ? pattern : undefined,
    type: source.type as FormRule['type']
  };
}

function normalizeSelectOption(option: SelectOption | Record<string, unknown>): SelectOption & {
  fields?: ZanFormField[];
  sections?: ZanFormSchema['sections'];
} {
  const source = (option || {}) as Record<string, unknown>;
  const children = Array.isArray(source.children)
    ? source.children.map(item => normalizeSelectOption(item as Record<string, unknown>))
    : undefined;
  const key = pickDefined(source.key, source.Key);

  return {
    label: String(source.label ?? source.Label ?? source.value ?? ''),
    value: source.value ?? source.Value ?? '',
    key: typeof key === 'string' || typeof key === 'number' ? key : undefined,
    title: source.title ? String(source.title) : undefined,
    content: source.content ? String(source.content) : undefined,
    disabled: toBoolean(source.disabled ?? source.Disabled),
    children,
    fields: Array.isArray(source.fields) ? (cloneFormValue(source.fields) as ZanFormField[]) : undefined,
    sections: Array.isArray(source.sections) ? (cloneFormValue(source.sections) as ZanFormSchema['sections']) : undefined
  };
}

function normalizeDataSource(source: unknown, dictKey?: string): DataSourceConfig | undefined {
  const raw = (source || {}) as Record<string, unknown>;
  const type = String(raw.type || raw.Type || (dictKey ? 'dict' : '')).trim().toLowerCase();
  if (!type) return undefined;

  const manualOptionList = pickDefined(raw.manualOptions, raw.ManualOptions);
  const dictOptionList = pickDefined(raw.dictOptions, raw.DictOptions);

  const manualOptions = Array.isArray(manualOptionList)
    ? manualOptionList.map(option => normalizeSelectOption(option as Record<string, unknown>))
    : undefined;

  const dictOptions = Array.isArray(dictOptionList)
    ? dictOptionList.map(option => normalizeSelectOption(option as Record<string, unknown>))
    : undefined;

  return {
    type: type === 'dict' ? 'dict' : 'manual',
    dictKey: String(raw.dictKey || raw.DictKey || dictKey || '').trim() || undefined,
    dictName: raw.dictName ? String(raw.dictName) : undefined,
    manualOptions,
    dictOptions,
    refreshInterval: raw.refreshInterval == null ? undefined : Number(raw.refreshInterval)
  };
}

export function normalizeLegacyFormItem(item: LegacyFormItem): FormItem {
  const field = String(pickDefined(item.field, item.Field, '') || '').trim();
  const label = String(pickDefined(item.label, item.Label, field) || field).trim();
  const component = normalizeComponentName(pickDefined(item.component, item.Component, 'input')) as FormItem['component'];
  const dictKey = String(pickDefined(item.dict, item.Dict, item.dataSource?.dictKey, item.DataSource?.dictKey, '') || '').trim();
  const dataSource = normalizeDataSource(pickDefined(item.dataSource, item.DataSource), dictKey);
  const optionsSource = Array.isArray(item.options) ? item.options : Array.isArray(item.Options) ? item.Options : [];
  const rulesSource = Array.isArray(item.rules) ? item.rules : Array.isArray(item.Rules) ? item.Rules : [];

  return {
    field,
    label,
    component,
    span: toNumber(pickDefined(item.span, item.Span), 12),
    required: toBoolean(pickDefined(item.required, item.Required)),
    placeholder: pickDefined(item.placeholder, item.Placeholder)
      ? String(pickDefined(item.placeholder, item.Placeholder))
      : undefined,
    props: cloneFormValue((pickDefined(item.props, item.Props) as Record<string, any>) || {}),
    options: optionsSource.map(option => normalizeSelectOption(option)),
    dataSource,
    rules: rulesSource.map(rule => normalizeFormRule(rule)),
    disabled: toBoolean(pickDefined(item.disabled, item.Disabled)),
    readonly: toBoolean(pickDefined(item.readonly, item.Readonly)),
    defaultValue: pickDefined(item.defaultValue, item.DefaultValue),
    show: pickDefined(item.show, item.Show),
    visibleWhen: pickDefined(item.visibleWhen, item.VisibleWhen),
    disabledWhen: pickDefined(item.disabledWhen, item.DisabledWhen),
    readonlyWhen: pickDefined(item.readonlyWhen, item.ReadonlyWhen),
    requiredWhen: pickDefined(item.requiredWhen, item.RequiredWhen),
    optionsWhen: pickDefined(item.optionsWhen, item.OptionsWhen),
    propsWhen: pickDefined(item.propsWhen, item.PropsWhen),
    help: pickDefined(item.help, item.Help),
    customType: pickDefined(item.customType, item.CustomType) as string | undefined,
    children: pickDefined(item.children, item.Children) as any
  } as FormItem & { children?: ZanFormField['children'] };
}

export function normalizeFormConfig(rawConfig: unknown, fallbackTitle: string, defaultShowActions = true): FormConfig {
  const parsed = typeof rawConfig === 'string' ? parseJsonSafely(rawConfig) ?? {} : rawConfig || {};
  const config = parsed as LegacyFormConfig;
  const items = Array.isArray(config.formItems)
    ? config.formItems
    : Array.isArray(config.FormItems)
      ? config.FormItems
      : [];

  return {
    title: String(pickDefined(config.title, config.Title, fallbackTitle) || fallbackTitle),
    formItems: items.map(item => normalizeLegacyFormItem(item)).filter(item => Boolean(item.field) || item.component === 'divider'),
    width: String(pickDefined(config.width, config.Width, '600px') || '600px'),
    height: pickDefined(config.height, config.Height) as string | undefined,
    labelWidth: toNumber(pickDefined(config.labelWidth, config.LabelWidth), 100),
    size: (pickDefined(config.size, config.Size) as FormConfig['size']) || 'medium',
    labelPlacement: (pickDefined(config.labelPlacement, config.LabelPlacement) as FormConfig['labelPlacement']) || 'top',
    cols: toNumber(pickDefined(config.cols, config.Cols), 24),
    showActions: pickDefined(config.showActions, defaultShowActions) ?? defaultShowActions
  };
}

export function hasZanFormSchema(rawConfig: unknown): boolean {
  const parsed = typeof rawConfig === 'string' ? parseJsonSafely(rawConfig) ?? {} : rawConfig || {};
  const config = parsed as LegacyFormConfig;
  const schema = config.schema || config.Schema;

  return Boolean(
    schema ||
      (Array.isArray(config.sections) && config.sections.length) ||
      (Array.isArray(config.Sections) && config.Sections.length) ||
      (Array.isArray(config.tabs) && config.tabs.length) ||
      (Array.isArray(config.Tabs) && config.Tabs.length)
  );
}

export function normalizeZanFormSchema(rawConfig: unknown, fallbackTitle: string): ZanFormSchema {
  const parsed = typeof rawConfig === 'string' ? parseJsonSafely(rawConfig) ?? {} : rawConfig || {};
  const config = parsed as LegacyFormConfig;
  const schema = cloneFormValue((config.schema || config.Schema || {}) as ZanFormSchema) || {};

  return {
    title: String(pickDefined(schema.title, config.title, config.Title, fallbackTitle) || fallbackTitle),
    description: pickDefined(schema.description, config.description, config.Description) as string | undefined,
    width: pickDefined(schema.width, config.width, config.Width) as string | undefined,
    layout: {
      labelWidth: toNumber(pickDefined(schema.layout?.labelWidth, config.labelWidth, config.LabelWidth), 100),
      columns: toNumber(pickDefined(schema.layout?.columns, config.cols, config.Cols), 24)
    },
    sections: pickDefined(schema.sections, config.sections, config.Sections),
    tabs: pickDefined(schema.tabs, config.tabs, config.Tabs),
    submit: pickDefined(schema.submit, config.submit, config.Submit)
  };
}

export function hydrateDictOptions(
  items: FormItem[],
  getDictConfig: (dictKey: string) => Array<{ label: string; value: string | number }> | undefined
) {
  return items.map(item => {
    const nextItem = cloneFormValue(item);
    const dictKey = nextItem.dataSource?.dictKey;

    if (nextItem.dataSource?.type === 'dict' && dictKey) {
      const dictConfig = getDictConfig(dictKey);
      if (dictConfig?.length) {
        nextItem.dataSource = {
          ...nextItem.dataSource,
          dictOptions: dictConfig.map(dictItem => ({
            label: dictItem.label,
            value: dictItem.value,
            disabled: false
          }))
        };
      }
    }

    return nextItem;
  });
}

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

function normalizeBooleanLike(value: unknown) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const text = String(value || '').trim().toLowerCase();
  if (!text) return false;
  return ['1', 'true', 'yes', 'y', 'on'].includes(text);
}

export function normalizeFieldValue(item: FormItem, value: unknown) {
  if (value === undefined) return undefined;

  switch (normalizeComponentName(item.component)) {
    case 'switch':
      return normalizeBooleanLike(value);
    case 'input-number': {
      if (value === '' || value === null) return null;
      const numericValue = Number(value);
      return Number.isFinite(numericValue) ? numericValue : value;
    }
    case 'checkbox-group':
    case 'transfer':
    case 'tree':
      if (Array.isArray(value)) return value;
      if (typeof value === 'string') {
        const parsed = parseJsonSafely(value);
        if (Array.isArray(parsed)) return parsed;
        return value.split(',').map(itemValue => itemValue.trim()).filter(Boolean);
      }
      return [];
    default:
      return value;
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
      visibleWhen: typeof item.show === 'object' ? item.show as ZanFormField['visibleWhen'] : item.visibleWhen,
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
