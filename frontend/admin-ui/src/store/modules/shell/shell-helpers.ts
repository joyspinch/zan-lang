type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface ShellContextOption {
  label: string;
  value: string;
  meta?: UnknownRecord;
}

export interface ShellContextSwitcherConfig {
  paramName: string;
  label?: string;
  defaultValue?: string;
  options?: ShellContextOption[];
  optionsUrl?: string;
}

export interface ShellBlockingCodeRule {
  title?: string;
  description?: string;
  actionText?: string;
  actionUrl?: string;
  recheckUrl?: string;
  recheckText?: string;
}

export interface ShellExternalAuthAgentConfig {
  enabled: boolean;
  url: string;
  title?: string;
  usernameLabel?: string;
  usernamePlaceholder?: string;
  passwordLabel?: string;
  passwordPlaceholder?: string;
}

export interface ShellExternalAuthMockConfig {
  enabled: boolean;
  url: string;
  title?: string;
  nickLabel?: string;
  defaultNick?: string;
  autoOnPrimary?: boolean;
  allowExpiredTest?: boolean;
  expiredLabel?: string;
}

export interface ShellExternalAuthConfig {
  enabled: boolean;
  provider?: string;
  modeLabel?: string;
  primaryButtonText?: string;
  authorizeEndpoint?: string;
  authorizeUrl?: string;
  exchangeUrl?: string;
  autoRedirect?: boolean;
  mockMode?: boolean;
  containerBridges?: string[];
  qianniuLoginUrl?: string;
  qianniuAppxBridge?: boolean;
  qianniuHint?: boolean;
  agentLogin?: ShellExternalAuthAgentConfig;
  mockQuickLogin?: ShellExternalAuthMockConfig;
}

export interface ShellTaskStreamConfig {
  streamUrl?: string;
  cancelUrl?: string;
  retryUrl?: string;
  rollbackUrl?: string;
}

export interface ActiveBlockingState {
  code: string;
  title: string;
  description: string;
  actionText?: string;
  actionUrl?: string;
  recheckUrl?: string;
  recheckText?: string;
}

export interface ShellTenantSwitcherOption {
  value: number;
  label: string;
  code?: string;
}

export interface ShellTenantSwitcherConfig {
  label?: string;
  switchUrl: string;
  exitUrl: string;
  currentId: number;
  options: ShellTenantSwitcherOption[];
}

export interface ShellNotifyConfig {
  pagePath?: string;
  unreadUrl: string;
  streamUrl?: string;
  readUrl?: string;
}

export interface ShellHeaderBadge {
  id?: string;
  text: string;
  type?: 'default' | 'info' | 'success' | 'warning' | 'error';
  route?: string;
  hideOnMobile?: boolean;
}

export function sanitizeMetaText(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  return trimmed === '{{NAME}}' ? '' : trimmed;
}

export function resolveDisplayBrand(
  tenantId: number,
  isPlatformHost: boolean,
  siteTitle: string,
  companyName: string
): string {
  if ((tenantId > 0 || !isPlatformHost) && companyName) return companyName;
  const st = siteTitle.trim();
  if (st && st !== '{{NAME}}') return st;
  return companyName || '';
}

export function normalizeContextOptions(raw: unknown): ShellContextOption[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.data)
      ? raw.data
      : isRecord(raw) && Array.isArray(raw.items)
        ? raw.items
        : [];
  const options: ShellContextOption[] = [];
  for (const item of list) {
    if (typeof item === 'string' || typeof item === 'number') {
      options.push({ label: String(item), value: String(item) });
      continue;
    }
    if (!isRecord(item)) continue;
    const value = String(item.value ?? item.code ?? item.id ?? '').trim();
    const label = String(item.label ?? item.name ?? item.title ?? value).trim();
    if (!value) continue;
    options.push({ label, value, meta: item });
  }
  return options;
}

export function resolvePreferredContextValue(
  options: ShellContextOption[],
  saved: string,
  defaultValue?: string
): string {
  return (
    (saved && options.some(o => o.value === saved) ? saved : '') ||
    (defaultValue && options.some(o => o.value === defaultValue) ? defaultValue : '') ||
    options[0]?.value ||
    defaultValue ||
    ''
  );
}

