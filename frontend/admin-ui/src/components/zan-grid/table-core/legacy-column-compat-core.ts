import { resolveColumnComponentType } from './column-helpers';

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export interface LegacySelectOption {
  label: string;
  value: string | number;
  type?: string;
}

export interface LegacyEditorConfig {
  kind: 'icon' | 'select';
  options?: LegacySelectOption[];
  multiple?: boolean;
}

const LEGACY_ICON_TYPES = new Set(['icon', 'icon-picker', 'iconpicker']);

const LEGACY_SELECT_TYPES = new Set([
  'select',
  'radio',
  'radiogroup',
  'radio-group',
  'checkboxgroup',
  'checkbox-group',
  'cascader',
  'treeselect',
  'tree-select'
]);

const isArrayOption = (item: unknown): item is UnknownRecord =>
  Boolean(item) && typeof item === 'object' && !Array.isArray(item);

export const normalizeLegacyOptions = (rawOptions: unknown): LegacySelectOption[] => {
  if (!rawOptions) {
    return [];
  }

  if (Array.isArray(rawOptions)) {
    return rawOptions
      .map(item => {
        if (!isArrayOption(item)) {
          return null;
        }

        const label = item.label ?? item.Label ?? item.name ?? item.Name ?? item.text ?? item.Text;
        const value = item.value ?? item.Value ?? item.id ?? item.Id ?? item.key ?? item.Key;

        if (label === undefined || value === undefined) {
          return null;
        }

        const rawType = item.type ?? item.Type;
        return {
          label: String(label),
          value: typeof value === 'number' ? value : String(value),
          ...(rawType ? { type: String(rawType) } : {})
        };
      })
      .filter(Boolean) as LegacySelectOption[];
  }

  if (typeof rawOptions === 'object') {
    return Object.entries(rawOptions as UnknownRecord).map(([value, label]) => ({
      label: String(label),
      value
    }));
  }

  return [];
};

/** Normalize and index once per column, retaining the first entry for duplicate keys. */
export function indexDictColumn(column: UnknownRecord) {
  const ctx = toRecord(column.context);
  const options = normalizeLegacyOptions(column.options ?? column.Options ?? ctx.options ?? ctx.data);
  const byValue = new Map<string, LegacySelectOption>();
  for (const option of options) {
    const key = String(option.value);
    if (!byValue.has(key)) byValue.set(key, option);
  }
  const dictKey = String(ctx.dict || column.DictKey || column.dictKey || (options.length ? '' : 'Status'));
  return { dictKey, options, byValue };
}

export const resolveLegacyEditorConfig = (
  column: UnknownRecord,
  dictOptions: LegacySelectOption[] = []
): LegacyEditorConfig | null => {
  const type = resolveColumnComponentType(column);

  if (LEGACY_ICON_TYPES.has(type)) {
    return { kind: 'icon' };
  }

  if (type === 'dict') {
    return {
      kind: 'select',
      options: dictOptions,
      multiple: false
    };
  }

  if (!LEGACY_SELECT_TYPES.has(type)) {
    return null;
  }

  const ctx = toRecord(column.context);
  const multiple = type.includes('checkbox') || column.multiple === true || column.Multiple === true;
  const options = normalizeLegacyOptions(column.options || column.Options || ctx.options || ctx.data);

  return {
    kind: 'select',
    options,
    multiple
  };
};
