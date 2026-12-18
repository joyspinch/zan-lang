import type { ZanFormBranch, ZanFormField, ZanFormOption, ZanFormSchema, ZanFormSection, ZanFormTab } from './types';

const DEFAULT_COLUMNS = 24;

export function getSchemaSections(schema: ZanFormSchema): ZanFormSection[] {
  if (schema.tabs?.length) {
    return schema.tabs.flatMap(tab => tab.sections || []);
  }

  return schema.sections || [];
}

export function getSchemaFields(schema: ZanFormSchema): ZanFormField[] {
  return getSchemaSections(schema).flatMap(section => getSectionFields(section));
}

function getSectionFields(section: ZanFormSection): ZanFormField[] {
  return (section.fields || []).flatMap(field => [
    field,
    ...getFieldNestedSections(field).flatMap(item => getSectionFields(item))
  ]);
}

export function normalizeSection(section: ZanFormSection, schema: ZanFormSchema): ZanFormSection {
  return {
    ...section,
    columns: section.columns || schema.layout?.columns || DEFAULT_COLUMNS,
    fields: (section.fields || []).map(field => normalizeField(field, schema))
  };
}

export function normalizeTab(tab: ZanFormTab, schema: ZanFormSchema): ZanFormTab {
  return {
    ...tab,
    sections: (tab.sections || []).map(section => normalizeSection(section, schema))
  };
}

function normalizeOption(option: ZanFormOption, schema: ZanFormSchema): ZanFormOption {
  return {
    ...option,
    children: option.children?.map(item => normalizeOption(item, schema)),
    fields: option.fields?.map(field => normalizeField(field, schema)),
    sections: option.sections?.map(section => normalizeSection(section, schema))
  };
}

function normalizeBranch(branch: ZanFormBranch, schema: ZanFormSchema): ZanFormBranch {
  return {
    ...branch,
    fields: branch.fields?.map(field => normalizeField(field, schema)),
    sections: branch.sections?.map(section => normalizeSection(section, schema))
  };
}

export function normalizeField(field: ZanFormField, schema: ZanFormSchema = {}): ZanFormField {
  return {
    span: DEFAULT_COLUMNS,
    ...field,
    rules: field.rules || (field.required ? [{ required: true }] : []),
    options: field.options?.map(option => normalizeOption(option, schema)),
    children: field.children?.map(branch => normalizeBranch(branch, schema))
  };
}

export function getFieldNestedSections(field: ZanFormField): ZanFormSection[] {
  const sections: ZanFormSection[] = [];

  for (const option of field.options || []) {
    if (option.fields?.length) {
      sections.push({
        id: `${field.field}:${String(option.value)}:fields`,
        fields: option.fields
      });
    }
    if (option.sections?.length) sections.push(...option.sections);
  }

  for (const branch of field.children || []) {
    if (branch.fields?.length) {
      sections.push({
        id: `${field.field}:branch:fields`,
        fields: branch.fields
      });
    }
    if (branch.sections?.length) sections.push(...branch.sections);
  }

  return sections;
}

export function normalizeSchema(schema: ZanFormSchema): ZanFormSchema {
  return {
    ...schema,
    layout: {
      labelWidth: 96,
      columns: DEFAULT_COLUMNS,
      ...schema.layout
    },
    sections: schema.sections?.map(section => normalizeSection(section, schema)),
    tabs: schema.tabs?.map(tab => normalizeTab(tab, schema))
  };
}
