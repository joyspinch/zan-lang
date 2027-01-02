import type { ZanFormSchema, ZanFormSection } from '@/components/zan-grid/forms/engine';

export interface FormItem {
  /** 字段名 */
  field: string;
  /** 标签 */
  label: string;
  /** 组件类型 */
  component: FormComponentType;
  /** 栅格占位 */
  span?: number;
  /** 是否必填 */
  required?: boolean;
  /** 占位符 */
  placeholder?: string;
  /** 组件属性 */
  props?: Record<string, unknown>;
  /** 选项数据（保持向后兼容） */
  options?: SelectOption[];
  /** 数据源配置 */
  dataSource?: DataSourceConfig;
  /** 字典选项数据 */
  dictOptions?: DictOption[];
  /** 字典验证信息 */
  dictValidation?: DictValidation;
  /** 验证规则 */
  rules?: FormRule[];
  /** 是否禁用 */
  disabled?: boolean;
  /** 是否只读 */
  readonly?: boolean;
  /** 默认值 */
  defaultValue?: unknown;
  /** 显示条件 */
  show?: boolean | string | ((formData: Record<string, unknown>) => boolean);
  /** 新版 schema 显示条件 */
  visibleWhen?: unknown;
  /** 新版 schema 禁用条件 */
  disabledWhen?: unknown;
  /** 新版 schema 只读条件 */
  readonlyWhen?: unknown;
  /** 新版 schema 必填条件 */
  requiredWhen?: unknown;
  /** 自定义组件类型 */
  customType?: string;
  /** 联动配置 */
  linkage?: FormLinkage;
  /** CSS类名 */
  className?: string;
  /** 内联样式 */
  style?: string;
  /** 是否为容器组件（如 Card、Collapse） */
  isContainer?: boolean;
  /** 容器内的子组件 */
  children?: FormItem[];
}

export interface FormRule {
  /** 是否必填 */
  required?: boolean;
  /** 错误信息 */
  message?: string;
  /** 触发方式 */
  trigger?: string | string[];
  /** 最小长度 */
  min?: number;
  /** 最大长度 */
  max?: number;
  /** 正则表达式 */
  pattern?: string | RegExp;
  /** 数据类型 */
  type?:
    | 'string'
    | 'number'
    | 'boolean'
    | 'method'
    | 'regexp'
    | 'integer'
    | 'float'
    | 'array'
    | 'object'
    | 'enum'
    | 'date'
    | 'url'
    | 'hex'
    | 'email';
  /** 自定义验证函数 */
  validator?: (rule: unknown, value: unknown) => boolean | Error | Promise<void>;
}

export interface SelectOption {
  label: string;
  value: unknown;
  key?: string | number;
  title?: string;
  content?: string;
  disabled?: boolean;
  children?: SelectOption[];
}

/** 数据源配置 */
export interface DataSourceConfig {
  /** 数据源类型 */
  type: 'manual' | 'dict';
  /** 字典键名（当type为dict时使用） */
  dictKey?: string;
  /** 字典名称（当type为dict时使用） */
  dictName?: string;
  /** 手动配置的选项（当type为manual时使用） */
  manualOptions?: SelectOption[];
  /** 字典选项数据（当type为dict时使用） */
  dictOptions?: DictOption[];
  /** 字典数据刷新间隔（毫秒） */
  refreshInterval?: number;
}

/** 字典选项 */
export interface DictOption {
  label: string;
  value: string | number;
  type?: 'success' | 'error' | 'warning' | 'info' | 'default';
  disabled?: boolean;
}

/** 字典验证信息 */
export interface DictValidation {
  /** 是否有效 */
  isValid: boolean;
  /** 错误信息 */
  error?: string;
  /** 最后验证时间 */
  lastValidated?: Date;
}

/** 字典错误类型 */
export enum DictErrorType {
  DICT_NOT_FOUND = 'DICT_NOT_FOUND',
  DICT_LOAD_FAILED = 'DICT_LOAD_FAILED',
  DICT_INVALID_FORMAT = 'DICT_INVALID_FORMAT',
  DICT_EMPTY = 'DICT_EMPTY',
  NETWORK_ERROR = 'NETWORK_ERROR'
}

/** 字典错误信息 */
export interface DictError {
  type: DictErrorType;
  message: string;
  dictKey?: string;
  details?: unknown;
}

