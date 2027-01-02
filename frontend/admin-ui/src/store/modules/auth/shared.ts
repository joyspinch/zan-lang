import {
  getCurrentAccountKey,
  getScopedLocalStorageItem,
  removeScopedLocalStorageItem,
  setScopedLocalStorageItem,
  syncAccountKeyFromLocation
} from '@/utils/auth/account';

/** Get token */
export function getToken() {
  return getScopedLocalStorageItem<string>('token') || '';
}

export function setToken(token: string) {
  setScopedLocalStorageItem('token', token);
}

export function getRefreshToken() {
  return getScopedLocalStorageItem<string>('refreshToken') || '';
}

export function setRefreshToken(refreshToken: string) {
  if (refreshToken) {
    setScopedLocalStorageItem('refreshToken', refreshToken);
  } else {
    removeScopedLocalStorageItem('refreshToken', getCurrentAccountKey());
  }
}

export function getTokenByAccountKey(accountKey: string) {
  return getScopedLocalStorageItem<string>('token', accountKey) || '';
}

export { syncAccountKeyFromLocation };

/** Clear auth storage */
export function clearAuthStorage() {
  const accountKey = getCurrentAccountKey();
  removeScopedLocalStorageItem('token', accountKey);
  removeScopedLocalStorageItem('refreshToken', accountKey);
}
