import type { ColumnPresetItem } from '../../protocol-normalizer';

export function buildListRequestParams(
  contextParams: Record<string, any>,
  page: number,
  pageSize: number,
  params: Record<string, any>,
  tableParams: Record<string, any>
): Record<string, any> {
  const data: Record<string, any> = {
    ...contextParams,
    page,
    pageSize,
    ...params,
    ...tableParams
  };
  for (const [key, value] of Object.entries(data)) {
    if (value === 'NaN') data[key] = undefined;
    else if (Array.isArray(value)) data[key] = value.join(',');
  }
  return data;
}

export function extractListResponseData(responseData: any): { rows: any[]; total: number } {
  const source = responseData ?? {};
  const rows = Array.isArray(source)
    ? source
    : source.data ?? source.Data ?? source.rows ?? source.items ?? [];
  const total = source.total ?? source.Count ?? source.count ?? rows.length;
  return { rows, total };
}

export function extractSharedFilterParams(
  params: Record<string, any>,
  sharedFilterFields: string[] | undefined
): Record<string, any> {
  const sharedSet = new Set(sharedFilterFields || []);
  const preserved: Record<string, any> = {};
  sharedSet.forEach(k => {
    if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
      preserved[k] = params[k];
    }
  });
  return preserved;
}

export function computeDefaultHiddenFields(
  columns: any[],
  columnPresets: ColumnPresetItem[],
  fallbackHiddenFields: Iterable<string>
): Set<string> {
  const preset = columnPresets[0];
  if (!preset) return new Set(fallbackHiddenFields);
  const fields = new Set(preset.fields);
  return new Set(columns.map(column => column.field || column.prop).filter(field => !fields.has(field)));
}

export function resolveListErrorMessage(error: any): string {
  return error?.response?.data?.msg || error?.message || '请检查网络后重试';
}