export function normalizeHeaderBadges(raw: unknown): ShellHeaderBadge[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is UnknownRecord => isRecord(b) && Boolean(String(b.text || '').trim()))
    .map(b => ({
      id: b.id ? String(b.id) : undefined,
      text: String(b.text).trim(),
      type: (b.type as ShellHeaderBadge['type']) || 'info',
      route: b.route ? String(b.route).trim() : undefined,
      hideOnMobile: Boolean(b.hideOnMobile)
    }));
}

export function normalizeNotifyConfig(raw: unknown): ShellNotifyConfig | null {
  if (!isRecord(raw) || !raw.unreadUrl) return null;
  return {
    pagePath: String(raw.pagePath || '').trim() || undefined,
    unreadUrl: String(raw.unreadUrl || '').trim(),
    streamUrl: String(raw.streamUrl || '').trim() || undefined,
    readUrl: String(raw.readUrl || '').trim() || undefined
  };
}

export function normalizeExternalAuthConfig(raw: unknown): ShellExternalAuthConfig | null {
  if (!isRecord(raw) || !raw.enabled) return null;
  return {
    enabled: Boolean(raw.enabled),
    provider: String(raw.provider || '').trim() || undefined,
    modeLabel: String(raw.modeLabel || '').trim() || undefined,
    primaryButtonText: String(raw.primaryButtonText || '').trim() || undefined,
    authorizeEndpoint: String(raw.authorizeEndpoint || '').trim() || undefined,
    authorizeUrl: String(raw.authorizeUrl || '').trim() || undefined,
    exchangeUrl: String(raw.exchangeUrl || '').trim() || undefined,
    autoRedirect: Boolean(raw.autoRedirect),
    mockMode: Boolean(raw.mockMode),
    containerBridges: Array.isArray(raw.containerBridges)
      ? raw.containerBridges.map(s => String(s).trim()).filter(Boolean)
      : undefined,
    qianniuLoginUrl: String(raw.qianniuLoginUrl || '').trim() || undefined,
    qianniuAppxBridge: Boolean(raw.qianniuAppxBridge),
    qianniuHint: Boolean(raw.qianniuHint),
    agentLogin: isRecord(raw.agentLogin) ? (raw.agentLogin as unknown as ShellExternalAuthAgentConfig) : undefined,
    mockQuickLogin: isRecord(raw.mockQuickLogin)
      ? (raw.mockQuickLogin as unknown as ShellExternalAuthMockConfig)
      : undefined
  };
}

export function normalizeTenantSwitcherConfig(raw: unknown, fallbackTenantId = 0): ShellTenantSwitcherConfig | null {
  if (!isRecord(raw) || !Array.isArray(raw.options) || raw.options.length === 0) return null;
  return {
    label: String(raw.label || '管理视角'),
    switchUrl: String(raw.switchUrl || '').trim(),
    exitUrl: String(raw.exitUrl || '').trim(),
    currentId: Number(raw.currentId ?? fallbackTenantId ?? 0),
    options: raw.options.map(opt => {
      const rec = isRecord(opt) ? opt : {};
      return {
        value: Number(rec.value ?? 0),
        label: String(rec.label ?? ''),
        code: rec.code ? String(rec.code) : undefined
      };
    })
  };
}

export function buildActiveBlockingState(
  code: string,
  rule: ShellBlockingCodeRule | undefined,
  fallbackMessage?: string,
  payload?: UnknownRecord
): ActiveBlockingState | null {
  const key = String(code || '').trim();
  if (!key || !rule) return null;
  return {
    code: key,
    title: String(payload?.title || rule.title || '访问受限'),
    description: String(fallbackMessage || payload?.msg || rule.description || '当前账号状态受限，请处理后重试。'),
    actionText: String(payload?.actionText || rule.actionText || '').trim() || undefined,
    actionUrl: String(payload?.actionUrl || payload?.renewUrl || rule.actionUrl || '').trim() || undefined,
    recheckUrl: String(payload?.recheckUrl || rule.recheckUrl || '').trim() || undefined,
    recheckText: String(payload?.recheckText || rule.recheckText || '').trim() || undefined
  };
}
