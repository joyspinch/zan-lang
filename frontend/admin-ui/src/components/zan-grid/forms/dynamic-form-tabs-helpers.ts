type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export interface PresetAction {
  label: string;
  values: UnknownRecord;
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
  formItems: UnknownRecord[];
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

export function normalizeSummaryCards(conf: UnknownRecord | null | undefined): SummaryCard[] {
  if (Array.isArray(conf?.summary)) return conf.summary as SummaryCard[];
  if (Array.isArray(conf?.Summary)) return conf.Summary as SummaryCard[];
  return [];
}

export function normalizeFormTabs(
  conf: UnknownRecord | null | undefined,
  fallbackTitle: string,
  defaultSubmitUrl: string
): FormTabSpec[] {
  const rawTabs = Array.isArray(conf?.tabs)
    ? conf.tabs
    : Array.isArray(conf?.Tabs)
      ? conf.Tabs
      : [];
  if (rawTabs.length > 0) {
    return rawTabs.map((rawTab, idx: number) => {
      const t = toRecord(rawTab);
      return {
        key: String(t.key || t.label || `tab-${idx}`),
        label: String(t.label || t.key || `分组 ${idx + 1}`),
        description: t.description ? String(t.description) : undefined,
        submitUrl: t.submitUrl ? String(t.submitUrl) : undefined,
        submitLabel: t.submitLabel ? String(t.submitLabel) : '保存',
        hideSubmit: Boolean(t.hideSubmit),
        resetAfterSubmit: Boolean(t.resetAfterSubmit),
        presets: Array.isArray(t.presets) ? (t.presets as PresetAction[]) : [],
        actions: Array.isArray(t.actions) ? (t.actions as ExtraAction[]) : [],
        formItems: Array.isArray(t.formItems)
          ? (t.formItems as UnknownRecord[])
          : Array.isArray(t.FormItems)
            ? (t.FormItems as UnknownRecord[])
            : []
      };
    });
  }
  const flatItems = Array.isArray(conf?.formItems)
    ? (conf.formItems as UnknownRecord[])
    : Array.isArray(conf?.FormItems)
      ? (conf.FormItems as UnknownRecord[])
      : [];
  return [
    {
      key: 'default',
      label: fallbackTitle,
      submitUrl: defaultSubmitUrl,
      submitLabel: String(conf?.submitLabel || '保存'),
      hideSubmit: Boolean(conf?.hideSubmit),
      resetAfterSubmit: Boolean(conf?.resetAfterSubmit),
      presets: Array.isArray(conf?.presets) ? (conf.presets as PresetAction[]) : [],
      actions: Array.isArray(conf?.actions) ? (conf.actions as ExtraAction[]) : [],
      formItems: flatItems
    }
  ];
}

export function formatSubmitDetail(data: unknown): string {
  if (data && typeof data === 'object' && Object.keys(data as UnknownRecord).length > 0) {
    return JSON.stringify(data, null, 2);
  }
  return '';
}
