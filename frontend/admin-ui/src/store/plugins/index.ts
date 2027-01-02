import { isRef, toRaw } from 'vue';
import type { PiniaPluginContext } from 'pinia';
import { SetupStoreId } from '@/enum';

function cloneStoreState<T>(input: T, seen = new WeakMap<object, unknown>()): T {
  const raw: unknown = isRef(input) ? input.value : toRaw(input);
  if (raw === null || typeof raw !== 'object') {
    return raw as T;
  }
  if (seen.has(raw)) {
    return seen.get(raw) as T;
  }
  if (raw instanceof Date) {
    return new Date(raw.getTime()) as unknown as T;
  }
  if (raw instanceof RegExp) {
    return new RegExp(raw.source, raw.flags) as unknown as T;
  }
  if (raw instanceof Set) {
    const out = new Set<unknown>();
    seen.set(raw, out);
    raw.forEach(item => out.add(cloneStoreState(item, seen)));
    return out as unknown as T;
  }
  if (raw instanceof Map) {
    const out = new Map<unknown, unknown>();
    seen.set(raw, out);
    raw.forEach((v, k) => out.set(cloneStoreState(k, seen), cloneStoreState(v, seen)));
    return out as unknown as T;
  }
  if (Array.isArray(raw)) {
    const out: unknown[] = [];
    seen.set(raw, out);
    for (let i = 0; i < raw.length; i += 1) {
      out[i] = cloneStoreState(raw[i], seen);
    }
    return out as unknown as T;
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== null && proto !== Object.prototype) {
    return raw as T;
  }
  const record = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  seen.set(raw, out);
  for (const key of Object.keys(record)) {
    out[key] = cloneStoreState(record[key], seen);
  }
  return out as T;
}

/**
 * Reset the state of Pinia stores written with setup syntax (Vue Proxy & VNode safe).
 */
export function resetSetupStore(context: PiniaPluginContext) {
  const setupSyntaxIds = Object.values(SetupStoreId) as string[];

  if (setupSyntaxIds.includes(context.store.$id)) {
    const defaultStore = cloneStoreState(context.store.$state);

    context.store.$reset = () => {
      context.store.$patch(cloneStoreState(defaultStore));
    };
  }
}
