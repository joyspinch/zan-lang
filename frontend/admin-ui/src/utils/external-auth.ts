import { request } from '@/service/request';
import type { ShellExternalAuthConfig } from '@/store/modules/shell';

export interface QianniuContext {
  inQianniu: boolean;
  userNick: string;
  subuserNick: string;
  sessionKey: string;
  viaAppx?: boolean;
}

export type ExternalAuthOutcome =
  | { status: 'disabled' }
  | { status: 'admin_mode' }
  | { status: 'authenticated'; payload: Record<string, any>; source: 'oauth_code' | 'qianniu' }
  | { status: 'redirecting'; url: string }
  | { status: 'error'; message: string }
  | { status: 'idle'; qianniu: QianniuContext };

declare global {
  interface Window {
    QN?: {
      top?: {
        invoke?: (opts: Record<string, unknown>) => void;
      };
      application?: {
        invoke?: (opts: Record<string, unknown>) => void;
      };
    };
    my?: {
      postMessage?: (msg: unknown) => void;
      onMessage?: ((res: Record<string, any>) => void) | null;
    };
  }
}

const ATTEMPT_STORAGE_KEY = 'zan_ext_auth_attempted';
const APPX_SCRIPT_URL = 'https://appx/web-view.min.js';

let appxLoadPromise: Promise<boolean> | null = null;
let inflightAutoAuth: Promise<ExternalAuthOutcome> | null = null;

export function isAdminLoginMode(search = window.location.search): boolean {
  try {
    return new URLSearchParams(search).get('mode') === 'admin';
  } catch {
    return false;
  }
}

export function clearExternalAuthAttemptFlag(): void {
  try {
    window.sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
  } catch {
    // ignore storage restriction
  }
}

export function markExternalAuthAttempted(): void {
  try {
    window.sessionStorage.setItem(ATTEMPT_STORAGE_KEY, '1');
  } catch {
    // ignore storage restriction
  }
}