/** 字典元数据 */
export interface DictMetadata {
  key: string;
  name: string;
  description?: string;
  itemCount: number;
  lastUpdated: Date;
  isActive: boolean;
  supportedComponents: string[];
}

export interface FormLinkage {
  /** 依赖字段 */
  dependsOn: string[];
  /** 联动类型 */
  type: 'options' | 'show' | 'disabled' | 'required';
  /** 联动配置 */
  config: Record<string, unknown>;
}

export interface ButtonConfig {
  /** 按钮标识 */
  key: string;
  /** 按钮文本 */
  label: string;
  /** 按钮类型 */
  type?: 'primary' | 'default' | 'success' | 'warning' | 'error';
  /** 是否加载中 */
  loading?: boolean;
  /** 操作类型 */
  action?: string;
  /** 是否显示 */
  show?: boolean;
}

export interface FormConfig {
  /** 表单标题 */
  title: string;
  /** 弹窗宽度 */
  width?: string;
  /** 弹窗高度 */
  height?: string;
  /** 标签宽度 */
  labelWidth?: number;
  /** 表单尺寸 */
  size?: 'small' | 'medium' | 'large';
  /** 标签位置 */
  labelPlacement?: 'left' | 'top';
  /** 表单项配置 */
  formItems: FormItem[];
  /** 新版 zan-admin-form schema */
  schema?: Partial<ZanFormSchema> & Record<string, unknown>;
  /** 新版 schema sections */
  sections?: ZanFormSection[];
  /** 新版 schema tabs */
  tabs?: ZanFormSchema['tabs'];
  /** 新版 schema submit */
  submit?: ZanFormSchema['submit'];
  /** 表单描述 */
  description?: string;
  /** 全局验证规则 */
  rules?: Record<string, FormRule[]>;
  /** 按钮配置 */
  buttons?: ButtonConfig[];
  /** 表单布局 */
  layout?: 'grid' | 'flex';
  /** 栅格列数 */
  cols?: number;
  /** 是否显示操作按钮 */
  showActions?: boolean;
}

export interface FormConfigRequest {
  /** 操作类型 */
  action: FormAction;
  /** 表名 */
  tableName: string;
  /** 表单ID */
  formId?: string;
  /** 数据 */
  data?: Record<string, unknown>;
  /** 额外参数 */
  params?: Record<string, unknown>;
}

export interface FormConfigResponse {
  code: number;
  message: string;
  data: FormConfig;
}

export interface FormSubmitRequest {
  /** 操作类型 */
  action: FormAction;
  /** 表名 */
  tableName: string;
  /** 表单ID */
  formId?: string;
  /** 表单数据 */
  data: Record<string, unknown>;
  /** 额外参数 */
  params?: Record<string, unknown>;
}

export interface FormSubmitResponse {
  code: number;
  message: string;
  data?: unknown;
}

export type FormAction = 'add' | 'edit' | 'view' | 'delete' | 'custom';

export type FormComponentType =
  | 'input'
  | 'input-number'
  | 'textarea'
  | 'password'
  | 'select'
  | 'tree-select'
  | 'cascader'
  | 'date-picker'
  | 'time-picker'
  | 'datetime-picker'
  | 'switch'
  | 'radio-group'
  | 'checkbox-group'
  | 'upload'
  | 'color-picker'
  | 'rate'
  | 'slider'
  | 'transfer'
  | 'auto-complete'
  | 'mention'
  | 'dynamic-tags'
  | 'tree'
  | 'divider'
  | 'text'
  | 'button'
  | 'alert'
  | 'tag'
  | 'progress'
  | 'card'
  | 'collapse'
  | 'collapse-item'
  | 'carousel'
  | 'custom';

export interface FormModalProps {
  /** 是否显示 */
  show: boolean;
  /** 表单配置 */
  config: FormConfig;
  /** 表单数据 */
  data?: Record<string, unknown>;
  /** 是否加载中 */
  loading?: boolean;
  /** 是否只读模式 */
  readonly?: boolean;
}

export interface FormModalEmits {
  'update:show': [show: boolean];
  submit: [data: Record<string, unknown>];
  cancel: [];
  'button-click': [button: ButtonConfig, data: Record<string, unknown>];
}
