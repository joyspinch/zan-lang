import type { ZanFormData, ZanFormField, ZanFormSchema } from '@/components/zan-grid/forms/engine';
import type { FormConfig } from '@/typings/form';
import { cloneFormValue, normalizeFieldValue } from './schema-adapter';

type RowRecord = Record<string, unknown>;

export function hasSectionFields(schema: ZanFormSchema): boolean {
  if (schema.sections?.some(section => section.fields?.length)) return true;
  if (schema.tabs?.some(tab => tab.sections?.some(section => section.fields?.length))) return true;
  return false;
}

export function isSuccessfulResponse(result: unknown): boolean {
  return Boolean(result && typeof result === 'object' && !('error' in result && (result as { error?: unknown }).error));
}

export function interpolateArgsTemplate(template: string, row: RowRecord = {}): string {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function parseArgsTemplate(template: unknown, row: RowRecord = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = String(template || '').trim();
  if (!raw) return out;
  const resolved = interpolateArgsTemplate(raw, row).trim();
  if (!resolved) return out;
  new URLSearchParams(resolved).forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

export function extractSelectedRowIds(rows: readonly RowRecord[], innerKey: string): string[] {
  return rows
    .map(row => row?.id ?? row?.ID ?? row?.Id ?? row?.[innerKey])
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(v => String(v));
}

export function collectInitialVisibleValues(
  schema: ZanFormSchema,
  formConfig: FormConfig,
  chooseRow: readonly RowRecord[],
  action: unknown
): ZanFormData {
  const initialValues: ZanFormData = {};
  const firstRow: RowRecord = chooseRow?.[0] || {};
  const isSingleEdit = String(action || '').toLowerCase() === 'edit' && chooseRow.length <= 1;

  if (schema.sections?.length || schema.tabs?.length) {
    const collectFields = (sections: ZanFormSchema['sections'] = []) => {
      sections.forEach(section => {
        (section.fields || []).forEach((field: ZanFormField) => {
          if (!field?.field || field.component === 'divider') return;

          if (isSingleEdit && firstRow[field.field] !== undefined) {
            initialValues[field.field] = firstRow[field.field];
            return;
          }

          if (field.defaultValue !== undefined) {
            initialValues[field.field] = cloneFormValue(field.defaultValue);
          }
        });
      });
    };

    collectFields(schema.sections);
    (schema.tabs || []).forEach(tab => collectFields(tab.sections));
    return initialValues;
  }

  (formConfig.formItems || []).forEach(item => {
    if (item.component === 'divider' || !item.field || item.show === false) return;

    if (isSingleEdit && firstRow[item.field] !== undefined) {
      initialValues[item.field] = normalizeFieldValue(item, firstRow[item.field]);
      return;
    }

    if (item.defaultValue !== undefined) {
      initialValues[item.field] = normalizeFieldValue(item, item.defaultValue);
    }
  });

  return initialValues;
}

export function buildInitialSubmitBase(params: {
  contextParams: RowRecord;
  propParams: RowRecord;
  presetPayload: RowRecord;
  templateArgs: Record<string, string>;
  data: RowRecord;
  chooseRow: readonly RowRecord[];
  innerKey: string;
}): RowRecord {
  const { contextParams, propParams, presetPayload, templateArgs, data, chooseRow, innerKey } = params;
  const selectedRow = chooseRow?.[0];
  const isEditAction = String(data?.Action || '').toLowerCase() === 'edit';
  const hasCustomEdit = Boolean(data?.editUrl || data?.EditUrl);
  const selectedIds = extractSelectedRowIds(chooseRow, innerKey);

  return {
    ...contextParams,
    ...propParams,
    ...presetPayload,
    ...templateArgs,
    ...((isEditAction || hasCustomEdit || data?.needRow) && selectedRow?.id !== undefined
      ? { id: selectedRow.id }
      : {}),
    ...(selectedIds.length > 0 && !isEditAction && !hasCustomEdit ? { ids: selectedIds.join(',') } : {}),
    data
  };
}
