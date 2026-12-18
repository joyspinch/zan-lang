import type { ZanFormData, ZanFormSchema } from 'zan-admin-form/naive';
import type { FormConfig, FormItem } from '@/typings/form';
import { matchesConditionRules } from '../protocol-normalizer';
import {
  SYSTEM_FIELD_NAMES,
  buildZanFormFields,
  cloneFormValue,
  normalizeLegacyFormItem,
  type LegacyFormItem
} from './schema-adapter';

export interface BatchRowsMeta {
  outputField: string;
  targetField: string;
  idField: string;
  entries: Array<{ rowId: any; targetFormField: string; sourceFormField: string }>;
}

export function collectAllSchemaFields(schema: ZanFormSchema): any[] {
  const out: any[] = [];
  const walkFields = (fields?: any[]) => {
    if (!Array.isArray(fields)) return;
    fields.forEach(f => {
      out.push(f);
      (f?.options || []).forEach((opt: any) => {
        walkFields(opt?.fields);
        (opt?.sections || []).forEach((sec: any) => walkFields(sec?.fields));
      });
      (f?.children || []).forEach((br: any) => {
        walkFields(br?.fields);
        (br?.sections || []).forEach((sec: any) => walkFields(sec?.fields));
      });
    });
  };
  (schema.sections || []).forEach(sec => walkFields(sec.fields));
  (schema.tabs || []).forEach(tab => (tab.sections || []).forEach(sec => walkFields(sec.fields)));
  return out;
}

export function hasCountPlaceholder(schema: ZanFormSchema): boolean {
  const sectionHasPlaceholder = (section: any) =>
    (typeof section?.title === 'string' && section.title.includes('{count}')) ||
    (section?.fields || []).some((field: any) => typeof field?.label === 'string' && field.label.includes('{count}'));

  if (schema.sections?.some(sectionHasPlaceholder)) return true;
  if (schema.tabs?.some(tab => (tab.sections || []).some(sectionHasPlaceholder))) return true;
  return false;
}

export function decorateSchemaLabels(schema: ZanFormSchema, selectedCount: number): ZanFormSchema {
  if (!hasCountPlaceholder(schema)) {
    return schema;
  }

  const nextSchema = cloneFormValue(schema) || { sections: [] };
  const countStr = String(selectedCount);
  const replaceCountLabel = (label?: string) => {
    if (typeof label !== 'string' || !label.includes('{count}')) return label;
    return label.replaceAll('{count}', countStr);
  };
  const decorateFields = (fields: any[]) =>
    fields.map(field => {
      const nextField = cloneFormValue(field) || {};
      if (typeof nextField.label === 'string') {
        nextField.label = replaceCountLabel(nextField.label);
      }
      return nextField;
    });

  if (nextSchema.sections?.length) {
    nextSchema.sections = nextSchema.sections.map(section => ({
      ...section,
      title: replaceCountLabel(section.title),
      fields: decorateFields(section.fields || [])
    }));
  }

  if (nextSchema.tabs?.length) {
    nextSchema.tabs = nextSchema.tabs.map(tab => ({
      ...tab,
      sections: (tab.sections || []).map(section => ({
        ...section,
        title: replaceCountLabel(section.title),
        fields: decorateFields(section.fields || [])
      }))
    }));
  }

  return nextSchema;
}

/**
 * Expands `component === 'batch-rows'` fields into paired read-only source + editable target fields.
 */
