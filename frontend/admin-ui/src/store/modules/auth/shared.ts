import {
  getCurrentAccountKey,
  getScopedLocalStorageItem,
  removeScopedLocalStorageItem,
  setScopedLocalStorageItem,
  syncAccountKeyFromLocation
} from '@/utils/account';

/** Get token */
export function getToken() {
  return getScopedLocalStorageItem<string>('token') || '';
}

export function setToken(token: string) {
  setScopedLocalStorageItem('token', token);
}

export function getTokenByAccountKey(accountKey: string) {
  return getScopedLocalStorageItem<string>('token', accountKey) || '';
}

export { syncAccountKeyFromLocation };

/** Clear auth storage */
export function clearAuthStorage() {
  removeScopedLocalStorageItem('token', getCurrentAccountKey());
}
