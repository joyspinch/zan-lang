import type { ColumnPresetItem } from '../../protocol/protocol-normalizer';

type UnknownRecord = Record<string, unknown>;

interface ColumnLike {
  field?: string;
  prop?: string;
}

interface ListResponseShape {
  data?: UnknownRecord[];
  Data?: UnknownRecord[];
  rows?: UnknownRecord[];
  items?: UnknownRecord[];
  total?: number;
  Count?: number;
  count?: number;
}

interface ErrorLike {
  message?: string;
  response?: {
    data?: {
      msg?: string;
    };
  };
}

export function buildListRequestParams(
  contextParams: UnknownRecord,
  page: number,
  pageSize: number,
  params: UnknownRecord,
  tableParams: UnknownRecord
): UnknownRecord {
  const data: UnknownRecord = {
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

export function extractListResponseData(responseData: unknown): { rows: UnknownRecord[]; total: number } {
  if (Array.isArray(responseData)) {
    const rows = responseData as UnknownRecord[];
    return { rows, total: rows.length };
  }
  const source = (responseData && typeof responseData === 'object' ? responseData : {}) as ListResponseShape;
  const rows = source.data ?? source.Data ?? source.rows ?? source.items ?? [];
  const total = source.total ?? source.Count ?? source.count ?? rows.length;
  return { rows, total };
}

export function extractSharedFilterParams(
  params: UnknownRecord,
  sharedFilterFields: string[] | undefined
): UnknownRecord {
  const sharedSet = new Set(sharedFilterFields || []);
  const preserved: UnknownRecord = {};
  sharedSet.forEach(k => {
    if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
      preserved[k] = params[k];
    }
  });
  return preserved;
}

export function computeDefaultHiddenFields(
  columns: readonly ColumnLike[],
  columnPresets: ColumnPresetItem[],
  fallbackHiddenFields: Iterable<string>
): Set<string> {
  const preset = columnPresets[0];
  if (!preset) return new Set(fallbackHiddenFields);
  const fields = new Set(preset.fields);
  return new Set(
    columns
      .map(column => column.field || column.prop || '')
      .filter(field => Boolean(field) && !fields.has(field))
  );
}

export function resolveListErrorMessage(error: unknown): string {
  const err = error as ErrorLike | null | undefined;
  return err?.response?.data?.msg || err?.message || '请检查网络后重试';
}
