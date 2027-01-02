import type { ZanFormData, ZanFormField, ZanFormSchema, ZanFormSection } from '@/components/zan-grid/forms/engine';
import type { FormConfig, FormItem } from '@/typings/form';
import { matchesConditionRules, type ConditionRule } from '../protocol/protocol-normalizer';
import {
  SYSTEM_FIELD_NAMES,
  buildZanFormFields,
  cloneFormValue,
  normalizeLegacyFormItem,
  type LegacyFormItem
} from './schema-adapter';

type UnknownRecord = Record<string, unknown>;

interface DynamicBranchNode extends UnknownRecord {
  fields?: DynamicFieldNode[];
  sections?: DynamicBranchNode[];
}

interface DynamicOptionRule {
  when?: ConditionRule | ConditionRule[] | null;
  options?: UnknownRecord[];
}

interface DynamicPropsRule {
  when?: ConditionRule | ConditionRule[] | null;
  props?: UnknownRecord;
  label?: unknown;
  placeholder?: unknown;
  help?: unknown;
}

interface DynamicFieldNode extends UnknownRecord {
  field: string;
  label?: string;
  component?: string;
  placeholder?: string;
  help?: string;
  required?: boolean;
  options?: DynamicBranchNode[];
  children?: DynamicBranchNode[];
  optionsWhen?: DynamicOptionRule[];
  propsWhen?: DynamicPropsRule[];
  props?: UnknownRecord;
}

export interface BatchRowsMeta {
  outputField: string;
  targetField: string;
  idField: string;
  entries: Array<{ rowId: unknown; targetFormField: string; sourceFormField: string }>;
}

export function collectAllSchemaFields(schema: ZanFormSchema, includeConditionalOptions = false): DynamicFieldNode[] {
  const out: DynamicFieldNode[] = [];
  const walkFields = (fields?: DynamicFieldNode[]) => {
    if (!Array.isArray(fields)) return;
    fields.forEach(f => {
      out.push(f);
      const visitBranch = (branch?: DynamicBranchNode) => {
        walkFields(branch?.fields);
        branch?.sections?.forEach(section => walkFields(section.fields));
      };
      f?.options?.forEach(visitBranch);
      f?.children?.forEach(visitBranch);
      if (includeConditionalOptions && Array.isArray(f?.optionsWhen)) {
        for (const rule of f.optionsWhen) {
          if (Array.isArray(rule?.options)) (rule.options as DynamicBranchNode[]).forEach(visitBranch);
        }
      }
    });
  };
  (schema.sections || []).forEach(sec => walkFields(sec.fields as unknown as DynamicFieldNode[]));
  (schema.tabs || []).forEach(tab =>
    (tab.sections || []).forEach(sec => walkFields(sec.fields as unknown as DynamicFieldNode[]))
  );
  return out;
}

