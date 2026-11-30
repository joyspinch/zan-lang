export interface LegacySelectOption {
  label: string;
  value: string | number;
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
          value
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

export const resolveLegacyEditorConfig = (
  column: Record<string, any>,
  dictOptions: LegacySelectOption[] = []
): LegacyEditorConfig | null => {
  const type = String(column.type || column.component || '').toLowerCase();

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
