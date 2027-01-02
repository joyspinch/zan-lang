import type {
  ZanFormBranch,
  ZanFormData,
  ZanFormField,
  ZanFormPrimitive,
  ZanFormSchema,
  ZanFormSection
} from '../schema/types';
import { getSchemaSections } from '../schema/normalize';
import { isVisible, matchesConditions } from './condition';
import { deepEqual } from './equal';

function toValueList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === '') return [];
  return [value];
}

function isOptionActive(optionValue: ZanFormPrimitive, fieldValue: unknown): boolean {
  return toValueList(fieldValue).some(value => deepEqual(value, optionValue));
}

function isBranchActive(branch: ZanFormBranch, field: ZanFormField, values: ZanFormData): boolean {
  if (branch.when && !isVisible(branch.when, values)) return false;
  if (!branch.values?.length) return Boolean(branch.when);
  const fieldValue = values[field.field];
  return branch.values.some(value => isOptionActive(value, fieldValue));
}

function sectionFromFields(id: string, fields: ZanFormField[]): ZanFormSection {
  return {
    id,
    fields
  };
}

export function getActiveNestedSections(field: ZanFormField, values: ZanFormData): ZanFormSection[] {
  const sections: ZanFormSection[] = [];
  const fieldValue = values[field.field];

  for (const option of field.options || []) {
    if (!isOptionActive(option.value, fieldValue)) continue;

    if (option.fields?.length) {
      sections.push(sectionFromFields(`${field.field}:${String(option.value)}:fields`, option.fields));
    }

    if (option.sections?.length) {
      sections.push(...option.sections);
    }
  }

  for (const branch of field.children || []) {
    if (!isBranchActive(branch, field, values)) continue;

    if (branch.fields?.length) {
      sections.push(sectionFromFields(`${field.field}:branch:fields`, branch.fields));
    }

    if (branch.sections?.length) {
      sections.push(...branch.sections);
    }
  }

  return sections;
}

export function getActiveSectionFields(section: ZanFormSection, values: ZanFormData): ZanFormField[] {
  return section.fields.flatMap(field => {
    if (!isVisible(field.visibleWhen, values)) return [];

    return [
      field,
      ...getActiveNestedSections(field, values).flatMap(item => getActiveSectionFields(item, values))
    ];
  });
}

export function getActiveSchemaFields(schema: ZanFormSchema, values: ZanFormData): ZanFormField[] {
  return getSchemaSections(schema).flatMap(section => getActiveSectionFields(section, values));
}

export function isFieldDisabled(field: ZanFormField, values: ZanFormData): boolean {
  return Boolean(field.disabled || (field.disabledWhen && matchesConditions(field.disabledWhen, values)));
}

export function isFieldReadonly(field: ZanFormField, values: ZanFormData): boolean {
  return Boolean(field.readonly || (field.readonlyWhen && matchesConditions(field.readonlyWhen, values)));
}

export function isFieldRequired(field: ZanFormField, values: ZanFormData): boolean {
  return Boolean(field.required || field.rules?.some(rule => rule.required) || (field.requiredWhen && matchesConditions(field.requiredWhen, values)));
}
