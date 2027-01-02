export interface QianniuContext {
  inQianniu: boolean;
  userNick: string;
  subuserNick: string;
  sessionKey: string;
  viaAppx?: boolean;
}

const SAFE_EXTERNAL_REDIRECT_RE = /^(?:\/(?!\/)|https?:\/\/)/i;

export function isAdminLoginMode(search = typeof window !== 'undefined' ? window.location.search : ''): boolean {
  try {
    return new URLSearchParams(search).get('mode') === 'admin';
  } catch {
    return false;
  }
}

export function extractExternalToken(payload: Record<string, unknown> | null | undefined): string {
  if (!payload || typeof payload !== 'object') return '';
  const tok = payload.AccessToken ?? payload.accessToken ?? payload.token;
  return typeof tok === 'string' ? tok.trim() : '';
}

export function isSafeExternalRedirectUrl(url: string): boolean {
  const target = String(url || '').trim();
  if (!target) return false;
  return SAFE_EXTERNAL_REDIRECT_RE.test(target);
}

export function parseExternalAuthQuery(search: string): { authError: string; oauthCode: string } {
  try {
    const params = new URLSearchParams(search);
    return {
      authError: (params.get('auth_error') || params.get('error_description') || '').trim(),
      oauthCode: (params.get('oauth_code') || '').trim()
    };
  } catch {
    return { authError: '', oauthCode: '' };
  }
}

export function parseQianniuContext(
  search: string,
  hash: string,
  userAgent: string,
  hasBridge: boolean
): QianniuContext {
  const params = new URLSearchParams(search || '');
  const hashStr = hash || '';
  const hashQ = hashStr.includes('?') ? new URLSearchParams(hashStr.split('?')[1]) : new URLSearchParams();

  const nick = params.get('nick') || hashQ.get('nick') || params.get('taobao_user_nick') || hashQ.get('taobao_user_nick') || '';
  const subNick = params.get('sub_nick') || hashQ.get('sub_nick') || nick;
  const sessionKey =
    params.get('sessionkey') || hashQ.get('sessionkey') || params.get('top_session') || hashQ.get('top_session') || '';
  const inQianniu = Boolean(hasBridge || /Qianniu|AliApp|taobao/i.test(userAgent || '') || sessionKey);

  return {
    inQianniu,
    userNick: nick,
    subuserNick: subNick,
    sessionKey
  };
}

export function stripQueryParamsFromUrl(href: string, keys: string[]): string | null {
  try {
    const url = new URL(href);
    let changed = false;
    for (const k of keys) {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k);
        changed = true;
      }
    }
    return changed ? url.toString() : null;
  } catch {
    return null;
  }
}
