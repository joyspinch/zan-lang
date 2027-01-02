export type WebStorageType = 'local' | 'session';

export function createStorage<T extends object>(type: WebStorageType, storagePrefix = '') {
  const stg = type === 'session' ? window.sessionStorage : window.localStorage;

  const storage = {
    set<K extends keyof T>(key: K, value: T[K]) {
      const json = JSON.stringify(value);
      stg.setItem(`${storagePrefix}${key as string}`, json);
    },
    get<K extends keyof T>(key: K): T[K] | null {
      const json = stg.getItem(`${storagePrefix}${key as string}`);
      if (json) {
        let storageData: T[K] | null = null;
        try {
          storageData = JSON.parse(json);
        } catch {
          stg.removeItem(`${storagePrefix}${key as string}`);
        }
        if (storageData !== null) {
          return storageData;
        }
      }
      stg.removeItem(`${storagePrefix}${key as string}`);
      return null;
    },
    remove(key: keyof T) {
      stg.removeItem(`${storagePrefix}${key as string}`);
    },
    clear() {
      stg.clear();
    }
  };

  return storage;
}

export const storagePrefix = import.meta.env.VITE_STORAGE_PREFIX || 'ZAN_';

export const localStg = createStorage<StorageType.Local>('local', storagePrefix);

export const sessionStg = createStorage<StorageType.Session>('session', storagePrefix);
