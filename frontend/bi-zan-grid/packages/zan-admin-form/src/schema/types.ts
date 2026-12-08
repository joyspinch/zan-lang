import type { Component } from 'vue';

export type ZanFormPrimitive = string | number | boolean | null;
export type ZanFormValue = ZanFormPrimitive | ZanFormPrimitive[] | Record<string, unknown>;
export type ZanFormData = Record<string, unknown>;

export type ZanFormComponentType =
  | 'text'
  | 'input'
  | 'textarea'
  | 'input-number'
  | 'select'
  | 'radio-group'
  | 'checkbox-group'
  | 'switch'
  | 'date'
  | 'time'
  | 'divider'
  | 'custom';

export interface ZanFormOption {
  label: string;
  value: ZanFormPrimitive;
  disabled?: boolean;
  children?: ZanFormOption[];
  fields?: ZanFormField[];
  sections?: ZanFormSection[];
}

export interface ZanFormCondition {
  field: string;
  equals?: ZanFormValue;
  notEquals?: ZanFormValue;
  in?: ZanFormValue[];
  notIn?: ZanFormValue[];
  exists?: boolean;
}

export type ZanFormConditions = ZanFormCondition | ZanFormCondition[];

export interface ZanFormRule {
  required?: boolean;
  message?: string;
  min?: number;
  max?: number;
  pattern?: string;
}

export interface ZanFormField {
  field: string;
  label: string;
  component: ZanFormComponentType;
  span?: number;
  defaultValue?: ZanFormValue;
  placeholder?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
  readonly?: boolean;
  visibleWhen?: ZanFormConditions;
  disabledWhen?: ZanFormConditions;
  readonlyWhen?: ZanFormConditions;
  requiredWhen?: ZanFormConditions;
  rules?: ZanFormRule[];
  options?: ZanFormOption[];
  props?: Record<string, unknown>;
  customType?: string;
  children?: ZanFormBranch[];
}

export interface ZanFormBranch {
  when?: ZanFormCondition | ZanFormCondition[];
  values?: ZanFormPrimitive[];
  fields?: ZanFormField[];
  sections?: ZanFormSection[];
}

export interface ZanFormSection {
  id?: string;
  title?: string;
  description?: string;
  columns?: number;
  fields: ZanFormField[];
}

export interface ZanFormTab {
  id: string;
  label: string;
  sections: ZanFormSection[];
}

export interface ZanFormLayout {
  labelWidth?: number;
  labelPlacement?: 'left' | 'top';
  columns?: number;
}

export interface ZanFormSubmitMap {
  [payloadField: string]: string;
}

export interface ZanFormSubmitSchema {
  map?: ZanFormSubmitMap;
  includeFormData?: boolean;
  includeContext?: boolean;
}

export interface ZanFormSchema {
  title?: string;
  description?: string;
  width?: string;
  layout?: ZanFormLayout;
  sections?: ZanFormSection[];
  tabs?: ZanFormTab[];
  submit?: ZanFormSubmitSchema;
}

export interface ZanFormSubmitResult {
  values: ZanFormData;
  payload: ZanFormData;
}

export interface ZanFormCustomComponentContext {
  field: ZanFormField;
  modelValue: unknown;
  formData: ZanFormData;
  disabled: boolean;
  readonly: boolean;
}

export type ZanFormCustomComponentRegistry = Record<string, Component>;
