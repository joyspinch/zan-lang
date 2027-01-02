import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { getShellMetaAsync } from '@/service/api/common';
import { joinAppBaseUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { setToken } from '@/store/modules/auth/shared';
import { useTabStore } from '@/store/modules/tab';
import { removeScopedLocalStorageItem } from '@/utils/auth/account';
import {
  buildActiveBlockingState,
  normalizeContextOptions,
  normalizeExternalAuthConfig,
  normalizeHeaderBadges,
  normalizeNotifyConfig,
  normalizeTenantSwitcherConfig,
  resolveDisplayBrand,
  resolvePreferredContextValue,
  sanitizeMetaText
} from './shell-helpers';
import type {
  ActiveBlockingState,
  ShellBlockingCodeRule,
  ShellContextOption,
  ShellContextSwitcherConfig,
  ShellExternalAuthAgentConfig,
  ShellExternalAuthConfig,
  ShellExternalAuthMockConfig,
  ShellHeaderBadge,
  ShellNotifyConfig,
  ShellTaskStreamConfig,
  ShellTenantSwitcherConfig,
  ShellTenantSwitcherOption
} from './shell-helpers';

export type {
  ActiveBlockingState,
  ShellBlockingCodeRule,
  ShellContextOption,
  ShellContextSwitcherConfig,
  ShellExternalAuthAgentConfig,
  ShellExternalAuthConfig,
  ShellExternalAuthMockConfig,
  ShellHeaderBadge,
  ShellNotifyConfig,
  ShellTaskStreamConfig,
  ShellTenantSwitcherConfig,
  ShellTenantSwitcherOption
};

type UnknownRecord = Record<string, unknown>;

interface RequestErrorShape {
  message?: string;
  response?: {
    data?: {
      msg?: string;
    };
  };
}

function getRequestErrorMessage(error: unknown, fallback: string): string {
  const err = error as RequestErrorShape | null | undefined;
  return err?.response?.data?.msg || err?.message || fallback;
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
  const extraMeta = ref<UnknownRecord>({});

  const contextParams = computed<Record<string, string>>(() => {
    const cfg = contextSwitcher.value;
    if (!cfg?.paramName || !contextValue.value) return {};
    return { [cfg.paramName]: contextValue.value };
  });

  const activeContextOption = computed<ShellContextOption | null>(
    () => contextOptions.value.find(opt => opt.value === contextValue.value) || null
  );

  const displayBrand = computed(() =>
    resolveDisplayBrand(tenantId.value, isPlatformHost.value, siteTitle.value, companyName.value)
  );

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

  async function loadContextOptions(cfg: ShellContextSwitcherConfig, revision: number) {
    let options = normalizeContextOptions(cfg.options);
    if (options.length === 0 && cfg.optionsUrl) {
      try {
        const res = await request<unknown>({ url: cfg.optionsUrl, method: 'get' });
        if (!res?.error) {
          options = normalizeContextOptions(res?.data);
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
    contextValue.value = resolvePreferredContextValue(options, saved, cfg.defaultValue);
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
        const meta = res.data as UnknownRecord;
        protocolVersion.value = String(meta.protocolVersion || '1.1');
        siteTitle.value = sanitizeMetaText(meta.siteTitle);
        loginSubtitle.value = String(meta.loginSubtitle || '').trim();
        footerText.value = sanitizeMetaText(meta.footerText);
        profilePath.value = String(meta.profilePath || '').trim();
        profileLabel.value = String(meta.profileLabel || '').trim();
        headerBadges.value = normalizeHeaderBadges(meta.headerBadges);
        globalSearchUrl.value = String(meta.globalSearchUrl || '').trim();
        notifyConfig.value = normalizeNotifyConfig(meta.notify);
        capabilities.value =
          meta.capabilities && typeof meta.capabilities === 'object'
            ? (meta.capabilities as Record<string, boolean>)
            : {};
        blockingCodes.value =
          meta.blockingCodes && typeof meta.blockingCodes === 'object'
            ? (meta.blockingCodes as Record<string, ShellBlockingCodeRule>)
            : {};
        taskStreamConfig.value =
          meta.taskStream && typeof meta.taskStream === 'object'
            ? (meta.taskStream as ShellTaskStreamConfig)
            : {};
        externalAuth.value = normalizeExternalAuthConfig(meta.externalAuth);
        extraMeta.value = meta;

        multiTenant.value = Boolean(capabilities.value.multiTenant || meta.isPlatformHost !== undefined || meta.tenantId !== undefined);
        tenantId.value = Number(meta.tenantId || 0);
        companyCode.value = String(meta.companyCode || '');
        companyName.value = String(meta.companyName || '');
        isPlatformHost.value = Boolean(meta.isPlatformHost);
        isImpersonating.value = Boolean(meta.isImpersonating);
        const impersonationMeta =
          meta.impersonation && typeof meta.impersonation === 'object'
            ? (meta.impersonation as { exitUrl?: unknown })
            : undefined;
        impersonationExitUrl.value = String(
          meta.impersonationExitUrl || impersonationMeta?.exitUrl || ''
        ).trim();
        allowCompanyOverride.value = Boolean(meta.allowCompanyOverride);
        tenantSwitcher.value = normalizeTenantSwitcherConfig(meta.tenantSwitcher, tenantId.value);

        const rawContextSwitcher = meta.contextSwitcher as Partial<ShellContextSwitcherConfig> | null | undefined;
        if (rawContextSwitcher && typeof rawContextSwitcher === 'object' && rawContextSwitcher.paramName) {
          contextSwitcher.value = rawContextSwitcher as ShellContextSwitcherConfig;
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

  function triggerBlockingCode(code: string, fallbackMessage?: string, payload?: UnknownRecord): boolean {
    const key = String(code || '').trim();
    if (!key || !Object.prototype.hasOwnProperty.call(blockingCodes.value, key)) return false;
    const next = buildActiveBlockingState(key, blockingCodes.value[key], fallbackMessage, payload);
    if (!next) return false;
    activeBlocking.value = next;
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
      const res = await request<UnknownRecord>({
        url: cur.recheckUrl,
        method: 'get'
      });
      if (res?.error) {
        window.$message?.error(getRequestErrorMessage(res.error, '刷新状态失败'));
        return false;
      }
      const data = res?.data;
      const shop = data?.shop && typeof data.shop === 'object' ? (data.shop as { subscribeStatus?: unknown }) : undefined;
      const stillExpired =
        shop?.subscribeStatus === 'expired' || data?.expired === true || data?.stillBlocked === true;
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

  async function applySessionSwitch(payload: UnknownRecord) {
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
      const res = await request<UnknownRecord>({
        url: exitUrl,
        method: 'post'
      });
      if (!res?.error && res?.data && typeof res.data === 'object') {
        window.$message?.success('已退出代管，正在返回平台管理端');
        await applySessionSwitch(res.data);
      } else {
        window.$message?.error(getRequestErrorMessage(res?.error, '退出代管失败'));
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
      const res = await request<UnknownRecord>({
        url: cfg.switchUrl,
        method: 'post',
        data: { id: nextId }
      });
      if (!res?.error && res?.data && typeof res.data === 'object') {
        const picked = cfg.options.find(opt => opt.value === nextId);
        window.$message?.success(`正在切入代管：${picked?.label || `企业 #${nextId}`}`);
        await applySessionSwitch(res.data);
      } else {
        window.$message?.error(getRequestErrorMessage(res?.error, '切换企业代管视角失败'));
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