export function expandBatchRowsSchema(
  schema: ZanFormSchema,
  rows: any[],
  defaultIdField = 'id'
): { schema: ZanFormSchema; metas: BatchRowsMeta[] } {
  const metas: BatchRowsMeta[] = [];

  const expandSectionFields = (fields: any[] = []) => {
    const out: any[] = [];
    fields.forEach((field: any, fieldIdx: number) => {
      const comp = String(field?.component || '').trim().toLowerCase();
      if (comp !== 'batch-rows' || rows.length === 0) {
        out.push(field);
        return;
      }

      const cfg = (field.props || {}) as Record<string, any>;
      const outputField = String(field.field || 'rows');
      const idField = String(cfg.idField || defaultIdField || 'id');
      const sourceField = String(cfg.sourceField || 'name');
      const sourceLabel = String(cfg.sourceLabel || '当前值');
      const targetField = String(cfg.targetField || sourceField);
      const targetLabel = String(cfg.targetLabel || field.label || '新值');
      const targetComponent = String(cfg.targetComponent || 'input');
      const targetProps = (cfg.targetProps && typeof cfg.targetProps === 'object' ? cfg.targetProps : {}) as Record<string, any>;
      const required = cfg.required !== false && field.required !== false;
      const placeholder = String(cfg.placeholder || field.placeholder || `请输入${targetLabel}`);

      const entries: BatchRowsMeta['entries'] = [];
      rows.forEach((row, rowIdx) => {
        const sourceFormField = `__batch_src_${fieldIdx}_${rowIdx}`;
        const targetFormField = `__batch_dst_${fieldIdx}_${rowIdx}`;
        const currentVal = row?.[sourceField] ?? row?.name ?? row?.title ?? row?.[idField] ?? '';
        const defaultTarget = cfg.copySourceAsDefault !== false ? currentVal : cfg.defaultValue ?? '';
        entries.push({
          rowId: row?.[idField] ?? row?.id ?? rowIdx,
          sourceFormField,
          targetFormField
        });

        out.push(
          {
            field: sourceFormField,
            label: `${sourceLabel} #${rowIdx + 1}`,
            component: 'input',
            span: 12,
            defaultValue: currentVal === null || currentVal === undefined ? '' : String(currentVal),
            disabled: true
          },
          {
            field: targetFormField,
            label: targetLabel,
            component: targetComponent,
            span: 12,
            defaultValue: defaultTarget,
            required,
            placeholder,
            options: field.options || cfg.options,
            props: targetProps
          }
        );
      });

      metas.push({ outputField, targetField, idField, entries });
    });
    return out;
  };

  const nextSchema = cloneFormValue(schema) || { sections: [] };
  if (nextSchema.sections?.length) {
    nextSchema.sections = nextSchema.sections.map(section => ({
      ...section,
      fields: expandSectionFields(section.fields || [])
    }));
  }
  if (nextSchema.tabs?.length) {
    nextSchema.tabs = nextSchema.tabs.map(tab => ({
      ...tab,
      sections: (tab.sections || []).map(section => ({
        ...section,
        fields: expandSectionFields(section.fields || [])
      }))
    }));
  }

  return { schema: nextSchema, metas };
}

