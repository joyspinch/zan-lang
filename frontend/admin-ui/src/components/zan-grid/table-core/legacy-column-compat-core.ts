import { resolveColumnComponentType } from './column-helpers';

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

const isArrayOption = (item: any) => item && typeof item === 'object' && !Array.isArray(item);

export const normalizeLegacyOptions = (rawOptions: any): LegacySelectOption[] => {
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

        return {
          label: String(label),
          value,
          ...((item.type ?? item.Type) ? { type: item.type ?? item.Type } : {})
        };
      })
      .filter(Boolean) as LegacySelectOption[];
  }

  if (typeof rawOptions === 'object') {
    return Object.entries(rawOptions).map(([value, label]) => ({
      label: String(label),
      value
    }));
  }

  return [];
};

/** Normalize and index once per column, retaining the first entry for duplicate keys. */
export function indexDictColumn(column: Record<string, any>) {
  const options = normalizeLegacyOptions(column.options ?? column.Options ?? column.context?.options ?? column.context?.data);
  const byValue = new Map<string, LegacySelectOption>();
  for (const option of options) {
    const key = String(option.value);
    if (!byValue.has(key)) byValue.set(key, option);
  }
  const dictKey = column.context?.dict || column.DictKey || column.dictKey || (options.length ? '' : 'Status');
  return { dictKey, options, byValue };
}

export const resolveLegacyEditorConfig = (
  column: Record<string, any>,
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

  const multiple = type.includes('checkbox') || column.multiple === true || column.Multiple === true;
  const options = normalizeLegacyOptions(column.options || column.Options || column.context?.options || column.context?.data);

  return {
    kind: 'select',
    options,
    multiple
  };
};