function hasExternalAuthAttempted(): boolean {
  try {
    return window.sessionStorage.getItem(ATTEMPT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function notifyContainerUnauthorized(): void {
  try {
    if (typeof window.my?.postMessage === 'function') {
      window.my.postMessage('401');
    }
  } catch {
    // ignore bridge errors
  }
}

export function extractExternalToken(payload: Record<string, any> | null | undefined): string {
  if (!payload || typeof payload !== 'object') return '';
  const tok = payload.AccessToken ?? payload.accessToken ?? payload.token;
  return typeof tok === 'string' ? tok.trim() : '';
}

export function detectQianniuEnv(): QianniuContext {
  const params = new URLSearchParams(window.location.search);
  const hashQ = window.location.hash.includes('?')
    ? new URLSearchParams(window.location.hash.split('?')[1])
    : new URLSearchParams();

  const nick = params.get('nick') || hashQ.get('nick') || params.get('taobao_user_nick') || '';
  const subNick = params.get('sub_nick') || hashQ.get('sub_nick') || nick;
  const sessionKey = params.get('sessionkey') || hashQ.get('sessionkey') || params.get('top_session') || '';
  const ua = navigator.userAgent || '';
  const inQianniu = Boolean(window.QN || window.my || /Qianniu|AliApp|taobao/i.test(ua) || sessionKey);

  return {
    inQianniu,
    userNick: nick,
    subuserNick: subNick,
    sessionKey
  };
}

function ensureAppxBridgeLoaded(): Promise<boolean> {
  if (window.my && typeof window.my.postMessage === 'function') {
    return Promise.resolve(true);
  }
  if (appxLoadPromise) return appxLoadPromise;
  appxLoadPromise = new Promise<boolean>(resolve => {
    const existing = document.querySelector(`script[src="${APPX_SCRIPT_URL}"]`);
    if (existing) {
      window.setTimeout(() => resolve(Boolean(window.my?.postMessage)), 600);
      return;
    }
    const script = document.createElement('script');
    script.src = APPX_SCRIPT_URL;
    script.async = true;
    const timer = window.setTimeout(() => resolve(Boolean(window.my?.postMessage)), 1500);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve(Boolean(window.my?.postMessage));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return appxLoadPromise;
}

async function fetchQianniuViaAppx(base: QianniuContext): Promise<QianniuContext> {
  const ready = await ensureAppxBridgeLoaded();
  if (!ready || !window.my || typeof window.my.postMessage !== 'function') {
    return base;
  }
  return await new Promise<QianniuContext>(resolve => {
    let settled = false;
    let cachedNick = base.userNick;
    let cachedSubNick = base.subuserNick;
    const prevHandler = window.my?.onMessage || null;
    const finish = (ctx: QianniuContext) => {
      if (settled) return;
      settled = true;
      if (window.my) {
        window.my.onMessage = prevHandler;
      }
      resolve(ctx);
    };
    const timer = window.setTimeout(() => finish(base), 1400);

    try {
      window.my!.onMessage = (msg: Record<string, any>) => {
        if (msg && typeof msg === 'object') {
          const nick = String(msg.user_nick || msg.userNick || msg.nick || cachedNick || '').trim();
          const subNick = String(msg.sub_user_nick || msg.subuserNick || nick || cachedSubNick || '').trim();
          const tok = String(msg.accessToken || msg.access_token || msg.sessionKey || '').trim();
          if (nick) cachedNick = nick;
          if (subNick) cachedSubNick = subNick;
          if (msg.user_id && !tok) {
            window.my?.postMessage?.('get');
            return;
          }
          if (cachedNick && tok) {
            window.clearTimeout(timer);
            finish({
              inQianniu: true,
              userNick: cachedNick,
              subuserNick: cachedSubNick || cachedNick,
              sessionKey: tok,
              viaAppx: true
            });
            return;
          }
        }
        prevHandler?.(msg);
      };
      window.my!.postMessage!('hello');
    } catch {
      window.clearTimeout(timer);
      finish(base);
    }
  });
}

export async function fetchQianniuAuthContext(allowAppxBridge = false): Promise<QianniuContext> {
  const base = detectQianniuEnv();
  if (base.userNick) {
    return base;
  }
  if (window.QN?.application?.invoke) {
    const qnRes = await new Promise<QianniuContext>(resolve => {
      const timer = window.setTimeout(() => resolve(base), 1200);
      try {
        window.QN?.application?.invoke?.({
          cmd: 'getLoginUser',
          success: (res: Record<string, string>) => {
            window.clearTimeout(timer);
            resolve({
              inQianniu: true,
              userNick: res?.nick || res?.user_nick || base.userNick,
              subuserNick: res?.subuser_nick || res?.nick || base.subuserNick,
              sessionKey: res?.sessionKey || base.sessionKey
            });
          },
          error: () => {
            window.clearTimeout(timer);
            resolve(base);
          }
        });
      } catch {
        window.clearTimeout(timer);
        resolve(base);
      }
    });
    if (qnRes.userNick) return qnRes;
  }
  if (allowAppxBridge && /Qianniu|AliApp|taobao/i.test(navigator.userAgent || '')) {
    return await fetchQianniuViaAppx(base);
  }
  return base;
}

function stripAuthQueryParams(keys: string[]) {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const k of keys) {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k);
        changed = true;
      }
    }
    if (changed) {
      window.history.replaceState(null, '', url.toString());
    }
  } catch {
    // ignore URL rewrite errors
  }
}

export async function runExternalAuthPipeline(
  externalAuth: ShellExternalAuthConfig | null | undefined,
  options: { allowAutoRedirect?: boolean } = {}
): Promise<ExternalAuthOutcome> {
  if (inflightAutoAuth) return inflightAutoAuth;

  const exec = (async (): Promise<ExternalAuthOutcome> => {
    if (!externalAuth?.enabled) {
      return { status: 'disabled' };
    }

    const params = new URLSearchParams(window.location.search);
    const authError = (params.get('auth_error') || params.get('error_description') || '').trim();
    const oauthCode = (params.get('oauth_code') || '').trim();

    if (authError) {
      stripAuthQueryParams(['auth_error', 'error_description']);
      markExternalAuthAttempted();
      window.$message?.error(authError);
      return { status: 'error', message: authError };
    }

    if (oauthCode && externalAuth.exchangeUrl) {
      stripAuthQueryParams(['oauth_code']);
      const res = await request<Record<string, any>>({
        url: externalAuth.exchangeUrl,
        method: 'post',
        data: { code: oauthCode }
      });
      if (!res?.error && res?.data && extractExternalToken(res.data)) {
        clearExternalAuthAttemptFlag();
        return { status: 'authenticated', payload: res.data, source: 'oauth_code' };
      }
      markExternalAuthAttempted();
      const msg = (res?.error as any)?.response?.data?.msg || res?.error?.message || 'OAuth 授权交换会话失败';
      window.$message?.error(msg);
      return { status: 'error', message: msg };
    }

    if (isAdminLoginMode()) {
      return { status: 'admin_mode' };
    }

    let qnCtx: QianniuContext = { inQianniu: false, userNick: '', subuserNick: '', sessionKey: '' };
    if (externalAuth.containerBridges?.includes('qianniu')) {
      qnCtx = await fetchQianniuAuthContext(Boolean(externalAuth.qianniuAppxBridge));
      if (qnCtx.inQianniu && qnCtx.userNick && externalAuth.qianniuLoginUrl) {
        const res = await request<Record<string, any>>({
          url: externalAuth.qianniuLoginUrl,
          method: 'post',
          data: {
            userNick: qnCtx.userNick,
            subuserNick: qnCtx.subuserNick,
            sessionKey: qnCtx.sessionKey
          }
        });
        if (!res?.error && res?.data && extractExternalToken(res.data)) {
          clearExternalAuthAttemptFlag();
          return { status: 'authenticated', payload: res.data, source: 'qianniu' };
        }
      }
    }

    const shouldRedirect = Boolean(options.allowAutoRedirect ?? externalAuth.autoRedirect);
    if (shouldRedirect && !externalAuth.mockMode && !hasExternalAuthAttempted()) {
      let targetUrl = String(externalAuth.authorizeUrl || '').trim();
      let resolvedMock = Boolean(externalAuth.mockMode);
      if (!targetUrl && externalAuth.authorizeEndpoint) {
        const res = await request<Record<string, any>>({
          url: externalAuth.authorizeEndpoint,
          method: 'get'
        });
        if (!res?.error && res?.data) {
          resolvedMock = Boolean(res.data.mockMode);
          targetUrl = String(res.data.authorizeUrl || '').trim();
        }
      }
      if (!resolvedMock && targetUrl && /^(?:\/(?!\/)|https?:\/\/)/i.test(targetUrl)) {
        markExternalAuthAttempted();
        window.location.assign(targetUrl);
        return { status: 'redirecting', url: targetUrl };
      }
    }

    return { status: 'idle', qianniu: qnCtx };
  })();

  inflightAutoAuth = exec.finally(() => {
    if (inflightAutoAuth === exec) {
      inflightAutoAuth = null;
    }
  });
  return inflightAutoAuth;
}