function normalizeColumnToken(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

export function resolveFallbackComponent(column: any): string {
  const type = normalizeColumnToken(column?.component || column?.Component || column?.type || column?.Type);
  if (['number', 'int', 'integer', 'float', 'double', 'decimal', 'input-number'].includes(type)) return 'input-number';
  if (['dict', 'select', 'dropdown'].includes(type)) return 'select';
  if (['switch', 'boolean', 'bool'].includes(type)) return 'switch';
  if (['date', 'datepicker', 'date-picker'].includes(type)) return 'date-picker';
  if (['datetime', 'datetimepicker', 'datetime-picker'].includes(type)) return 'datetime-picker';
  if (type === 'textarea') return 'textarea';
  return 'input';
}

export function shouldSkipFallbackColumn(column: any, index: number): boolean {
  const field = String(column?.field || column?.prop || '').trim();
  const header = String(column?.headerName || column?.label || field).trim();
  const type = normalizeColumnToken(column?.component || column?.Component || column?.type || column?.Type);
  const normalizedField = field.toLowerCase();

  if (!field) return true;
  if (['button', 'image', 'icon'].includes(type)) return true;
  if (SYSTEM_FIELD_NAMES.has(normalizedField)) return true;
  if (index === 0 && normalizedField.includes('id') && ['number', 'int', 'integer'].includes(type)) return true;
  if (header.includes('创建时间') || header.includes('更新时间') || header.includes('登录次数')) return true;
  return false;
}

export function buildFallbackFormConfig(
  columns: any[],
  base: { title?: string; width?: string; height?: string; labelWidth?: number; size?: FormConfig['size'] }
): FormConfig {
  const fallbackItems: FormItem[] = (columns || [])
    .filter((column, index) => !shouldSkipFallbackColumn(column, index))
    .map((column: any) => {
      const field = String(column.field || column.prop || '').trim();
      const label = String(column.headerName || column.label || field).trim();
      const component = resolveFallbackComponent(column) as FormItem['component'];
      const dictKey = column.context?.dict || column.DictKey || column.dictKey;
      const isSelectLike = ['select', 'tree-select', 'cascader'].includes(component);

      const item: LegacyFormItem = {
        field,
        label,
        component,
        span: 12,
        placeholder:
          component === 'switch'
            ? ''
            : `${isSelectLike || component.includes('date') ? '请选择' : '请输入'}${label}`,
        props: component === 'textarea' ? { rows: 3, type: 'textarea' } : {}
      };

      if (component === 'select' && dictKey) {
        item.dataSource = { type: 'dict', dictKey };
        item.dict = dictKey;
      }

      return normalizeLegacyFormItem(item);
    });

  return {
    title: base.title || '',
    formItems: fallbackItems,
    width: base.width || '600px',
    height: base.height,
    labelWidth: base.labelWidth || 100,
    size: base.size || 'medium',
    cols: 24
  };
}

export function buildLegacySchema(config: FormConfig, fallbackTitle?: string): ZanFormSchema {
  return {
    title: config.title || fallbackTitle,
    width: config.width,
    layout: {
      labelWidth: config.labelWidth || 100,
      columns: config.cols || 24
    },
    sections: [
      {
        id: 'main',
        columns: config.cols || 24,
        fields: buildZanFormFields(config.formItems || [])
      }
    ],
    submit: config.submit
  };
}

export function normalizeFormSubmitData(
  baseSubmitData: Record<string, any>,
  values: ZanFormData,
  schema: ZanFormSchema,
  batchRowsMetas: BatchRowsMeta[],
  options: { joinTopLevelArrays?: boolean } = { joinTopLevelArrays: true }
): Record<string, any> {
  const submitData: Record<string, any> = {
    ...cloneFormValue(baseSubmitData),
    ...cloneFormValue(values)
  };

  if (batchRowsMetas.length > 0) {
    batchRowsMetas.forEach(meta => {
      submitData[meta.outputField] = meta.entries.map(entry => ({
        [meta.idField]: entry.rowId,
        [meta.targetField]: submitData[entry.targetFormField]
      }));
      meta.entries.forEach(entry => {
        delete submitData[entry.sourceFormField];
        delete submitData[entry.targetFormField];
      });
    });
  }

  const customFieldKeys = new Set(
    collectAllSchemaFields(schema)
      .filter(f => f?.component === 'custom' || f?.props?.joinArray === false)
      .map(f => String(f.field))
  );

  Object.keys(submitData).forEach(key => {
    if (key.startsWith('__divider_')) {
      delete submitData[key];
      return;
    }

    const val = submitData[key];
    const isPrimitiveArray =
      Array.isArray(val) && val.every(item => item === null || (typeof item !== 'object' && !Array.isArray(item)));
    if (
      options.joinTopLevelArrays !== false &&
      isPrimitiveArray &&
      !customFieldKeys.has(key) &&
      !batchRowsMetas.some(meta => meta.outputField === key)
    ) {
      submitData[key] = val.join(',');
    }
  });

  return submitData;
}

export function applyDynamicFieldRules(schema: ZanFormSchema, values: Record<string, any>): ZanFormSchema {
  const fields = collectAllSchemaFields(schema);
  const hasDynamicRules = fields.some(
    (f: any) => (Array.isArray(f?.optionsWhen) && f.optionsWhen.length > 0) || (Array.isArray(f?.propsWhen) && f.propsWhen.length > 0)
  );
  if (!hasDynamicRules) return schema;

  const nextSchema = cloneFormValue(schema) || { sections: [] };

  const patchFields = (list?: any[]): any[] => {
    if (!Array.isArray(list)) return [];
    return list.map(rawField => {
      if (!rawField || typeof rawField !== 'object') return rawField;
      let field = { ...rawField };

      const optionsWhen = Array.isArray(field.optionsWhen) ? field.optionsWhen : [];
      if (optionsWhen.length > 0) {
        const matchedOpt = optionsWhen.find((rule: any) => matchesConditionRules(values, rule?.when));
        if (matchedOpt && Array.isArray(matchedOpt.options)) {
          field.options = matchedOpt.options.map((opt: any) => ({
            label: String(opt?.label ?? opt?.Label ?? opt?.name ?? opt?.value ?? ''),
            value: opt?.value ?? opt?.Value ?? '',
            disabled: Boolean(opt?.disabled),
            fields: opt?.fields,
            sections: opt?.sections
          }));
        }
      }

      const propsWhen = Array.isArray(field.propsWhen) ? field.propsWhen : [];
      if (propsWhen.length > 0) {
        propsWhen.forEach((rule: any) => {
          if (!matchesConditionRules(values, rule?.when)) return;
          if (rule.props && typeof rule.props === 'object') {
            field.props = { ...(field.props || {}), ...rule.props };
          }
          if (rule.label !== undefined) field.label = String(rule.label);
          if (rule.placeholder !== undefined) field.placeholder = String(rule.placeholder);
          if (rule.help !== undefined) field.help = String(rule.help);
        });
      }

      if (Array.isArray(field.options)) {
        field.options = field.options.map((opt: any) => ({
          ...opt,
          ...(Array.isArray(opt?.fields) ? { fields: patchFields(opt.fields) } : {}),
          ...(Array.isArray(opt?.sections)
            ? { sections: opt.sections.map((sec: any) => ({ ...sec, fields: patchFields(sec.fields) })) }
            : {})
        }));
      }
      if (Array.isArray(field.children)) {
        field.children = field.children.map((br: any) => ({
          ...br,
          ...(Array.isArray(br?.fields) ? { fields: patchFields(br.fields) } : {}),
          ...(Array.isArray(br?.sections)
            ? { sections: br.sections.map((sec: any) => ({ ...sec, fields: patchFields(sec.fields) })) }
            : {})
        }));
      }

      return field;
    });
  };

  if (nextSchema.sections?.length) {
    nextSchema.sections = nextSchema.sections.map(sec => ({
      ...sec,
      fields: patchFields(sec.fields)
    }));
  }
  if (nextSchema.tabs?.length) {
    nextSchema.tabs = nextSchema.tabs.map(tab => ({
      ...tab,
      sections: (tab.sections || []).map(sec => ({
        ...sec,
        fields: patchFields(sec.fields)
      }))
    }));
  }

  return nextSchema;
}

