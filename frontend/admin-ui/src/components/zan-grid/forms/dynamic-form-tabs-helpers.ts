export interface PresetAction {
  label: string;
  values: Record<string, any>;
  link?: string;
}

export interface ExtraAction {
  label: string;
  url: string;
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  promptField?: string;
  promptLabel?: string;
  promptPlaceholder?: string;
  confirm?: string;
}

export interface FormTabSpec {
  key: string;
  label: string;
  description?: string;
  submitUrl?: string;
  submitLabel?: string;
  hideSubmit?: boolean;
  resetAfterSubmit?: boolean;
  presets?: PresetAction[];
  actions?: ExtraAction[];
  formItems: any[];
}

export interface SummaryCard {
  label: string;
  value: string;
  tone?: string;
}

export function mapToneTagType(tone?: string): 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error' {
  if (tone === 'success' || tone === 'ok') return 'success';
  if (tone === 'warning' || tone === 'warn') return 'warning';
  if (tone === 'danger' || tone === 'error') return 'error';
  if (tone === 'info' || tone === 'primary') return 'info';
  return 'default';
}

export function normalizeSummaryCards(conf: Record<string, any> | null | undefined): SummaryCard[] {
  if (Array.isArray(conf?.summary)) return conf.summary;
  if (Array.isArray(conf?.Summary)) return conf.Summary;
  return [];
}

export function normalizeFormTabs(
  conf: Record<string, any> | null | undefined,
  fallbackTitle: string,
  defaultSubmitUrl: string
): FormTabSpec[] {
  const rawTabs = Array.isArray(conf?.tabs)
    ? conf.tabs
    : Array.isArray(conf?.Tabs)
      ? conf.Tabs
      : [];
  if (rawTabs.length > 0) {
    return rawTabs.map((t: any, idx: number) => ({
      key: String(t.key || t.label || `tab-${idx}`),
      label: String(t.label || t.key || `分组 ${idx + 1}`),
      description: t.description ? String(t.description) : undefined,
      submitUrl: t.submitUrl ? String(t.submitUrl) : undefined,
      submitLabel: t.submitLabel ? String(t.submitLabel) : '保存',
      hideSubmit: Boolean(t.hideSubmit),
      resetAfterSubmit: Boolean(t.resetAfterSubmit),
      presets: Array.isArray(t.presets) ? t.presets : [],
      actions: Array.isArray(t.actions) ? t.actions : [],
      formItems: Array.isArray(t.formItems) ? t.formItems : Array.isArray(t.FormItems) ? t.FormItems : []
    }));
  }
  const flatItems = Array.isArray(conf?.formItems)
    ? conf.formItems
    : Array.isArray(conf?.FormItems)
      ? conf.FormItems
      : [];
  return [
    {
      key: 'default',
      label: fallbackTitle,
      submitUrl: defaultSubmitUrl,
      submitLabel: String(conf?.submitLabel || '保存'),
      hideSubmit: Boolean(conf?.hideSubmit),
      resetAfterSubmit: Boolean(conf?.resetAfterSubmit),
      presets: Array.isArray(conf?.presets) ? conf.presets : [],
      actions: Array.isArray(conf?.actions) ? conf.actions : [],
      formItems: flatItems
    }
  ];
}

export function formatSubmitDetail(data: unknown): string {
  if (data && typeof data === 'object' && Object.keys(data as Record<string, any>).length > 0) {
    return JSON.stringify(data, null, 2);
  }
  return '';
}
