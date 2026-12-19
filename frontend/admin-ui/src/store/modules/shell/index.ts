import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { getShellMetaAsync } from '@/service/api/common';
import { joinAppBaseUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { setToken } from '@/store/modules/auth/shared';
import { useTabStore } from '@/store/modules/tab';
import { removeScopedLocalStorageItem } from '@/utils/account';

export interface ShellContextOption {
  label: string;
  value: string;
  meta?: Record<string, any>;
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

const CONTEXT_STORAGE_PREFIX = 'zan_shell_ctx_';

export const useShellStore = defineStore('shell', () => {
  const loaded = ref(false);
  const protocolVersion = ref('1.1');
  const siteTitle = ref('');
  const loginSubtitle = ref('');
  const footerText = ref('');
  const profilePath = ref('');
  const profileLabel = ref('');
  const headerBadges = ref<ShellHeaderBadge[]>([]);
  const notifyConfig = ref<ShellNotifyConfig | null>(null);
  const globalSearchUrl = ref('');
  const capabilities = ref<Record<string, boolean>>({});
  const contextSwitcher = ref<ShellContextSwitcherConfig | null>(null);
  const contextOptions = ref<ShellContextOption[]>([]);
  const contextValue = ref('');
  const contextRevision = ref(0);
  const blockingCodes = ref<Record<string, ShellBlockingCodeRule>>({});
  const activeBlocking = ref<ActiveBlockingState | null>(null);
  const blockingRechecking = ref(false);
  const externalAuth = ref<ShellExternalAuthConfig | null>(null);
  const taskStreamConfig = ref<ShellTaskStreamConfig>({});
  const multiTenant = ref(false);
  const tenantId = ref(0);
  const companyCode = ref('');
  const companyName = ref('');
  const isPlatformHost = ref(false);
  const isImpersonating = ref(false);
  const impersonationExitUrl = ref('');
  const allowCompanyOverride = ref(false);
  const tenantSwitcher = ref<ShellTenantSwitcherConfig | null>(null);
  const impersonateBusy = ref(false);
  const extraMeta = ref<Record<string, any>>({});

  const contextParams = computed<Record<string, string>>(() => {
    const cfg = contextSwitcher.value;
    if (!cfg?.paramName || !contextValue.value) return {};
    return { [cfg.paramName]: contextValue.value };
  });

  const activeContextOption = computed<ShellContextOption | null>(
    () => contextOptions.value.find(opt => opt.value === contextValue.value) || null
  );

  const displayBrand = computed(() => {
    if ((tenantId.value > 0 || !isPlatformHost.value) && companyName.value) return companyName.value;
    const st = siteTitle.value.trim();
    if (st && st !== '{{NAME}}') return st;
    return companyName.value || '';
  });

  function setContextValue(nextValue: string) {
    const normalized = String(nextValue ?? '').trim();
    if (normalized === contextValue.value) return;
    contextValue.value = normalized;
    const paramName = contextSwitcher.value?.paramName;
    if (paramName) {
      try {
        window.localStorage.setItem(`${CONTEXT_STORAGE_PREFIX}${paramName}`, normalized);
      } catch {
        // ignore storage quota errors
      }
    }
    contextRevision.value += 1;
  }

  function normalizeOptions(raw: any): ShellContextOption[] {
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.items) ? raw.items : [];
    return list
      .map((item: any) => {
        if (typeof item === 'string' || typeof item === 'number') {
          return { label: String(item), value: String(item) };
        }
        const value = String(item?.value ?? item?.code ?? item?.id ?? '').trim();
        const label = String(item?.label ?? item?.name ?? item?.title ?? value).trim();
        if (!value) return null;
        return { label, value, meta: item };
      })
      .filter(Boolean) as ShellContextOption[];
  }

  async function loadContextOptions(cfg: ShellContextSwitcherConfig, revision: number) {
    let options = normalizeOptions(cfg.options);
    if (options.length === 0 && cfg.optionsUrl) {
      try {
        const res = await request<any>({ url: cfg.optionsUrl, method: 'get' });
        if (!res?.error) {
          options = normalizeOptions(res?.data);
        }
      } catch {
        // keep empty fallback
      }
    }
    if (revision !== metaRevision) return;
    contextOptions.value = options;

    let saved = '';
    try {
      saved = window.localStorage.getItem(`${CONTEXT_STORAGE_PREFIX}${cfg.paramName}`) || '';
    } catch {
      saved = '';
    }
    const preferred =
      (saved && options.some(o => o.value === saved) ? saved : '') ||
      (cfg.defaultValue && options.some(o => o.value === cfg.defaultValue) ? cfg.defaultValue : '') ||
      options[0]?.value ||
      cfg.defaultValue ||
      '';
    contextValue.value = preferred;
  }

  let metaRevision = 0;
  let initShellMetaPromise: Promise<void> | null = null;

  async function initShellMeta(force = false, companyOverride?: string) {
    if (loaded.value && !force && companyOverride === undefined) return;
    if (initShellMetaPromise && !force && companyOverride === undefined) return initShellMetaPromise;

    const urlCompany =
      companyOverride !== undefined
        ? String(companyOverride).trim()
        : new URLSearchParams(window.location.search).get('company')?.trim() || '';

    const revision = ++metaRevision;
    const run = (async () => {
      try {
        const res = await getShellMetaAsync(urlCompany || undefined);
        if (revision !== metaRevision || res?.error || !res?.data) return;
        const meta = res.data as Record<string, any>;
        protocolVersion.value = String(meta.protocolVersion || '1.1');
        const rawSiteTitle = String(meta.siteTitle || '').trim();
        siteTitle.value = rawSiteTitle === '{{NAME}}' ? '' : rawSiteTitle;
        loginSubtitle.value = String(meta.loginSubtitle || '').trim();
        const rawFooterText = String(meta.footerText || '').trim();
        footerText.value = rawFooterText === '{{NAME}}' ? '' : rawFooterText;
        profilePath.value = String(meta.profilePath || '').trim();
        profileLabel.value = String(meta.profileLabel || '').trim();
        headerBadges.value = Array.isArray(meta.headerBadges)
          ? meta.headerBadges
              .filter((b: any) => b && typeof b === 'object' && String(b.text || '').trim())
              .map((b: any) => ({
                id: b.id ? String(b.id) : undefined,
                text: String(b.text).trim(),
                type: b.type || 'info',
                route: b.route ? String(b.route).trim() : undefined,
                hideOnMobile: Boolean(b.hideOnMobile)
              }))
          : [];
        globalSearchUrl.value = String(meta.globalSearchUrl || '').trim();
        if (meta.notify && typeof meta.notify === 'object' && meta.notify.unreadUrl) {
          notifyConfig.value = {
            pagePath: String(meta.notify.pagePath || '').trim() || undefined,
            unreadUrl: String(meta.notify.unreadUrl || '').trim(),
            streamUrl: String(meta.notify.streamUrl || '').trim() || undefined,
            readUrl: String(meta.notify.readUrl || '').trim() || undefined
          };
        } else {
          notifyConfig.value = null;
        }
        capabilities.value = (meta.capabilities && typeof meta.capabilities === 'object') ? meta.capabilities : {};
        blockingCodes.value = (meta.blockingCodes && typeof meta.blockingCodes === 'object') ? meta.blockingCodes : {};
        taskStreamConfig.value = (meta.taskStream && typeof meta.taskStream === 'object') ? meta.taskStream : {};
        if (meta.externalAuth && typeof meta.externalAuth === 'object' && meta.externalAuth.enabled) {
          externalAuth.value = {
            enabled: Boolean(meta.externalAuth.enabled),
            provider: String(meta.externalAuth.provider || '').trim() || undefined,
            modeLabel: String(meta.externalAuth.modeLabel || '').trim() || undefined,
            primaryButtonText: String(meta.externalAuth.primaryButtonText || '').trim() || undefined,
            authorizeEndpoint: String(meta.externalAuth.authorizeEndpoint || '').trim() || undefined,
            authorizeUrl: String(meta.externalAuth.authorizeUrl || '').trim() || undefined,
            exchangeUrl: String(meta.externalAuth.exchangeUrl || '').trim() || undefined,
            autoRedirect: Boolean(meta.externalAuth.autoRedirect),
            mockMode: Boolean(meta.externalAuth.mockMode),
            containerBridges: Array.isArray(meta.externalAuth.containerBridges)
              ? meta.externalAuth.containerBridges.map((s: any) => String(s).trim()).filter(Boolean)
              : undefined,
            qianniuLoginUrl: String(meta.externalAuth.qianniuLoginUrl || '').trim() || undefined,
            qianniuAppxBridge: Boolean(meta.externalAuth.qianniuAppxBridge),
            qianniuHint: Boolean(meta.externalAuth.qianniuHint),
            agentLogin: meta.externalAuth.agentLogin && typeof meta.externalAuth.agentLogin === 'object'
              ? meta.externalAuth.agentLogin
              : undefined,
            mockQuickLogin: meta.externalAuth.mockQuickLogin && typeof meta.externalAuth.mockQuickLogin === 'object'
              ? meta.externalAuth.mockQuickLogin
              : undefined
          };
        } else {
          externalAuth.value = null;
        }
        extraMeta.value = meta;

        multiTenant.value = Boolean(capabilities.value.multiTenant || meta.isPlatformHost !== undefined || meta.tenantId !== undefined);
        tenantId.value = Number(meta.tenantId || 0);
        companyCode.value = String(meta.companyCode || '');
        companyName.value = String(meta.companyName || '');
        isPlatformHost.value = Boolean(meta.isPlatformHost);
        isImpersonating.value = Boolean(meta.isImpersonating);
        impersonationExitUrl.value = String(
          meta.impersonationExitUrl || meta.impersonation?.exitUrl || ''
        ).trim();
        allowCompanyOverride.value = Boolean(meta.allowCompanyOverride);

        const rawTs = meta.tenantSwitcher;
        if (rawTs && typeof rawTs === 'object' && Array.isArray(rawTs.options) && rawTs.options.length > 0) {
          tenantSwitcher.value = {
            label: String(rawTs.label || '管理视角'),
            switchUrl: String(rawTs.switchUrl || '').trim(),
            exitUrl: String(rawTs.exitUrl || '').trim(),
            currentId: Number(rawTs.currentId ?? tenantId.value ?? 0),
            options: rawTs.options.map((opt: any) => ({
              value: Number(opt?.value ?? 0),
              label: String(opt?.label ?? ''),
              code: opt?.code ? String(opt.code) : undefined
            }))
          };
        } else {
          tenantSwitcher.value = null;
        }

        if (meta.contextSwitcher && typeof meta.contextSwitcher === 'object' && meta.contextSwitcher.paramName) {
          contextSwitcher.value = meta.contextSwitcher as ShellContextSwitcherConfig;
          await loadContextOptions(contextSwitcher.value, revision);
        } else {
          contextSwitcher.value = null;
          contextOptions.value = [];
          contextValue.value = '';
        }
        if (revision === metaRevision) loaded.value = true;
      } catch {
        // non-fatal during startup
      }
    })();

    initShellMetaPromise = run;
    try {
      await run;
    } finally {
      if (initShellMetaPromise === run) initShellMetaPromise = null;
    }
  }

  function clearTenantSwitcher() {
    metaRevision += 1;
    initShellMetaPromise = null;
    loaded.value = false;
    tenantSwitcher.value = null;
    notifyConfig.value = null;
    globalSearchUrl.value = '';
    profileLabel.value = '';
    headerBadges.value = [];
    contextSwitcher.value = null;
    contextOptions.value = [];
    contextValue.value = '';
    isImpersonating.value = false;
    impersonationExitUrl.value = '';
  }

  function triggerBlockingCode(code: string, fallbackMessage?: string, payload?: Record<string, any>): boolean {
    const key = String(code || '').trim();
    if (!key) return false;
    const rule = blockingCodes.value[key];
    if (!rule) return false;
    activeBlocking.value = {
      code: key,
      title: String(payload?.title || rule.title || '访问受限'),
      description: String(fallbackMessage || payload?.msg || rule.description || '当前账号状态受限，请处理后重试。'),
      actionText: String(payload?.actionText || rule.actionText || '').trim() || undefined,
      actionUrl: String(payload?.actionUrl || payload?.renewUrl || rule.actionUrl || '').trim() || undefined,
      recheckUrl: String(payload?.recheckUrl || rule.recheckUrl || '').trim() || undefined,
      recheckText: String(payload?.recheckText || rule.recheckText || '').trim() || undefined
    };
    return true;
  }

  function clearBlocking() {
    activeBlocking.value = null;
  }

  async function recheckBlocking(): Promise<boolean> {
    const cur = activeBlocking.value;
    if (!cur?.recheckUrl || blockingRechecking.value) return false;
    blockingRechecking.value = true;
    try {
      const res = await request<Record<string, any>>({
        url: cur.recheckUrl,
        method: 'get'
      });
      if (res?.error) {
        const msg = (res.error as any)?.response?.data?.msg || res.error.message || '刷新状态失败';
        window.$message?.error(msg);
        return false;
      }
      const data = res?.data;
      const stillExpired =
        data?.shop?.subscribeStatus === 'expired' || data?.expired === true || data?.stillBlocked === true;
      if (stillExpired) {
        window.$message?.warning('当前订购或权限状态尚未恢复，请先前往处理后再刷新');
        return false;
      }
      clearBlocking();
      await initShellMeta(true, '');
      window.$message?.success('状态已刷新，现可正常操作');
      return true;
    } finally {
      blockingRechecking.value = false;
    }
  }

  async function applySessionSwitch(payload: Record<string, any>) {
    const nextToken = typeof payload?.token === 'string' ? payload.token.trim() : '';
    if (nextToken) {
      setToken(nextToken);
    }
    // Otherwise beforeunload writes the previous tenant's tabs back on redirect.
    useTabStore().resetTabs();
    try {
      removeScopedLocalStorageItem('globalTabs');
    } catch {
      // ignore storage errors
    }
    if (payload?.activeTenantId !== undefined) {
      const nextTid = Number(payload.activeTenantId || 0);
      tenantId.value = nextTid;
      isImpersonating.value = nextTid > 0;
      isPlatformHost.value = nextTid === 0;
    }
    if (payload?.companyName) {
      companyName.value = String(payload.companyName);
    }
    const rawRedirect = String(payload?.redirect || '/admin/dashboard').trim();
    const targetUrl =
      rawRedirect.startsWith('http://') || rawRedirect.startsWith('https://')
        ? rawRedirect
        : joinAppBaseUrl(rawRedirect);
    window.location.assign(targetUrl);
  }

  async function exitImpersonation() {
    const exitUrl = (impersonationExitUrl.value || tenantSwitcher.value?.exitUrl || '').trim();
    if (!exitUrl || impersonateBusy.value) return;
    impersonateBusy.value = true;
    try {
      const res = await request<Record<string, any>>({
        url: exitUrl,
        method: 'post'
      });
      if (!res?.error && res?.data && typeof res.data === 'object') {
        window.$message?.success('已退出代管，正在返回平台管理端');
        await applySessionSwitch(res.data);
      } else {
        const msg = (res?.error as any)?.response?.data?.msg || res?.error?.message || '退出代管失败';
        window.$message?.error(msg);
      }
    } finally {
      impersonateBusy.value = false;
    }
  }

  async function switchTenantPerspective(targetId: number) {
    const cfg = tenantSwitcher.value;
    if (!cfg || impersonateBusy.value) return;
    const nextId = Number(targetId || 0);
    if (nextId === Number(cfg.currentId ?? tenantId.value ?? 0)) return;
    if (nextId <= 0) {
      await exitImpersonation();
      return;
    }
    if (!cfg.switchUrl) return;
    impersonateBusy.value = true;
    try {
      const res = await request<Record<string, any>>({
        url: cfg.switchUrl,
        method: 'post',
        data: { id: nextId }
      });
      if (!res?.error && res?.data && typeof res.data === 'object') {
        const picked = cfg.options.find(opt => opt.value === nextId);
        window.$message?.success(`正在切入代管：${picked?.label || `企业 #${nextId}`}`);
        await applySessionSwitch(res.data);
      } else {
        const msg = (res?.error as any)?.response?.data?.msg || res?.error?.message || '切换企业代管视角失败';
        window.$message?.error(msg);
      }
    } finally {
      impersonateBusy.value = false;
    }
  }

  return {
    loaded,
    protocolVersion,
    siteTitle,
    loginSubtitle,
    footerText,
    profilePath,
    profileLabel,
    headerBadges,
    notifyConfig,
    globalSearchUrl,
    displayBrand,
    capabilities,
    contextSwitcher,
    contextOptions,
    contextValue,
    contextRevision,
    contextParams,
    activeContextOption,
    blockingCodes,
    activeBlocking,
    blockingRechecking,
    externalAuth,
    taskStreamConfig,
    multiTenant,
    tenantId,
    companyCode,
    companyName,
    isPlatformHost,
    isImpersonating,
    impersonationExitUrl,
    allowCompanyOverride,
    tenantSwitcher,
    impersonateBusy,
    extraMeta,
    initShellMeta,
    clearTenantSwitcher,
    setContextValue,
    triggerBlockingCode,
    clearBlocking,
    recheckBlocking,
    applySessionSwitch,
    exitImpersonation,
    switchTenantPerspective
  };
});
