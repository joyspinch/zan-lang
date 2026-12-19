import type { ZanFormData, ZanFormField, ZanFormRule, ZanFormSchema } from '../schema/types';
import { getActiveSchemaFields, isFieldRequired } from './dynamic';

export type ValidationLocale = 'en' | 'zh-CN';

export interface ZanFormValidationError {
  field: string;
  label: string;
  message: string;
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (typeof value === 'number' && Number.isNaN(value)) ||
    (Array.isArray(value) && value.length === 0)
  );
}

function measureValue(value: unknown): number {
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) return value.length;
  return String(value).length;
}

function getRules(field: ZanFormField, data: ZanFormData): ZanFormRule[] {
  const rules = field.rules ? [...field.rules] : [];
  if (isFieldRequired(field, data) && !rules.some(rule => rule.required)) {
    rules.unshift({ required: true });
  }
  return rules;
}

function measureLabel(label: string, value: unknown) {
  if (typeof value === 'number') return label;
  return label + (Array.isArray(value) ? '的选项数' : '长度');
}

export function validateField(
  field: ZanFormField, value: unknown, data: ZanFormData = {}, locale: ValidationLocale = 'en'
): ZanFormValidationError[] {
  const zh = locale === 'zh-CN';
  if (field.component === 'divider') {
    return [];
  }

  const errors: ZanFormValidationError[] = [];

  for (const rule of getRules(field, data)) {
    if (rule.required && isEmpty(value)) {
      errors.push({
        field: field.field,
        label: field.label,
        message: rule.message || (zh ? `${field.label}不能为空` : `${field.label} is required`)
      });
      continue;
    }

    if (isEmpty(value)) continue;

    if (typeof rule.min === 'number' && Number.isFinite(rule.min)) {
      const measured = measureValue(value);
      if (measured < rule.min) {
        errors.push({
          field: field.field,
          label: field.label,
          message: rule.message || (zh ? `${measureLabel(field.label, value)}不能小于 ${rule.min}` : `${field.label} must be at least ${rule.min}`)
        });
      }
    }

    if (typeof rule.max === 'number' && Number.isFinite(rule.max)) {
      const measured = measureValue(value);
      if (measured > rule.max) {
        errors.push({
          field: field.field,
          label: field.label,
          message: rule.message || (zh ? `${measureLabel(field.label, value)}不能大于 ${rule.max}` : `${field.label} must be at most ${rule.max}`)
        });
      }
    }

    if (rule.pattern) {
      let regexp: RegExp;
      try {
        regexp = new RegExp(rule.pattern);
      } catch {
        errors.push({
          field: field.field,
          label: field.label,
          message: rule.message || (zh ? `${field.label}的校验规则无效` : `${field.label} pattern is invalid`)
        });
        continue;
      }
      if (!regexp.test(String(value))) {
        errors.push({
          field: field.field,
          label: field.label,
          message: rule.message || (zh ? `${field.label}格式不正确` : `${field.label} format is invalid`)
        });
      }
    }
  }

  return errors;
}

export function validateForm(schema: ZanFormSchema, data: ZanFormData, locale?: ValidationLocale): ZanFormValidationError[] {
  return getActiveSchemaFields(schema, data)
    .flatMap(field => validateField(field, data[field.field], data, locale));
}