export function hasCountPlaceholder(schema: ZanFormSchema): boolean {
  const sectionHasPlaceholder = (section: ZanFormSection) =>
    (typeof section?.title === 'string' && section.title.includes('{count}')) ||
    (section?.fields || []).some(field => typeof field?.label === 'string' && field.label.includes('{count}'));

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
  const decorateFields = (fields: ZanFormField[]): ZanFormField[] =>
    fields.map(field => {
      const nextField = cloneFormValue(field) || ({} as ZanFormField);
      if (typeof nextField.label === 'string') {
        nextField.label = replaceCountLabel(nextField.label) ?? nextField.label;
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
  rows: UnknownRecord[],
  defaultIdField = 'id'
): { schema: ZanFormSchema; metas: BatchRowsMeta[] } {
  const metas: BatchRowsMeta[] = [];

  const expandSectionFields = (fields: ZanFormField[] = []): ZanFormField[] => {
    const out: ZanFormField[] = [];
    fields.forEach((rawField, fieldIdx) => {
      const field = rawField as unknown as DynamicFieldNode;
      const comp = String(field?.component || '').trim().toLowerCase();
      if (comp !== 'batch-rows' || rows.length === 0) {
        out.push(rawField);
        return;
      }

      const cfg: UnknownRecord = field.props && typeof field.props === 'object' ? field.props : {};
      const outputField = String(field.field || 'rows');
      const idField = String(cfg.idField || defaultIdField || 'id');
      const sourceField = String(cfg.sourceField || 'name');
      const sourceLabel = String(cfg.sourceLabel || '当前值');
      const targetField = String(cfg.targetField || sourceField);
      const targetLabel = String(cfg.targetLabel || field.label || '新值');
      const targetComponent = String(cfg.targetComponent || 'input');
      const targetProps: UnknownRecord =
        cfg.targetProps && typeof cfg.targetProps === 'object' ? (cfg.targetProps as UnknownRecord) : {};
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
          } as unknown as ZanFormField,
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
          } as unknown as ZanFormField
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

export function resolveFallbackComponent(column: UnknownRecord | null | undefined): string {
  const type = normalizeColumnToken(column?.component || column?.Component || column?.type || column?.Type);
  if (['number', 'int', 'integer', 'float', 'double', 'decimal', 'input-number'].includes(type)) return 'input-number';
  if (['dict', 'select', 'dropdown'].includes(type)) return 'select';
  if (['switch', 'boolean', 'bool'].includes(type)) return 'switch';
  if (['date', 'datepicker', 'date-picker'].includes(type)) return 'date-picker';
  if (['datetime', 'datetimepicker', 'datetime-picker'].includes(type)) return 'datetime-picker';
  if (type === 'textarea') return 'textarea';
  return 'input';
}

export function shouldSkipFallbackColumn(column: UnknownRecord | null | undefined, index: number): boolean {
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
  columns: UnknownRecord[],
  base: { title?: string; width?: string; height?: string; labelWidth?: number; size?: FormConfig['size'] }
): FormConfig {
  const fallbackItems: FormItem[] = (columns || [])
    .filter((column, index) => !shouldSkipFallbackColumn(column, index))
    .map(column => {
      const field = String(column.field || column.prop || '').trim();
      const label = String(column.headerName || column.label || field).trim();
      const component = resolveFallbackComponent(column) as FormItem['component'];
      const colContext =
        column.context && typeof column.context === 'object' ? (column.context as UnknownRecord) : null;
      const rawDictKey = colContext?.dict || column.DictKey || column.dictKey;
      const dictKey = rawDictKey ? String(rawDictKey) : undefined;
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
  baseSubmitData: UnknownRecord,
  values: ZanFormData,
  schema: ZanFormSchema,
  batchRowsMetas: BatchRowsMeta[],
  options: { joinTopLevelArrays?: boolean; activeValues?: ZanFormData } = {}
): UnknownRecord {
  const submitData = cloneFormValue(baseSubmitData);
  const fields = collectAllSchemaFields(schema, true);
  // An edit response can contain old branch values. Keep metadata and explicit submit mappings.
  if (options.activeValues) {
    for (const field of fields) {
      if (field.field && !Object.prototype.hasOwnProperty.call(options.activeValues, field.field)) {
        delete submitData[field.field];
      }
    }
  }
  Object.assign(submitData, cloneFormValue(values));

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
    fields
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

// Keep unchanged arrays and fields stable for the renderer, including large option lists.
function mapChanged<T>(list: T[] | undefined, transform: (item: T) => T) {
  if (!list?.length) return list;
  let result: T[] | undefined;
  for (let i = 0; i < list.length; i++) {
    const next = transform(list[i]);
    if (next === list[i]) continue;
    result ??= list.slice();
    result[i] = next;
  }
  return result ?? list;
}

export function applyDynamicFieldRules(schema: ZanFormSchema, values: UnknownRecord): ZanFormSchema {
  function patchBranch<T extends DynamicBranchNode>(branch: T): T {
    if (!branch) return branch;
    const fields = mapChanged(branch.fields, patchField);
    const sections = mapChanged(branch.sections, patchBranch);
    if (fields === branch.fields && sections === branch.sections) return branch;
    return { ...branch, ...(fields && { fields }), ...(sections && { sections }) };
  }

  function patchField(field: DynamicFieldNode): DynamicFieldNode {
    if (!field) return field;
    let options = field.options;
    if (Array.isArray(field.optionsWhen)) {
      const matched = field.optionsWhen.find(rule => matchesConditionRules(values, rule?.when));
      if (Array.isArray(matched?.options)) {
        options = matched.options.map(option => ({
          ...option,
          label: String(option?.label ?? option?.Label ?? option?.name ?? option?.value ?? option?.Value ?? ''),
          value: option?.value ?? option?.Value ?? '',
          disabled: Boolean(option?.disabled)
        }));
      }
    }
    options = mapChanged(options, patchBranch);
    const children = mapChanged(field.children, patchBranch);
    let next = field;
    if (options !== field.options || children !== field.children) next = { ...field, options, children };
    if (Array.isArray(field.propsWhen)) {
      for (const rule of field.propsWhen) {
        if (!rule || !matchesConditionRules(values, rule.when)) continue;
        if (next === field) next = { ...field };
        if (rule.props && typeof rule.props === 'object') next.props = { ...next.props, ...rule.props };
        if (rule.label !== undefined) next.label = String(rule.label);
        if (rule.placeholder !== undefined) next.placeholder = String(rule.placeholder);
        if (rule.help !== undefined) next.help = String(rule.help);
      }
    }
    return next;
  }

  const sections = mapChanged(schema.sections as unknown as DynamicBranchNode[], patchBranch) as unknown as ZanFormSchema['sections'];
  const tabs = mapChanged(schema.tabs as unknown as DynamicBranchNode[], patchBranch) as unknown as ZanFormSchema['tabs'];
  if (sections === schema.sections && tabs === schema.tabs) return schema;
  return { ...schema, sections, tabs };
}
