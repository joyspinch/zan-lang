export const INSTANT_FILTER_TYPES = new Set([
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

export function filterControlValue(item: any, params: Record<string, unknown>) {
  const value = params[item.Field || item.field];
  if (value != null) return value;
  // Keep cleared controls controlled without adding empty values to the submitted query.
  switch (String(item.Type || item.type).toLowerCase()) {
    case 'transfer':
    case 'checkboxgroup':
      return [];
    case 'slider':
      return item.props?.range ? [item.min ?? 0, item.max ?? 100] : item.min ?? 0;
    case 'rate':
      return 0;
    case 'switch':
    case 'bool':
    case 'boolean':
      return item.uncheckedValue ?? false;
    default:
      return null;
  }
}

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

export function buildFilterComponentProps(
  item: any,
  resolveOptions?: (item: any) => any[]
): Record<string, any> {
  const componentProps: Record<string, any> = { ...(item.props || {}) };
  const type = (item.Type || item.type || 'input').toLowerCase();

  switch (type) {
    case 'textarea':
      componentProps.type = 'textarea';
      componentProps.rows = item.rows || 3;
      break;
    case 'select':
    case 'dropdown':
      componentProps.options = resolveOptions ? resolveOptions(item) : [];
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
}
