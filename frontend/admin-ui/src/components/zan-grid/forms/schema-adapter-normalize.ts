import type { ZanFormField, ZanFormSchema } from '@/components/zan-grid/forms/engine';
import type { DataSourceConfig, DictOption, FormConfig, FormItem, FormRule, SelectOption } from '@/typings/form';
import type { LegacyFormConfig, LegacyFormItem } from './schema-adapter-types';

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

export function normalizeComponentName(value: unknown) {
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

  const dictOptions: DictOption[] | undefined = Array.isArray(dictOptionList)
    ? dictOptionList.map(option => {
        const normalized = normalizeSelectOption(option as Record<string, unknown>);
        return {
          label: normalized.label,
          value: typeof normalized.value === 'number' ? normalized.value : String(normalized.value ?? ''),
          disabled: normalized.disabled
        };
      })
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
    props: cloneFormValue((pickDefined(item.props, item.Props) as Record<string, unknown>) || {}),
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
    children: pickDefined(item.children, item.Children) as FormItem['children']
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
