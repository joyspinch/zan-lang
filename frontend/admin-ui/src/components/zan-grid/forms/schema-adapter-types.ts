import type { ZanFormField, ZanFormSchema } from '@/components/zan-grid/forms/engine';
import type { DataSourceConfig, FormConfig, FormItem, FormRule, SelectOption } from '@/typings/form';

export type LegacyFormItem = Omit<FormItem, 'children'> & {
  Dict?: string;
  dict?: string;
  Field?: string;
  Label?: string;
  Component?: string;
  Span?: number | string;
  Required?: boolean;
  Disabled?: boolean;
  Readonly?: boolean;
  Placeholder?: string;
  DefaultValue?: unknown;
  Props?: Record<string, unknown>;
  Rules?: FormRule[];
  Options?: SelectOption[];
  DataSource?: DataSourceConfig;
  Show?: boolean | string | ((formData: Record<string, unknown>) => boolean);
  VisibleWhen?: ZanFormField['visibleWhen'];
  DisabledWhen?: ZanFormField['disabledWhen'];
  ReadonlyWhen?: ZanFormField['readonlyWhen'];
  RequiredWhen?: ZanFormField['requiredWhen'];
  OptionsWhen?: Array<{ when: ZanFormField['visibleWhen']; options: SelectOption[] }>;
  optionsWhen?: Array<{ when: ZanFormField['visibleWhen']; options: SelectOption[] }>;
  PropsWhen?: Array<{
    when: ZanFormField['visibleWhen'];
    props?: Record<string, unknown>;
    label?: string;
    placeholder?: string;
    help?: string;
  }>;
  propsWhen?: Array<{
    when: ZanFormField['visibleWhen'];
    props?: Record<string, unknown>;
    label?: string;
    placeholder?: string;
    help?: string;
  }>;
  CustomType?: string;
  Help?: string;
  help?: string;
  Children?: ZanFormField['children'];
  children?: ZanFormField['children'] | FormItem[];
};

export type LegacyFormConfig = Partial<FormConfig> & {
  Title?: string;
  Width?: string;
  Height?: string;
  LabelWidth?: number | string;
  Size?: 'small' | 'medium' | 'large';
  LabelPlacement?: 'left' | 'top';
  FormItems?: LegacyFormItem[];
  Cols?: number | string;
  Schema?: ZanFormSchema;
  schema?: ZanFormSchema;
  Sections?: ZanFormSchema['sections'];
  sections?: ZanFormSchema['sections'];
  Tabs?: ZanFormSchema['tabs'];
  tabs?: ZanFormSchema['tabs'];
  Submit?: ZanFormSchema['submit'];
  submit?: ZanFormSchema['submit'];
  Description?: string;
  description?: string;
};

export const SYSTEM_FIELD_NAMES = new Set([
  'createat',
  'updateat',
  'deleteat',
  'lastloginat',
  'lastlogintime',
  'loginnum',
  'sort',
  'sortno',
  'orderno'
]);
