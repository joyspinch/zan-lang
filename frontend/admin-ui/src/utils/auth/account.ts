import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { storagePrefix } from '../storage';

export const ACCOUNT_KEY_QUERY_NAME = 'accountKey';

const ACCOUNT_KEY_SESSION_KEY = '__accountKey__';
const DEFAULT_ACCOUNT_KEY = 'default';

function normalizeAccountKey(value: unknown): string {
  if (Array.isArray(value)) {
    return normalizeAccountKey(value[0]);
  }

  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
}

function readJsonStorage<T>(key: string): T | null {
  const json = window.localStorage.getItem(`${storagePrefix}${key}`);
  if (!json) {
    return null;
  }

  try {
    return JSON.parse(json) as T;
  } catch {
    window.localStorage.removeItem(`${storagePrefix}${key}`);
    return null;
  }
}

function writeJsonStorage<T>(key: string, value: T) {
  window.localStorage.setItem(`${storagePrefix}${key}`, JSON.stringify(value));
}

export function getAccountKeyFromQuery(query?: LocationQuery | LocationQueryRaw | URLSearchParams | null): string {
  if (!query) {
    return '';
  }

  if (query instanceof URLSearchParams) {
    return normalizeAccountKey(query.get(ACCOUNT_KEY_QUERY_NAME));
  }

  return normalizeAccountKey(query[ACCOUNT_KEY_QUERY_NAME]);
}

export function getStoredAccountKey(): string {
  return normalizeAccountKey(window.sessionStorage.getItem(`${storagePrefix}${ACCOUNT_KEY_SESSION_KEY}`));
}

export function setStoredAccountKey(accountKey: string) {
  const normalized = normalizeAccountKey(accountKey);
  if (!normalized) {
    window.sessionStorage.removeItem(`${storagePrefix}${ACCOUNT_KEY_SESSION_KEY}`);
    return;
  }

  window.sessionStorage.setItem(`${storagePrefix}${ACCOUNT_KEY_SESSION_KEY}`, normalized);
}

export function syncAccountKeyFromQuery(query?: LocationQuery | LocationQueryRaw | URLSearchParams | null): string {
  const accountKey = getAccountKeyFromQuery(query);
  if (accountKey) {
    setStoredAccountKey(accountKey);
    return accountKey;
  }

  return getStoredAccountKey() || DEFAULT_ACCOUNT_KEY;
}

export function syncAccountKeyFromLocation(): string {
  const params = new URLSearchParams(window.location.search);
  return syncAccountKeyFromQuery(params);
}

export function getCurrentAccountKey(): string {
  const params = new URLSearchParams(window.location.search);
  return getAccountKeyFromQuery(params) || getStoredAccountKey() || DEFAULT_ACCOUNT_KEY;
}

export function withAccountKeyQuery(query?: LocationQueryRaw, accountKey?: string): LocationQueryRaw | undefined {
  const resolvedAccountKey = normalizeAccountKey(accountKey) || getStoredAccountKey();
  if (!resolvedAccountKey) {
    return query && Object.keys(query).length ? { ...query } : query;
  }

  return {
    ...(query || {}),
    [ACCOUNT_KEY_QUERY_NAME]: resolvedAccountKey
  };
}

export function appendAccountKeyToPath(path: string, accountKey?: string): string {
  const resolvedAccountKey = normalizeAccountKey(accountKey) || getStoredAccountKey();
  if (!resolvedAccountKey || !path) {
    return path;
  }

  const url = new URL(path, window.location.origin);
  if (!url.searchParams.get(ACCOUNT_KEY_QUERY_NAME)) {
    url.searchParams.set(ACCOUNT_KEY_QUERY_NAME, resolvedAccountKey);
  }

  if (url.origin === window.location.origin) {
    return `${url.pathname}${url.search}${url.hash}`;
  }

  return url.toString();
}

export function getScopedStorageKey(baseKey: string, accountKey = getCurrentAccountKey()): string {
  return `${baseKey}:${accountKey}`;
}

export function getScopedLocalStorageItem<T>(baseKey: string, accountKey?: string): T | null {
  return readJsonStorage<T>(getScopedStorageKey(baseKey, accountKey || getCurrentAccountKey()));
}

export function setScopedLocalStorageItem<T>(baseKey: string, value: T, accountKey?: string) {
  writeJsonStorage(getScopedStorageKey(baseKey, accountKey || getCurrentAccountKey()), value);
}

export function removeScopedLocalStorageItem(baseKey: string, accountKey?: string) {
  window.localStorage.removeItem(`${storagePrefix}${getScopedStorageKey(baseKey, accountKey || getCurrentAccountKey())}`);
}
